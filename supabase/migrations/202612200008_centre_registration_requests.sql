BEGIN;
CREATE TABLE IF NOT EXISTS public.centre_registration_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 applicant_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 email text NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
 name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
 category text NOT NULL CHECK (category IN ('physio','lab')),
 owner_name text NOT NULL CHECK (length(trim(owner_name)) BETWEEN 1 AND 120),
 phone text NOT NULL CHECK (phone ~ '^[+]?[0-9]{10,15}$'),
 address text NOT NULL CHECK (length(trim(address)) BETWEEN 1 AND 500),
 latitude double precision CHECK (latitude BETWEEN -90 AND 90),
 longitude double precision CHECK (longitude BETWEEN -180 AND 180),
 services text CHECK (length(services)<=2000),
 registration_reference text CHECK (length(registration_reference)<=250),
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','invited','approved','rejected')),
 centre_id uuid REFERENCES public.service_centres(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 reviewed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS centre_request_one_active_email
 ON public.centre_registration_requests(lower(email)) WHERE status IN ('pending','invited','approved');
ALTER TABLE public.centre_registration_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.centre_registration_requests FROM anon, authenticated;
GRANT SELECT ON public.centre_registration_requests TO authenticated;
DROP POLICY IF EXISTS "Read own or owner centre applications" ON public.centre_registration_requests;
CREATE POLICY "Read own or owner centre applications" ON public.centre_registration_requests FOR SELECT TO authenticated
 USING (applicant_user_id=auth.uid() OR public.dormeds_is_owner());

CREATE OR REPLACE FUNCTION public.dormeds_verified_google_applicant()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e text;
BEGIN
 IF auth.uid() IS NULL OR public.dormeds_is_owner() OR public.dormeds_profile_role() IS DISTINCT FROM 'customer' THEN
  RAISE EXCEPTION 'A dedicated active Google applicant account is required';
 END IF;
 SELECT lower(u.email) INTO e FROM auth.users u WHERE u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL
 AND EXISTS(SELECT 1 FROM auth.identities i WHERE i.user_id=u.id AND i.provider='google'
 AND lower(i.identity_data->>'email')=lower(u.email) AND i.identity_data->>'email_verified'='true');
 IF e IS NULL THEN RAISE EXCEPTION 'Sign in with a verified Google account first'; END IF;
 IF EXISTS(SELECT 1 FROM public.physio_bookings WHERE customer_id=auth.uid())
 OR EXISTS(SELECT 1 FROM public.lab_bookings WHERE customer_id=auth.uid()) THEN
  RAISE EXCEPTION 'Use a separate Google account without patient bookings';
 END IF;
 RETURN e;
END; $$;
REVOKE ALL ON FUNCTION public.dormeds_verified_google_applicant() FROM PUBLIC,anon,authenticated;

-- Applicant sends only a request. Owner can create an invitation for a verified email that has not yet signed in.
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
  e:=public.dormeds_verified_google_applicant();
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
 uid:=public.dormeds_approve_google_staff(r.email,'service_centre',NULL,cid);
 IF uid IS DISTINCT FROM r.applicant_user_id THEN RAISE EXCEPTION 'Applicant identity has changed'; END IF;
 UPDATE public.centre_registration_requests SET status='approved',centre_id=cid,reviewed_at=now() WHERE id=r.id;
 RETURN cid;
END; $$;

CREATE OR REPLACE FUNCTION public.dormeds_claim_centre_invite()
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e text; r public.centre_registration_requests%rowtype;
BEGIN
 e:=public.dormeds_verified_google_applicant();
 SELECT * INTO r FROM public.centre_registration_requests WHERE email=e AND status='invited' FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.user_profiles WHERE user_id=auth.uid() AND role='customer' AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active applicant required'; END IF;
 UPDATE public.service_centres SET auth_user_id=auth.uid() WHERE id=r.centre_id AND auth_user_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Centre is no longer available'; END IF;
 UPDATE public.user_profiles SET role='service_centre',centre_id=r.centre_id,admin_role=NULL,updated_at=now() WHERE user_id=auth.uid();
 UPDATE public.centre_registration_requests SET applicant_user_id=auth.uid(),status='approved',reviewed_at=now() WHERE id=r.id;
 RETURN r.centre_id;
END; $$;

-- Listing activation is separate from role approval; never fabricate a paid status.
CREATE OR REPLACE FUNCTION public.dormeds_set_centre_listing(p_centre uuid,p_active boolean,p_until date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT public.dormeds_is_owner() THEN RAISE EXCEPTION 'Super Admin required'; END IF;
 IF p_active IS NULL OR (p_active AND (p_until IS NULL OR p_until<current_date)) THEN RAISE EXCEPTION 'Valid expiry date required'; END IF;
 UPDATE public.service_centres c SET subscription_status=CASE WHEN p_active THEN 'active' ELSE 'suspended' END,
 subscription_start=CASE WHEN p_active THEN current_date ELSE c.subscription_start END,
 subscription_end=CASE WHEN p_active THEN p_until ELSE c.subscription_end END
 WHERE c.id=p_centre AND (NOT p_active OR EXISTS(SELECT 1 FROM public.user_profiles u WHERE u.user_id=c.auth_user_id AND u.role='service_centre' AND u.status='active' AND u.centre_id=c.id));
 IF NOT FOUND THEN RAISE EXCEPTION 'Approved linked centre required'; END IF;
END; $$;

REVOKE ALL ON FUNCTION public.dormeds_centre_apply(jsonb,text,uuid),public.dormeds_review_centre_request(uuid,boolean),public.dormeds_claim_centre_invite(),public.dormeds_set_centre_listing(uuid,boolean,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.dormeds_centre_apply(jsonb,text,uuid),public.dormeds_review_centre_request(uuid,boolean),public.dormeds_claim_centre_invite(),public.dormeds_set_centre_listing(uuid,boolean,date) TO authenticated;
COMMIT;
