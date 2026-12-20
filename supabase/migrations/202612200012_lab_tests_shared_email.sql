BEGIN;

-- Keep the staff assignment intact. Personal actions still use auth.uid().
ALTER TABLE public.lab_bookings ADD COLUMN IF NOT EXISTS test_items jsonb;

CREATE OR REPLACE FUNCTION public.dormeds_verified_email_applicant()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e text;
BEGIN
 IF auth.uid() IS NULL OR public.dormeds_is_owner() OR public.dormeds_profile_role() IS DISTINCT FROM 'customer' THEN
  RAISE EXCEPTION 'A verified active centre applicant account is required';
 END IF;
 SELECT lower(u.email) INTO e FROM auth.users u WHERE u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL
 ;
 IF e IS NULL THEN RAISE EXCEPTION 'Sign in with a verified email account first'; END IF;

 RETURN e;
END; $$;

CREATE OR REPLACE FUNCTION public.dormeds_assign_verified_centre_email(p_user uuid,p_email text,p_centre uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.service_centres%rowtype;
BEGIN
 IF auth.uid() IS NULL OR NOT (public.dormeds_is_owner() OR auth.uid()=p_user) THEN RAISE EXCEPTION 'Centre assignment denied'; END IF;
 IF p_user IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p_user AND lower(u.email)=lower(trim(p_email)) AND u.email_confirmed_at IS NOT NULL) THEN
  RAISE EXCEPTION 'Applicant email must be verified';
 END IF;
 IF EXISTS(SELECT 1 FROM public.app_admins WHERE user_id=p_user) THEN RAISE EXCEPTION 'Super Admin cannot be converted'; END IF;
 SELECT * INTO c FROM public.service_centres WHERE id=p_centre FOR UPDATE;
 IF NOT FOUND OR c.category NOT IN ('physio','lab') OR c.auth_user_id IS NOT NULL THEN RAISE EXCEPTION 'Centre unavailable or already assigned'; END IF;
 PERFORM 1 FROM public.user_profiles WHERE user_id=p_user AND role='customer' AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active applicant account required'; END IF;

 UPDATE public.service_centres SET auth_user_id=p_user WHERE id=p_centre;
 UPDATE public.user_profiles SET role='service_centre',status='active',centre_id=p_centre,admin_role=NULL,updated_at=now() WHERE user_id=p_user;
 RETURN p_user;
END;
$$;

