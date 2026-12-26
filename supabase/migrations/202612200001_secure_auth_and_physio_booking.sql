-- DORMEDS secure authentication and physiotherapy booking foundation
-- Apply this migration in the Supabase SQL Editor before enabling the new UI.

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text unique,
  role text not null default 'customer' check (role in ('customer','pharmacy','delivery','admin','service_centre')),
  admin_role text,
  centre_id uuid,
  status text not null default 'active' check (status in ('pending','active','disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.service_centres
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null;

create table if not exists public.service_centre_services (
  id uuid primary key default gen_random_uuid(),
  centre_id uuid not null references public.service_centres(id) on delete cascade,
  service_name text not null,
  charge numeric(10,2),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint service_centre_services_unique unique (centre_id, service_name),
  constraint service_centre_services_charge check (charge is null or charge >= 0)
);

insert into public.service_centre_services(centre_id,service_name)
select c.id, trim(s)
from public.service_centres c
cross join lateral unnest(string_to_array(coalesce(c.services,''), E'\\n')) s
where c.category='physio' and trim(s)<>''
on conflict (centre_id,service_name) do nothing;

create table if not exists public.service_centre_slots (
  id uuid primary key default gen_random_uuid(),
  centre_id uuid not null references public.service_centres(id) on delete cascade,
  slot_date date not null,
  slot_start time not null,
  slot_end time not null,
  capacity integer not null default 1 check (capacity > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint service_centre_slots_valid_time check (slot_end > slot_start),
  constraint service_centre_slots_unique unique (centre_id, slot_date, slot_start, slot_end)
);

create table if not exists public.physio_bookings (
  id uuid primary key default gen_random_uuid(),
  booking_code text not null unique default ('PHY-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  customer_id uuid not null references auth.users(id) on delete cascade,
  centre_id uuid not null references public.service_centres(id) on delete restrict,
  centre_name text not null,
  centre_phone text,
  centre_address text,
  therapy text not null,
  visit_type text not null check (visit_type in ('home','clinic')),
  patient_name text not null,
  patient_phone text not null,
  patient_age integer check (patient_age is null or patient_age between 1 and 120),
  medical_condition text not null,
  patient_notes text,
  home_address text,
  landmark text,
  appointment_date date not null,
  slot_start time not null,
  slot_end time not null,
  charge numeric(10,2),
  payment_method text not null check (payment_method in ('pay_at_centre','pay_at_home')),
  payment_status text not null default 'pending' check (payment_status in ('pending','paid','refunded')),
  status text not null default 'pending_confirmation' check (status in ('pending_confirmation','accepted','rejected','cancelled','completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint physio_booking_address_check check (
    (visit_type = 'home' and coalesce(length(trim(home_address)),0) > 0)
    or (visit_type = 'clinic' and home_address is null)
  ),
  constraint physio_booking_payment_method_check check (
    (visit_type = 'home' and payment_method = 'pay_at_home')
    or (visit_type = 'clinic' and payment_method = 'pay_at_centre')
  )
);

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  booking_id uuid references public.physio_bookings(id) on delete cascade,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists physio_bookings_customer_idx on public.physio_bookings(customer_id, created_at desc);
create index if not exists physio_bookings_centre_idx on public.physio_bookings(centre_id, appointment_date, slot_start);
create index if not exists service_centre_slots_lookup_idx on public.service_centre_slots(centre_id, slot_date, active);

create or replace function public.dormeds_is_owner()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.app_admins a
    where a.user_id = auth.uid() and a.role = 'owner'
  );
$$;

create or replace function public.dormeds_profile_role()
returns text language sql stable security definer set search_path = public
as $$
  select p.role from public.user_profiles p
  where p.user_id = auth.uid() and p.status = 'active'
  limit 1;
$$;

create or replace function public.dormeds_create_customer_profile()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.user_profiles(user_id, full_name, phone, role, status)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name',''), new.phone, 'customer', 'active')
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists dormeds_auth_user_profile on auth.users;
create trigger dormeds_auth_user_profile
after insert on auth.users
for each row execute function public.dormeds_create_customer_profile();

alter table public.user_profiles enable row level security;
alter table public.service_centre_slots enable row level security;
alter table public.service_centre_services enable row level security;
alter table public.physio_bookings enable row level security;
alter table public.user_notifications enable row level security;

drop policy if exists "profile read self or owner" on public.user_profiles;
create policy "profile read self or owner" on public.user_profiles
for select to authenticated using (user_id = auth.uid() or public.dormeds_is_owner());

drop policy if exists "customer creates own profile" on public.user_profiles;
create policy "customer creates own profile" on public.user_profiles
for insert to authenticated with check (user_id = auth.uid() and role = 'customer');

drop policy if exists "profile updates self" on public.user_profiles;
create policy "profile updates self" on public.user_profiles
for update to authenticated using (user_id = auth.uid() and role = 'customer')
with check (user_id = auth.uid() and role = 'customer');

drop policy if exists "owner manages profiles" on public.user_profiles;
create policy "owner manages profiles" on public.user_profiles
for all to authenticated using (public.dormeds_is_owner()) with check (public.dormeds_is_owner());

drop policy if exists "active centre public listing" on public.service_centres;
create policy "active centre public listing" on public.service_centres
for select to authenticated using (
  (subscription_status = 'active' and subscription_end >= current_date)
  or auth_user_id = auth.uid() or public.dormeds_is_owner()
);

drop policy if exists "active services visible" on public.service_centre_services;
create policy "active services visible" on public.service_centre_services
for select to authenticated using (
  active and exists (select 1 from public.service_centres c
    where c.id = centre_id and c.subscription_status='active' and c.subscription_end >= current_date)
);

drop policy if exists "centre or owner manages services" on public.service_centre_services;
create policy "centre or owner manages services" on public.service_centre_services
for all to authenticated using (
  public.dormeds_is_owner() or exists (select 1 from public.service_centres c
    where c.id = centre_id and c.auth_user_id = auth.uid())
) with check (
  public.dormeds_is_owner() or exists (select 1 from public.service_centres c
    where c.id = centre_id and c.auth_user_id = auth.uid())
);

drop policy if exists "active slots are visible" on public.service_centre_slots;
create policy "active slots are visible" on public.service_centre_slots
for select to authenticated using (
  active and exists (
    select 1 from public.service_centres c
    where c.id = centre_id and c.subscription_status = 'active'
      and c.subscription_end >= current_date
  )
);

drop policy if exists "centre or owner manages slots" on public.service_centre_slots;
create policy "centre or owner manages slots" on public.service_centre_slots
for all to authenticated using (
  public.dormeds_is_owner() or exists (
    select 1 from public.service_centres c
    where c.id = centre_id and c.auth_user_id = auth.uid()
  )
) with check (
  public.dormeds_is_owner() or exists (
    select 1 from public.service_centres c
    where c.id = centre_id and c.auth_user_id = auth.uid()
  )
);

drop policy if exists "customer reads own physio bookings" on public.physio_bookings;
create policy "customer reads own physio bookings" on public.physio_bookings
for select to authenticated using (customer_id = auth.uid());

drop policy if exists "centre reads assigned physio bookings" on public.physio_bookings;
create policy "centre reads assigned physio bookings" on public.physio_bookings
for select to authenticated using (
  exists (select 1 from public.service_centres c where c.id = centre_id and c.auth_user_id = auth.uid())
);

drop policy if exists "owner reads all physio bookings" on public.physio_bookings;
create policy "owner reads all physio bookings" on public.physio_bookings
for select to authenticated using (public.dormeds_is_owner());

drop policy if exists "customer reads own notifications" on public.user_notifications;
create policy "customer reads own notifications" on public.user_notifications
for select to authenticated using (user_id = auth.uid());

create or replace function public.create_physio_booking(
  p_centre_id uuid,
  p_therapy text,
  p_visit_type text,
  p_patient_name text,
  p_patient_phone text,
  p_patient_age integer,
  p_medical_condition text,
  p_patient_notes text,
  p_home_address text,
  p_landmark text,
  p_appointment_date date,
  p_slot_start time,
  p_slot_end time,
  p_payment_method text
)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_slot public.service_centre_slots%rowtype;
  v_centre public.service_centres%rowtype;
  v_booking public.physio_bookings%rowtype;
  v_count integer;
  v_charge numeric(10,2);
begin
  if auth.uid() is null or public.dormeds_profile_role() <> 'customer' then
    raise exception 'Customer authentication required';
  end if;
  if p_visit_type not in ('home','clinic') then raise exception 'Invalid visit type'; end if;
  if coalesce(length(trim(p_patient_name)),0)=0 or coalesce(length(trim(p_therapy)),0)=0 or coalesce(length(trim(p_medical_condition)),0)=0 then raise exception 'Patient name, therapy and medical condition are required'; end if;
  if p_patient_phone is null or length(p_patient_phone) <> 13 or left(p_patient_phone,3) <> '+91' or substring(p_patient_phone,4,1) not between '6' and '9' or translate(substring(p_patient_phone,4,10),'0123456789','') <> '' then raise exception 'Enter a valid Indian mobile number'; end if;
  if (p_visit_type = 'home' and p_payment_method <> 'pay_at_home')
     or (p_visit_type = 'clinic' and p_payment_method <> 'pay_at_centre') then
    raise exception 'Payment method does not match visit type';
  end if;
  if p_appointment_date < current_date then raise exception 'Appointment date cannot be in the past'; end if;
  if p_visit_type = 'home' and coalesce(length(trim(p_home_address)),0) = 0 then
    raise exception 'Home address is required';
  end if;

  select * into v_centre from public.service_centres
  where id = p_centre_id and category = 'physio'
    and subscription_status = 'active' and subscription_end >= current_date;
  if not found then raise exception 'Selected centre is not currently bookable'; end if;

  if not exists (
    select 1 from public.service_centre_services s
    where s.centre_id = p_centre_id and s.active = true
      and lower(s.service_name) = lower(trim(p_therapy))
  ) then raise exception 'Selected therapy is not offered by this centre'; end if;

  select * into v_slot from public.service_centre_slots
  where centre_id = p_centre_id and slot_date = p_appointment_date
    and slot_start = p_slot_start and slot_end = p_slot_end and active = true
  for update;
  if not found then raise exception 'This time slot is not available'; end if;

  if exists (select 1 from public.physio_bookings where customer_id=auth.uid() and centre_id=p_centre_id and appointment_date=p_appointment_date and slot_start=p_slot_start and slot_end=p_slot_end and status in ('pending_confirmation','accepted')) then raise exception 'You already have a request for this appointment slot'; end if;

  select count(*) into v_count from public.physio_bookings
  where centre_id = p_centre_id and appointment_date = p_appointment_date
    and slot_start = p_slot_start and slot_end = p_slot_end
    and status in ('pending_confirmation','accepted');
  if v_count >= v_slot.capacity then raise exception 'This time slot has just been booked. Choose another slot'; end if;

  select charge into v_charge from public.service_centre_services
  where centre_id = p_centre_id and lower(service_name) = lower(trim(p_therapy)) and active = true;
  if not found then v_charge := null; end if;
  insert into public.physio_bookings(
    customer_id, centre_id, centre_name, centre_phone, centre_address, therapy, visit_type, patient_name, patient_phone,
    patient_age, medical_condition, patient_notes, home_address, landmark,
    appointment_date, slot_start, slot_end, charge, payment_method,
    payment_status, status
  ) values (
    auth.uid(), p_centre_id, v_centre.name, v_centre.phone, v_centre.address, trim(p_therapy), p_visit_type, trim(p_patient_name),
    trim(p_patient_phone), p_patient_age, trim(p_medical_condition),
    nullif(trim(coalesce(p_patient_notes,'')),''), nullif(trim(coalesce(p_home_address,'')),''),
    nullif(trim(coalesce(p_landmark,'')),''), p_appointment_date, p_slot_start,
    p_slot_end, v_charge, p_payment_method, 'pending', 'pending_confirmation'
  ) returning * into v_booking;

  insert into public.user_notifications(user_id,title,body,booking_id)
  values (auth.uid(),'Physiotherapy request submitted',
    'Your request ' || v_booking.booking_code || ' is awaiting centre confirmation.',v_booking.id);
  if v_centre.auth_user_id is not null then
    insert into public.user_notifications(user_id,title,body,booking_id)
    values (v_centre.auth_user_id,'New physiotherapy request',
      'New request ' || v_booking.booking_code || ' for ' || v_booking.therapy || ' needs review.',v_booking.id);
  end if;

  return jsonb_build_object('id',v_booking.id,'booking_code',v_booking.booking_code,'status',v_booking.status);
end;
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
  group by s.id
  having count(b.id) < s.capacity
  order by s.slot_start;
$body$;

create or replace function public.set_physio_payment_paid(p_booking_id uuid)
returns void language plpgsql security definer set search_path = public
as $body$
begin
  if public.dormeds_profile_role() <> 'service_centre' then raise exception 'Service centre account required'; end if;
  update public.physio_bookings b set payment_status='paid', updated_at=now()
  from public.service_centres c
  where b.id=p_booking_id and c.id=b.centre_id and c.auth_user_id=auth.uid()
    and b.payment_status='pending' and b.status in ('accepted','completed');
  if not found then raise exception 'Payment cannot be marked paid for this booking'; end if;
end;
$body$;

revoke all on function public.get_available_physio_slots(uuid,date) from public;
grant execute on function public.get_available_physio_slots(uuid,date) to authenticated;
revoke all on function public.set_physio_payment_paid(uuid) from public;
grant execute on function public.set_physio_payment_paid(uuid) to authenticated;

create or replace function public.set_physio_booking_status(p_booking_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_booking public.physio_bookings%rowtype;
begin
  if public.dormeds_profile_role() <> 'service_centre' then raise exception 'Service centre account required'; end if;
  if p_status not in ('accepted','rejected') then raise exception 'Invalid booking status'; end if;
  select b.* into v_booking
  from public.physio_bookings b
  join public.service_centres c on c.id = b.centre_id
  where b.id = p_booking_id and c.auth_user_id = auth.uid()
  for update;
  if not found then raise exception 'Booking not found for this centre'; end if;
  if v_booking.status <> 'pending_confirmation' then raise exception 'Only pending requests can be updated'; end if;

  update public.physio_bookings set status = p_status, updated_at = now()
  where id = p_booking_id;

  insert into public.user_notifications(user_id,title,body,booking_id)
  values (v_booking.customer_id,
    case when p_status = 'accepted' then 'Physiotherapy booking accepted' else 'Physiotherapy booking rejected' end,
    case when p_status = 'accepted'
      then 'The centre accepted your ' || v_booking.therapy || ' appointment.'
      else 'The centre could not accept your requested slot. Please choose another slot or centre.'
    end,
    v_booking.id);
end;
$$;

revoke all on function public.create_physio_booking(uuid,text,text,text,text,integer,text,text,text,text,date,time,time,text) from public;
grant execute on function public.create_physio_booking(uuid,text,text,text,text,integer,text,text,text,text,date,time,time,text) to authenticated;
revoke all on function public.set_physio_booking_status(uuid,text) from public;
grant execute on function public.set_physio_booking_status(uuid,text) to authenticated;

grant select on public.user_profiles, public.service_centre_slots, public.service_centre_services, public.service_centres, public.physio_bookings, public.user_notifications to authenticated;
grant insert, update on public.service_centre_slots, public.service_centre_services to authenticated;

do $do$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='user_notifications') then
    alter publication supabase_realtime add table public.user_notifications;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='physio_bookings') then
    alter publication supabase_realtime add table public.physio_bookings;
  end if;
end $do$;
grant insert, update on public.user_profiles to authenticated;
