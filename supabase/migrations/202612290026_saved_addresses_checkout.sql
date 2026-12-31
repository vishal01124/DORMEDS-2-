-- Apply after migration 021 and business hours migration 023. No online payment or paid status.
begin;
create table public.customer_addresses (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 label text not null check(length(trim(label)) between 1 and 40),
 recipient_name text not null check(length(trim(recipient_name)) between 1 and 120),
 phone text not null check(phone ~ '^[6-9][0-9]{9}$'),
 address text not null check(length(trim(address)) between 5 and 500),
 created_at timestamptz not null default now(),
 unique(user_id,recipient_name,phone,address)
);
alter table public.customer_addresses enable row level security;
revoke all on public.customer_addresses from public,anon,authenticated;
grant select,insert,delete on public.customer_addresses to authenticated;
create policy address_read on public.customer_addresses for select to authenticated
 using (user_id=(select auth.uid()) and (select public.dormeds_profile_role()) in ('customer','service_centre'));
create policy address_insert on public.customer_addresses for insert to authenticated
 with check (user_id=(select auth.uid()) and (select public.dormeds_profile_role()) in ('customer','service_centre'));
create policy address_delete on public.customer_addresses for delete to authenticated
 using (user_id=(select auth.uid()) and (select public.dormeds_profile_role()) in ('customer','service_centre'));
alter table public.medicine_order_requests add column payment_method text not null default 'cash_on_delivery'
 check(payment_method='cash_on_delivery');

-- Reuse the existing validated, private and transactional order submission.
-- Confirm the initial quote only when every displayed pack, quantity and price still matches.
create function public.dormeds_submit_checkout(p_id uuid,p_pharmacy uuid,p_name text,p_phone text,p_address text,p_items jsonb,p_rx text,p_note text,p_payment text,p_expected jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare r public.medicine_order_requests%rowtype; result uuid;
begin
 if auth.uid() is null or coalesce(public.dormeds_profile_role(),'') not in ('customer','service_centre') then raise exception 'Active customer account required'; end if;
 if p_payment is distinct from 'cash_on_delivery' then raise exception 'Only cash on delivery is available'; end if;
 if p_id is null then raise exception 'Request ID required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 select * into r from public.medicine_order_requests where id=p_id;
 if found then
  if r.customer_id=auth.uid() then return r.id; else raise exception 'Invalid request'; end if;
 end if;
 perform 1 from public.partner_pharmacies p where p.id=p_pharmacy and p.active and p.removed_at is null
 and coalesce(public.dormeds_hours_open_at(p.business_hours,now()),p.is_open and coalesce(p.open_until>now(),false),false) for update;
 if not found then raise exception 'Pharmacy is closed or unavailable. Please choose an open pharmacy.'; end if;
 result:=public.dormeds_submit_medicine_request(p_id,p_pharmacy,p_name,p_phone,p_address,p_items,p_rx,p_note);
 select * into r from public.medicine_order_requests where id=result;
 if r.status='quoted' and jsonb_typeof(p_expected)='array' and jsonb_array_length(p_expected)=jsonb_array_length(r.items)
 and (select jsonb_agg(x order by lower(x->>'name')) from jsonb_array_elements(p_expected) x)
     = (select jsonb_agg(x order by lower(x->>'name')) from jsonb_array_elements(r.items) x)
 then perform public.dormeds_customer_medicine_decision(result,'confirm',r.items); end if;
 return result;
end $$;
revoke all on function public.dormeds_submit_checkout(uuid,uuid,text,text,text,jsonb,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.dormeds_submit_checkout(uuid,uuid,text,text,text,jsonb,text,text,text,jsonb) to authenticated;
-- The old direct checkout endpoint is superseded; internal calls still run as the function owner.
revoke execute on function public.dormeds_submit_medicine_request(uuid,uuid,text,text,text,jsonb,text,text) from authenticated;
commit;
