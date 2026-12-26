-- Apply manually after migrations 012–015. Also creates the private bucket if 014 was not applied.
BEGIN;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('dormeds-lab-reports','dormeds-lab-reports',false,5242880,ARRAY['application/pdf','image/jpeg','image/png'])
ON CONFLICT (id) DO NOTHING;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id='dormeds-lab-reports' AND public=false)
 THEN RAISE EXCEPTION 'Lab report bucket must be private'; END IF;
END $$;
UPDATE storage.buckets SET file_size_limit=5242880,allowed_mime_types=ARRAY['application/pdf','image/jpeg','image/png']
WHERE id='dormeds-lab-reports' AND public=false;

-- New objects: booking UUID / booked service UUID (or single for legacy single-test bookings) / report UUID.ext.
-- Legacy booking-level PDFs remain readable but cannot be overwritten or removed here.
CREATE OR REPLACE FUNCTION public.dormeds_lab_report_access(object_name text,writing boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
 SELECT 1 FROM public.lab_bookings b JOIN public.service_centres c ON c.id=b.centre_id
 WHERE b.id::text=split_part(object_name,'/',1) AND c.category='lab'
 AND (
  (NOT writing AND object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]pdf$')
  OR (
   object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(single|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](pdf|jpg|png)$'
   AND (
    (split_part(object_name,'/',2)='single' AND (b.test_items IS NULL OR b.test_items='[]'::jsonb))
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b.test_items)='array' THEN b.test_items ELSE '[]'::jsonb END) item
     WHERE item->>'service_id'=split_part(object_name,'/',2))
   )
  )
 )
 AND (
  (writing AND b.status IN ('accepted','completed') AND public.dormeds_centre_authorized(b.centre_id))
  OR (NOT writing AND (public.dormeds_is_owner() OR public.dormeds_centre_authorized(b.centre_id)
     OR (b.customer_id=auth.uid() AND public.dormeds_profile_role() IN ('customer','service_centre'))))
 )
 );
$$;
REVOKE ALL ON FUNCTION public.dormeds_lab_report_access(text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.dormeds_lab_report_access(text,boolean) TO authenticated;

DROP POLICY IF EXISTS dm_lab_read ON storage.objects;
DROP POLICY IF EXISTS dm_lab_write ON storage.objects;
DROP POLICY IF EXISTS dm_lab_read_guard ON storage.objects;
DROP POLICY IF EXISTS dm_lab_write_guard ON storage.objects;
DROP POLICY IF EXISTS dm_lab_no_update ON storage.objects;
DROP POLICY IF EXISTS dm_lab_no_delete ON storage.objects;
DROP POLICY IF EXISTS dm_lab_no_anon ON storage.objects;
DROP POLICY IF EXISTS dm_lab_delete ON storage.objects;
DROP POLICY IF EXISTS dm_lab_delete_guard ON storage.objects;

CREATE POLICY dm_lab_read ON storage.objects FOR SELECT TO authenticated
 USING (bucket_id='dormeds-lab-reports' AND public.dormeds_lab_report_access(name,false));
CREATE POLICY dm_lab_write ON storage.objects FOR INSERT TO authenticated
 WITH CHECK (bucket_id='dormeds-lab-reports' AND public.dormeds_lab_report_access(name,true));
CREATE POLICY dm_lab_delete ON storage.objects FOR DELETE TO authenticated
 USING (bucket_id='dormeds-lab-reports' AND public.dormeds_lab_report_access(name,true));
CREATE POLICY dm_lab_read_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING (bucket_id<>'dormeds-lab-reports' OR public.dormeds_lab_report_access(name,false));
CREATE POLICY dm_lab_write_guard ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK (bucket_id<>'dormeds-lab-reports' OR public.dormeds_lab_report_access(name,true));
CREATE POLICY dm_lab_delete_guard ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING (bucket_id<>'dormeds-lab-reports' OR public.dormeds_lab_report_access(name,true));
CREATE POLICY dm_lab_no_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING (bucket_id<>'dormeds-lab-reports') WITH CHECK (bucket_id<>'dormeds-lab-reports');
CREATE POLICY dm_lab_no_anon ON storage.objects AS RESTRICTIVE FOR ALL TO anon
 USING (bucket_id<>'dormeds-lab-reports') WITH CHECK (bucket_id<>'dormeds-lab-reports');

-- Idempotent notification receipt, no browser access. Only notify for an existing uploaded object.
CREATE TABLE IF NOT EXISTS public.lab_report_notification_receipts (
 object_path text PRIMARY KEY, notified_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lab_report_notification_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lab_report_notification_receipts FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.dormeds_notify_lab_report(p_path text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.lab_bookings%rowtype; test_label text;
BEGIN
 IF NOT coalesce(public.dormeds_lab_report_access(p_path,true),false) OR NOT EXISTS (
  SELECT 1 FROM storage.objects o WHERE o.bucket_id='dormeds-lab-reports' AND o.name=p_path
 ) THEN RAISE EXCEPTION 'Report not available for notification'; END IF;
 SELECT * INTO b FROM public.lab_bookings WHERE id::text=split_part(p_path,'/',1);
 IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;
 IF split_part(p_path,'/',2)='single' THEN test_label=b.test_name;
 ELSE SELECT item->>'name' INTO test_label
 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b.test_items)='array' THEN b.test_items ELSE '[]'::jsonb END) item
 WHERE item->>'service_id'=split_part(p_path,'/',2) LIMIT 1;
 END IF;
 INSERT INTO public.lab_report_notification_receipts(object_path) VALUES(p_path) ON CONFLICT DO NOTHING;
 IF FOUND THEN
  INSERT INTO public.user_notifications(user_id,title,body)
  VALUES(b.customer_id,'Lab report available','A report for '||coalesce(test_label,'your booked test')||' is available for booking '||b.booking_code||'. Open My Lab Reports.');
 END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.dormeds_notify_lab_report(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.dormeds_notify_lab_report(text) TO authenticated;
COMMIT;
