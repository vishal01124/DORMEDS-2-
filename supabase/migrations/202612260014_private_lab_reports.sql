BEGIN;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('dormeds-lab-reports','dormeds-lab-reports',false,5242880,ARRAY['application/pdf'])
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id='dormeds-lab-reports'
  AND public=false AND file_size_limit=5242880 AND allowed_mime_types=ARRAY['application/pdf'])
 THEN RAISE EXCEPTION 'Check existing lab reports bucket configuration'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.dormeds_lab_report_access(object_name text,writing boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND object_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]pdf$'
 AND EXISTS (
  SELECT 1 FROM public.lab_bookings b
  JOIN public.service_centres c ON c.id=b.centre_id
  WHERE b.id::text=split_part(object_name,'/',1) AND b.status='completed' AND c.category='lab'
  AND (
   (NOT writing AND (public.dormeds_is_owner() OR
     (b.customer_id=auth.uid() AND public.dormeds_profile_role() IN ('customer','service_centre'))))
   OR public.dormeds_centre_authorized(b.centre_id)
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

CREATE POLICY dm_lab_read ON storage.objects FOR SELECT TO authenticated
 USING (bucket_id='dormeds-lab-reports' AND public.dormeds_lab_report_access(name,false));
CREATE POLICY dm_lab_write ON storage.objects FOR INSERT TO authenticated
 WITH CHECK (bucket_id='dormeds-lab-reports' AND public.dormeds_lab_report_access(name,true));

-- Constrain broad policies on other buckets without granting new access there.
CREATE POLICY dm_lab_read_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING (bucket_id<>'dormeds-lab-reports' OR public.dormeds_lab_report_access(name,false));
CREATE POLICY dm_lab_write_guard ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK (bucket_id<>'dormeds-lab-reports' OR public.dormeds_lab_report_access(name,true));
CREATE POLICY dm_lab_no_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING (bucket_id<>'dormeds-lab-reports') WITH CHECK (bucket_id<>'dormeds-lab-reports');
CREATE POLICY dm_lab_no_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING (bucket_id<>'dormeds-lab-reports');
CREATE POLICY dm_lab_no_anon ON storage.objects AS RESTRICTIVE FOR ALL TO anon
 USING (bucket_id<>'dormeds-lab-reports') WITH CHECK (bucket_id<>'dormeds-lab-reports');
COMMIT;