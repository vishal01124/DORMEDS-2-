-- 009: Open physiotherapy appointment requests and category-specific access.
-- Apply only after review and migrations 001–008. No data deletion or payment changes.
BEGIN;

create or replace function public.dormeds_validate_physio_time(p_date date,p_start time,p_end time)
returns void language plpgsql set search_path=public as $$
begin
 if p_date is null or p_start is null or p_end is null or p_start>=time '24:00'
    or extract(minute from p_start) not in (0,30) or extract(second from p_start)<>0
    or p_end-p_start<>interval '30 minutes'
    or p_date+p_start <= (now() at time zone 'Asia/Kolkata') then
  raise exception 'Choose a future 30-minute appointment time (IST)';
 end if;
end;
$$;
revoke all on function public.dormeds_validate_physio_time(date,time,time) from public,anon,authenticated;

create or replace function public.dormeds_check_physio_conflict(p_centre uuid,p_booking uuid,p_date date,p_start time,p_end time)
returns void language plpgsql security definer set search_path=public as $$
begin
 if exists(select 1 from public.physio_bookings b where b.centre_id=p_centre and b.id<>p_booking
 and b.appointment_date=p_date and b.status='accepted' and b.slot_start<p_end and b.slot_end>p_start) then
  raise exception 'Another appointment is already confirmed for this time. Change the appointment time or reject.';
 end if;
end;
$$;
revoke all on function public.dormeds_check_physio_conflict(uuid,uuid,date,time,time) from public,anon,authenticated;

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
 if auth.uid() is null or public.dormeds_profile_role() is distinct from 'customer' then raise exception 'Customer authentication required'; end if;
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


-- Legacy discovery endpoint remains compatible; these are preferred request times, not reservations.
create or replace function public.get_available_physio_slots(p_centre_id uuid,p_date date)
returns table(slot_id uuid,slot_date date,slot_start time,slot_end time,remaining_capacity integer)
language sql stable security definer set search_path=public as $$
 select null::uuid,p_date,t.start_time,t.end_time,1
 from generate_series(0,47) g(i)
 cross join lateral (select make_time(g.i/2,(g.i%2)*30,0) as start_time,
 case when g.i=47 then time '24:00' else make_time((g.i+1)/2,((g.i+1)%2)*30,0) end as end_time) t
 where public.dormeds_profile_role()='customer'
 and public.dormeds_centre_bookable(p_centre_id)
 and exists(select 1 from public.service_centres c where c.id=p_centre_id and c.category='physio')
 and p_date+t.start_time > (now() at time zone 'Asia/Kolkata')
 order by t.start_time;
$$;

create or replace function public.set_physio_booking_status(p_booking_id uuid,p_status text)
returns void language plpgsql security definer set search_path=public
as $$
declare v_booking public.physio_bookings%rowtype;
begin
 if public.dormeds_profile_role() is distinct from 'service_centre' then raise exception 'Service centre account required'; end if;
 if p_status is null or p_status not in ('accepted','rejected','completed') then raise exception 'Invalid booking status'; end if;
 select b.* into v_booking from public.physio_bookings b join public.service_centres c on c.id=b.centre_id
 where b.id=p_booking_id and c.category='physio' and public.dormeds_centre_authorized(c.id);
 if not found then raise exception 'Booking not found for this centre'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_booking.centre_id::text,0));
 select b.* into v_booking from public.physio_bookings b join public.service_centres c on c.id=b.centre_id
 where b.id=p_booking_id and c.category='physio' and public.dormeds_centre_authorized(c.id) for update of b;
 if not found then raise exception 'Booking not found for this centre'; end if;
 if p_status in ('accepted','rejected') and v_booking.status<>'pending_confirmation' then raise exception 'Only pending requests can be accepted or rejected'; end if;
 if p_status='completed' and v_booking.status<>'accepted' then raise exception 'Only accepted appointments can be completed'; end if;
 if p_status='accepted' then
  if v_booking.appointment_date+v_booking.slot_start <= (now() at time zone 'Asia/Kolkata') then raise exception 'Requested time has passed. Change the appointment time or reject.'; end if;
  perform public.dormeds_check_physio_conflict(v_booking.centre_id,v_booking.id,v_booking.appointment_date,v_booking.slot_start,v_booking.slot_end);
 end if;
 update public.physio_bookings set status=p_status,updated_at=now(),completed_at=case when p_status='completed' then now() else completed_at end,completed_by=case when p_status='completed' then auth.uid() else completed_by end where id=p_booking_id;
 insert into public.user_notifications(user_id,title,body,booking_id)
 values(v_booking.customer_id,case when p_status='accepted' then 'Physiotherapy booking accepted' when p_status='rejected' then 'Physiotherapy booking rejected' else 'Physiotherapy visit completed' end,
 case when p_status='accepted' then 'The centre accepted your appointment.' when p_status='rejected' then 'The centre could not accept your requested slot. Choose another slot or centre.' else 'Your physiotherapy visit was marked completed. You can now rate the service.' end,v_booking.id);
