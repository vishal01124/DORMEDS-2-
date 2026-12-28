-- Weekly partner business hours (IST); no cron, no daily login, no appointment changes.
begin;
create or replace function public.dormeds_valid_business_hours(h jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare d jsonb;
begin
 if h is null then return true; end if;
 if jsonb_typeof(h)<>'array' then return false; end if;
 if jsonb_array_length(h)<>7 then return false; end if;
 for d in select value from jsonb_array_elements(h) loop
   if jsonb_typeof(d)<>'object' or coalesce(d->>'mode','') not in ('closed','all_day','hours') then return false; end if;
   if d->>'mode'='hours' then
     if coalesce(d->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        or coalesce(d->>'end','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        or d->>'start'=d->>'end' or (d-'mode'-'start'-'end')<>'{}'::jsonb then return false; end if;
   elsif (d-'mode')<>'{}'::jsonb then return false;
   end if;
 end loop;
 return true;
end; $$;
-- Array order Sunday to Saturday. Close is exclusive; overnight belongs to opening day.
create or replace function public.dormeds_hours_open_at(h jsonb, at_time timestamptz)
returns boolean language sql immutable set search_path='' as $$
 with local_time as (select at_time at time zone 'Asia/Kolkata' as t),
 days as (select h->extract(dow from t)::int as d,h->((extract(dow from t)::int+6)%7) as prev,t::time as clock from local_time)
 select case when h is null or at_time is null then null
 else coalesce(
   d->>'mode'='all_day'
   or (d->>'mode'='hours' and clock >= (d->>'start')::time
       and ((d->>'end')::time < (d->>'start')::time or clock < (d->>'end')::time))
   or (prev->>'mode'='hours' and (prev->>'end')::time < (prev->>'start')::time and clock < (prev->>'end')::time)
 ,false) end from days;
$$;
alter table public.partner_pharmacies add column if not exists business_hours jsonb;
alter table public.service_centres add column if not exists business_hours jsonb;
alter table public.partner_pharmacies add constraint partner_pharmacies_valid_business_hours check (public.dormeds_valid_business_hours(business_hours));
alter table public.service_centres add constraint service_centres_valid_business_hours check (public.dormeds_valid_business_hours(business_hours));

-- The caller cannot choose an account or centre ID. Database roles/ownership are authoritative.
create or replace function public.dormeds_get_my_business_hours()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare h jsonb; opened boolean; uid uuid:=auth.uid(); role_name text:=public.dormeds_profile_role();
begin
 if uid is null then raise exception 'Authentication required'; end if;
 if role_name='pharmacy' then
   select p.business_hours,coalesce(public.dormeds_hours_open_at(p.business_hours,now()),p.is_open and coalesce(p.open_until>now(),false))
    into h,opened from public.partner_pharmacies p where p.owner_user_id=uid and p.active and p.removed_at is null;
 elsif role_name='service_centre' then
   select c.business_hours,public.dormeds_hours_open_at(c.business_hours,now()) into h,opened
   from public.service_centres c join public.user_profiles u on u.centre_id=c.id
   where u.user_id=uid and u.role='service_centre' and u.status='active' and c.auth_user_id=uid and c.removed_at is null and c.category in ('lab','physio');
 else raise exception 'Approved partner account required';
 end if;
 if not found then raise exception 'No assigned partner'; end if;
 return jsonb_build_object('hours',h,'open_now',opened,'timezone','Asia/Kolkata');
end; $$;

create or replace function public.dormeds_save_my_business_hours(p_hours jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); role_name text:=public.dormeds_profile_role();
begin
 if uid is null then raise exception 'Authentication required'; end if;
 if p_hours is null or not public.dormeds_valid_business_hours(p_hours) then raise exception 'Enter valid hours for all seven days'; end if;
 if role_name='pharmacy' then
   update public.partner_pharmacies p set business_hours=p_hours
   where p.owner_user_id=uid and p.active and p.removed_at is null;
 elsif role_name='service_centre' then
   update public.service_centres c set business_hours=p_hours
   where c.auth_user_id=uid and c.removed_at is null and c.category in ('lab','physio')
     and exists(select 1 from public.user_profiles u where u.user_id=uid and u.role='service_centre' and u.status='active' and u.centre_id=c.id);
 else raise exception 'Approved partner account required';
 end if;
 if not found then raise exception 'No assigned partner'; end if;
 return public.dormeds_get_my_business_hours();
end; $$;

-- Public status only for approved, bookable, non-removed centres. No private account data.
create or replace function public.dormeds_centre_opening_status(p_ids uuid[])
returns table(centre_id uuid,open_now boolean) language sql stable security definer set search_path='' as $$
 select c.id,public.dormeds_hours_open_at(c.business_hours,now())
 from public.service_centres c where c.id=any(p_ids) and cardinality(p_ids)<=50
 and c.removed_at is null and c.category in ('lab','physio') and public.dormeds_centre_bookable(c.id);
$$;
revoke all on function public.dormeds_get_my_business_hours() from public,anon,authenticated;
grant execute on function public.dormeds_get_my_business_hours() to authenticated;
revoke all on function public.dormeds_save_my_business_hours(jsonb) from public,anon,authenticated;
grant execute on function public.dormeds_save_my_business_hours(jsonb) to authenticated;
revoke all on function public.dormeds_centre_opening_status(uuid[]) from public,anon,authenticated;
grant execute on function public.dormeds_centre_opening_status(uuid[]) to anon,authenticated;
-- Existing manual open/close remains a fallback only until a schedule is saved.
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
      p.phone,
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

    where p.distance_km<=20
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
      ),20
    ) radius

    from unnest(array[4,8,12,20]) t(r)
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
            'phone',x.phone,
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
    select p.id,p.name,p.address,p.phone,
      12742*asin(sqrt(greatest(0,least(1,power(sin(radians(p.latitude-p_lat)/2),2)+cos(radians(p_lat))*cos(radians(p.latitude))*power(sin(radians(p.longitude-p_lon)/2),2))))) as distance_km,
      coalesce(public.dormeds_hours_open_at(p.business_hours,now()),(p.is_open and coalesce(p.open_until>now(),false))) as open_now,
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
end; $function$;

commit;
