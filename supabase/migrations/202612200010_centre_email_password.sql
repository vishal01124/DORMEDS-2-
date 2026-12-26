BEGIN;

CREATE OR REPLACE FUNCTION public.dormeds_verified_email_applicant()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e text;
BEGIN
 IF auth.uid() IS NULL OR public.dormeds_is_owner() OR public.dormeds_profile_role() IS DISTINCT FROM 'customer' THEN
  RAISE EXCEPTION 'A dedicated active centre applicant account is required';
 END IF;
 SELECT lower(u.email) INTO e FROM auth.users u WHERE u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL
 ;
 IF e IS NULL THEN RAISE EXCEPTION 'Sign in with a verified email account first'; END IF;
 IF EXISTS(SELECT 1 FROM public.physio_bookings WHERE customer_id=auth.uid())
 OR EXISTS(SELECT 1 FROM public.lab_bookings WHERE customer_id=auth.uid()) THEN
  RAISE EXCEPTION 'Use a separate centre email account without patient bookings';
 END IF;
 RETURN e;
END; $$;
REVOKE ALL ON FUNCTION public.dormeds_verified_email_applicant() FROM PUBLIC,anon,authenticated;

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
 IF NOT FOUND THEN RAISE EXCEPTION 'Dedicated active applicant account required'; END IF;
 IF EXISTS(SELECT 1 FROM public.physio_bookings WHERE customer_id=p_user) OR EXISTS(SELECT 1 FROM public.lab_bookings WHERE customer_id=p_user) THEN
  RAISE EXCEPTION 'Use a separate centre account without patient bookings';
 END IF;
 UPDATE public.service_centres SET auth_user_id=p_user WHERE id=p_centre;
 UPDATE public.user_profiles SET role='service_centre',status='active',centre_id=p_centre,admin_role=NULL,updated_at=now() WHERE user_id=p_user;
 RETURN p_user;