REVOKE ALL ON FUNCTION public.dormeds_verified_email_applicant(), public.dormeds_assign_verified_centre_email(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
ALTER POLICY "customer reads own physio bookings" ON public.physio_bookings
 USING (customer_id=auth.uid() AND public.dormeds_profile_role() IN ('customer','service_centre'));
ALTER POLICY "customers read own lab bookings" ON public.lab_bookings
 USING (customer_id=auth.uid() AND public.dormeds_profile_role() IN ('customer','service_centre'));

create or replace function public.dormeds_set_contact_phone(p_phone text)
returns void language plpgsql security definer set search_path=public as $$
begin
 if coalesce(public.dormeds_profile_role(),'') not in ('customer','service_centre') then raise exception 'Active customer required'; end if;
 if p_phone is null or p_phone !~ '^[6-9][0-9]{9}$' then raise exception 'Valid Indian mobile number required'; end if;
 update public.user_profiles set contact_phone=p_phone,updated_at=now()
 where user_id=auth.uid() and role in ('customer','service_centre') and status='active';
 if not found then raise exception 'Customer profile not found'; end if;
end;
$$;

create or replace function public.dormeds_find_partner_pharmacies(p_lat double precision,p_lon double precision,p_medicine text default null)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_key text:=nullif(lower(trim(p_medicine)),''); result jsonb;
begin
  if auth.uid() is not null and coalesce(public.dormeds_profile_role(),'') not in ('customer','service_centre') then raise exception 'Active customer account required'; end if;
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

create or replace function public.create_physio_booking(
  p_centre_id uuid,p_therapy text,p_visit_type text,p_patient_name text,p_patient_phone text,
  p_patient_age integer,p_medical_condition text,p_patient_notes text,p_home_address text,p_landmark text,
  p_appointment_date date,p_slot_start time,p_slot_end time,p_payment_method text
) returns jsonb language plpgsql security definer set search_path=public
as $$
declare
 v_centre public.service_centres%rowtype;
 v_booking public.physio_bookings%rowtype; v_charge numeric(10,2);
 v_service public.service_centre_services%rowtype;
begin
 if auth.uid() is null or coalesce(public.dormeds_profile_role(),'') not in ('customer','service_centre') then raise exception 'Customer authentication required'; end if;
 if p_visit_type is null or p_visit_type not in ('home','clinic') then raise exception 'Invalid visit type'; end if;
 if coalesce(length(trim(p_patient_name)),0)=0 or coalesce(length(trim(p_therapy)),0)=0 or coalesce(length(trim(p_medical_condition)),0)=0 then raise exception 'Patient name, therapy and medical condition are required'; end if;
 if p_patient_phone is null or length(p_patient_phone)<>13 or left(p_patient_phone,3)<>'+91' or substring(p_patient_phone,4,1) not between '6' and '9' or translate(substring(p_patient_phone,4,10),'0123456789','')<>'' then raise exception 'Enter a valid Indian mobile number'; end if;
 if (p_visit_type='home' and p_payment_method is distinct from 'pay_at_home') or (p_visit_type='clinic' and p_payment_method is distinct from 'pay_at_centre') then raise exception 'Payment method does not match visit type'; end if;
 perform public.dormeds_validate_physio_time(p_appointment_date,p_slot_start,p_slot_end);
 if p_visit_type='home' and coalesce(length(trim(p_home_address)),0)=0 then raise exception 'Home address is required'; end if;
 select * into v_centre from public.service_centres where id=p_centre_id and category='physio' and subscription_status='active' and subscription_end>=current_date;
 if not found or not public.dormeds_centre_bookable(p_centre_id) then raise exception 'Selected centre is not currently bookable'; end if;
 select * into v_service from public.service_centre_services where centre_id=p_centre_id and active=true and service_name=trim(p_therapy);
 if not found then raise exception 'Selected therapy is not offered by this centre'; end if;
 if p_patient_age is null or p_patient_age not between 1 and 120 then raise exception 'Valid patient age required'; end if;
 if v_service.charge is null or (p_visit_type='home' and v_service.home_visit_fee is null) then raise exception 'This visit does not have a published charge'; end if;
 if p_visit_type='home' and v_service.home_visit_fee is null then v_charge:=null;
 else v_charge:=v_service.charge+case when p_visit_type='home' then v_service.home_visit_fee else 0 end;
 end if;
 -- Serialize duplicate checks with centre-level booking decisions. Pending requests do not reserve capacity.
 perform pg_advisory_xact_lock(hashtextextended(p_centre_id::text,0));
 if exists(select 1 from public.physio_bookings where customer_id=auth.uid() and centre_id=p_centre_id and appointment_date=p_appointment_date and slot_start=p_slot_start and slot_end=p_slot_end and status in ('pending_confirmation','accepted')) then raise exception 'You already have a request for this appointment time'; end if;
 insert into public.physio_bookings(customer_id,centre_id,centre_name,centre_phone,centre_address,therapy,visit_type,patient_name,patient_phone,patient_age,medical_condition,patient_notes,home_address,landmark,appointment_date,slot_start,slot_end,charge,payment_method,payment_status,status)
 values(auth.uid(),p_centre_id,v_centre.name,v_centre.phone,v_centre.address,trim(p_therapy),p_visit_type,trim(p_patient_name),trim(p_patient_phone),p_patient_age,trim(p_medical_condition),nullif(trim(coalesce(p_patient_notes,'')),''),nullif(trim(coalesce(p_home_address,'')),''),nullif(trim(coalesce(p_landmark,'')),''),p_appointment_date,p_slot_start,p_slot_end,v_charge,p_payment_method,'pending','pending_confirmation')
 returning * into v_booking;
 update public.physio_bookings set service_id=v_service.id where id=v_booking.id;
 insert into public.user_notifications(user_id,title,body,booking_id) values(auth.uid(),'Physiotherapy request submitted','Your request '||v_booking.booking_code||' is awaiting centre confirmation.',v_booking.id);
 if v_centre.auth_user_id is not null then insert into public.user_notifications(user_id,title,body,booking_id) values(v_centre.auth_user_id,'New physiotherapy request','New request '||v_booking.booking_code||' for '||v_booking.therapy||' needs review.',v_booking.id); end if;
 return jsonb_build_object('id',v_booking.id,'booking_code',v_booking.booking_code,'status',v_booking.status,'charge',v_booking.charge);
end;
$$;

create or replace function public.get_available_physio_slots(p_centre_id uuid,p_date date)
returns table(slot_id uuid,slot_date date,slot_start time,slot_end time,remaining_capacity integer)
language sql stable security definer set search_path=public as $$
 select null::uuid,p_date,t.start_time,t.end_time,1
 from generate_series(0,47) g(i)
 cross join lateral (select make_time(g.i/2,(g.i%2)*30,0) as start_time,
 case when g.i=47 then time '24:00' else make_time((g.i+1)/2,((g.i+1)%2)*30,0) end as end_time) t
 where public.dormeds_profile_role() in ('customer','service_centre')
 and public.dormeds_centre_bookable(p_centre_id)
 and exists(select 1 from public.service_centres c where c.id=p_centre_id and c.category='physio')
 and p_date+t.start_time > (now() at time zone 'Asia/Kolkata')
 order by t.start_time;
$$;

CREATE OR REPLACE FUNCTION public.get_available_care_slots(p_centre_id uuid,p_date date)
RETURNS TABLE(slot_id uuid,slot_date date,slot_start time,slot_end time,remaining_capacity integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 WITH times AS (
  SELECT make_time(i/2,(i%2)*30,0) AS start_at,
   CASE WHEN i=47 THEN time '24:00'
    ELSE make_time((i+1)/2,((i+1)%2)*30,0) END AS end_at
  FROM generate_series(0,47) AS g(i)
 )
 SELECT NULL::uuid,p_date,t.start_at,t.end_at,1
 FROM times t
 WHERE public.dormeds_profile_role() in ('customer','service_centre')
 AND public.dormeds_centre_bookable(p_centre_id)
 AND EXISTS(SELECT 1 FROM public.service_centres c
            WHERE c.id=p_centre_id AND c.category='lab')
 AND p_date+t.start_at > (now() AT TIME ZONE 'Asia/Kolkata')
 AND NOT EXISTS(
  SELECT 1 FROM public.lab_bookings b
  WHERE b.centre_id=p_centre_id AND b.appointment_date=p_date
  AND b.status IN ('pending_confirmation','accepted')
  AND b.slot_start<t.end_at AND b.slot_end>t.start_at
 )
 ORDER BY t.start_at;
$$;

create or replace function public.create_lab_booking(
 p_centre_id uuid,p_test_name text,p_patient_name text,p_patient_phone text,
 p_collection_method text,p_home_address text,p_landmark text,
 p_appointment_date date,p_slot_start time,p_slot_end time
) returns jsonb language plpgsql security definer set search_path=public
as $$
declare
 v_centre public.service_centres%rowtype;
 v_service public.service_centre_services%rowtype;

 v_booking public.lab_bookings%rowtype;

begin
 if auth.uid() is null or coalesce(public.dormeds_profile_role(),'') not in ('customer','service_centre') then raise exception 'Customer authentication required'; end if;
 if p_collection_method not in ('home','clinic') then raise exception 'Invalid collection method'; end if;
 if coalesce(length(trim(p_patient_name)),0)=0 or coalesce(length(trim(p_test_name)),0)=0 then raise exception 'Patient and test are required'; end if;
 if p_patient_phone is null or length(p_patient_phone)<>13 or left(p_patient_phone,3)<>'+91' or substring(p_patient_phone,4,1) not between '6' and '9' or translate(substring(p_patient_phone,4,10),'0123456789','')<>'' then raise exception 'Enter a valid Indian mobile number'; end if;
 if p_collection_method='home' and coalesce(length(trim(p_home_address)),0)=0 then raise exception 'Home collection address is required'; end if;
 if p_appointment_date is null or p_slot_start is null or (p_appointment_date+p_slot_start) <= (now() at time zone 'Asia/Kolkata') then raise exception 'Appointment date cannot be in the past'; end if;
 select * into v_centre from public.service_centres where id=p_centre_id and category='lab' and subscription_status='active' and subscription_end>=current_date;
 if not found or not public.dormeds_centre_bookable(p_centre_id) then raise exception 'Selected centre is not currently bookable'; end if;
 select * into v_service from public.service_centre_services where centre_id=p_centre_id and active=true and service_name=trim(p_test_name);
 if not found then raise exception 'This test is not listed by the selected laboratory'; end if;
 if v_service.charge is null or (p_collection_method='home' and v_service.home_collection_fee is null) then raise exception 'This visit does not have a published charge'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_centre_id::text,0));
 if not exists (
  select 1 from public.get_available_care_slots(p_centre_id,p_appointment_date) t
  where t.slot_start=p_slot_start and t.slot_end=p_slot_end
 ) then raise exception 'Time unavailable. Reload the appointment times and choose another.'; end if;
 if exists(select 1 from public.lab_bookings where customer_id=auth.uid() and centre_id=p_centre_id and test_name=trim(p_test_name) and appointment_date=p_appointment_date and slot_start=p_slot_start and slot_end=p_slot_end and status in ('pending_confirmation','accepted')) then raise exception 'You already have this lab request for the selected slot'; end if;
 insert into public.lab_bookings(customer_id,centre_id,test_name,centre_name,centre_address,patient_name,patient_phone,collection_method,home_address,landmark,appointment_date,slot_start,slot_end,test_price,collection_fee,total_charge)
 values(auth.uid(),p_centre_id,trim(p_test_name),v_centre.name,v_centre.address,trim(p_patient_name),trim(p_patient_phone),p_collection_method,
 nullif(trim(coalesce(p_home_address,'')),''),nullif(trim(coalesce(p_landmark,'')),''),p_appointment_date,p_slot_start,p_slot_end,
 v_service.charge,case when p_collection_method='home' then v_service.home_collection_fee else 0 end,
 case when v_service.charge is null or (p_collection_method='home' and v_service.home_collection_fee is null) then null
 else v_service.charge+case when p_collection_method='home' then v_service.home_collection_fee else 0 end end)
 returning * into v_booking;
 update public.lab_bookings set service_id=v_service.id,centre_phone=v_centre.phone,payment_method=case when p_collection_method='home' then 'pay_at_home' else 'pay_at_centre' end where id=v_booking.id;
 insert into public.user_notifications(user_id,title,body) values(auth.uid(),'Lab request submitted','Your lab request '||v_booking.booking_code||' is awaiting confirmation.');
 if v_centre.auth_user_id is not null then insert into public.user_notifications(user_id,title,body) values(v_centre.auth_user_id,'New lab booking request','New request '||v_booking.booking_code||' for '||v_booking.test_name||' needs review.'); end if;
 return jsonb_build_object('id',v_booking.id,'booking_code',v_booking.booking_code,'status',v_booking.status,'total_charge',v_booking.total_charge);
