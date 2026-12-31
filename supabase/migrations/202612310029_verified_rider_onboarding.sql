-- Rider onboarding: private licence storage, manual Super Admin identity verification.
-- No Aadhaar number, biometric data or Aadhaar upload is collected. Aadhaar option remains disabled pending UIDAI compliance.
begin;
alter table public.delivery_registration_requests
 add column licence_path text,
 add column licence_verified_at timestamptz,
 add column identity_verified_at timestamptz,
 add column identity_method text check(identity_method is null or identity_method='in_person_alternate_id');
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('delivery-licences','delivery-licences',false,5242880,array['application/pdf','image/jpeg','image/png'])
 on conflict(id) do nothing;
-- Fail rather than silently use a pre-existing public or misconfigured bucket.
do $$ begin
 if not exists(select 1 from storage.buckets where id='delivery-licences' and public=false and file_size_limit=5242880 and allowed_mime_types @> array['application/pdf','image/jpeg','image/png']) then raise exception 'Private licence bucket configuration conflict'; end if;
end $$;
create policy "Delivery licence applicant insert" on storage.objects for insert to authenticated with check(
 bucket_id='delivery-licences' and name ~ ('^'||(select auth.uid())::text||'/licence_[a-f0-9-]{36}\.(pdf|jpg|jpeg|png)$')
 and exists(select 1 from public.user_profiles p where p.user_id=(select auth.uid()) and p.role='customer' and p.status='active')
);
create policy "Delivery licence applicant or owner read" on storage.objects for select to authenticated using(
 bucket_id='delivery-licences' and ((storage.foldername(name))[1]=(select auth.uid())::text or
 ((select public.dormeds_is_owner()) and exists(select 1 from public.delivery_registration_requests r where r.licence_path=storage.objects.name)))
);
create policy "Delete unsubmitted or reviewed delivery licence" on storage.objects for delete to authenticated using(
 bucket_id='delivery-licences' and (((storage.foldername(name))[1]=(select auth.uid())::text and not exists(select 1 from public.delivery_registration_requests r where r.licence_path=storage.objects.name)) or
 ((select public.dormeds_is_owner()) and exists(select 1 from public.delivery_registration_requests r where r.licence_path=storage.objects.name and r.status in ('approved','rejected','removed'))))
);
-- Restrictive guards also protect this bucket if another permissive storage policy is added.
create policy "Delivery licence no anonymous access" on storage.objects as restrictive for all to anon using(bucket_id<>'delivery-licences') with check(bucket_id<>'delivery-licences');
create policy "Delivery licence read guard" on storage.objects as restrictive for select to authenticated using(bucket_id<>'delivery-licences' or ((storage.foldername(name))[1]=(select auth.uid())::text or ((select public.dormeds_is_owner()) and exists(select 1 from public.delivery_registration_requests r where r.licence_path=storage.objects.name))));
create policy "Delivery licence write guard" on storage.objects as restrictive for insert to authenticated with check(bucket_id<>'delivery-licences' or (name ~ ('^'||(select auth.uid())::text||'/licence_[a-f0-9-]{36}\.(pdf|jpg|jpeg|png)$') and exists(select 1 from public.user_profiles p where p.user_id=(select auth.uid()) and p.role='customer' and p.status='active')));
create policy "Delivery licence no overwrite" on storage.objects as restrictive for update to authenticated using(bucket_id<>'delivery-licences') with check(bucket_id<>'delivery-licences');
create policy "Delivery licence delete guard" on storage.objects as restrictive for delete to authenticated using(bucket_id<>'delivery-licences' or (((storage.foldername(name))[1]=(select auth.uid())::text and not exists(select 1 from public.delivery_registration_requests r where r.licence_path=storage.objects.name)) or ((select public.dormeds_is_owner()) and exists(select 1 from public.delivery_registration_requests r where r.licence_path=storage.objects.name and r.status in ('approved','rejected','removed')))));
-- Disable old document-free submission/review overloads.
revoke all on function public.dormeds_delivery_apply(text,text,text),public.dormeds_review_delivery_request(uuid,boolean) from public,anon,authenticated,service_role;
CREATE FUNCTION public.dormeds_delivery_apply(p_name text, p_phone text, p_area text, p_licence_path text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 if p_licence_path is null or p_licence_path !~ ('^'||auth.uid()::text||'/licence_[a-f0-9-]{36}\.(pdf|jpg|jpeg|png)$') or not exists(select 1 from storage.objects where bucket_id='delivery-licences' and name=p_licence_path) then raise exception 'Upload a valid driving licence before submitting'; end if;
 select id into rid from public.delivery_registration_requests where applicant_user_id=auth.uid() and status='pending';
 if found then return rid; end if;
 insert into public.delivery_registration_requests(applicant_user_id,email,full_name,phone,area,licence_path)
 values(auth.uid(),e,trim(p_name),trim(p_phone),trim(p_area),p_licence_path) returning id into rid;
 return rid;
end; $function$;
CREATE FUNCTION public.dormeds_review_delivery_request(p_request uuid, p_approve boolean, p_licence_verified boolean, p_identity_verified boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.delivery_registration_requests%rowtype; uid uuid;
begin
 if auth.uid() is null or not public.dormeds_is_owner() then raise exception 'Super Admin permission required'; end if;
 if p_approve is null then raise exception 'Decision required'; end if;
 select * into r from public.delivery_registration_requests where id=p_request for update;
 if not found or r.status<>'pending' then raise exception 'Pending delivery request required'; end if;
 if p_approve then
  if p_licence_verified is distinct from true or p_identity_verified is distinct from true then raise exception 'Verify the original driving licence and alternate identity in person first'; end if;
  if r.licence_path is null or not exists(select 1 from storage.objects where bucket_id='delivery-licences' and name=r.licence_path) then raise exception 'Licence document unavailable'; end if;
  if not exists(select 1 from auth.users where id=r.applicant_user_id and lower(email)=r.email and email_confirmed_at is not null) then raise exception 'Applicant must verify matching email'; end if;
  if exists(select 1 from public.pharmacy_registration_requests where (applicant_user_id=r.applicant_user_id or lower(email)=r.email) and status in ('pending','invited','approved')) then raise exception 'Applicant has a pharmacy request'; end if;
  -- Mark verified and approved in the same transaction as staff activation; any error rolls back.
  update public.delivery_registration_requests set status='approved',licence_verified_at=now(),identity_verified_at=now(),identity_method='in_person_alternate_id',reviewed_at=now(),reviewed_by=auth.uid() where id=r.id;
  uid:=public.dormeds_approve_email_staff(r.email,'delivery',null);
  if uid is distinct from r.applicant_user_id then raise exception 'Applicant account changed'; end if;
 end if;
 update public.delivery_registration_requests set status=case when p_approve then 'approved' else 'rejected' end,reviewed_at=now(),reviewed_by=auth.uid() where id=r.id;
 return r.id;
end; $function$;
revoke all on function public.dormeds_delivery_apply(text,text,text,text), public.dormeds_review_delivery_request(uuid,boolean,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.dormeds_delivery_apply(text,text,text,text),public.dormeds_review_delivery_request(uuid,boolean,boolean,boolean) to authenticated;
-- Prevent any generic provisioning or manual reactivation route from bypassing verified evidence.
create function dormeds_dispatch.delivery_activation_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.role='delivery' and new.status='active' and not exists(
  select 1 from public.delivery_registration_requests r where r.applicant_user_id=new.user_id and r.status='approved' and r.licence_verified_at is not null and r.identity_verified_at is not null and r.reviewed_by is not null
 ) then raise exception 'Delivery account requires verified licence and identity application'; end if;
 return new;
end $$;
revoke all on function dormeds_dispatch.delivery_activation_guard() from public,anon,authenticated,service_role;
create trigger dormeds_verified_delivery_activation before insert or update of role,status on public.user_profiles for each row execute function dormeds_dispatch.delivery_activation_guard();
-- This additionally gates duty, GPS, offers and delivery commands even for older staff rows.
create or replace function dormeds_dispatch.active_rider(u uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.user_profiles p join public.delivery_registration_requests r on r.applicant_user_id=p.user_id where p.user_id=u and p.role='delivery' and p.status='active' and p.partner_removed_at is null and r.status='approved' and r.licence_verified_at is not null and r.identity_verified_at is not null and r.reviewed_by is not null)
$$;
revoke all on function dormeds_dispatch.active_rider(uuid) from public,anon,authenticated,service_role;
commit;