END;
$$;
REVOKE ALL ON FUNCTION public.dormeds_assign_verified_centre_email(uuid,text,uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.dormeds_approve_email_centre(p_email text,p_centre_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid;
BEGIN
 IF NOT public.dormeds_is_owner() THEN RAISE EXCEPTION 'Super Admin required'; END IF;
 PERFORM 1 FROM public.service_centres WHERE id=p_centre_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Centre unavailable'; END IF;
 IF EXISTS(SELECT 1 FROM public.centre_registration_requests WHERE (lower(email)=lower(trim(p_email)) OR centre_id=p_centre_id) AND status IN ('pending','invited','approved')) THEN
  RAISE EXCEPTION 'Review the existing registration or invitation first';
 END IF;
 SELECT id INTO uid FROM auth.users WHERE lower(email)=lower(trim(p_email)) AND email_confirmed_at IS NOT NULL;
 IF uid IS NULL THEN RAISE EXCEPTION 'Ask the centre owner to register and verify their email first'; END IF;
 RETURN public.dormeds_assign_verified_centre_email(uid,p_email,p_centre_id);
END;
$$;
REVOKE ALL ON FUNCTION public.dormeds_approve_email_centre(text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.dormeds_approve_email_centre(text,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.dormeds_centre_apply(p_details jsonb,p_email text DEFAULT NULL,p_existing_centre uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e text; r_id uuid; c_id uuid; c public.service_centres%rowtype; owner_call boolean:=p_email IS NOT NULL;
BEGIN
 IF owner_call THEN
  IF NOT public.dormeds_is_owner() THEN RAISE EXCEPTION 'Super Admin required'; END IF;
  e:=lower(trim(p_email));
  IF e !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN RAISE EXCEPTION 'Valid email required'; END IF;
 ELSE
  IF p_existing_centre IS NOT NULL THEN RAISE EXCEPTION 'Only Super Admin can assign an existing centre'; END IF;
  e:=public.dormeds_verified_email_applicant();
 END IF;
 IF p_existing_centre IS NOT NULL THEN
  SELECT * INTO c FROM public.service_centres WHERE id=p_existing_centre FOR UPDATE;
  IF NOT FOUND OR c.auth_user_id IS NOT NULL THEN RAISE EXCEPTION 'Unassigned centre required'; END IF;
  IF EXISTS(SELECT 1 FROM public.centre_registration_requests WHERE centre_id=c.id AND status IN ('invited','approved')) THEN RAISE EXCEPTION 'Centre already has an invitation'; END IF;
  p_details:=jsonb_build_object('name',c.name,'category',c.category,'owner_name',coalesce(nullif(c.owner_name,''),c.name),'phone',c.phone,'address',c.address,'latitude',c.latitude,'longitude',c.longitude,'services',c.services);
  c_id:=c.id;
 END IF;
 INSERT INTO public.centre_registration_requests(applicant_user_id,email,name,category,owner_name,phone,address,latitude,longitude,services,registration_reference,status,centre_id)
 VALUES(CASE WHEN owner_call THEN NULL ELSE auth.uid() END,e,trim(p_details->>'name'),p_details->>'category',trim(p_details->>'owner_name'),trim(p_details->>'phone'),trim(p_details->>'address'),
 nullif(p_details->>'latitude','')::double precision,nullif(p_details->>'longitude','')::double precision,trim(p_details->>'services'),trim(p_details->>'registration_reference'),CASE WHEN owner_call THEN 'invited' ELSE 'pending' END,c_id)
 RETURNING id INTO r_id;
 IF owner_call AND c_id IS NULL THEN
  INSERT INTO public.service_centres(name,category,owner_name,phone,address,latitude,longitude,services,subscription_start,subscription_end,subscription_status,payment_status)
  SELECT name,category,owner_name,phone,address,latitude,longitude,services,current_date,current_date,'suspended','pending'
  FROM public.centre_registration_requests WHERE id=r_id RETURNING id INTO c_id;
  UPDATE public.centre_registration_requests SET centre_id=c_id WHERE id=r_id;
 END IF;
 RETURN r_id;
END; $$;

CREATE OR REPLACE FUNCTION public.dormeds_review_centre_request(p_request uuid,p_approve boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.centre_registration_requests%rowtype; cid uuid; uid uuid;
BEGIN
 IF NOT public.dormeds_is_owner() THEN RAISE EXCEPTION 'Super Admin required'; END IF;
 SELECT * INTO r FROM public.centre_registration_requests WHERE id=p_request FOR UPDATE;
 IF NOT FOUND OR r.status NOT IN ('pending','invited') THEN RAISE EXCEPTION 'Pending request or invitation required'; END IF;
 IF p_approve IS NULL THEN RAISE EXCEPTION 'Decision required'; END IF;
 IF NOT p_approve THEN
  UPDATE public.centre_registration_requests SET status='rejected',reviewed_at=now() WHERE id=r.id; RETURN NULL;
 END IF;
 IF r.status<>'pending' THEN RAISE EXCEPTION 'Invitee must sign in and claim the invitation'; END IF;
 INSERT INTO public.service_centres(name,category,owner_name,phone,address,latitude,longitude,services,subscription_start,subscription_end,subscription_status,payment_status)
 VALUES(r.name,r.category,r.owner_name,r.phone,r.address,r.latitude,r.longitude,r.services,current_date,current_date,'suspended','pending')
 RETURNING id INTO cid;
 uid:=public.dormeds_assign_verified_centre_email(r.applicant_user_id,r.email,cid);
 IF uid IS DISTINCT FROM r.applicant_user_id THEN RAISE EXCEPTION 'Applicant identity has changed'; END IF;
 UPDATE public.centre_registration_requests SET status='approved',centre_id=cid,reviewed_at=now() WHERE id=r.id;
 RETURN cid;
END; $$;

CREATE OR REPLACE FUNCTION public.dormeds_claim_centre_invite()
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e text; r public.centre_registration_requests%rowtype;
BEGIN
 e:=public.dormeds_verified_email_applicant();
 SELECT * INTO r FROM public.centre_registration_requests WHERE email=e AND status='invited' FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM public.dormeds_assign_verified_centre_email(auth.uid(),e,r.centre_id);
 UPDATE public.centre_registration_requests SET applicant_user_id=auth.uid(),status='approved',reviewed_at=now() WHERE id=r.id;
 RETURN r.centre_id;
END; $$;

REVOKE ALL ON FUNCTION public.dormeds_centre_apply(jsonb,text,uuid),public.dormeds_review_centre_request(uuid,boolean),public.dormeds_claim_centre_invite() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.dormeds_centre_apply(jsonb,text,uuid),public.dormeds_review_centre_request(uuid,boolean),public.dormeds_claim_centre_invite() TO authenticated;

-- A linked active staff account can see its own centre record even before listing activation.
-- Existing listing/booking policies remain unchanged.
DROP POLICY IF EXISTS "approved centre reads own assignment" ON public.service_centres;
CREATE POLICY "approved centre reads own assignment" ON public.service_centres
FOR SELECT TO authenticated USING (
 auth_user_id=auth.uid()
 AND EXISTS(SELECT 1 FROM public.user_profiles p WHERE p.user_id=auth.uid() AND p.role='service_centre' AND p.status='active' AND p.centre_id=service_centres.id)
);

COMMIT;
