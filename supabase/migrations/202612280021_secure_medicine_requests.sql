-- Additive: real pharmacy order requests. No demo rows, payment or delivery transitions.
-- Review and test on an isolated database before applying to production.
begin;
create table public.medicine_order_requests (
 id uuid primary key,
 customer_id uuid not null references auth.users(id) on delete restrict,
 pharmacy_id uuid not null references public.partner_pharmacies(id) on delete restrict,
 pharmacy_name text not null,
 customer_name text not null check(length(trim(customer_name)) between 1 and 120),
 phone text not null check(phone ~ '^[6-9][0-9]{9}$'),
 address text not null check(length(trim(address)) between 5 and 500),
 prescription_path text unique,
 patient_note text not null default '' check(length(patient_note)<=1000),
 items jsonb not null check(jsonb_typeof(items)='array' and jsonb_array_length(items)<=20),
 subtotal numeric(14,2) not null check(subtotal>=0),
 status text not null default 'pending' check(status in ('pending','quoted','accepted','rejected','cancelled')),
 payment_status text not null default 'pending' check(payment_status='pending'),
 pharmacist_id uuid references auth.users(id) on delete restrict,
 pharmacist_verified_at timestamptz,
 prescription_verified boolean,
 response_note text check(length(response_note)<=500),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(prescription_path is not null or jsonb_array_length(items)>0),
 check(status<>'accepted' or (pharmacist_id is not null and pharmacist_verified_at is not null and prescription_verified is not null and jsonb_array_length(items)>0))
);
create index medicine_request_customer_idx on public.medicine_order_requests(customer_id, created_at desc);
create index medicine_request_pharmacy_idx on public.medicine_order_requests(pharmacy_id, created_at desc);
alter table public.medicine_order_requests enable row level security;
revoke all on public.medicine_order_requests from public,anon,authenticated;
grant select on public.medicine_order_requests to authenticated;
create policy medicine_request_read on public.medicine_order_requests for select to authenticated using (
 (customer_id=(select auth.uid()) and (select public.dormeds_profile_role()) in ('customer','service_centre'))
 or (select public.dormeds_is_owner())
 or ((select public.dormeds_profile_role())='pharmacy' and exists(
 select 1 from public.partner_pharmacies p where p.id=pharmacy_id and p.owner_user_id=(select auth.uid()) and p.active and p.removed_at is null))
);
-- Private bucket: no public URLs or overwrites. All paths are user UUID / order UUID.ext.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('dormeds-medicine-prescriptions','dormeds-medicine-prescriptions',false,10485760,array['application/pdf','image/jpeg','image/png'])
on conflict(id) do nothing;
create policy medicine_rx_insert on storage.objects for insert to authenticated with check(
 bucket_id='dormeds-medicine-prescriptions' and (select public.dormeds_profile_role()) in ('customer','service_centre')
 and (storage.foldername(name))[1]=(select auth.uid())::text
 and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png)$');