end;
$$;

create or replace function public.confirm_care_booking(p_kind text,p_service_id uuid,p_expected_charge numeric,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.service_centre_services%rowtype; v_visit text; v_amount numeric; v_centre uuid;
begin
 if coalesce(public.dormeds_profile_role(),'') not in ('customer','service_centre') then raise exception 'Customer authentication required'; end if;
 if p_kind not in ('physio','lab') or p_kind is null then raise exception 'Invalid service category'; end if;
 v_centre:=(p_payload->>'p_centre_id')::uuid;
 v_visit:=case when p_kind='physio' then p_payload->>'p_visit_type' else p_payload->>'p_collection_method' end;
 if v_visit is null or v_visit not in ('home','clinic') then raise exception 'Invalid visit type'; end if;
 select * into s from public.service_centre_services where id=p_service_id and centre_id=v_centre and active for share;
 if not found or not public.dormeds_centre_bookable(v_centre) then raise exception 'Service no longer available'; end if;
 v_amount:=s.charge+case when v_visit='clinic' then 0 when p_kind='physio' then s.home_visit_fee else s.home_collection_fee end;
 if v_amount is null or p_expected_charge is distinct from v_amount then raise exception 'Price changed. Return to the centre to review the current charge.'; end if;
 if p_kind='physio' then
  return public.create_physio_booking(v_centre,s.service_name,v_visit,p_payload->>'p_patient_name',p_payload->>'p_patient_phone',
  (p_payload->>'p_patient_age')::integer,p_payload->>'p_medical_condition',p_payload->>'p_patient_notes',p_payload->>'p_home_address',p_payload->>'p_landmark',
  (p_payload->>'p_appointment_date')::date,(p_payload->>'p_slot_start')::time,(p_payload->>'p_slot_end')::time,p_payload->>'p_payment_method');
 else
  return public.create_lab_booking(v_centre,s.service_name,p_payload->>'p_patient_name',p_payload->>'p_patient_phone',v_visit,
  p_payload->>'p_home_address',p_payload->>'p_landmark',(p_payload->>'p_appointment_date')::date,(p_payload->>'p_slot_start')::time,(p_payload->>'p_slot_end')::time);
 end if;
end;
$$;

create or replace function public.cancel_care_booking(p_kind text,p_booking_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_centre uuid; v_code text; v_admin uuid;
begin
 if coalesce(public.dormeds_profile_role(),'') not in ('customer','service_centre') then raise exception 'Customer authentication required'; end if;
 if p_kind='physio' then
  update public.physio_bookings set status='cancelled',updated_at=now()
  where id=p_booking_id and customer_id=auth.uid() and status in ('pending_confirmation','accepted') and payment_status='pending'
  and appointment_date+slot_start > (now() at time zone 'Asia/Kolkata')
  returning centre_id,booking_code into v_centre,v_code;
 elsif p_kind='lab' then
  update public.lab_bookings set status='cancelled',updated_at=now()
  where id=p_booking_id and customer_id=auth.uid() and status in ('pending_confirmation','accepted') and payment_status='pending'
  and appointment_date+slot_start > (now() at time zone 'Asia/Kolkata')
  returning centre_id,booking_code into v_centre,v_code;
 else raise exception 'Invalid booking type'; end if;
 if v_centre is null then raise exception 'Only your own upcoming unpaid booking can be cancelled'; end if;
 select auth_user_id into v_admin from public.service_centres where id=v_centre;
 insert into public.user_notifications(user_id,title,body) values(auth.uid(),'Booking cancelled','Your booking '||v_code||' has been cancelled.');
 if v_admin is not null then insert into public.user_notifications(user_id,title,body) values(v_admin,'Booking cancelled','Patient cancelled booking '||v_code||'.'); end if;
end;
$$;

-- All tests share a single booking, capacity check, payment and status.
CREATE OR REPLACE FUNCTION public.confirm_lab_tests(p_service_ids uuid[],p_expected_charge numeric,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 cid uuid:=(p_payload->>'p_centre_id')::uuid;
 method text:=p_payload->>'p_collection_method';
 patient text:=trim(p_payload->>'p_patient_name');
 mobile text:=p_payload->>'p_patient_phone';
 addr text:=trim(p_payload->>'p_home_address');
 d date:=(p_payload->>'p_appointment_date')::date;
 t time:=(p_payload->>'p_slot_start')::time;
 finish time:=(p_payload->>'p_slot_end')::time;
 c public.service_centres%rowtype;
 b public.lab_bookings%rowtype;
 items jsonb; names text; subtotal numeric; fee numeric;
BEGIN
 IF auth.uid() IS NULL OR coalesce(public.dormeds_profile_role(),'') NOT IN ('customer','service_centre')
 THEN RAISE EXCEPTION 'Customer authentication required'; END IF;
 IF method IS NULL OR method NOT IN ('home','clinic') OR coalesce(patient,'')=''
 OR coalesce(mobile,'') !~ '^[+]91[6-9][0-9]{9}$' OR (method='home' AND coalesce(addr,'')='')
 THEN RAISE EXCEPTION 'Check visit and patient details'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(cid::text,0));
 SELECT * INTO c FROM public.service_centres WHERE id=cid AND category='lab' FOR SHARE;
 IF NOT FOUND OR NOT public.dormeds_centre_bookable(cid) THEN RAISE EXCEPTION 'Lab unavailable'; END IF;
 SELECT jsonb_agg(jsonb_build_object('service_id',id,'name',service_name,'price',charge) ORDER BY service_name,id),
 string_agg(service_name,', ' ORDER BY service_name,id),sum(charge),
 CASE WHEN method='home' THEN max(home_collection_fee) ELSE 0 END
 INTO items,names,subtotal,fee FROM (
   SELECT id,service_name,charge,home_collection_fee FROM public.service_centre_services
   WHERE centre_id=cid AND id=ANY(p_service_ids) AND active AND charge IS NOT NULL
   AND (method='clinic' OR home_collection_fee IS NOT NULL) ORDER BY id FOR SHARE
 ) selected;
 IF items IS NULL OR jsonb_array_length(items)<>cardinality(p_service_ids)
 THEN RAISE EXCEPTION 'Select distinct available tests from this lab'; END IF;
 IF subtotal+fee IS DISTINCT FROM p_expected_charge THEN RAISE EXCEPTION 'Prices changed. Review the updated tests.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.get_available_care_slots(cid,d) a WHERE a.slot_start=t AND a.slot_end=finish)
 THEN RAISE EXCEPTION 'Time unavailable. Reload appointment times.'; END IF;
 INSERT INTO public.lab_bookings(customer_id,centre_id,test_items,test_name,centre_name,centre_address,centre_phone,
 patient_name,patient_phone,collection_method,home_address,landmark,appointment_date,slot_start,slot_end,
 test_price,collection_fee,total_charge,payment_method)
 VALUES(auth.uid(),cid,items,names,c.name,c.address,c.phone,patient,mobile,method,
 CASE WHEN method='home' THEN addr END,CASE WHEN method='home' THEN p_payload->>'p_landmark' END,
 d,t,finish,subtotal,fee,subtotal+fee,CASE WHEN method='home' THEN 'pay_at_home' ELSE 'pay_at_centre' END)
 RETURNING * INTO b;
 INSERT INTO public.user_notifications(user_id,title,body) VALUES
 (auth.uid(),'Lab request submitted','Your lab request '||b.booking_code||' is awaiting confirmation.'),
 (c.auth_user_id,'New lab booking request','New request '||b.booking_code||' for '||names||' needs review.');
 RETURN jsonb_build_object('id',b.id,'booking_code',b.booking_code,'status',b.status,'total_charge',b.total_charge);
END;
$$;
REVOKE ALL ON FUNCTION public.confirm_lab_tests(uuid[],numeric,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.confirm_lab_tests(uuid[],numeric,jsonb) TO authenticated;
COMMIT;