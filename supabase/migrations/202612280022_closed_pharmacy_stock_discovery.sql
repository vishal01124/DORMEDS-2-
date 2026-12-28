-- Inventory discovery: retain reported stock in the selected radius, including closed/unconfirmed pharmacies.
-- No changes to RLS, approval, stock freshness, stock quantities, orders or payments.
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
      p.phone,
      12742*asin(sqrt(greatest(0,least(1,
        power(sin(radians(p.latitude-p_lat)/2),2)
        +cos(radians(p_lat))
        *cos(radians(p.latitude))
        *power(sin(radians(p.longitude-p_lon)/2),2)
      )))) distance_km,
      (
        p.is_open
        and coalesce(p.open_until>now(),false)
      ) open_now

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
revoke all on function public.dormeds_compare_medicine_pharmacies(double precision,double precision,text) from public;
grant execute on function public.dormeds_compare_medicine_pharmacies(double precision,double precision,text) to anon,authenticated;
commit;