create policy medicine_rx_insert_guard on storage.objects as restrictive for insert to authenticated with check(
 bucket_id<>'dormeds-medicine-prescriptions' or ((select public.dormeds_profile_role()) in ('customer','service_centre')
 and (storage.foldername(name))[1]=(select auth.uid())::text and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png)$'));
create policy medicine_rx_read on storage.objects for select to authenticated using(
 bucket_id='dormeds-medicine-prescriptions' and exists(select 1 from public.medicine_order_requests r where r.prescription_path=name));
create policy medicine_rx_read_guard on storage.objects as restrictive for select to authenticated using(
 bucket_id<>'dormeds-medicine-prescriptions' or exists(select 1 from public.medicine_order_requests r where r.prescription_path=name));
-- Only backend retention/cleanup may remove uploads; no customer or pharmacy deletion.
create policy medicine_rx_no_delete on storage.objects as restrictive for delete to authenticated using(bucket_id<>'dormeds-medicine-prescriptions');
create policy medicine_rx_no_update on storage.objects as restrictive for update to authenticated using(bucket_id<>'dormeds-medicine-prescriptions') with check(bucket_id<>'dormeds-medicine-prescriptions');
create policy medicine_rx_no_anon on storage.objects as restrictive for all to anon using(bucket_id<>'dormeds-medicine-prescriptions') with check(bucket_id<>'dormeds-medicine-prescriptions');

-- Internal snapshot helper: never exposed to client roles. Locks stock in deterministic order.
create function public.dormeds_medicine_snapshot(p_pharmacy uuid,p_items jsonb,p_reserve boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare entry record; stock public.partner_pharmacy_stock%rowtype; result jsonb:='[]'; qty integer; k text;
begin
 if p_items is null or jsonb_typeof(p_items)<>'array' then raise exception 'Invalid medicine list'; end if;
 if jsonb_array_length(p_items)>20 then raise exception 'Maximum 20 medicines per order'; end if;
 if exists(select 1 from jsonb_array_elements(p_items) i where jsonb_typeof(i)<>'object'
 or nullif(trim(i->>'name'),'') is null or length(i->>'name')>200 or coalesce(i->>'qty','') !~ '^([1-9]|[1-9][0-9])$') then raise exception 'Invalid medicine or pack quantity'; end if;
 if (select count(*) from jsonb_array_elements(p_items))<>(select count(distinct lower(trim(i->>'name'))) from jsonb_array_elements(p_items) i) then raise exception 'Duplicate medicine; combine quantities'; end if;
 for entry in select i from jsonb_array_elements(p_items) i order by lower(trim(i->>'name')) loop
  k:=lower(trim(entry.i->>'name')); qty:=(entry.i->>'qty')::int;
  select * into stock from public.partner_pharmacy_stock where pharmacy_id=p_pharmacy and medicine_key=k for update;
  if not found or stock.quantity<qty or stock.updated_at<=now()-interval '24 hours'
    or stock.selling_price is null or stock.pack_label is null or stock.price_updated_at is null or stock.price_updated_at<=now()-interval '24 hours'
  then raise exception 'Medicine stock or current pack price unavailable; refresh inventory'; end if;
  if p_reserve and (entry.i->>'price' is distinct from stock.selling_price::text or entry.i->>'pack' is distinct from stock.pack_label) then
   -- Compare price numerically to permit JSON decimal normalization.
   if (entry.i->>'price')::numeric is distinct from stock.selling_price or entry.i->>'pack' is distinct from stock.pack_label then raise exception 'Pack price changed; send a new quote'; end if;
  end if;
  result:=result||jsonb_build_array(jsonb_build_object('name',stock.medicine_name,'qty',qty,'price',stock.selling_price,'pack',stock.pack_label));
  if p_reserve then update public.partner_pharmacy_stock set quantity=quantity-qty where pharmacy_id=p_pharmacy and medicine_key=k; end if;
 end loop;
 return result;
end $$;
revoke all on function public.dormeds_medicine_snapshot(uuid,jsonb,boolean) from public,anon,authenticated;

create function public.dormeds_submit_medicine_request(p_id uuid,p_pharmacy uuid,p_name text,p_phone text,p_address text,p_items jsonb,p_rx text,p_note text)
returns uuid language plpgsql security definer set search_path='' as $$
declare old public.medicine_order_requests%rowtype; ph public.partner_pharmacies%rowtype; snapshot jsonb; total numeric;
begin
 if auth.uid() is null or public.dormeds_profile_role() not in ('customer','service_centre') or public.dormeds_profile_role() is null then raise exception 'Active customer account required'; end if;
 if p_id is null then raise exception 'Request ID required'; end if;
 -- Serialise retries for this specific request without modifying other users.
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 select * into old from public.medicine_order_requests where id=p_id;
 if found then if old.customer_id=auth.uid() then return old.id; else raise exception 'Invalid request'; end if; end if;
 select * into ph from public.partner_pharmacies p where p.id=p_pharmacy and p.active and p.removed_at is null and exists(select 1 from public.user_profiles u where u.user_id=p.owner_user_id and u.status='active' and u.role='pharmacy') for update;
 if not found then raise exception 'Select an active approved pharmacy'; end if;
 if p_rx is not null then
  if p_rx not in (auth.uid()::text||'/'||p_id::text||'.pdf',auth.uid()::text||'/'||p_id::text||'.jpg',auth.uid()::text||'/'||p_id::text||'.png')
   or not exists(select 1 from storage.objects o where o.bucket_id='dormeds-medicine-prescriptions' and o.name=p_rx)
  then raise exception 'Private prescription upload not found'; end if;
 end if;
 snapshot:=public.dormeds_medicine_snapshot(p_pharmacy,p_items,false);
 select coalesce(sum((i->>'price')::numeric*(i->>'qty')::int),0) into total from jsonb_array_elements(snapshot) i;
 insert into public.medicine_order_requests(id,customer_id,pharmacy_id,pharmacy_name,customer_name,phone,address,prescription_path,patient_note,items,subtotal,status)
 values(p_id,auth.uid(),p_pharmacy,ph.name,trim(p_name),trim(p_phone),trim(p_address),p_rx,coalesce(trim(p_note),''),snapshot,total,case when jsonb_array_length(snapshot)>0 then 'quoted' else 'pending' end);
 insert into public.user_notifications(user_id,title,body) values(ph.owner_user_id,'New medicine request','A customer submitted a medicine request. Open Pharmacy Orders.');
 return p_id;
end $$;

-- A pharmacy can quote exact stocked products, reject, or accept after customer quote confirmation
-- and explicit pharmacist screening. A direct stock request is not a prescription authorization.
create function public.dormeds_review_medicine_request(p_id uuid,p_action text,p_items jsonb,p_verified boolean,p_rx_required boolean,p_rx_verified boolean,p_note text)
returns void language plpgsql security definer set search_path='' as $$
declare r public.medicine_order_requests%rowtype; snapshot jsonb; total numeric;
begin
 if auth.uid() is null or public.dormeds_profile_role() is distinct from 'pharmacy' then raise exception 'Active pharmacy required'; end if;
 select * into r from public.medicine_order_requests where id=p_id for update;
 if not found then raise exception 'Request not available'; end if;
 perform 1 from public.partner_pharmacies p where p.id=r.pharmacy_id and p.owner_user_id=auth.uid() and p.active and p.removed_at is null for update;
 if not found then raise exception 'Request not available'; end if;
 if r.status not in ('pending','quoted') then raise exception 'Request has already been decided'; end if;
 if p_action='reject' then
  update public.medicine_order_requests set status='rejected',response_note=left(trim(p_note),500),updated_at=now() where id=r.id;
 elsif p_action='quote' then
  snapshot:=public.dormeds_medicine_snapshot(r.pharmacy_id,p_items,false);
  if jsonb_array_length(snapshot)=0 then raise exception 'Select at least one exact stocked medicine'; end if;
  select sum((i->>'price')::numeric*(i->>'qty')::int) into total from jsonb_array_elements(snapshot) i;
  update public.medicine_order_requests set status='quoted',items=snapshot,subtotal=total,response_note=left(trim(p_note),500),updated_at=now() where id=r.id;
 elsif p_action='accept' then
  if r.status<>'pending' or jsonb_array_length(r.items)=0 or p_verified is distinct from true or p_rx_required is null or p_rx_verified is null then raise exception 'Confirm medicine list and pharmacist review first'; end if;
  if (p_rx_required or r.prescription_path is not null) and (r.prescription_path is null or p_rx_verified is distinct from true) then raise exception 'A valid prescription must be uploaded and verified'; end if;
  snapshot:=public.dormeds_medicine_snapshot(r.pharmacy_id,r.items,true);
  update public.medicine_order_requests set status='accepted',items=snapshot,pharmacist_id=auth.uid(),pharmacist_verified_at=now(),prescription_verified=p_rx_verified,response_note=left(trim(p_note),500),updated_at=now() where id=r.id;
 else raise exception 'Unknown decision'; end if;
 insert into public.user_notifications(user_id,title,body) values(r.customer_id,'Medicine request updated','Check My Medicine Orders for the latest pharmacy response.');
end $$;
create function public.dormeds_customer_medicine_decision(p_id uuid,p_action text,p_expected_items jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare r public.medicine_order_requests%rowtype;
begin
 if auth.uid() is null or coalesce(public.dormeds_profile_role(),'') not in ('customer','service_centre') then raise exception 'Customer required'; end if;
 select * into r from public.medicine_order_requests where id=p_id and customer_id=auth.uid() for update;
 if not found then raise exception 'Request not available'; end if;
 if p_action='confirm' and r.status='quoted' and r.items=p_expected_items then
  update public.medicine_order_requests set status='pending',updated_at=now() where id=r.id;
 elsif p_action='cancel' and r.status in ('pending','quoted') then
  update public.medicine_order_requests set status='cancelled',updated_at=now() where id=r.id;
 else raise exception 'Request status or quote changed; refresh'; end if;
end $$;
revoke all on function public.dormeds_submit_medicine_request(uuid,uuid,text,text,text,jsonb,text,text),public.dormeds_review_medicine_request(uuid,text,jsonb,boolean,boolean,boolean,text),public.dormeds_customer_medicine_decision(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.dormeds_submit_medicine_request(uuid,uuid,text,text,text,jsonb,text,text),public.dormeds_review_medicine_request(uuid,text,jsonb,boolean,boolean,boolean,text),public.dormeds_customer_medicine_decision(uuid,text,jsonb) to authenticated;
commit;
