-- DORMEDS care marketplace: laboratory booking, verified centre ratings and clinician-led recovery plans.
alter table public.service_centre_services
  add column if not exists home_collection_fee numeric(10,2)
  check (home_collection_fee is null or home_collection_fee >= 0),
  add column if not exists home_visit_fee numeric(10,2)
  check (home_visit_fee is null or home_visit_fee >= 0);

-- Seed lab catalogues from existing centre service text. Centres can then edit exact test prices/fees.
insert into public.service_centre_services(centre_id,service_name)
select c.id,trim(s)
from public.service_centres c
cross join lateral unnest(string_to_array(coalesce(c.services,''),E'\\n')) s
where c.category='lab' and trim(s)<>''
on conflict (centre_id,service_name) do nothing;

create table if not exists public.service_centre_reviews (
  id uuid primary key default gen_random_uuid(),
  centre_id uuid not null references public.service_centres(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  booking_type text not null check (booking_type in ('physio','lab')),
  booking_id uuid not null,
  rating integer not null check (rating between 1 and 5),
  review text,
  created_at timestamptz not null default now(),
  unique(customer_id,booking_type,booking_id)
);

create table if not exists public.lab_bookings (
  id uuid primary key default gen_random_uuid(),
  booking_code text not null unique default ('LAB-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  customer_id uuid not null references auth.users(id) on delete cascade,
  centre_id uuid not null references public.service_centres(id) on delete restrict,
  test_name text not null,
  centre_name text,
  centre_address text,
  patient_name text not null,
  patient_phone text not null,
  collection_method text not null check (collection_method in ('home','clinic')),
  home_address text,
  landmark text,
  appointment_date date not null,
  slot_start time not null,
  slot_end time not null,
  test_price numeric(10,2),
  collection_fee numeric(10,2),
  total_charge numeric(10,2),
  payment_status text not null default 'pending' check (payment_status in ('pending','paid','refunded')),
  status text not null default 'pending_confirmation' check (status in ('pending_confirmation','accepted','rejected','cancelled','completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint lab_booking_address_check check (
    (collection_method='home' and coalesce(length(trim(home_address)),0)>0)
    or (collection_method='clinic' and home_address is null)
  ),
  constraint lab_booking_slot_check check (slot_end>slot_start)
);

create table if not exists public.physio_treatment_plans (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.physio_bookings(id) on delete cascade,
  centre_id uuid not null references public.service_centres(id) on delete cascade,
  patient_id uuid not null references auth.users(id) on delete cascade,
  duration_weeks integer not null check (duration_weeks between 1 and 52),
  sessions_per_week integer not null check (sessions_per_week between 1 and 7),
  estimated_sessions integer not null check (estimated_sessions between 1 and 364),
  session_charge numeric(10,2) not null check (session_charge>=0),
  estimated_total numeric(12,2) not null check (estimated_total>=0),
  starts_on date not null,
  review_due date,
  clinician_goals text not null,
  status text not null default 'active' check (status in ('active','paused','completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists lab_bookings_customer_idx on public.lab_bookings(customer_id,created_at desc);
create index if not exists lab_bookings_centre_idx on public.lab_bookings(centre_id,appointment_date,slot_start);
create index if not exists service_centre_reviews_centre_idx on public.service_centre_reviews(centre_id,created_at desc);
create index if not exists physio_treatment_plans_patient_idx on public.physio_treatment_plans(patient_id,created_at desc);

alter table public.service_centre_reviews enable row level security;
alter table public.lab_bookings enable row level security;
alter table public.physio_treatment_plans enable row level security;

drop policy if exists "care reviews visible to authenticated" on public.service_centre_reviews;
create policy "care reviews visible to authenticated" on public.service_centre_reviews
for select to authenticated using (true);

drop policy if exists "customers review completed care" on public.service_centre_reviews;
create policy "customers review completed care" on public.service_centre_reviews
for insert to authenticated with check (
  customer_id=auth.uid() and (
    (booking_type='physio' and exists(select 1 from public.physio_bookings b where b.id=service_centre_reviews.booking_id and b.customer_id=auth.uid() and b.centre_id=service_centre_reviews.centre_id and b.status='completed'))
    or
    (booking_type='lab' and exists(select 1 from public.lab_bookings b where b.id=service_centre_reviews.booking_id and b.customer_id=auth.uid() and b.centre_id=service_centre_reviews.centre_id and b.status='completed'))
  )
);

drop policy if exists "customers read own lab bookings" on public.lab_bookings;
create policy "customers read own lab bookings" on public.lab_bookings
for select to authenticated using (customer_id=auth.uid());
drop policy if exists "assigned centres read lab bookings" on public.lab_bookings;
create policy "assigned centres read lab bookings" on public.lab_bookings
for select to authenticated using (exists(select 1 from public.service_centres c where c.id=centre_id and c.auth_user_id=auth.uid()));
drop policy if exists "owner reads lab bookings" on public.lab_bookings;
create policy "owner reads lab bookings" on public.lab_bookings
for select to authenticated using (public.dormeds_is_owner());

drop policy if exists "patient reads own treatment plans" on public.physio_treatment_plans;
create policy "patient reads own treatment plans" on public.physio_treatment_plans
for select to authenticated using (patient_id=auth.uid());
drop policy if exists "assigned centre manages treatment plans" on public.physio_treatment_plans;
create policy "assigned centre manages treatment plans" on public.physio_treatment_plans
for all to authenticated using (
  exists(select 1 from public.service_centres c where c.id=centre_id and c.auth_user_id=auth.uid())
) with check (
  exists(select 1 from public.service_centres c where c.id=centre_id and c.auth_user_id=auth.uid())
  and exists(select 1 from public.physio_bookings b where b.id=physio_treatment_plans.booking_id and b.centre_id=physio_treatment_plans.centre_id and b.customer_id=physio_treatment_plans.patient_id and b.status in ('accepted','completed'))
);

grant select on public.service_centre_reviews,public.lab_bookings,public.physio_treatment_plans to authenticated;
grant insert on public.service_centre_reviews to authenticated;
grant insert,update on public.physio_treatment_plans to authenticated;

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
 group by s.id having count(b.id)<s.capacity order by s.slot_start;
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
 if auth.uid() is null or public.dormeds_profile_role()<>'customer' then raise exception 'Customer authentication required'; end if;
 if p_collection_method not in ('home','clinic') then raise exception 'Invalid collection method'; end if;
 if coalesce(length(trim(p_patient_name)),0)=0 or coalesce(length(trim(p_test_name)),0)=0 then raise exception 'Patient and test are required'; end if;
 if p_patient_phone is null or length(p_patient_phone)<>13 or left(p_patient_phone,3)<>'+91' or substring(p_patient_phone,4,1) not between '6' and '9' or translate(substring(p_patient_phone,4,10),'0123456789','')<>'' then raise exception 'Enter a valid Indian mobile number'; end if;
 if p_collection_method='home' and coalesce(length(trim(p_home_address)),0)=0 then raise exception 'Home collection address is required'; end if;
 if p_appointment_date<current_date then raise exception 'Appointment date cannot be in the past'; end if;
 select * into v_centre from public.service_centres where id=p_centre_id and category='lab' and subscription_status='active' and subscription_end>=current_date;
 if not found then raise exception 'Selected laboratory is not currently bookable'; end if;
 select * into v_service from public.service_centre_services where centre_id=p_centre_id and active=true and lower(service_name)=lower(trim(p_test_name));
 if not found then raise exception 'This test is not listed by the selected laboratory'; end if;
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
 insert into public.user_notifications(user_id,title,body) values(auth.uid(),'Lab request submitted','Your lab request '||v_booking.booking_code||' is awaiting confirmation.');
 if v_centre.auth_user_id is not null then insert into public.user_notifications(user_id,title,body) values(v_centre.auth_user_id,'New lab booking request','New request '||v_booking.booking_code||' for '||v_booking.test_name||' needs review.'); end if;
 return jsonb_build_object('id',v_booking.id,'booking_code',v_booking.booking_code,'status',v_booking.status,'total_charge',v_booking.total_charge);
end;
$$;

create or replace function public.set_lab_booking_status(p_booking_id uuid,p_status text)
returns void language plpgsql security definer set search_path=public
as $$
declare v_booking public.lab_bookings%rowtype;
begin
 if public.dormeds_profile_role()<>'service_centre' then raise exception 'Service centre account required'; end if;
 if p_status not in ('accepted','rejected') then raise exception 'Invalid booking status'; end if;
 select b.* into v_booking from public.lab_bookings b join public.service_centres c on c.id=b.centre_id where b.id=p_booking_id and c.auth_user_id=auth.uid() for update;
 if not found then raise exception 'Lab booking not found for this centre'; end if;
 if v_booking.status<>'pending_confirmation' then raise exception 'Only pending requests can be updated'; end if;
 update public.lab_bookings set status=p_status,updated_at=now() where id=p_booking_id;
 insert into public.user_notifications(user_id,title,body) values(v_booking.customer_id,case when p_status='accepted' then 'Lab booking accepted' else 'Lab booking rejected' end,case when p_status='accepted' then 'The laboratory accepted your appointment.' else 'The laboratory could not accept this slot. Choose another lab or time.' end);
end;
$$;

create or replace function public.set_lab_payment_paid(p_booking_id uuid)
returns void language plpgsql security definer set search_path=public
as $$
begin
 if public.dormeds_profile_role()<>'service_centre' then raise exception 'Service centre account required'; end if;
 update public.lab_bookings b set payment_status='paid',updated_at=now() from public.service_centres c
 where b.id=p_booking_id and c.id=b.centre_id and c.auth_user_id=auth.uid() and b.payment_status='pending' and b.status in ('accepted','completed');
 if not found then raise exception 'Payment cannot be marked paid for this booking'; end if;
end;
$$;

revoke all on function public.get_available_care_slots(uuid,date) from public;
grant execute on function public.get_available_care_slots(uuid,date) to authenticated;
revoke all on function public.create_lab_booking(uuid,text,text,text,text,text,text,date,time,time) from public;
grant execute on function public.create_lab_booking(uuid,text,text,text,text,text,text,date,time,time) to authenticated;
revoke all on function public.set_lab_booking_status(uuid,text) from public;
grant execute on function public.set_lab_booking_status(uuid,text) to authenticated;
revoke all on function public.set_lab_payment_paid(uuid) from public;
grant execute on function public.set_lab_payment_paid(uuid) to authenticated;

do $$ begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='lab_bookings') then
  alter publication supabase_realtime add table public.lab_bookings;
 end if;
end $$;


-- Include the home-visit surcharge in the stored physiotherapy estimate only when configured.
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
 if auth.uid() is null or public.dormeds_profile_role()<>'customer' then raise exception 'Customer authentication required'; end if;
 if p_visit_type not in ('home','clinic') then raise exception 'Invalid visit type'; end if;
 if coalesce(length(trim(p_patient_name)),0)=0 or coalesce(length(trim(p_therapy)),0)=0 or coalesce(length(trim(p_medical_condition)),0)=0 then raise exception 'Patient name, therapy and medical condition are required'; end if;
 if p_patient_phone is null or length(p_patient_phone)<>13 or left(p_patient_phone,3)<>'+91' or substring(p_patient_phone,4,1) not between '6' and '9' or translate(substring(p_patient_phone,4,10),'0123456789','')<>'' then raise exception 'Enter a valid Indian mobile number'; end if;
 if (p_visit_type='home' and p_payment_method<>'pay_at_home') or (p_visit_type='clinic' and p_payment_method<>'pay_at_centre') then raise exception 'Payment method does not match visit type'; end if;
 if p_appointment_date<current_date then raise exception 'Appointment date cannot be in the past'; end if;
 if p_visit_type='home' and coalesce(length(trim(p_home_address)),0)=0 then raise exception 'Home address is required'; end if;
 select * into v_centre from public.service_centres where id=p_centre_id and category='physio' and subscription_status='active' and subscription_end>=current_date;
 if not found then raise exception 'Selected centre is not currently bookable'; end if;
 select * into v_service from public.service_centre_services where centre_id=p_centre_id and active=true and lower(service_name)=lower(trim(p_therapy));
 if not found then raise exception 'Selected therapy is not offered by this centre'; end if;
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
 insert into public.user_notifications(user_id,title,body,booking_id) values(auth.uid(),'Physiotherapy request submitted','Your request '||v_booking.booking_code||' is awaiting centre confirmation.',v_booking.id);
 if v_centre.auth_user_id is not null then insert into public.user_notifications(user_id,title,body,booking_id) values(v_centre.auth_user_id,'New physiotherapy request','New request '||v_booking.booking_code||' for '||v_booking.therapy||' needs review.',v_booking.id); end if;
 return jsonb_build_object('id',v_booking.id,'booking_code',v_booking.booking_code,'status',v_booking.status,'charge',v_booking.charge);
end;
$$;
revoke all on function public.create_physio_booking(uuid,text,text,text,text,integer,text,text,text,text,date,time,time,text) from public;
grant execute on function public.create_physio_booking(uuid,text,text,text,text,integer,text,text,text,text,date,time,time,text) to authenticated;

-- Centre staff can mark an accepted visit completed; only then can a patient submit a review.
create or replace function public.set_physio_booking_status(p_booking_id uuid,p_status text)
returns void language plpgsql security definer set search_path=public
as $$
declare v_booking public.physio_bookings%rowtype;
begin
 if public.dormeds_profile_role()<>'service_centre' then raise exception 'Service centre account required'; end if;
 if p_status not in ('accepted','rejected','completed') then raise exception 'Invalid booking status'; end if;
 select b.* into v_booking from public.physio_bookings b join public.service_centres c on c.id=b.centre_id
 where b.id=p_booking_id and c.auth_user_id=auth.uid() for update;
 if not found then raise exception 'Booking not found for this centre'; end if;
 if p_status in ('accepted','rejected') and v_booking.status<>'pending_confirmation' then raise exception 'Only pending requests can be accepted or rejected'; end if;
 if p_status='completed' and v_booking.status<>'accepted' then raise exception 'Only accepted appointments can be completed'; end if;
 update public.physio_bookings set status=p_status,updated_at=now() where id=p_booking_id;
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
 if public.dormeds_profile_role()<>'service_centre' then raise exception 'Service centre account required'; end if;
 if p_status not in ('accepted','rejected','completed') then raise exception 'Invalid booking status'; end if;
 select b.* into v_booking from public.lab_bookings b join public.service_centres c on c.id=b.centre_id
 where b.id=p_booking_id and c.auth_user_id=auth.uid() for update;
 if not found then raise exception 'Lab booking not found for this centre'; end if;
 if p_status in ('accepted','rejected') and v_booking.status<>'pending_confirmation' then raise exception 'Only pending requests can be accepted or rejected'; end if;
 if p_status='completed' and v_booking.status<>'accepted' then raise exception 'Only accepted lab bookings can be completed'; end if;
 update public.lab_bookings set status=p_status,updated_at=now() where id=p_booking_id;
 insert into public.user_notifications(user_id,title,body)
 values(v_booking.customer_id,case when p_status='accepted' then 'Lab booking accepted' when p_status='rejected' then 'Lab booking rejected' else 'Lab booking completed' end,
 case when p_status='accepted' then 'The laboratory accepted your appointment.' when p_status='rejected' then 'The laboratory could not accept this slot. Choose another lab or time.' else 'Your lab booking was marked completed. You can now rate the service.' end);
end;
$$;
