BEGIN;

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
 WHERE public.dormeds_profile_role()='customer'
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
 if auth.uid() is null or public.dormeds_profile_role() is distinct from 'customer' then raise exception 'Customer authentication required'; end if;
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

REVOKE ALL ON FUNCTION public.create_lab_booking(uuid,text,text,text,text,text,text,date,time,time) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.get_available_care_slots(uuid,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_available_care_slots(uuid,date) TO authenticated;

COMMIT;