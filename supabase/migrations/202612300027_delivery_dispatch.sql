-- Additive dispatch subsystem. Apply only after 026 and explicit production approval.
begin;
create schema dormeds_dispatch;
revoke all on schema dormeds_dispatch from public,anon,authenticated;
create table dormeds_dispatch.settings (
 id boolean primary key default true check(id),
 rate numeric(8,2) not null default 15 check(rate between 1 and 1000),
 minimum numeric(10,2) not null default 0 check(minimum between 0 and 10000),
 radius numeric(6,2) not null default 20 check(radius between 4 and 50),
 otp_minutes integer not null default 120 check(otp_minutes between 10 and 1440),
 attempts integer not null default 5 check(attempts between 3 and 10)
);
insert into dormeds_dispatch.settings default values;
create table dormeds_dispatch.route_budget (bucket text primary key, used integer not null default 0);

create table dormeds_dispatch.secrets (id boolean primary key default true check(id), key text not null);
insert into dormeds_dispatch.secrets(key) values(encode(extensions.gen_random_bytes(32),'hex'));
create table dormeds_dispatch.riders (
 user_id uuid primary key references auth.users(id), online boolean not null default false,
 lat double precision check(lat between -90 and 90), lon double precision check(lon between -180 and 180),
 seen timestamptz, quote_at timestamptz
);
create table dormeds_dispatch.jobs (
 order_id uuid primary key references public.medicine_order_requests(id),
 state text not null default 'preparing' check(state in ('preparing','searching','assigned','en_route','out_for_delivery','physical_verification','delivery_verified','completed','cancelled','failed')),
 pickup_lat double precision, pickup_lon double precision, drop_lat double precision, drop_lon double precision,
 rider_id uuid references auth.users(id), generation integer not null default 0,
 search_at timestamptz, assigned_at timestamptz, pickup_at timestamptz, delivered_at timestamptz,
 pickup_km numeric, drop_km numeric, eta integer, rate numeric, earnings numeric,
 cod_received numeric, physical_verified boolean, counselling boolean,
 payout_at timestamptz, failure_reason text,
 created_at timestamptz not null default now(),
 check(drop_lat between -90 and 90),check(drop_lon between -180 and 180)
);
create unique index dispatch_one_active on dormeds_dispatch.jobs(rider_id) where state in ('assigned','en_route','out_for_delivery','physical_verification','delivery_verified');
create index dispatch_jobs_search on dormeds_dispatch.jobs(search_at) where state='searching';
create table dormeds_dispatch.offers (
 order_id uuid references dormeds_dispatch.jobs(order_id), rider_id uuid references auth.users(id),
 generation integer not null, pickup_km numeric not null check(pickup_km>=0), drop_km numeric not null check(drop_km>=0),
 eta integer not null check(eta>=0), rate numeric not null, earnings numeric not null,
 expires timestamptz not null, declined boolean not null default false,
 primary key(order_id,rider_id)
);
create table dormeds_dispatch.codes (
 order_id uuid references dormeds_dispatch.jobs(order_id), purpose text check(purpose in ('pickup','delivery')),
 generation integer not null, rider_id uuid not null references auth.users(id),
 encrypted bytea not null, digest text not null, expires timestamptz not null,
 attempts integer not null default 0, used_at timestamptz, primary key(order_id,purpose)
);
create table dormeds_dispatch.events (
 id bigint generated always as identity primary key, order_id uuid references dormeds_dispatch.jobs(order_id),
 actor uuid, action text not null, detail text, at timestamptz not null default now()
);
create index dispatch_events_order on dormeds_dispatch.events(order_id,at desc);
do $$ declare t text; begin
 foreach t in array array['settings','route_budget','secrets','riders','jobs','offers','codes','events'] loop
 execute format('alter table dormeds_dispatch.%I enable row level security',t);
 execute format('revoke all on dormeds_dispatch.%I from public,anon,authenticated',t);
 end loop;
