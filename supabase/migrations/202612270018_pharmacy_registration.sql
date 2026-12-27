-- 018: pharmacy onboarding. No access until verified email and Super Admin approval.
begin;
create table if not exists public.pharmacy_registration_requests (
  id uuid primary key default gen_random_uuid(),
  applicant_user_id uuid references auth.users(id) on delete set null,
  email text not null check (length(email) between 3 and 254),
  name text not null check (length(trim(name)) between 1 and 160),
  owner_name text not null check (length(trim(owner_name)) between 1 and 120),
  phone text not null check (phone ~ '^[+]?[0-9]{10,15}$'),
  address text not null check (length(trim(address)) between 1 and 500),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  licence_reference text not null check (length(trim(licence_reference)) between 1 and 250),
  status text not null default 'pending' check (status in ('pending','invited','approved','rejected')),
  pharmacy_id uuid references public.partner_pharmacies(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists pharmacy_request_active_email
  on public.pharmacy_registration_requests(lower(email)) where status in ('pending','invited','approved');
create unique index if not exists pharmacy_request_active_applicant
  on public.pharmacy_registration_requests(applicant_user_id) where status in ('pending','approved');
alter table public.pharmacy_registration_requests enable row level security;
revoke all on public.pharmacy_registration_requests from public,anon,authenticated;
grant select on public.pharmacy_registration_requests to authenticated;
drop policy if exists "Applicant or owner reads pharmacy requests" on public.pharmacy_registration_requests;
create policy "Applicant or owner reads pharmacy requests" on public.pharmacy_registration_requests
  for select to authenticated using (applicant_user_id=(select auth.uid()) or (select public.dormeds_is_owner()));

-- Private-to-RPC helper: verify identity, lock profile, keep patient and centre accounts separate.
create or replace function public.dormeds_pharmacy_check_account(p_user uuid,p_email text,p_allow_pharmacy boolean)
returns void language plpgsql set search_path='' as $$
begin
  if p_user is null or not exists(select 1 from auth.users u where u.id=p_user
    and lower(u.email)=lower(trim(p_email)) and u.email_confirmed_at is not null) then
    raise exception 'Verify your dedicated email first';
  end if;
  if exists(select 1 from public.app_admins where user_id=p_user) then raise exception 'Owner account cannot be converted'; end if;
  perform 1 from public.user_profiles where user_id=p_user and status='active'
    and (role='customer' or (p_allow_pharmacy is true and role='pharmacy')) for update;
  if not found then raise exception 'Use a dedicated, active pharmacy applicant account'; end if;
  if exists(select 1 from public.physio_bookings where customer_id=p_user)
    or exists(select 1 from public.lab_bookings where customer_id=p_user)
    or exists(select 1 from public.centre_registration_requests
      where (applicant_user_id=p_user or lower(email)=lower(trim(p_email))) and status in ('pending','invited','approved'))
  then raise exception 'Use a dedicated email without patient bookings or centre requests'; end if;
  if exists(select 1 from public.partner_pharmacies where owner_user_id=p_user) then
    raise exception 'Pharmacy already exists; use the approved partner pharmacy editor';
  end if;
end; $$;
revoke all on function public.dormeds_pharmacy_check_account(uuid,text,boolean) from public,anon,authenticated;

-- Only an owner-reviewed request or a pre-reviewed invitation can reach this ungranted helper.
create or replace function public.dormeds_finish_pharmacy_request(p_request uuid,p_user uuid)
returns uuid language plpgsql set search_path='' as $$
declare r public.pharmacy_registration_requests%rowtype; pid uuid;
begin
  select * into r from public.pharmacy_registration_requests where id=p_request for update;
  if not found or r.status not in ('pending','invited') or r.reviewed_by is null then
    raise exception 'Super Admin review required';
  end if;
  if r.applicant_user_id is not null and r.applicant_user_id<>p_user then raise exception 'Applicant identity changed'; end if;
  perform public.dormeds_pharmacy_check_account(p_user,r.email,true);
  insert into public.partner_pharmacies(owner_user_id,name,address,phone,latitude,longitude,active,is_open)
    values(p_user,r.name,r.address,r.phone,r.latitude,r.longitude,true,false) returning id into pid;
  update public.user_profiles set role='pharmacy',admin_role=null,centre_id=null,updated_at=now() where user_id=p_user;
  update public.pharmacy_registration_requests set applicant_user_id=p_user,pharmacy_id=pid,status='approved',reviewed_at=now() where id=r.id;
  return pid;
end; $$;
revoke all on function public.dormeds_finish_pharmacy_request(uuid,uuid) from public,anon,authenticated;

create or replace function public.dormeds_pharmacy_apply(p_details jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare e text; rid uuid;
begin
  select lower(u.email) into e from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null;
  perform public.dormeds_pharmacy_check_account(auth.uid(),e,false);
  select id into rid from public.pharmacy_registration_requests where applicant_user_id=auth.uid() and status='pending';
  if found then return rid; end if;
  if exists(select 1 from public.pharmacy_registration_requests where lower(email)=e and status='invited') then
    raise exception 'An invitation already exists; claim it first';
  end if;
  insert into public.pharmacy_registration_requests(applicant_user_id,email,name,owner_name,phone,address,latitude,longitude,licence_reference)
    values(auth.uid(),e,trim(p_details->>'name'),trim(p_details->>'owner_name'),trim(p_details->>'phone'),trim(p_details->>'address'),
      (p_details->>'latitude')::double precision,(p_details->>'longitude')::double precision,trim(p_details->>'licence_reference'))
    returning id into rid;
  return rid;
end; $$;

create or replace function public.dormeds_review_pharmacy_request(p_request uuid,p_approve boolean,p_licence_verified boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare r public.pharmacy_registration_requests%rowtype;
begin
  if auth.uid() is null or not public.dormeds_is_owner() then raise exception 'Super Admin permission required'; end if;
  select * into r from public.pharmacy_registration_requests where id=p_request for update;
  if not found or r.status not in ('pending','invited') then raise exception 'Pending request or invitation required'; end if;
  if p_approve is null then raise exception 'Decision required'; end if;
  if not p_approve then
    update public.pharmacy_registration_requests set status='rejected',reviewed_by=auth.uid(),reviewed_at=now() where id=r.id;
    return null;
  end if;
  if r.status<>'pending' or p_licence_verified is distinct from true then raise exception 'Verify pharmacy licence and applicant before approval'; end if;
  update public.pharmacy_registration_requests set reviewed_by=auth.uid(),reviewed_at=now() where id=r.id;
  return public.dormeds_finish_pharmacy_request(r.id,r.applicant_user_id);
end; $$;

-- Manual add: existing verified eligible account is approved immediately.
-- Otherwise remember the approved invitation, but create no role/listing until the email is verified and claimed.
create or replace function public.dormeds_manual_pharmacy_add(p_email text,p_details jsonb,p_licence_verified boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e text:=lower(trim(p_email)); rid uuid; uid uuid; pid uuid;
begin
  if auth.uid() is null or not public.dormeds_is_owner() then raise exception 'Super Admin permission required'; end if;
  if p_licence_verified is distinct from true then raise exception 'Verify pharmacy licence and identity first'; end if;
  if e is null or length(e)>254 or e !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'Valid email required'; end if;
  if exists(select 1 from public.pharmacy_registration_requests where lower(email)=e and status in ('pending','invited','approved')) then
    raise exception 'This email already has a request or invitation; review the existing record';
  end if;
  insert into public.pharmacy_registration_requests(email,name,owner_name,phone,address,latitude,longitude,licence_reference,status,reviewed_by,reviewed_at)
    values(e,trim(p_details->>'name'),trim(p_details->>'owner_name'),trim(p_details->>'phone'),trim(p_details->>'address'),
      (p_details->>'latitude')::double precision,(p_details->>'longitude')::double precision,trim(p_details->>'licence_reference'),'invited',auth.uid(),now())
    returning id into rid;
  select u.id into uid from auth.users u where lower(u.email)=e and u.email_confirmed_at is not null;
  if uid is null then return jsonb_build_object('request_id',rid,'status','invited'); end if;
  pid:=public.dormeds_finish_pharmacy_request(rid,uid);
  return jsonb_build_object('request_id',rid,'status','approved','pharmacy_id',pid);
end; $$;

create or replace function public.dormeds_claim_pharmacy_invite()
returns uuid language plpgsql security definer set search_path='' as $$
declare e text; rid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select lower(u.email) into e from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null;
  if e is null then raise exception 'Verify your email first'; end if;
  select id into rid from public.pharmacy_registration_requests where lower(email)=e and status='invited' for update;
  if not found then return null; end if;
  return public.dormeds_finish_pharmacy_request(rid,auth.uid());
end; $$;

revoke all on function public.dormeds_pharmacy_apply(jsonb),
 public.dormeds_review_pharmacy_request(uuid,boolean,boolean),
 public.dormeds_manual_pharmacy_add(text,jsonb,boolean),
 public.dormeds_claim_pharmacy_invite() from public,anon;
grant execute on function public.dormeds_pharmacy_apply(jsonb),
 public.dormeds_review_pharmacy_request(uuid,boolean,boolean),
 public.dormeds_manual_pharmacy_add(text,jsonb,boolean),
 public.dormeds_claim_pharmacy_invite() to authenticated;
commit;
