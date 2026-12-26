-- Migration 007: expose only the existing public partner-directory search to guests.
begin;
create or replace function public.dormeds_find_partner_pharmacies(p_lat double precision,p_lon double precision,p_medicine text default null)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_key text:=nullif(lower(trim(p_medicine)),''); result jsonb;
begin
  if auth.uid() is not null and public.dormeds_profile_role() is distinct from 'customer' then raise exception 'Active customer account required'; end if;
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
revoke all on function public.dormeds_find_partner_pharmacies(double precision,double precision,text) from public;
grant execute on function public.dormeds_find_partner_pharmacies(double precision,double precision,text) to anon, authenticated;
commit;
