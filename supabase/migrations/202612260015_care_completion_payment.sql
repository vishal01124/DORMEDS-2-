-- 015: Distinguish centre confirmation, service delivery and verified payment.
-- Apply after review. No existing bookings or payments are changed.
BEGIN;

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
 values(v_booking.customer_id,
  case when p_status='accepted' then 'Physiotherapy booking confirmed'
       when p_status='rejected' then 'Physiotherapy booking rejected'
       when v_booking.payment_status='paid' then 'Physiotherapy booking completed'
       else 'Physiotherapy service delivered — payment pending' end,
  'Your physiotherapy appointment '||v_booking.booking_code||
  case when p_status='accepted' then ' is confirmed by the centre.'
       when p_status='rejected' then ' could not be accepted. Choose another centre or time.'
       when v_booking.payment_status='paid' then ' is completed and paid. You can now rate the service.'
       else ' was marked delivered. Final completion requires payment verification.' end,v_booking.id);
end;
$$;

create or replace function public.set_lab_booking_status(p_booking_id uuid,p_status text)
returns void language plpgsql security definer set search_path=public
as $$
declare v_booking public.lab_bookings%rowtype;
begin
 if public.dormeds_profile_role() is distinct from 'service_centre' then raise exception 'Service centre account required'; end if;
 if p_status is null or p_status not in ('accepted','rejected','completed') then raise exception 'Invalid booking status'; end if;
 select b.* into v_booking from public.lab_bookings b join public.service_centres c on c.id=b.centre_id
 where b.id=p_booking_id and c.category='lab' and public.dormeds_centre_authorized(c.id) for update of b;
 if not found then raise exception 'Lab booking not found for this centre'; end if;
 if p_status in ('accepted','rejected') and v_booking.status<>'pending_confirmation' then raise exception 'Only pending requests can be accepted or rejected'; end if;
 if p_status='completed' and v_booking.status<>'accepted' then raise exception 'Only accepted lab bookings can be completed'; end if;
 update public.lab_bookings set status=p_status,updated_at=now(),completed_at=case when p_status='completed' then now() else completed_at end,completed_by=case when p_status='completed' then auth.uid() else completed_by end where id=p_booking_id;
 insert into public.user_notifications(user_id,title,body)
 values(v_booking.customer_id,
  case when p_status='accepted' then 'Lab booking confirmed'
       when p_status='rejected' then 'Lab booking rejected'
       when v_booking.payment_status='paid' then 'Lab booking completed'
       else 'Lab service delivered — payment pending' end,
  'Your lab booking '||v_booking.booking_code||
  case when p_status='accepted' then ' is confirmed by the centre.'
       when p_status='rejected' then ' could not be accepted. Choose another centre or time.'
       when v_booking.payment_status='paid' then ' is completed and paid. You can now rate the service.'
       else ' was marked delivered. Final completion requires payment verification.' end);
end;
$$;

create or replace function public.set_physio_payment_paid(p_booking_id uuid)
returns void language plpgsql security definer set search_path=public
as $$
declare v_booking public.physio_bookings%rowtype;
begin
 if public.dormeds_profile_role() is distinct from 'service_centre' then raise exception 'Service centre account required'; end if;
 update public.physio_bookings b set payment_status='paid',updated_at=now()
 from public.service_centres c
 where b.id=p_booking_id and c.id=b.centre_id and c.category='physio' and public.dormeds_centre_authorized(c.id)
 and b.payment_status='pending' and b.status in ('accepted','completed')
 returning b.* into v_booking;
 if not found then raise exception 'Payment cannot be marked paid for this booking'; end if;
 insert into public.user_notifications(user_id,title,body,booking_id)
 values(v_booking.customer_id,
  case when v_booking.status='completed' then 'Physiotherapy booking completed' else 'Physiotherapy payment received' end,
  'Booking '||v_booking.booking_code||
  case when v_booking.status='completed' then ' is completed and paid. You can now rate the service.'
       else ' is confirmed and paid. The appointment is still awaiting service delivery.' end,v_booking.id);
end;
$$;

create or replace function public.set_lab_payment_paid(p_booking_id uuid)
returns void language plpgsql security definer set search_path=public
as $$
declare v_booking public.lab_bookings%rowtype;
begin
 if public.dormeds_profile_role() is distinct from 'service_centre' then raise exception 'Service centre account required'; end if;
 update public.lab_bookings b set payment_status='paid',updated_at=now()
 from public.service_centres c
 where b.id=p_booking_id and c.id=b.centre_id and c.category='lab' and public.dormeds_centre_authorized(c.id)
 and b.payment_status='pending' and b.status in ('accepted','completed')
 returning b.* into v_booking;
 if not found then raise exception 'Payment cannot be marked paid for this booking'; end if;
 insert into public.user_notifications(user_id,title,body)
 values(v_booking.customer_id,
  case when v_booking.status='completed' then 'Lab booking completed' else 'Lab payment received' end,
  'Booking '||v_booking.booking_code||
  case when v_booking.status='completed' then ' is completed and paid. You can now rate the service.'
       else ' is confirmed and paid. The appointment is still awaiting service delivery.' end);
end;
$$;

revoke all on function public.set_physio_booking_status(uuid,text) from public,anon;
grant execute on function public.set_physio_booking_status(uuid,text) to authenticated;
revoke all on function public.set_physio_payment_paid(uuid) from public,anon;
grant execute on function public.set_physio_payment_paid(uuid) to authenticated;
revoke all on function public.set_lab_booking_status(uuid,text) from public,anon;
grant execute on function public.set_lab_booking_status(uuid,text) to authenticated;
revoke all on function public.set_lab_payment_paid(uuid) from public,anon;
grant execute on function public.set_lab_payment_paid(uuid) to authenticated;

-- Require payment on top of the existing owner/booking-specific review policy.
-- Keep lab PDF access tied to service delivery (not payment).
drop policy if exists "care reviews require paid completion" on public.service_centre_reviews;
create policy "care reviews require paid completion" on public.service_centre_reviews
as restrictive for insert to authenticated with check (
 customer_id=auth.uid() and (
   (booking_type='physio' and exists(select 1 from public.physio_bookings b
     where b.id=service_centre_reviews.booking_id and b.customer_id=auth.uid()
     and b.centre_id=service_centre_reviews.centre_id and b.status='completed' and b.payment_status='paid'))
   or
   (booking_type='lab' and exists(select 1 from public.lab_bookings b
     where b.id=service_centre_reviews.booking_id and b.customer_id=auth.uid()
     and b.centre_id=service_centre_reviews.centre_id and b.status='completed' and b.payment_status='paid'))
 )
);

COMMIT;
