-- Manual staging review only: bind the confirmation to the selected service and published price.
create or replace function public.confirm_care_booking(p_kind text,p_service_id uuid,p_expected_charge numeric,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.service_centre_services%rowtype; v_visit text; v_amount numeric; v_centre uuid;
begin
 if public.dormeds_profile_role() is distinct from 'customer' then raise exception 'Customer authentication required'; end if;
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
revoke all on function public.confirm_care_booking(text,uuid,numeric,jsonb) from public;
grant execute on function public.confirm_care_booking(text,uuid,numeric,jsonb) to authenticated;
revoke execute on function public.create_physio_booking(uuid,text,text,text,text,integer,text,text,text,text,date,time,time,text) from anon,authenticated;
revoke execute on function public.create_lab_booking(uuid,text,text,text,text,text,text,date,time,time) from anon,authenticated;

create or replace function public.cancel_care_booking(p_kind text,p_booking_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_centre uuid; v_code text; v_admin uuid;
begin
 if public.dormeds_profile_role() is distinct from 'customer' then raise exception 'Customer authentication required'; end if;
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
revoke all on function public.cancel_care_booking(text,uuid) from public;
grant execute on function public.cancel_care_booking(text,uuid) to authenticated;

-- Keep the existing verified owner able to manage service centres under RLS.
drop policy if exists "verified owner manages service centres" on public.service_centres;
create policy "verified owner manages service centres" on public.service_centres for all to authenticated using (public.dormeds_is_owner()) with check (public.dormeds_is_owner());
