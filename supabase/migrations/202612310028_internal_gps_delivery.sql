-- Internal Haversine offers: no network/provider calls or client-supplied payouts.
-- Apply only after 027 and explicit production approval.
begin;
alter table dormeds_dispatch.offers alter column eta drop not null;
alter table dormeds_dispatch.offers add column distance_basis text not null default 'road_total' check(distance_basis in ('road_total','gps_drop'));
alter table dormeds_dispatch.jobs add column distance_basis text check(distance_basis in ('road_total','gps_drop'));
-- Preserve previous locked earnings, but expire outstanding pre-change quotes.
update dormeds_dispatch.jobs set distance_basis='road_total' where earnings is not null;
update dormeds_dispatch.offers set expires=least(expires,now()) where not declined;
-- The old external-provider path must not receive private coordinates, even with a configured key.
revoke all on function public.dormeds_dispatch_route_inputs(uuid),public.dormeds_dispatch_route_quote(uuid,uuid,integer,timestamptz,numeric,numeric,integer) from public,anon,authenticated,service_role;
create function public.dormeds_dispatch_gps_offers() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); v_rider dormeds_dispatch.riders%rowtype; v_job dormeds_dispatch.jobs%rowtype; cfg dormeds_dispatch.settings%rowtype; pickup numeric; dropoff numeric; count_quotes integer:=0;
begin
 if u is null or not dormeds_dispatch.active_rider(u) then raise exception 'Active approved rider required'; end if;
 -- Serialize concurrent calls from this rider and avoid frequent duplicate refreshes.
 update dormeds_dispatch.riders set quote_at=now()
 where user_id=u and online and seen>now()-interval '90 seconds' and lat is not null and lon is not null and (quote_at is null or quote_at<now()-interval '20 seconds')
 returning * into v_rider;
 if not found then return jsonb_build_object('quoted',0); end if;
 select * into strict cfg from dormeds_dispatch.settings;
 for v_job in
  select j.* from dormeds_dispatch.jobs j
  join public.medicine_order_requests m on m.id=j.order_id
  join public.partner_pharmacies p on p.id=m.pharmacy_id
  where dormeds_dispatch.eligible(u,j) and m.status='accepted' and p.active and p.removed_at is null
   and j.pickup_lat between -90 and 90 and j.pickup_lon between -180 and 180
   and j.drop_lat between -90 and 90 and j.drop_lon between -180 and 180
   and not exists(select 1 from dormeds_dispatch.offers o where o.order_id=j.order_id and o.rider_id=u and o.generation=j.generation and o.distance_basis='gps_drop' and o.expires>now()+interval '15 seconds')
  order by j.search_at,j.order_id limit 20 for update of j skip locked
 loop
  pickup:=round(dormeds_dispatch.km(v_rider.lat,v_rider.lon,v_job.pickup_lat,v_job.pickup_lon)::numeric,2);
  dropoff:=round(dormeds_dispatch.km(v_job.pickup_lat,v_job.pickup_lon,v_job.drop_lat,v_job.drop_lon)::numeric,2);
  if pickup is null or dropoff is null or pickup<0 or dropoff<0 then continue; end if;
  -- Displayed payable kilometres and payout use the same two-decimal GPS distance.
  insert into dormeds_dispatch.offers(order_id,rider_id,generation,pickup_km,drop_km,eta,rate,earnings,expires,distance_basis)
  values(v_job.order_id,u,v_job.generation,pickup,dropoff,null,cfg.rate,greatest(cfg.minimum,round(dropoff*cfg.rate,2)),now()+interval '90 seconds','gps_drop')
  on conflict(order_id,rider_id) do update set generation=excluded.generation,pickup_km=excluded.pickup_km,drop_km=excluded.drop_km,eta=null,rate=excluded.rate,earnings=excluded.earnings,expires=excluded.expires,distance_basis=excluded.distance_basis,declined=false
  where dormeds_dispatch.offers.generation<>excluded.generation or not dormeds_dispatch.offers.declined;
  if found then count_quotes:=count_quotes+1; end if;
 end loop;
 return jsonb_build_object('quoted',count_quotes);
end $$;
revoke all on function public.dormeds_dispatch_gps_offers() from public,anon,authenticated,service_role;
grant execute on function public.dormeds_dispatch_gps_offers() to authenticated;

