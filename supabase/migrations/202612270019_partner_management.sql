-- 019: category-specific partner administration, delivery applications, safe removal.
-- Existing booking/report records and stock history remain intact.
begin;
alter table public.partner_pharmacies add column if not exists removed_at timestamptz;
alter table public.service_centres add column if not exists removed_at timestamptz;
alter table public.user_profiles add column if not exists partner_removed_at timestamptz;
alter table public.partner_pharmacies drop constraint if exists pharmacy_removed_inactive;
alter table public.partner_pharmacies add constraint pharmacy_removed_inactive check (removed_at is null or (not active and not is_open));
alter table public.service_centres drop constraint if exists centre_removed_inactive;
alter table public.service_centres add constraint centre_removed_inactive check (removed_at is null or (subscription_status='suspended' and auth_user_id is null));
alter table public.user_profiles drop constraint if exists removed_staff_disabled;
alter table public.user_profiles add constraint removed_staff_disabled check (partner_removed_at is null or status='disabled');

create table if not exists public.delivery_registration_requests (
  id uuid primary key default gen_random_uuid(),
  applicant_user_id uuid not null references auth.users(id) on delete restrict,
  email text not null check (length(email) between 3 and 254),
  full_name text not null check (length(trim(full_name)) between 1 and 120),
  phone text not null check (phone ~ '^[+]?[0-9]{10,15}$'),
  area text not null check (length(trim(area)) between 1 and 250),
  status text not null default 'pending' check (status in ('pending','approved','rejected','removed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id)
);
create unique index if not exists delivery_request_active_applicant on public.delivery_registration_requests(applicant_user_id) where status in ('pending','approved');
alter table public.delivery_registration_requests enable row level security;
revoke all on public.delivery_registration_requests from public, anon, authenticated;
grant select on public.delivery_registration_requests to authenticated;
drop policy if exists "Delivery applicant or owner reads request" on public.delivery_registration_requests;
create policy "Delivery applicant or owner reads request" on public.delivery_registration_requests for select to authenticated
 using (applicant_user_id=(select auth.uid()) or (select public.dormeds_is_owner()));

create or replace function public.dormeds_delivery_apply(p_name text,p_phone text,p_area text)
returns uuid language plpgsql security definer set search_path='' as $$
declare e text; rid uuid;
begin
 if auth.uid() is null or public.dormeds_is_owner() then raise exception 'Verified dedicated applicant account required'; end if;
 select lower(email) into e from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if e is null then raise exception 'Verify email first'; end if;
 perform 1 from public.user_profiles where user_id=auth.uid() and role='customer' and status='active' for update;
 if not found then raise exception 'Use an active dedicated delivery applicant account'; end if;
 if exists(select 1 from public.physio_bookings where customer_id=auth.uid())
 or exists(select 1 from public.lab_bookings where customer_id=auth.uid())
 or exists(select 1 from public.pharmacy_registration_requests where (applicant_user_id=auth.uid() or lower(email)=e) and status in ('pending','invited','approved'))
 or exists(select 1 from public.centre_registration_requests where (applicant_user_id=auth.uid() or lower(email)=e) and status in ('pending','invited','approved')) then
 raise exception 'Use a dedicated delivery email without patient bookings or other partner requests'; end if;
 select id into rid from public.delivery_registration_requests where applicant_user_id=auth.uid() and status='pending';
 if found then return rid; end if;
 insert into public.delivery_registration_requests(applicant_user_id,email,full_name,phone,area)
 values(auth.uid(),e,trim(p_name),trim(p_phone),trim(p_area)) returning id into rid;
 return rid;
end; $$;

create or replace function public.dormeds_review_delivery_request(p_request uuid,p_approve boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare r public.delivery_registration_requests%rowtype; uid uuid;
begin
 if auth.uid() is null or not public.dormeds_is_owner() then raise exception 'Super Admin permission required'; end if;
 if p_approve is null then raise exception 'Decision required'; end if;
 select * into r from public.delivery_registration_requests where id=p_request for update;
 if not found or r.status<>'pending' then raise exception 'Pending delivery request required'; end if;
 if p_approve then
  if not exists(select 1 from auth.users where id=r.applicant_user_id and lower(email)=r.email and email_confirmed_at is not null) then raise exception 'Applicant must verify matching email'; end if;
  if exists(select 1 from public.pharmacy_registration_requests where (applicant_user_id=r.applicant_user_id or lower(email)=r.email) and status in ('pending','invited','approved')) then raise exception 'Applicant has a pharmacy request'; end if;
  uid:=public.dormeds_approve_email_staff(r.email,'delivery',null);
  if uid is distinct from r.applicant_user_id then raise exception 'Applicant account changed'; end if;
 end if;
 update public.delivery_registration_requests set status=case when p_approve then 'approved' else 'rejected' end,reviewed_at=now(),reviewed_by=auth.uid() where id=r.id;
 return r.id;
end; $$;

-- One atomic owner-only action: hide listings, revoke associated staff access,
-- preserve all historical booking/report/order records.
create or replace function public.dormeds_remove_partner(p_kind text,p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid;
begin
 if auth.uid() is null or not public.dormeds_is_owner() then raise exception 'Super Admin permission required'; end if;
 if p_kind='pharmacy' then
  select owner_user_id into uid from public.partner_pharmacies where id=p_id for update;
  if not found then raise exception 'Pharmacy not found'; end if;
  update public.partner_pharmacies set active=false,is_open=false,open_until=null,removed_at=coalesce(removed_at,now()) where id=p_id;
  update public.user_profiles set status='disabled',partner_removed_at=coalesce(partner_removed_at,now()),updated_at=now()
    where user_id=uid and role='pharmacy';
 elsif p_kind in ('physio','lab') then
  select auth_user_id into uid from public.service_centres where id=p_id and category=p_kind for update;
  if not found then raise exception 'Centre not found in this category'; end if;
  update public.service_centres set subscription_status='suspended',auth_user_id=null,removed_at=coalesce(removed_at,now()) where id=p_id;
  -- Shared customer email remains able to access its own patient records.
  update public.user_profiles set role='customer',centre_id=null,admin_role=null,updated_at=now()
    where user_id=uid and role='service_centre' and centre_id=p_id;
  update public.centre_registration_requests set status='rejected',reviewed_at=now()
    where centre_id=p_id and status in ('pending','invited');
 elsif p_kind='delivery' then
  select user_id into uid from public.user_profiles where user_id=p_id and role='delivery' for update;
  if not found then raise exception 'Delivery partner not found'; end if;
  update public.user_profiles set status='disabled',partner_removed_at=coalesce(partner_removed_at,now()),updated_at=now() where user_id=uid;
  update public.delivery_registration_requests set status='removed',reviewed_at=now(),reviewed_by=auth.uid()
   where applicant_user_id=uid and status in ('pending','approved');
 else raise exception 'Invalid partner category'; end if;
 return true;
end; $$;
revoke all on function public.dormeds_delivery_apply(text,text,text),public.dormeds_review_delivery_request(uuid,boolean),public.dormeds_remove_partner(text,uuid) from public,anon;
grant execute on function public.dormeds_delivery_apply(text,text,text),public.dormeds_review_delivery_request(uuid,boolean),public.dormeds_remove_partner(text,uuid) to authenticated;
commit;
