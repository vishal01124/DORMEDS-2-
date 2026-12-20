BEGIN;

CREATE OR REPLACE FUNCTION public.dormeds_approve_email_staff(
 p_email text, p_role text, p_admin_role text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT public.dormeds_is_owner() THEN
  RAISE EXCEPTION 'Super Admin permission required';
 END IF;
 IF p_role IS NULL OR p_role NOT IN ('pharmacy','delivery','admin') THEN
  RAISE EXCEPTION 'Invalid staff role';
 END IF;
 IF p_role='admin' AND coalesce(p_admin_role,'') NOT IN ('support','counsellor') THEN
  RAISE EXCEPTION 'Invalid admin permission';
 END IF;
 SELECT u.id INTO uid FROM auth.users u
 WHERE lower(u.email)=lower(trim(p_email)) AND u.email_confirmed_at IS NOT NULL;
 IF uid IS NULL THEN RAISE EXCEPTION 'Register and verify this email first'; END IF;
 IF EXISTS(SELECT 1 FROM public.app_admins WHERE user_id=uid) THEN
  RAISE EXCEPTION 'Owner account cannot be converted';
 END IF;
 PERFORM 1 FROM public.user_profiles WHERE user_id=uid AND role='customer' AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'An active account without a staff role is required'; END IF;
 IF EXISTS(SELECT 1 FROM public.physio_bookings WHERE customer_id=uid)
 OR EXISTS(SELECT 1 FROM public.lab_bookings WHERE customer_id=uid)
 OR EXISTS(SELECT 1 FROM public.centre_registration_requests
   WHERE (applicant_user_id=uid OR lower(email)=lower(trim(p_email))) AND status IN ('pending','invited','approved'))
 THEN RAISE EXCEPTION 'Use a dedicated staff email without patient bookings or centre requests'; END IF;
 UPDATE public.user_profiles SET role=p_role,centre_id=NULL,
  admin_role=CASE WHEN p_role='admin' THEN p_admin_role END,updated_at=now()
 WHERE user_id=uid;
 RETURN uid;
END;
$$;
REVOKE ALL ON FUNCTION public.dormeds_approve_email_staff(text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.dormeds_approve_email_staff(text,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.dormeds_approve_google_staff(text,text,text,uuid) FROM PUBLIC,anon,authenticated;
COMMIT;