end $$;
alter table public.customer_addresses add column delivery_lat double precision check(delivery_lat between -90 and 90),
 add column delivery_lon double precision check(delivery_lon between -180 and 180),
 add constraint delivery_address_pin_pair check((delivery_lat is null)=(delivery_lon is null));
alter table public.medicine_order_requests drop constraint medicine_order_requests_payment_status_check,
 add constraint medicine_order_requests_payment_status_check check(payment_status in ('pending','paid'));
alter table public.medicine_order_requests add column delivery_lat double precision check(delivery_lat between -90 and 90),
 add column delivery_lon double precision check(delivery_lon between -180 and 180),
 add constraint medicine_delivery_pin_pair check((delivery_lat is null)=(delivery_lon is null));
-- Preserve existing checkout behavior and store a patient-confirmed destination atomically.
create function public.dormeds_submit_dispatch_checkout(p_id uuid,p_pharmacy uuid,p_name text,p_phone text,p_address text,p_items jsonb,p_rx text,p_note text,p_payment text,p_expected jsonb,p_lat double precision,p_lon double precision)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if auth.uid() is null or p_lat is null or p_lon is null or not(p_lat between -90 and 90 and p_lon between -180 and 180) then raise exception 'Confirm delivery pin'; end if;
 result:=public.dormeds_submit_checkout(p_id,p_pharmacy,p_name,p_phone,p_address,p_items,p_rx,p_note,p_payment,p_expected);
 update public.medicine_order_requests set delivery_lat=p_lat,delivery_lon=p_lon where id=result and customer_id=auth.uid() and delivery_lat is null
 and not exists(select 1 from dormeds_dispatch.jobs j where j.order_id=result and j.state<>'preparing');
 return result;
end $$;
create function dormeds_dispatch.active_rider(u uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.user_profiles where user_id=u and role='delivery' and status='active' and partner_removed_at is null)
$$;
create function dormeds_dispatch.km(a double precision,b double precision,c double precision,d double precision) returns double precision language sql immutable strict set search_path='' as $$
 select 6371*2*asin(sqrt(least(1.0,power(sin(radians(c-a)/2),2)+cos(radians(a))*cos(radians(c))*power(sin(radians(d-b)/2),2))))
$$;
create function dormeds_dispatch.eligible(u uuid,j dormeds_dispatch.jobs) returns boolean language sql stable set search_path='' as $$
 select dormeds_dispatch.active_rider(u) and j.state='searching' and exists(
 select 1 from dormeds_dispatch.riders r cross join dormeds_dispatch.settings s
 where r.user_id=u and r.online and r.seen>now()-interval '90 seconds'
 and dormeds_dispatch.km(r.lat,r.lon,j.pickup_lat,j.pickup_lon)<=least(s.radius,4+4*floor(greatest(0,extract(epoch from now()-j.search_at))/60))
 and not exists(select 1 from dormeds_dispatch.jobs k where k.rider_id=u and k.state in ('assigned','en_route','out_for_delivery','physical_verification','delivery_verified'))
 and not exists(select 1 from dormeds_dispatch.offers o where o.order_id=j.order_id and o.rider_id=u and o.generation=j.generation and o.declined))
