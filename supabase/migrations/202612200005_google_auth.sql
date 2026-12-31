-- DORMEDS Google sign-in and owner-only approval of existing Google accounts.
-- Review manually after migrations 001–004. No automatic deployment.
alter table public.user_profiles add column if not exists contact_phone text
  check (contact_phone is null or contact_phone ~ '^[6-9][0-9]{9}$');

-- Unverified contact number is separate from authenticated phone identity.
create or replace function public.dormeds_set_contact_phone(p_phone text)
returns void language plpgsql security definer set search_path=public as $$
begin
 if public.dormeds_profile_role() is distinct from 'customer' then raise exception 'Active customer required'; end if;
 if p_phone is null or p_phone !~ '^[6-9][0-9]{9}$' then raise exception 'Valid Indian mobile number required'; end if;
 update public.user_profiles set contact_phone=p_phone,updated_at=now()
 where user_id=auth.uid() and role='customer' and status='active';
 if not found then raise exception 'Customer profile not found'; end if;
end;
$$;
revoke all on function public.dormeds_set_contact_phone(text) from public,anon;
grant execute on function public.dormeds_set_contact_phone(text) to authenticated;

-- Approve only an already authenticated, Google-verified account. No public staff signup.
-- Both the role and centre link are updated in a single database transaction.
create or replace function public.dormeds_approve_google_staff(p_email text,p_role text,p_admin_role text,p_centre_id uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_uid uuid; v_centre public.service_centres%rowtype;
begin
 if auth.uid() is null or not public.dormeds_is_owner() then raise exception 'Super Admin permission required'; end if;
 if p_role is null or p_role not in ('pharmacy','delivery','admin','service_centre') then raise exception 'Invalid staff role'; end if;
 if p_role='admin' and (p_admin_role is null or p_admin_role not in ('support','counsellor')) then raise exception 'Invalid admin permission'; end if;
 if p_role='service_centre' and p_centre_id is null then raise exception 'Centre ID required'; end if;

 select u.id into v_uid from auth.users u
 where lower(u.email)=lower(trim(p_email)) and u.email_confirmed_at is not null
 and exists (select 1 from auth.identities i where i.user_id=u.id and i.provider='google'
  and lower(i.identity_data->>'email')=lower(u.email)
  and i.identity_data->>'email_verified'='true');
 if v_uid is null then raise exception 'Ask the staff member to sign in with their Google account first'; end if;
 if exists(select 1 from public.app_admins a where a.user_id=v_uid) then raise exception 'Super Admin account cannot be converted'; end if;

 -- Lock profile before updating; refuse already-approved or disabled accounts.
 perform 1 from public.user_profiles p where p.user_id=v_uid and p.role='customer' and p.status='active' for update;
 if not found then raise exception 'An active customer account is required; existing staff roles must be managed separately'; end if;
 -- Use a dedicated staff Google account; do not silently repurpose a patient with bookings.
 if exists(select 1 from public.physio_bookings b where b.customer_id=v_uid)
 or exists(select 1 from public.lab_bookings b where b.customer_id=v_uid) then
  raise exception 'Use a separate Google account for staff, not an account with patient bookings';
 end if;
 if p_role='service_centre' then
  select * into v_centre from public.service_centres where id=p_centre_id for update;
  if not found or v_centre.category not in ('lab','physio') or v_centre.auth_user_id is not null then raise exception 'Centre unavailable or already assigned'; end if;
  update public.service_centres set auth_user_id=v_uid where id=p_centre_id;
 end if;
 update public.user_profiles set role=p_role, status='active',
  admin_role=case when p_role='admin' then p_admin_role else null end,
  centre_id=case when p_role='service_centre' then p_centre_id else null end, updated_at=now()
 where user_id=v_uid;
 return v_uid;
end;
$$;
revoke all on function public.dormeds_approve_google_staff(text,text,text,uuid) from public,anon;
grant execute on function public.dormeds_approve_google_staff(text,text,text,uuid) to authenticated;