end;
$$;


create or replace function public.reschedule_physio_booking(p_booking_id uuid,p_date date,p_start time)
returns void language plpgsql security definer set search_path=public as $$
declare v_booking public.physio_bookings%rowtype; v_end time;
begin
 if public.dormeds_profile_role() is distinct from 'service_centre' then raise exception 'Service centre account required'; end if;
 select b.* into v_booking from public.physio_bookings b join public.service_centres c on c.id=b.centre_id
 where b.id=p_booking_id and c.category='physio' and public.dormeds_centre_authorized(c.id);
 if not found then raise exception 'Booking not found for this physiotherapy centre'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_booking.centre_id::text,0));
 select b.* into v_booking from public.physio_bookings b join public.service_centres c on c.id=b.centre_id
 where b.id=p_booking_id and c.category='physio' and public.dormeds_centre_authorized(c.id) for update of b;
 if not found or v_booking.status not in ('pending_confirmation','accepted') then raise exception 'Only pending or accepted appointments can be moved'; end if;
 v_end:=case when p_start=time '23:30' then time '24:00' else p_start+interval '30 minutes' end;
 perform public.dormeds_validate_physio_time(p_date,p_start,v_end);
 if exists(select 1 from public.physio_bookings b where b.centre_id=v_booking.centre_id and b.customer_id=v_booking.customer_id and b.id<>v_booking.id and b.appointment_date=p_date and b.slot_start=p_start and b.slot_end=v_end and b.status in ('pending_confirmation','accepted')) then raise exception 'This patient already has a request for that time'; end if;
 perform public.dormeds_check_physio_conflict(v_booking.centre_id,v_booking.id,p_date,p_start,v_end);
 update public.physio_bookings set appointment_date=p_date,slot_start=p_start,slot_end=v_end,status='accepted',updated_at=now()
 where id=p_booking_id;
 insert into public.user_notifications(user_id,title,body,booking_id)
 values(v_booking.customer_id,'Physiotherapy appointment time changed',
 'Booking '||v_booking.booking_code||' moved from '||v_booking.appointment_date||' '||left(v_booking.slot_start::text,5)||
 ' to '||p_date||' '||left(p_start::text,5)||' IST and confirmed by the centre. Contact your centre if the new time is unsuitable.',v_booking.id);
end;
$$;
revoke all on function public.reschedule_physio_booking(uuid,date,time) from public,anon;
grant execute on function public.reschedule_physio_booking(uuid,date,time) to authenticated;

-- Preserve price-checking confirmation RPC as sole customer write entry.
revoke execute on function public.create_physio_booking(uuid,text,text,text,text,integer,text,text,text,text,date,time,time,text) from public,anon,authenticated;

