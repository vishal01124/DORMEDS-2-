-- Review and apply manually after migrations 001 and 002 in a TEST project.
-- Never apply this migration from GitHub Actions.
alter table public.service_centres enable row level security;
drop policy if exists "customer creates own profile" on public.user_profiles;
drop policy if exists "profile updates self" on public.user_profiles;

create or replace function public.dormeds_centre_authorized(p_centre_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
 select exists(select 1 from public.user_profiles p join public.service_centres c on c.id=p.centre_id
 where p.user_id=auth.uid() and p.role='service_centre' and p.status='active'
 and c.id=p_centre_id and c.auth_user_id=auth.uid()
 and c.subscription_status='active' and c.subscription_end>=current_date);
$$;
revoke all on function public.dormeds_centre_authorized(uuid) from public;
grant execute on function public.dormeds_centre_authorized(uuid) to authenticated;
create or replace function public.dormeds_centre_bookable(p_centre_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
 select exists(select 1 from public.service_centres c join public.user_profiles p on p.user_id=c.auth_user_id
 where c.id=p_centre_id and p.centre_id=c.id and p.role='service_centre' and p.status='active'
 and c.subscription_status='active' and c.subscription_end>=current_date);
$$;
revoke all on function public.dormeds_centre_bookable(uuid) from public;
grant execute on function public.dormeds_centre_bookable(uuid) to authenticated;
drop policy if exists "active centre public listing" on public.service_centres;
create policy "active centre public listing" on public.service_centres for select to authenticated
using (public.dormeds_centre_bookable(id) or public.dormeds_centre_authorized(id) or public.dormeds_is_owner());
drop policy if exists "centre or owner manages services" on public.service_centre_services;
create policy "centre or owner manages services" on public.service_centre_services for all to authenticated using (public.dormeds_is_owner() or public.dormeds_centre_authorized(centre_id)) with check (public.dormeds_is_owner() or public.dormeds_centre_authorized(centre_id));
drop policy if exists "centre or owner manages slots" on public.service_centre_slots;
create policy "centre or owner manages slots" on public.service_centre_slots for all to authenticated using (public.dormeds_is_owner() or public.dormeds_centre_authorized(centre_id)) with check (public.dormeds_is_owner() or public.dormeds_centre_authorized(centre_id));
drop policy if exists "centre reads assigned physio bookings" on public.physio_bookings;
create policy "centre reads assigned physio bookings" on public.physio_bookings for select to authenticated using (public.dormeds_centre_authorized(centre_id));
drop policy if exists "customer reads own physio bookings" on public.physio_bookings;
create policy "customer reads own physio bookings" on public.physio_bookings for select to authenticated using (customer_id=auth.uid() and public.dormeds_profile_role()='customer');
revoke insert,update,delete on public.physio_bookings from anon,authenticated;
alter table public.physio_bookings add column if not exists service_id uuid references public.service_centre_services(id) on delete restrict, add column if not exists completed_at timestamptz, add column if not exists completed_by uuid references auth.users(id) on delete set null;
alter table public.physio_bookings drop constraint if exists physio_bookings_payment_status_check;
alter table public.physio_bookings add constraint physio_bookings_payment_status_check check(payment_status in ('pending','paid','failed','refunded'));
drop policy if exists "assigned centres read lab bookings" on public.lab_bookings;
create policy "assigned centres read lab bookings" on public.lab_bookings for select to authenticated using (public.dormeds_centre_authorized(centre_id));
drop policy if exists "customers read own lab bookings" on public.lab_bookings;
create policy "customers read own lab bookings" on public.lab_bookings for select to authenticated using (customer_id=auth.uid() and public.dormeds_profile_role()='customer');
revoke insert,update,delete on public.lab_bookings from anon,authenticated;
alter table public.lab_bookings add column if not exists service_id uuid references public.service_centre_services(id) on delete restrict, add column if not exists completed_at timestamptz, add column if not exists completed_by uuid references auth.users(id) on delete set null;
alter table public.lab_bookings drop constraint if exists lab_bookings_payment_status_check;
alter table public.lab_bookings add constraint lab_bookings_payment_status_check check(payment_status in ('pending','paid','failed','refunded'));
alter table public.lab_bookings add column if not exists payment_method text check(payment_method in ('pay_at_home','pay_at_centre')), add column if not exists centre_phone text;
update public.lab_bookings set payment_method=case when collection_method='home' then 'pay_at_home' else 'pay_at_centre' end where payment_method is null;
-- Existing historic records retain their names even when an old service cannot be mapped.
update public.physio_bookings b set service_id=s.id from public.service_centre_services s where b.service_id is null and b.centre_id=s.centre_id and b.therapy=s.service_name;
update public.lab_bookings b set service_id=s.id from public.service_centre_services s where b.service_id is null and b.centre_id=s.centre_id and b.test_name=s.service_name;

create or replace function public.dormeds_mark_notification_read(p_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
 update public.user_notifications set read_at=coalesce(read_at,now()) where id=p_id and user_id=auth.uid();
 if not found then raise exception 'Notification not found'; end if;
end;
$$;
revoke all on function public.dormeds_mark_notification_read(uuid) from public;
grant execute on function public.dormeds_mark_notification_read(uuid) to authenticated;
revoke insert,update,delete on public.user_notifications from anon,authenticated;

create or replace function public.dormeds_update_centre_profile(p_name text,p_address text,p_phone text)
returns void language plpgsql security definer set search_path=public as $$
begin
 if coalesce(length(trim(p_name)),0)=0 or coalesce(length(trim(p_address)),0)=0 or coalesce(length(trim(p_phone)),0)=0 then raise exception 'Name, address and contact required'; end if;
 update public.service_centres set name=trim(p_name),address=trim(p_address),phone=trim(p_phone)
 where auth_user_id=auth.uid() and public.dormeds_centre_authorized(id);
 if not found then raise exception 'Centre access denied'; end if;
end;
$$;
revoke all on function public.dormeds_update_centre_profile(text,text,text) from public;
grant execute on function public.dormeds_update_centre_profile(text,text,text) to authenticated;

create or replace function public.create_physio_booking(
  p_centre_id uuid,p_therapy text,p_visit_type text,p_patient_name text,p_patient_phone text,
  p_patient_age integer,p_medical_condition text,p_patient_notes text,p_home_address text,p_landmark text,
  p_appointment_date date,p_slot_start time,p_slot_end time,p_payment_method text
) returns jsonb language plpgsql security definer set search_path=public
as $$
declare
 v_slot public.service_centre_slots%rowtype; v_centre public.service_centres%rowtype;
 v_booking public.physio_bookings%rowtype; v_count integer; v_charge numeric(10,2);
 v_service public.service_centre_services%rowtype;
begin
 if auth.uid() is null or public.dormeds_profile_role() is distinct from 'customer' then raise exception 'Customer authentication required'; end if;
 if p_visit_type not in ('home','clinic') then raise exception 'Invalid visit type'; end if;
 if coalesce(length(trim(p_patient_name)),0)=0 or coalesce(length(trim(p_therapy)),0)=0 or coalesce(length(trim(p_medical_condition)),0)=0 then raise exception 'Patient name, therapy and medical condition are required'; end if;
 if p_patient_phone is null or length(p_patient_phone)<>13 or left(p_patient_phone,3)<>'+91' or substring(p_patient_phone,4,1) not between '6' and '9' or translate(substring(p_patient_phone,4,10),'0123456789','')<>'' then raise exception 'Enter a valid Indian mobile number'; end if;
 if (p_visit_type='home' and p_payment_method<>'pay_at_home') or (p_visit_type='clinic' and p_payment_method<>'pay_at_centre') then raise exception 'Payment method does not match visit type'; end if;
 if p_appointment_date is null or p_slot_start is null or (p_appointment_date+p_slot_start) <= (now() at time zone 'Asia/Kolkata') then raise exception 'Appointment date cannot be in the past'; end if;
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
 select * into v_slot from public.service_centre_slots where centre_id=p_centre_id and slot_date=p_appointment_date and slot_start=p_slot_start and slot_end=p_slot_end and active=true for update;
 if not found then raise exception 'This time slot is not available'; end if;
 if exists(select 1 from public.physio_bookings where customer_id=auth.uid() and centre_id=p_centre_id and appointment_date=p_appointment_date and slot_start=p_slot_start and slot_end=p_slot_end and status in ('pending_confirmation','accepted')) then raise exception 'You already have a request for this appointment slot'; end if;
 select count(*) into v_count from public.physio_bookings where centre_id=p_centre_id and appointment_date=p_appointment_date and slot_start=p_slot_start and slot_end=p_slot_end and status in ('pending_confirmation','accepted');
 if v_count>=v_slot.capacity then raise exception 'This time slot has just been booked. Choose another slot'; end if;
 insert into public.physio_bookings(customer_id,centre_id,centre_name,centre_phone,centre_address,therapy,visit_type,patient_name,patient_phone,patient_age,medical_condition,patient_notes,home_address,landmark,appointment_date,slot_start,slot_end,charge,payment_method,payment_status,status)
 values(auth.uid(),p_centre_id,v_centre.name,v_centre.phone,v_centre.address,trim(p_therapy),p_visit_type,trim(p_patient_name),trim(p_patient_phone),p_patient_age,trim(p_medical_condition),nullif(trim(coalesce(p_patient_notes,'')),''),nullif(trim(coalesce(p_home_address,'')),''),nullif(trim(coalesce(p_landmark,'')),''),p_appointment_date,p_slot_start,p_slot_end,v_charge,p_payment_method,'pending','pending_confirmation')
 returning * into v_booking;
 update public.physio_bookings set service_id=v_service.id where id=v_booking.id;
 insert into public.user_notifications(user_id,title,body,booking_id) values(auth.uid(),'Physiotherapy request submitted','Your request '||v_booking.booking_code||' is awaiting centre confirmation.',v_booking.id);
 if v_centre.auth_user_id is not null then insert into public.user_notifications(user_id,title,body,booking_id) values(v_centre.auth_user_id,'New physiotherapy request','New request '||v_booking.booking_code||' for '||v_booking.therapy||' needs review.',v_booking.id); end if;
 return jsonb_build_object('id',v_booking.id,'booking_code',v_booking.booking_code,'status',v_booking.status,'charge',v_booking.charge);
end;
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
 v_slot public.service_centre_slots%rowtype;
 v_booking public.lab_bookings%rowtype;
 v_count integer;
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
 select * into v_slot from public.service_centre_slots where centre_id=p_centre_id and slot_date=p_appointment_date and slot_start=p_slot_start and slot_end=p_slot_end and active=true for update;
 if not found then raise exception 'This laboratory time slot is not available'; end if;
 select count(*) into v_count from public.lab_bookings where centre_id=p_centre_id and appointment_date=p_appointment_date and slot_start=p_slot_start and slot_end=p_slot_end and status in ('pending_confirmation','accepted');
 if v_count>=v_slot.capacity then raise exception 'This time slot is full. Choose another slot'; end if;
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

create or replace function public.get_available_care_slots(p_centre_id uuid,p_date date)
returns table(slot_id uuid,slot_date date,slot_start time,slot_end time,remaining_capacity integer)
language sql stable security definer set search_path=public
as $$
 select s.id,s.slot_date,s.slot_start,s.slot_end,(s.capacity-count(b.id))::integer
 from public.service_centre_slots s
 join public.service_centres c on c.id=s.centre_id
 left join public.lab_bookings b on b.centre_id=s.centre_id and b.appointment_date=s.slot_date and b.slot_start=s.slot_start and b.slot_end=s.slot_end and b.status in ('pending_confirmation','accepted')
 where s.centre_id=p_centre_id and s.slot_date=p_date and s.active=true
 and c.category='lab' and c.subscription_status='active' and c.subscription_end>=current_date
 and public.dormeds_profile_role()='customer'
 and public.dormeds_centre_bookable(c.id) and (s.slot_date+s.slot_start) > (now() at time zone 'Asia/Kolkata')
 group by s.id having count(b.id)<s.capacity order by s.slot_start;
$$;

create or replace function public.get_available_physio_slots(p_centre_id uuid, p_date date)
returns table(slot_id uuid, slot_date date, slot_start time, slot_end time, remaining_capacity integer)
language sql stable security definer set search_path = public
as $body$
  select s.id, s.slot_date, s.slot_start, s.slot_end,
    (s.capacity - count(b.id)::integer) as remaining_capacity
  from public.service_centre_slots s
  join public.service_centres c on c.id = s.centre_id
  left join public.physio_bookings b on b.centre_id=s.centre_id
    and b.appointment_date=s.slot_date and b.slot_start=s.slot_start
    and b.slot_end=s.slot_end and b.status in ('pending_confirmation','accepted')
  where s.centre_id=p_centre_id and s.slot_date=p_date and s.active=true
    and c.category='physio' and c.subscription_status='active'
    and c.subscription_end >= current_date
    and (public.dormeds_profile_role()='customer' or exists (select 1 from public.service_centres own_centre where own_centre.id=p_centre_id and own_centre.auth_user_id=auth.uid()))
  and public.dormeds_centre_bookable(c.id) and (s.slot_date+s.slot_start) > (now() at time zone 'Asia/Kolkata')
 group by s.id
  having count(b.id) < s.capacity
  order by s.slot_start;
$body$;

create or replace function public.set_physio_booking_status(p_booking_id uuid,p_status text)
returns void language plpgsql security definer set search_path=public
as $$
declare v_booking public.physio_bookings%rowtype;
begin
 if public.dormeds_profile_role() is distinct from 'service_centre' then raise exception 'Service centre account required'; end if;
 if p_status not in ('accepted','rejected','completed') then raise exception 'Invalid booking status'; end if;
 select b.* into v_booking from public.physio_bookings b join public.service_centres c on c.id=b.centre_id
 where b.id=p_booking_id and public.dormeds_centre_authorized(c.id) for update;
 if not found then raise exception 'Booking not found for this centre'; end if;
 if p_status in ('accepted','rejected') and v_booking.status<>'pending_confirmation' then raise exception 'Only pending requests can be accepted or rejected'; end if;
 if p_status='completed' and v_booking.status<>'accepted' then raise exception 'Only accepted appointments can be completed'; end if;
 update public.physio_bookings set status=p_status,updated_at=now(),completed_at=case when p_status='completed' then now() else completed_at end,completed_by=case when p_status='completed' then auth.uid() else completed_by end where id=p_booking_id;
 insert into public.user_notifications(user_id,title,body,booking_id)
 values(v_booking.customer_id,case when p_status='accepted' then 'Physiotherapy booking accepted' when p_status='rejected' then 'Physiotherapy booking rejected' else 'Physiotherapy visit completed' end,
 case when p_status='accepted' then 'The centre accepted your appointment.' when p_status='rejected' then 'The centre could not accept your requested slot. Choose another slot or centre.' else 'Your physiotherapy visit was marked completed. You can now rate the service.' end,v_booking.id);
end;
$$;

create or replace function public.set_lab_booking_status(p_booking_id uuid,p_status text)
returns void language plpgsql security definer set search_path=public
as $$
declare v_booking public.lab_bookings%rowtype;
begin
 if public.dormeds_profile_role() is distinct from 'service_centre' then raise exception 'Service centre account required'; end if;
 if p_status not in ('accepted','rejected','completed') then raise exception 'Invalid booking status'; end if;
 select b.* into v_booking from public.lab_bookings b join public.service_centres c on c.id=b.centre_id
 where b.id=p_booking_id and public.dormeds_centre_authorized(c.id) for update;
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
  where b.id=p_booking_id and c.id=b.centre_id and public.dormeds_centre_authorized(c.id)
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
 where b.id=p_booking_id and c.id=b.centre_id and public.dormeds_centre_authorized(c.id) and b.payment_status='pending' and b.status in ('accepted','completed');
 if not found then raise exception 'Payment cannot be marked paid for this booking'; end if;
end;
$$;

-- Protect private treatment plans from suspended centre staff.
drop policy if exists "assigned centre manages treatment plans" on public.physio_treatment_plans;
create policy "assigned centre manages treatment plans" on public.physio_treatment_plans for all to authenticated
using (public.dormeds_centre_authorized(centre_id))
with check (public.dormeds_centre_authorized(centre_id) and exists(select 1 from public.physio_bookings b where b.id=booking_id and b.centre_id=physio_treatment_plans.centre_id and b.customer_id=patient_id and b.status in ('accepted','completed')));