$$;
-- Only a trusted Edge Function may retrieve routing coordinates or persist verified provider quotes.
create function public.dormeds_dispatch_route_inputs(p_rider uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare outp jsonb; daily text:=to_char(now() at time zone 'UTC','YYYY-MM-DD'); minute text:=to_char(now() at time zone 'UTC','YYYY-MM-DD HH24:MI'); n int;
begin
 if not dormeds_dispatch.active_rider(p_rider) then raise exception 'Rider unavailable'; end if;
 update dormeds_dispatch.riders set quote_at=now() where user_id=p_rider and online and seen>now()-interval '90 seconds' and (quote_at is null or quote_at<now()-interval '30 seconds');
 if not found then return '[]'::jsonb; end if;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]') into outp from (
 select j.order_id,j.generation,r.lat,r.lon,j.pickup_lat,j.pickup_lon,j.drop_lat,j.drop_lon,r.seen
 from dormeds_dispatch.jobs j join dormeds_dispatch.riders r on r.user_id=p_rider
 where dormeds_dispatch.eligible(p_rider,j) and not exists(select 1 from dormeds_dispatch.offers o where o.order_id=j.order_id and o.rider_id=p_rider and o.generation=j.generation and o.expires>now()+interval '15 seconds')
 order by j.search_at limit 5) x;
 n:=jsonb_array_length(outp); if n=0 then return outp; end if;
 -- Reserve quota before calling the external routing service. Conservative shared caps.
 perform pg_advisory_xact_lock(hashtextextended('dormeds_route_budget',0));
 insert into dormeds_dispatch.route_budget(bucket) values(daily),(minute) on conflict do nothing;
 if exists(select 1 from dormeds_dispatch.route_budget where (bucket=daily and used+n>1800) or (bucket=minute and used+n>30)) then return '[]'::jsonb; end if;
 update dormeds_dispatch.route_budget set used=used+n where bucket in (daily,minute);
 delete from dormeds_dispatch.route_budget where bucket<to_char((now()-interval '2 days') at time zone 'UTC','YYYY-MM-DD');
 return outp;
end $$;
create function public.dormeds_dispatch_route_quote(p_rider uuid,p_order uuid,p_generation integer,p_seen timestamptz,p_pickup numeric,p_drop numeric,p_eta integer) returns void language plpgsql security definer set search_path='' as $$
declare j dormeds_dispatch.jobs%rowtype; s dormeds_dispatch.settings%rowtype; r dormeds_dispatch.riders%rowtype;
begin
 select * into j from dormeds_dispatch.jobs where order_id=p_order for update;
 select * into r from dormeds_dispatch.riders where user_id=p_rider;
 select * into s from dormeds_dispatch.settings;
 if not found or j.generation is distinct from p_generation or not coalesce(dormeds_dispatch.eligible(p_rider,j),false) or r.seen<p_seen or p_seen<now()-interval '90 seconds' then return; end if;
 if p_pickup is null or p_drop is null or p_eta is null or p_pickup<0 or p_drop<0 or p_pickup+p_drop>200 or p_eta<0 or p_eta>1440 then raise exception 'Invalid route'; end if;
 insert into dormeds_dispatch.offers(order_id,rider_id,generation,pickup_km,drop_km,eta,rate,earnings,expires)
 values(p_order,p_rider,p_generation,p_pickup,p_drop,p_eta,s.rate,greatest(s.minimum,round((p_pickup+p_drop)*s.rate,2)),now()+interval '90 seconds')
 on conflict(order_id,rider_id) do update set generation=excluded.generation,pickup_km=excluded.pickup_km,drop_km=excluded.drop_km,eta=excluded.eta,rate=excluded.rate,earnings=excluded.earnings,expires=excluded.expires,declined=false
 where dormeds_dispatch.offers.generation<>excluded.generation or not dormeds_dispatch.offers.declined;
end $$;
create function dormeds_dispatch.issue_codes(j dormeds_dispatch.jobs, delivery_only boolean default false) returns void language plpgsql set search_path='' as $$
declare a text; b text; k text; purpose text; code text; ttl integer;
begin
 select key into k from dormeds_dispatch.secrets;
 select otp_minutes into ttl from dormeds_dispatch.settings;
 -- UUID v4 randomness supplies 32 random bits; independent six-digit values.
 a:=lpad(((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,8))::bit(32)::bigint)%1000000)::text,6,'0');
 loop b:=lpad(((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,8))::bit(32)::bigint)%1000000)::text,6,'0'); exit when a<>b; end loop;
 if delivery_only then
  select extensions.pgp_sym_decrypt(encrypted,k) into a from dormeds_dispatch.codes where order_id=j.order_id and codes.purpose='pickup';
  while b=a loop b:=lpad(((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,8))::bit(32)::bigint)%1000000)::text,6,'0'); end loop;
 end if;
 delete from dormeds_dispatch.codes where order_id=j.order_id and (not delivery_only or codes.purpose='delivery');
 foreach purpose in array array['pickup','delivery'] loop
 if delivery_only and purpose='pickup' then continue; end if;
 code:=case when purpose='pickup' then a else b end;
 insert into dormeds_dispatch.codes(order_id,purpose,generation,rider_id,encrypted,digest,expires)
 values(j.order_id,purpose,j.generation,j.rider_id,extensions.pgp_sym_encrypt(code,k),extensions.crypt(code,extensions.gen_salt('bf',8)),now()+make_interval(mins=>ttl));
 end loop;
