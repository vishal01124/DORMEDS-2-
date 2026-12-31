-- Keep partner contact private before a real accepted order. No data, stock or order changes.
begin;
CREATE OR REPLACE FUNCTION public.dormeds_compare_medicine_pharmacies(p_lat double precision, p_lon double precision, p_medicine text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_query text:=lower(trim(p_medicine));
  v_compact text:=regexp_replace(v_query,'[[:space:]]+','','g');
  result jsonb;
begin

  if auth.uid() is not null
    and coalesce(public.dormeds_profile_role(),'')
      not in ('customer','service_centre')
  then
    raise exception 'Active customer account required';
  end if;

  if p_lat is null
    or p_lon is null
    or not (
      p_lat between -90 and 90
      and p_lon between -180 and 180
    )
  then
    raise exception 'Invalid location';
  end if;

  if v_query is null
    or length(v_query) not between 2 and 200
    or length(v_compact)<2
  then
    raise exception 'Enter a medicine name (2–200 characters)';
  end if;

  with located as (
    select
      p.id,
      p.name,
      p.address,
      12742*asin(sqrt(greatest(0,least(1,
        power(sin(radians(p.latitude-p_lat)/2),2)
        +cos(radians(p_lat))
        *cos(radians(p.latitude))
        *power(sin(radians(p.longitude-p_lon)/2),2)
      )))) distance_km,
      coalesce(public.dormeds_hours_open_at(p.business_hours,now()),(p.is_open and coalesce(p.open_until>now(),false))) open_now

    from public.partner_pharmacies p

    join public.user_profiles u
      on u.user_id=p.owner_user_id
      and u.role='pharmacy'
      and u.status='active'

    where p.active
  ),

  offers as (
    select p.*,m.items
    from located p

    cross join lateral (
      select jsonb_agg(
        jsonb_build_object(
          'medicine_name',s.medicine_name,
          'price',
            case
              when s.price_updated_at >
                now()-interval '24 hours'
              then s.selling_price
            end,
          'pack_label',
            case
              when s.price_updated_at >
                now()-interval '24 hours'
              then s.pack_label
            end,
          'updated_at',s.updated_at
        )
        order by
          (s.medicine_key=v_query) desc,
          s.medicine_name
      ) items

      from public.partner_pharmacy_stock s
      where s.pharmacy_id=p.id
        and s.quantity>0
        and s.updated_at>now()-interval '24 hours'
        and strpos(regexp_replace(s.medicine_key,'[[:space:]]+','','g'),v_compact)>0
    ) m

    where p.distance_km<=50
      and m.items is not null
  ),

  chosen as (
    select coalesce(
      min(r) filter(
        where exists(
          select 1
          from offers x
          where x.distance_km<=r
            and x.open_now
        )
      ),50
    ) radius

    from unnest(array[4,8,12,20,30,50]) t(r)
  )

  select jsonb_build_object(
    'radius_km',c.radius,
    'pharmacies',
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id',x.id,
            'name',x.name,
            'address',x.address,
            'distance_km',
              round(x.distance_km::numeric,2),
            'open_now',x.open_now,
            'items',x.items
          )
          order by x.distance_km,x.id
        )
        from offers x
        where x.distance_km<=c.radius
          -- Keep matching stock in the selected radius even if opening status expired.
      ),
      '[]'::jsonb
    )
  )
  into result
  from chosen c;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.dormeds_find_partner_pharmacies(p_lat double precision, p_lon double precision, p_medicine text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_key text:=nullif(lower(trim(p_medicine)),''); result jsonb;
begin
  if auth.uid() is not null and coalesce(public.dormeds_profile_role(),'') not in ('customer','service_centre') then raise exception 'Active customer account required'; end if;
  if p_lat is null or p_lon is null or not (p_lat between -90 and 90 and p_lon between -180 and 180) then raise exception 'Invalid location'; end if;
  if length(v_key)>200 then raise exception 'Medicine name too long'; end if;
  with located as (
    select p.id,p.name,p.address,
      12742*asin(sqrt(greatest(0,least(1,power(sin(radians(p.latitude-p_lat)/2),2)+cos(radians(p_lat))*cos(radians(p.latitude))*power(sin(radians(p.longitude-p_lon)/2),2))))) as distance_km,
      coalesce(public.dormeds_hours_open_at(p.business_hours,now()),(p.is_open and coalesce(p.open_until>now(),false))) as open_now,
      case when v_key is null then null else coalesce(s.quantity>0 and s.updated_at>now()-interval '24 hours',false) end as stock_reported
    from public.partner_pharmacies p
    join public.user_profiles u on u.user_id=p.owner_user_id and u.role='pharmacy' and u.status='active'
    left join public.partner_pharmacy_stock s on s.pharmacy_id=p.id and s.medicine_key=v_key
    where p.active
  ), relevant as (
    select * from located where distance_km<=50
  ), chosen as (
    select coalesce(min(r) filter(where exists(select 1 from relevant x where x.distance_km<=r and x.open_now and (v_key is null or x.stock_reported))),50) radius
    from unnest(array[4,8,12,20,30,50]) as t(r)
  )
  select jsonb_build_object('radius_km',c.radius,'reason',case when c.radius=4 then 'nearby' when v_key is null then 'no_open_nearby' else 'no_stock_nearby' end,
    'pharmacies',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'address',x.address,'distance_km',round(x.distance_km::numeric,2),'open_now',x.open_now,'stock_reported',x.stock_reported) order by x.distance_km,x.id)
      from relevant x where x.distance_km<=c.radius and (v_key is null or x.stock_reported)), '[]'::jsonb))
  into result from chosen c;
  return result;
end; $function$;
-- Real medicine requests are staged separately (migration 021).
-- Until that table exists, no contact is returned, even for an authenticated user.
create or replace function public.dormeds_order_pharmacy_contact(p_order_id uuid)
returns text language plpgsql stable security definer set search_path='' as $$
declare v_contact text;
begin
 if auth.uid() is null or p_order_id is null
    or coalesce(public.dormeds_profile_role(),'') not in ('customer','service_centre')
    or to_regclass('public.medicine_order_requests') is null
 then return null; end if;
 select p.phone into v_contact
 from public.medicine_order_requests r
 join public.partner_pharmacies p on p.id=r.pharmacy_id
 join public.user_profiles u on u.user_id=p.owner_user_id and u.role='pharmacy' and u.status='active'
 where r.id=p_order_id and r.customer_id=auth.uid()
   and r.status='accepted' and r.pharmacist_verified_at is not null
   and p.active and p.removed_at is null;
 return v_contact;
end; $$;
revoke all on function public.dormeds_order_pharmacy_contact(uuid) from public,anon,authenticated;
grant execute on function public.dormeds_order_pharmacy_contact(uuid) to authenticated;
commit;
