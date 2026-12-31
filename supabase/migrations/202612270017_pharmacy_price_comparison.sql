-- 017: real partner stock comparison, selling price and pack size. No test data.
begin;
alter table public.partner_pharmacy_stock
  add column if not exists selling_price numeric(12,2) check (selling_price between 0.01 and 1000000),
  add column if not exists pack_label text check (length(trim(pack_label)) between 1 and 80),
  add column if not exists price_updated_at timestamptz;

create or replace function public.dormeds_partner_set_priced_stock(
  p_name text, p_quantity integer, p_price numeric, p_pack text
) returns void language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
  if auth.uid() is null or public.dormeds_profile_role() is distinct from 'pharmacy' then
    raise exception 'Active pharmacy account required';
  end if;
  if p_name is null or length(trim(p_name)) not between 1 and 200
    or p_quantity is null or p_quantity < 0
    or p_price is null or not (p_price between 0.01 and 1000000) or p_price <> round(p_price,2)
    or p_pack is null or length(trim(p_pack)) not between 1 and 80 then
    raise exception 'Invalid stock, price or pack details';
  end if;
  select p.id into v_id from public.partner_pharmacies p
    where p.owner_user_id=auth.uid() and p.active for update;
  if v_id is null then raise exception 'No active assigned pharmacy'; end if;
  insert into public.partner_pharmacy_stock
    (pharmacy_id,medicine_name,quantity,selling_price,pack_label,price_updated_at)
    values(v_id,trim(p_name),p_quantity,p_price,trim(p_pack),now())
  on conflict(pharmacy_id,medicine_key) do update set
    medicine_name=excluded.medicine_name,quantity=excluded.quantity,
    selling_price=excluded.selling_price,pack_label=excluded.pack_label,
    updated_at=now(),price_updated_at=now();
end; $$;
revoke all on function public.dormeds_partner_set_priced_stock(text,integer,numeric,text) from public,anon;
grant execute on function public.dormeds_partner_set_priced_stock(text,integer,numeric,text) to authenticated;

-- Only public pharmacy contact data and fresh available medicine offers are returned.
-- No owner IDs, inventory quantities or customer coordinates are exposed or stored.
create or replace function public.dormeds_compare_medicine_pharmacies(
  p_lat double precision, p_lon double precision, p_medicine text
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_query text:=lower(trim(p_medicine)); result jsonb;
begin
  if auth.uid() is not null and coalesce(public.dormeds_profile_role(),'') not in ('customer','service_centre') then
    raise exception 'Active customer account required';
  end if;
  if p_lat is null or p_lon is null or not (p_lat between -90 and 90 and p_lon between -180 and 180) then
    raise exception 'Invalid location';
  end if;
  if v_query is null or length(v_query) not between 2 and 200 then raise exception 'Enter a medicine name (2–200 characters)'; end if;
  with located as (
    select p.id,p.name,p.address,p.phone,
      12742*asin(sqrt(greatest(0,least(1,power(sin(radians(p.latitude-p_lat)/2),2)+cos(radians(p_lat))*cos(radians(p.latitude))*power(sin(radians(p.longitude-p_lon)/2),2))))) distance_km,
      (p.is_open and coalesce(p.open_until>now(),false)) open_now
    from public.partner_pharmacies p
    join public.user_profiles u on u.user_id=p.owner_user_id and u.role='pharmacy' and u.status='active'
    where p.active
  ), offers as (
    select p.*,m.items
    from located p
    cross join lateral (
      select jsonb_agg(jsonb_build_object(
        'medicine_name',s.medicine_name,
        'price',case when s.price_updated_at>now()-interval '24 hours' then s.selling_price end,
        'pack_label',case when s.price_updated_at>now()-interval '24 hours' then s.pack_label end,
        'updated_at',s.updated_at
      ) order by (s.medicine_key=v_query) desc,s.medicine_name) items
      from public.partner_pharmacy_stock s
      where s.pharmacy_id=p.id and s.quantity>0 and s.updated_at>now()-interval '24 hours'
        and strpos(s.medicine_key,v_query)>0
    ) m
    where p.distance_km<=20 and m.items is not null
  ), chosen as (
    select coalesce(min(r) filter(where exists(select 1 from offers x where x.distance_km<=r and x.open_now)),20) radius
    from unnest(array[4,8,12,20]) t(r)
  )
  select jsonb_build_object('radius_km',c.radius,'pharmacies',
    coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'address',x.address,'phone',x.phone,
      'distance_km',round(x.distance_km::numeric,2),'open_now',x.open_now,'items',x.items)
      order by x.distance_km,x.id)
    from offers x where x.distance_km<=c.radius and (x.distance_km<=4 or x.open_now)), '[]'::jsonb))
    into result from chosen c;
  return result;
end; $$;
revoke all on function public.dormeds_compare_medicine_pharmacies(double precision,double precision,text) from public;
grant execute on function public.dormeds_compare_medicine_pharmacies(double precision,double precision,text) to anon,authenticated;
commit;