end $$;
create function public.dormeds_dispatch(p_action text,p_order uuid default null,p_data jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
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
   'jobs',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select order_id,state,rider_id,earnings,payout_at,failure_reason from dormeds_dispatch.jobs order by created_at desc limit 100) x));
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
   'offers',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select j.order_id,m.pharmacy_name,round(j.pickup_lat::numeric,2) pickup_area_lat,round(j.pickup_lon::numeric,2) pickup_area_lon,round(j.drop_lat::numeric,2) drop_area_lat,round(j.drop_lon::numeric,2) drop_area_lon,q.pickup_km,q.drop_km,q.eta,q.rate,q.earnings,m.subtotal,q.expires from dormeds_dispatch.offers q join dormeds_dispatch.jobs j on j.order_id=q.order_id join public.medicine_order_requests m on m.id=j.order_id where q.rider_id=u and q.generation=j.generation and q.expires>now() and not q.declined and dormeds_dispatch.eligible(u,j)) x),
   'jobs',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select j.order_id,j.state,j.earnings,j.rate,j.pickup_km,j.drop_km,j.eta,j.payout_at,case when j.state in ('assigned','en_route') then j.pickup_lat end pickup_lat,case when j.state in ('assigned','en_route') then j.pickup_lon end pickup_lon,case when j.state in ('out_for_delivery','physical_verification','delivery_verified') then j.drop_lat end drop_lat,case when j.state in ('out_for_delivery','physical_verification','delivery_verified') then j.drop_lon end drop_lon,m.pharmacy_name,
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
  result:=jsonb_build_object('state',j.state,'pin_set',r.delivery_lat is not null,'eta',j.eta,'cod_received',j.cod_received,'failure_reason',j.failure_reason);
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
  select * into q from dormeds_dispatch.offers where order_id=p_order and rider_id=u and generation=j.generation and expires>now() and not declined for update;
  if not found then raise exception 'Route quote expired'; end if;
  update dormeds_dispatch.jobs set state='assigned',rider_id=u,assigned_at=now(),pickup_km=q.pickup_km,drop_km=q.drop_km,eta=q.eta,rate=q.rate,earnings=q.earnings where order_id=p_order returning * into j;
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
  update dormeds_dispatch.jobs set state='searching',generation=generation+1,rider_id=null,search_at=now(),earnings=null,rate=null,pickup_km=null,drop_km=null,eta=null,assigned_at=null where order_id=p_order;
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
end $$;
revoke all on all functions in schema dormeds_dispatch from public,anon,authenticated;
revoke all on function public.dormeds_dispatch_route_inputs(uuid),public.dormeds_dispatch_route_quote(uuid,uuid,integer,timestamptz,numeric,numeric,integer) from public,anon,authenticated;
grant execute on function public.dormeds_dispatch_route_inputs(uuid),public.dormeds_dispatch_route_quote(uuid,uuid,integer,timestamptz,numeric,numeric,integer) to service_role;
revoke all on function public.dormeds_dispatch(text,uuid,jsonb),public.dormeds_submit_dispatch_checkout(uuid,uuid,text,text,text,jsonb,text,text,text,jsonb,double precision,double precision) from public,anon,authenticated;
grant execute on function public.dormeds_dispatch(text,uuid,jsonb),public.dormeds_submit_dispatch_checkout(uuid,uuid,text,text,text,jsonb,text,text,text,jsonb,double precision,double precision) to authenticated;
commit;
