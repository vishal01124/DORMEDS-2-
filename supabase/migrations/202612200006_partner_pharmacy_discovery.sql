-- Review and apply manually after migrations 001–005. No demo pharmacy records.
begin;
create table if not exists public.partner_pharmacies (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null unique references public.user_profiles(user_id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 160),
  address text not null check (length(trim(address)) between 1 and 500),
  phone text not null check (phone ~ '^[+]?[0-9]{10,15}$'),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  active boolean not null default false,
  is_open boolean not null default false,
  open_until timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.partner_pharmacy_stock (
  pharmacy_id uuid not null references public.partner_pharmacies(id) on delete cascade,
  medicine_name text not null check (length(trim(medicine_name)) between 1 and 200),
  medicine_key text generated always as (lower(trim(medicine_name))) stored,
  quantity integer not null check (quantity >= 0),
  updated_at timestamptz not null default now(),
  primary key (pharmacy_id, medicine_key)
);
alter table public.partner_pharmacies enable row level security;
alter table public.partner_pharmacy_stock enable row level security;
revoke all on public.partner_pharmacies, public.partner_pharmacy_stock from anon, authenticated;
grant select,insert,update on public.partner_pharmacies to authenticated;
grant select on public.partner_pharmacy_stock to authenticated;
create policy "Owner manages partner directory" on public.partner_pharmacies for all to authenticated
using (public.dormeds_is_owner()) with check (public.dormeds_is_owner());
create policy "Pharmacy reads own directory entry" on public.partner_pharmacies for select to authenticated
using (owner_user_id=auth.uid() and public.dormeds_profile_role()='pharmacy');
create policy "Owner or assigned pharmacy reads stock" on public.partner_pharmacy_stock for select to authenticated
using (public.dormeds_is_owner() or (public.dormeds_profile_role()='pharmacy' and exists
(select 1 from public.partner_pharmacies p where p.id=pharmacy_id and p.owner_user_id=auth.uid())));

create or replace function public.dormeds_partner_set_open(p_open boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  if public.dormeds_profile_role() is distinct from 'pharmacy' or p_open is null then raise exception 'Active pharmacy account required'; end if;
  update public.partner_pharmacies set is_open=p_open,
    open_until=case when p_open then now()+interval '12 hours' else null end
  where owner_user_id=auth.uid() and active;
  if not found then raise exception 'No active assigned pharmacy'; end if;
end; $$;
create or replace function public.dormeds_partner_set_stock(p_name text,p_quantity integer)
returns void language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
  if public.dormeds_profile_role() is distinct from 'pharmacy' then raise exception 'Active pharmacy account required'; end if;
  select id into v_id from public.partner_pharmacies where owner_user_id=auth.uid() and active for update;
  if v_id is null then raise exception 'No active assigned pharmacy'; end if;
  if p_name is null or length(trim(p_name)) not between 1 and 200 or p_quantity is null or p_quantity < 0 then raise exception 'Invalid stock details'; end if;
  insert into public.partner_pharmacy_stock(pharmacy_id,medicine_name,quantity) values(v_id,trim(p_name),p_quantity)
  on conflict(pharmacy_id,medicine_key) do update set medicine_name=excluded.medicine_name,quantity=excluded.quantity,updated_at=now();
end; $$;

-- Distances are geodesic estimates, not driving distances. Patient coordinates are not stored.
-- Default radius 4 km; only expand when no open pharmacy (with exact, fresh stock for a drug query).
create or replace function public.dormeds_find_partner_pharmacies(p_lat double precision,p_lon double precision,p_medicine text default null)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_key text:=nullif(lower(trim(p_medicine)),''); result jsonb;
begin
  if public.dormeds_profile_role() is distinct from 'customer' then raise exception 'Active customer account required'; end if;
  if p_lat is null or p_lon is null or not (p_lat between -90 and 90 and p_lon between -180 and 180) then raise exception 'Invalid location'; end if;
  if length(v_key)>200 then raise exception 'Medicine name too long'; end if;
  with located as (
    select p.id,p.name,p.address,p.phone,
      12742*asin(sqrt(greatest(0,least(1,power(sin(radians(p.latitude-p_lat)/2),2)+cos(radians(p_lat))*cos(radians(p.latitude))*power(sin(radians(p.longitude-p_lon)/2),2))))) as distance_km,
      (p.is_open and coalesce(p.open_until>now(),false)) as open_now,
      case when v_key is null then null else coalesce(s.quantity>0 and s.updated_at>now()-interval '24 hours',false) end as stock_reported
    from public.partner_pharmacies p
    join public.user_profiles u on u.user_id=p.owner_user_id and u.role='pharmacy' and u.status='active'
    left join public.partner_pharmacy_stock s on s.pharmacy_id=p.id and s.medicine_key=v_key
    where p.active
  ), relevant as (
    select * from located where distance_km<=20
  ), chosen as (
    select coalesce(min(r) filter(where exists(select 1 from relevant x where x.distance_km<=r and x.open_now and (v_key is null or x.stock_reported))),20) radius
    from unnest(array[4,8,12,20]) as t(r)
  )
  select jsonb_build_object('radius_km',c.radius,'reason',case when c.radius=4 then 'nearby' when v_key is null then 'no_open_nearby' else 'no_stock_nearby' end,
    'pharmacies',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'address',x.address,'phone',x.phone,'distance_km',round(x.distance_km::numeric,2),'open_now',x.open_now,'stock_reported',x.stock_reported) order by x.distance_km,x.id)
      from relevant x where x.distance_km<=c.radius and (x.distance_km<=4 or (x.open_now and (v_key is null or x.stock_reported)))), '[]'::jsonb))
  into result from chosen c;
  return result;
end; $$;
revoke all on function public.dormeds_partner_set_open(boolean), public.dormeds_partner_set_stock(text,integer), public.dormeds_find_partner_pharmacies(double precision,double precision,text) from public,anon;
grant execute on function public.dormeds_partner_set_open(boolean), public.dormeds_partner_set_stock(text,integer), public.dormeds_find_partner_pharmacies(double precision,double precision,text) to authenticated;
commit;