CREATE OR REPLACE FUNCTION public.dormeds_dispatch(p_action text, p_order uuid DEFAULT NULL::uuid, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare u uuid:=auth.uid(); role text:=public.dormeds_profile_role(); owner boolean:=coalesce(public.dormeds_is_owner(),false);
 r public.medicine_order_requests%rowtype; ph public.partner_pharmacies%rowtype; j dormeds_dispatch.jobs%rowtype; q dormeds_dispatch.offers%rowtype; c dormeds_dispatch.codes%rowtype; s dormeds_dispatch.settings%rowtype;
 rider boolean; pharmacy boolean; customer boolean; purpose text; secret text; vlat double precision; vlon double precision; result jsonb;
begin
 if u is null then raise exception 'Sign in required'; end if;
 rider:=dormeds_dispatch.active_rider(u);
 select * into s from dormeds_dispatch.settings;
 if p_action='settings' then
  if not owner then raise exception 'Not authorized'; end if;
  update dormeds_dispatch.settings set rate=(p_data->>'rate')::numeric, minimum=(p_data->>'minimum')::numeric,radius=(p_data->>'radius')::numeric,otp_minutes=coalesce((p_data->>'otp_minutes')::integer,s.otp_minutes),attempts=coalesce((p_data->>'attempts')::integer,s.attempts);
  return '{"ok":true}';
 elsif p_action='admin' then
  if not owner then raise exception 'Not authorized'; end if;
  return jsonb_build_object('settings',to_jsonb(s),'riders',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select p.user_id,p.full_name,p.status,coalesce(t.online and t.seen>now()-interval '90 seconds',false) online,t.seen from public.user_profiles p left join dormeds_dispatch.riders t on t.user_id=p.user_id where p.role='delivery') x),
   'jobs',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select order_id,state,rider_id,earnings,payout_at,failure_reason,distance_basis from dormeds_dispatch.jobs order by created_at desc limit 100) x));
 elsif p_action='pharmacy_pin' then
  if role is distinct from 'pharmacy' then raise exception 'Active pharmacy required'; end if;
  vlat:=(p_data->>'lat')::double precision; vlon:=(p_data->>'lon')::double precision;
  if vlat is null or vlon is null or not(vlat between -90 and 90 and vlon between -180 and 180) then raise exception 'Valid pharmacy location required'; end if;
  update public.partner_pharmacies set latitude=vlat,longitude=vlon where owner_user_id=u and active and removed_at is null;
  if not found then raise exception 'Approved pharmacy required'; end if;
  return '{"ok":true}';
 elsif p_action='location' then
  if not rider then raise exception 'Active rider required'; end if;
  if p_data->>'online'='false' then update dormeds_dispatch.riders set online=false,lat=null,lon=null,seen=null where user_id=u; return '{"ok":true}'; end if;
  vlat:=(p_data->>'lat')::double precision; vlon:=(p_data->>'lon')::double precision;
  if vlat is null or vlon is null or not(vlat between -90 and 90 and vlon between -180 and 180) then raise exception 'Valid GPS required'; end if;
  insert into dormeds_dispatch.riders(user_id,online,lat,lon,seen) values(u,true,vlat,vlon,now())
  on conflict(user_id) do update set online=true,lat=excluded.lat,lon=excluded.lon,seen=now();
  return '{"ok":true}';
 elsif p_action='rider_home' then
  if not rider then raise exception 'Active rider required'; end if;
  return jsonb_build_object('online',coalesce((select online and seen>now()-interval '90 seconds' from dormeds_dispatch.riders where user_id=u),false),
   'offers',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select j.order_id,m.pharmacy_name,round(j.pickup_lat::numeric,2) pickup_area_lat,round(j.pickup_lon::numeric,2) pickup_area_lon,round(j.drop_lat::numeric,2) drop_area_lat,round(j.drop_lon::numeric,2) drop_area_lon,q.pickup_km,q.drop_km,q.eta,q.rate,q.earnings,q.distance_basis,m.subtotal,q.expires from dormeds_dispatch.offers q join dormeds_dispatch.jobs j on j.order_id=q.order_id join public.medicine_order_requests m on m.id=j.order_id where q.rider_id=u and q.generation=j.generation and q.expires>now() and q.distance_basis='gps_drop' and not q.declined and dormeds_dispatch.eligible(u,j)) x),
   'jobs',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select j.order_id,j.state,j.earnings,j.rate,j.pickup_km,j.drop_km,j.eta,j.payout_at,j.distance_basis,case when j.state in ('assigned','en_route') then j.pickup_lat end pickup_lat,case when j.state in ('assigned','en_route') then j.pickup_lon end pickup_lon,case when j.state in ('out_for_delivery','physical_verification','delivery_verified') then j.drop_lat end drop_lat,case when j.state in ('out_for_delivery','physical_verification','delivery_verified') then j.drop_lon end drop_lon,m.pharmacy_name,
     case when j.state in ('assigned','en_route','out_for_delivery','physical_verification','delivery_verified') then m.address end address,
     case when j.state in ('assigned','en_route','out_for_delivery','physical_verification','delivery_verified') then m.phone end phone,
     m.subtotal,(m.prescription_path is not null or m.prescription_verified=true) rx_required
     from dormeds_dispatch.jobs j join public.medicine_order_requests m on m.id=j.order_id where j.rider_id=u order by j.created_at desc limit 100) x),
   'earnings',(select jsonb_build_object('today',coalesce(sum(earnings) filter(where delivered_at>=date_trunc('day',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'),0),'week',coalesce(sum(earnings) filter(where delivered_at>=date_trunc('week',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'),0),'month',coalesce(sum(earnings) filter(where delivered_at>=date_trunc('month',now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'),0),'pending',coalesce(sum(earnings) filter(where payout_at is null),0),'paid',coalesce(sum(earnings) filter(where payout_at is not null),0)) from dormeds_dispatch.jobs where rider_id=u and state='completed'));
 end if;
 select * into r from public.medicine_order_requests where id=p_order for update;
 if not found then raise exception 'Order unavailable'; end if;
 select * into ph from public.partner_pharmacies where id=r.pharmacy_id;
 pharmacy:=coalesce(role='pharmacy' and ph.owner_user_id=u and ph.active and ph.removed_at is null,false);
 customer:=coalesce(role in ('customer','service_centre') and r.customer_id=u,false);
 select * into j from dormeds_dispatch.jobs where order_id=p_order for update;
 if p_action='pin' then
  if not customer or r.status not in ('pending','quoted','accepted') or (j.order_id is not null and j.state<>'preparing') then raise exception 'Pin cannot be changed'; end if;
  vlat:=(p_data->>'lat')::double precision; vlon:=(p_data->>'lon')::double precision;
  if vlat is null or vlon is null or not(vlat between -90 and 90 and vlon between -180 and 180) then raise exception 'Valid destination required'; end if;
  update public.medicine_order_requests set delivery_lat=vlat,delivery_lon=vlon where id=p_order;
  return '{"ok":true}';
 elsif p_action='view' then
  if not (customer or pharmacy or owner) then raise exception 'Not authorized'; end if;
  if j.order_id is null then return jsonb_build_object('state',r.status,'pin_set',r.delivery_lat is not null); end if;
  result:=jsonb_build_object('state',j.state,'pin_set',r.delivery_lat is not null,'eta',j.eta,'distance_basis',j.distance_basis,'cod_received',j.cod_received,'failure_reason',j.failure_reason);
  if customer and j.state in ('assigned','en_route','out_for_delivery','physical_verification','delivery_verified') then
   result:=result||jsonb_build_object('rider',(select jsonb_build_object('name',p.full_name,'phone',coalesce(p.contact_phone,p.phone),'lat',case when t.online and t.seen>now()-interval '90 seconds' then t.lat end,'lon',case when t.online and t.seen>now()-interval '90 seconds' then t.lon end) from public.user_profiles p left join dormeds_dispatch.riders t on t.user_id=p.user_id where p.user_id=j.rider_id and p.status='active'));
  end if;
  if (pharmacy and j.state in ('assigned','en_route')) or (customer and j.state in ('assigned','en_route','out_for_delivery','physical_verification')) then
   select * into c from dormeds_dispatch.codes where order_id=p_order and codes.purpose=case when pharmacy then 'pickup' else 'delivery' end and generation=j.generation and used_at is null;
   if found then
    select key into secret from dormeds_dispatch.secrets;
    result:=result||jsonb_build_object('otp',case when c.expires>now() and c.attempts<s.attempts then extensions.pgp_sym_decrypt(c.encrypted,secret) end,'otp_expiry',c.expires,'otp_locked',c.attempts>=s.attempts);
   end if;
  end if;
  if owner then result:=result||jsonb_build_object('events',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select actor,action,detail,at from dormeds_dispatch.events where order_id=p_order order by at desc limit 100) x)); end if;
  return result;
 elsif p_action='prepare' then
  if not pharmacy or r.status<>'accepted' or j.order_id is not null then raise exception 'Accepted order required'; end if;
  insert into dormeds_dispatch.jobs(order_id) values(p_order);
 elsif p_action='dispatch' then
  if not pharmacy or r.status<>'accepted' or j.state is distinct from 'preparing' or r.pharmacist_verified_at is null or (r.prescription_path is not null and r.prescription_verified is distinct from true)
   or p_data->>'stock' is distinct from 'true' or p_data->>'rx' is distinct from 'true' or p_data->>'sealed' is distinct from 'true' or p_data->>'details' is distinct from 'true' then raise exception 'Complete dispatch checklist'; end if;
  if r.delivery_lat is null or r.delivery_lon is null or ph.latitude is null or ph.longitude is null then raise exception 'Customer and pharmacy delivery pins required'; end if;
  update dormeds_dispatch.jobs set state='searching',search_at=now(),pickup_lat=ph.latitude,pickup_lon=ph.longitude,drop_lat=r.delivery_lat,drop_lon=r.delivery_lon where order_id=p_order;
 elsif p_action='accept' then
  if not rider or not coalesce(dormeds_dispatch.eligible(u,j),false) or r.status<>'accepted' or not ph.active or ph.removed_at is not null then raise exception 'Offer unavailable'; end if;
  select * into q from dormeds_dispatch.offers where order_id=p_order and rider_id=u and generation=j.generation and expires>now() and distance_basis='gps_drop' and not declined for update;
  if not found then raise exception 'GPS offer expired; refresh and try again'; end if;
  if (p_data->>'expected_earnings')::numeric is distinct from q.earnings then raise exception 'Payout changed or portal is outdated; refresh before accepting'; end if;
  update dormeds_dispatch.jobs set state='assigned',rider_id=u,assigned_at=now(),pickup_km=q.pickup_km,drop_km=q.drop_km,eta=q.eta,rate=q.rate,earnings=q.earnings,distance_basis=q.distance_basis where order_id=p_order returning * into j;
  perform dormeds_dispatch.issue_codes(j);
  insert into public.user_notifications(user_id,title,body) values(r.customer_id,'Rider assigned','Open your order for delivery OTP and tracking.'),(ph.owner_user_id,'Rider assigned','Open the pharmacy order for pickup OTP.');
 elsif p_action='decline' then
  if not rider then raise exception 'Rider required'; end if;
  update dormeds_dispatch.offers set declined=true where order_id=p_order and rider_id=u and generation=j.generation and j.state='searching';
  if not found then raise exception 'Offer unavailable'; end if;
 elsif p_action='en_route' then
  if not rider or j.rider_id is distinct from u or j.state is distinct from 'assigned' then raise exception 'Assignment unavailable'; end if;
  update dormeds_dispatch.jobs set state='en_route' where order_id=p_order;
 elsif p_action in ('pickup','delivery') then
  if not rider or j.rider_id is distinct from u or (p_action='pickup' and coalesce(j.state,'') not in ('assigned','en_route')) or (p_action='delivery' and coalesce(j.state,'') not in ('out_for_delivery','physical_verification')) then raise exception 'Invalid verification stage'; end if;
  if p_action='pickup' and (p_data->>'collected' is distinct from 'true' or p_data->>'sealed' is distinct from 'true' or p_data->>'address' is distinct from 'true') then raise exception 'Complete pickup checklist'; end if;
  if p_action='delivery' and (p_data->>'handover' is distinct from 'true' or p_data->>'cod' is distinct from 'true' or coalesce(p_data->>'counselling','') not in ('true','false')) then raise exception 'Confirm handover, COD and counselling'; end if;
  if p_action='delivery' and (r.prescription_path is not null or r.prescription_verified=true) and p_data->>'physical' is distinct from 'true' then
   update dormeds_dispatch.jobs set state='physical_verification' where order_id=p_order;
   insert into dormeds_dispatch.events(order_id,actor,action) values(p_order,u,'physical_verification_pending');
   return '{"ok":false,"message":"Physical prescription verification required."}';
  end if;
  select * into c from dormeds_dispatch.codes where order_id=p_order and codes.purpose=p_action and generation=j.generation and rider_id=u for update;
  if not found or c.used_at is not null then raise exception 'OTP unavailable'; end if;
  if c.expires<=now() or c.attempts>=s.attempts then return '{"ok":false,"message":"OTP expired or locked. Contact Super Admin."}'; end if;
  if coalesce(p_data->>'otp','') !~ '^[0-9]{6}$' or extensions.crypt(p_data->>'otp',c.digest) is distinct from c.digest then
   update dormeds_dispatch.codes set attempts=attempts+1 where order_id=p_order and codes.purpose=p_action;
   insert into dormeds_dispatch.events(order_id,actor,action,detail) values(p_order,u,'otp_failed',p_action);
   return '{"ok":false,"message":"Incorrect OTP."}';
  end if;
  update dormeds_dispatch.codes set used_at=now() where order_id=p_order and codes.purpose=p_action;
  if p_action='pickup' then update dormeds_dispatch.jobs set state='out_for_delivery',pickup_at=now() where order_id=p_order;
  else
   update dormeds_dispatch.jobs set state='completed',delivered_at=now(),cod_received=r.subtotal,physical_verified=(p_data->>'physical'='true'),counselling=(p_data->>'counselling')::boolean where order_id=p_order;
   update public.medicine_order_requests set payment_status='paid' where id=p_order;
   insert into dormeds_dispatch.events(order_id,actor,action) values(p_order,u,'delivery_otp_verified');
   if p_data->>'counselling'='true' then insert into public.user_notifications(user_id,title,body) select user_id,'Counselling requested','A delivered medicine order requires counselling. Contact Super Admin for authorized access.' from public.user_profiles where role='admin' and admin_role='counsellor' and status='active'; end if;
  end if;
  insert into public.user_notifications(user_id,title,body) values(r.customer_id,case when p_action='pickup' then 'Out for delivery' else 'Delivered' end,'Open your medicine order for status.');
 elsif p_action='renew' then
  if not owner or coalesce(j.state,'') not in ('assigned','en_route','out_for_delivery','physical_verification') then raise exception 'Active assignment and owner review required'; end if;
  perform dormeds_dispatch.issue_codes(j,j.pickup_at is not null);
  insert into public.user_notifications(user_id,title,body) values(r.customer_id,'Delivery OTP renewed','Open the order to view the new code.'),(ph.owner_user_id,'Delivery verification renewed','Open the order for current status.');
 elsif p_action='reassign' then
  if not (owner or (rider and j.rider_id=u)) or coalesce(j.state,'') not in ('assigned','en_route') then raise exception 'Reassignment is only allowed before pickup'; end if;
  delete from dormeds_dispatch.codes where order_id=p_order;
  update dormeds_dispatch.jobs set state='searching',generation=generation+1,rider_id=null,search_at=now(),earnings=null,rate=null,pickup_km=null,drop_km=null,eta=null,distance_basis=null,assigned_at=null where order_id=p_order;
 elsif p_action='failure' or p_action='cancel' then
  if not owner or j.order_id is null or j.state not in ('preparing','searching','assigned','en_route','out_for_delivery','physical_verification') or length(trim(coalesce(p_data->>'reason','')))<5 then raise exception 'Owner review and reason required'; end if;
  if p_action='cancel' and j.pickup_at is not null then raise exception 'Package already collected; use failure review'; end if;
  delete from dormeds_dispatch.codes where order_id=p_order;
  if p_action='cancel' then update public.medicine_order_requests set status='cancelled' where id=p_order; end if;
  update dormeds_dispatch.jobs set state=case when p_action='cancel' then 'cancelled' else 'failed' end,failure_reason=left(p_data->>'reason',500) where order_id=p_order;
 elsif p_action='paid' then
  if not owner or j.state is distinct from 'completed' or j.payout_at is not null then raise exception 'Completed unpaid earnings required'; end if;
  update dormeds_dispatch.jobs set payout_at=now() where order_id=p_order;
 else raise exception 'Unknown action';
 end if;
 insert into dormeds_dispatch.events(order_id,actor,action) values(p_order,u,p_action);
 return '{"ok":true}';
end $function$;
-- Keep the existing dispatch function permission boundary.
revoke all on function public.dormeds_dispatch(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.dormeds_dispatch(text,uuid,jsonb) to authenticated;
commit;