-- Keep each centre's private booking and treatment-plan access category-specific.
drop policy if exists "centre reads assigned physio bookings" on public.physio_bookings;
create policy "centre reads assigned physio bookings" on public.physio_bookings for select to authenticated
using (public.dormeds_centre_authorized(centre_id) and exists(select 1 from public.service_centres c where c.id=physio_bookings.centre_id and c.category='physio'));
drop policy if exists "assigned centres read lab bookings" on public.lab_bookings;
create policy "assigned centres read lab bookings" on public.lab_bookings for select to authenticated
using (public.dormeds_centre_authorized(centre_id) and exists(select 1 from public.service_centres c where c.id=lab_bookings.centre_id and c.category='lab'));
drop policy if exists "centre or owner manages slots" on public.service_centre_slots;
create policy "centre or owner manages slots" on public.service_centre_slots for all to authenticated
using (public.dormeds_is_owner() or (public.dormeds_centre_authorized(centre_id) and exists(select 1 from public.service_centres c where c.id=service_centre_slots.centre_id and c.category='lab')))
with check (public.dormeds_is_owner() or (public.dormeds_centre_authorized(centre_id) and exists(select 1 from public.service_centres c where c.id=service_centre_slots.centre_id and c.category='lab')));

create or replace function public.set_lab_booking_status(p_booking_id uuid,p_status text)
returns void language plpgsql security definer set search_path=public
as $$
declare v_booking public.lab_bookings%rowtype;
begin
 if public.dormeds_profile_role() is distinct from 'service_centre' then raise exception 'Service centre account required'; end if;
 if p_status not in ('accepted','rejected','completed') then raise exception 'Invalid booking status'; end if;
 select b.* into v_booking from public.lab_bookings b join public.service_centres c on c.id=b.centre_id
 where b.id=p_booking_id and c.category='lab' and public.dormeds_centre_authorized(c.id) for update of b;
 if not found then raise exception 'Lab booking not found for this centre'; end if;
 if p_status in ('accepted','rejected') and v_booking.status<>'pending_confirmation' then raise exception 'Only pending requests can be accepted or rejected'; end if;
 if p_status='completed' and v_booking.status<>'accepted' then raise exception 'Only accepted lab bookings can be completed'; end if;
 update public.lab_bookings set status=p_status,updated_at=now(),completed_at=case when p_status='completed' then now() else completed_at end,completed_by=case when p_status='completed' then auth.uid() else completed_by end where id=p_booking_id;
 insert into public.user_notifications(user_id,title,body)
 values(v_booking.customer_id,case when p_status='accepted' then 'Lab booking accepted' when p_status='rejected' then 'Lab booking rejected' else 'Lab booking completed' end,
 case when p_status='accepted' then 'The laboratory accepted your appointment.' when p_status='rejected' then 'The laboratory could not accept this slot. Choose another lab or time.' else 'Your lab booking was marked completed. You can now rate the service.' end);
end;
$$;

create or replace function public.set_physio_payment_paid(p_booking_id uuid)
returns void language plpgsql security definer set search_path = public
as $body$
begin
  if public.dormeds_profile_role() is distinct from 'service_centre' then raise exception 'Service centre account required'; end if;
  update public.physio_bookings b set payment_status='paid', updated_at=now()
  from public.service_centres c
  where b.id=p_booking_id and c.id=b.centre_id and c.category='physio' and public.dormeds_centre_authorized(c.id)
    and b.payment_status='pending' and b.status in ('accepted','completed');
  if not found then raise exception 'Payment cannot be marked paid for this booking'; end if;
end;
$body$;

create or replace function public.set_lab_payment_paid(p_booking_id uuid)
returns void language plpgsql security definer set search_path=public
as $$
begin
 if public.dormeds_profile_role() is distinct from 'service_centre' then raise exception 'Service centre account required'; end if;
 update public.lab_bookings b set payment_status='paid',updated_at=now() from public.service_centres c
 where b.id=p_booking_id and c.id=b.centre_id and c.category='lab' and public.dormeds_centre_authorized(c.id) and b.payment_status='pending' and b.status in ('accepted','completed');
 if not found then raise exception 'Payment cannot be marked paid for this booking'; end if;
end;
$$;


COMMIT;
