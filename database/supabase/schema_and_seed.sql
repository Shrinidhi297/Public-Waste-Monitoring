-- Phase 1 Supabase Storage setup. Run npm run migrate first. Only use npm run seed in development.
-- Tables, constraints and grants are managed exclusively by root migrations.
-- Do not automatically change the visibility of a bucket containing legacy photographs.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.schema_migrations WHERE version='017') THEN
    RAISE EXCEPTION 'Apply the root migrations before configuring storage';
  END IF;
  IF EXISTS (SELECT FROM storage.buckets WHERE id='waste-photos' AND public) THEN
    RAISE EXCEPTION 'Public legacy bucket detected. Plan a private copy and preserve legacy links before switching.';
  END IF;
  IF EXISTS (SELECT FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
    AND (coalesce(qual,'') || coalesce(with_check,'')) LIKE '%waste-photos%') THEN
    RAISE EXCEPTION 'Review existing storage policies before enabling signed access';
  END IF;
  INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
    VALUES('waste-photos','waste-photos',false,5242880,ARRAY['image/jpeg','image/png','image/webp'])
    ON CONFLICT(id) DO NOTHING;
END $$;
