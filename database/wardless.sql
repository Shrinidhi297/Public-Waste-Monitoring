-- Separate installation for the original text-ID database only. Never run the legacy schema script.
-- Replace the two placeholders with the trusted Clerk issuer and frontend origin before installation.
BEGIN;
CREATE SCHEMA pwm_wardless;
REVOKE ALL ON SCHEMA pwm_wardless FROM PUBLIC;
CREATE TABLE pwm_wardless.history(report_id text NOT NULL, changed_at timestamptz DEFAULT clock_timestamp(), actor_id text NOT NULL, prior_row jsonb NOT NULL);
CREATE TABLE pwm_wardless.cycles(report_id text PRIMARY KEY, cycle int DEFAULT 0, rating int, notes text);
CREATE TABLE pwm_wardless.ratings(report_id text,cycle int,rating int,notes text,PRIMARY KEY(report_id,cycle));
CREATE TABLE pwm_wardless.receipts(subject text, request_key text, report_id text, request jsonb, PRIMARY KEY(subject, request_key));
-- Guest submissions create no profile. Keep JPEG bytes out of public report rows.
CREATE TABLE pwm_wardless.guest_photos (
  request_id uuid PRIMARY KEY, report_id text NOT NULL UNIQUE, image bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION public.pwm_guest_report_v1(payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  key_id uuid := (payload->>'idempotency_key')::uuid;
  rid text := gen_random_uuid()::text;
  number text;
  jpeg bytea;
BEGIN
  IF key_id IS NULL OR NOT coalesce(length(payload->>'image') BETWEEN 4 AND 699052,false)
    OR NOT coalesce(length(trim(payload->>'description')) BETWEEN 1 AND 2000,false)
    OR NOT coalesce(length(trim(payload->>'address_description')) BETWEEN 1 AND 500,false)
    OR NOT coalesce((payload->>'latitude')::numeric BETWEEN -90 AND 90,false)
    OR NOT coalesce((payload->>'longitude')::numeric BETWEEN -180 AND 180,false)
    OR NOT coalesce(payload->>'priority' IN ('low','medium','high','urgent'),false)
  THEN RAISE invalid_parameter_value; END IF;
  jpeg := decode(payload->>'image','base64');
  IF octet_length(jpeg)>524288 OR substring(jpeg from 1 for 3)<>decode('ffd8ff','hex')
    OR right(encode(substring(jpeg from octet_length(jpeg)-1),'hex'),4)<>'ffd9'
  THEN RAISE invalid_parameter_value; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pwm-guest-submit',0));
  SELECT w.report_number INTO number FROM pwm_wardless.guest_photos p
    JOIN waste_reports w ON w.id=p.report_id WHERE p.request_id=key_id;
  IF FOUND THEN RETURN jsonb_build_object('report_number',number); END IF;
  IF (SELECT count(*) FROM pwm_wardless.guest_photos WHERE created_at>now()-interval '1 minute')>=60
  THEN RAISE SQLSTATE 'PT429' USING MESSAGE='Try again in a minute'; END IF;
  number:='WR-'||rid;
  INSERT INTO waste_reports(id,report_number,reporter_id,reporter_name,category_id,category_name,
     latitude,longitude,address_description,description,priority,photo_url)
    SELECT rid,number,NULL,'Guest',id,name,(payload->>'latitude')::numeric,(payload->>'longitude')::numeric,
     trim(payload->>'address_description'),trim(payload->>'description'),payload->>'priority','guest/'||rid
    FROM waste_categories WHERE id=payload->>'category_id' AND is_active;
  IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
  INSERT INTO pwm_wardless.guest_photos(request_id,report_id,image) VALUES(key_id,rid,jpeg);
  INSERT INTO report_status_history(report_id,new_status,reason) VALUES(rid,'submitted','Guest report');
  INSERT INTO notifications(recipient_id,recipient_role,report_id,title,message)
    SELECT id,role,rid,number,'Guest report' FROM profiles WHERE is_active AND role='admin';
  RETURN jsonb_build_object('report_number',number);
END $$;
REVOKE ALL ON FUNCTION public.pwm_guest_report_v1(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pwm_guest_report_v1(jsonb) TO anon;
CREATE FUNCTION public.pwm_wardless_v1(action text, payload jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  claims jsonb:=auth.jwt(); actor profiles%ROWTYPE; r waste_reports%ROWTYPE;
  a collection_assignments%ROWTYPE; c collection_records%ROWTYPE;
  rid text:=payload->>'report_id'; target text:=split_part(action,'/',3);
  prior text; reason text:=trim(coalesce(payload->>'reason',''));
  result jsonb; is_admin boolean; photo text; receipt pwm_wardless.receipts%ROWTYPE;
BEGIN
  IF action IS NULL THEN RAISE invalid_parameter_value; END IF;
  IF action='health' THEN
    PERFORM id, category_id, proof_photo_url, audit_trail FROM waste_reports LIMIT 0;
    RETURN to_jsonb(EXISTS(SELECT FROM storage.buckets WHERE id='pwm-wardless' AND NOT public));
  END IF;
  IF claims->>'iss' IS DISTINCT FROM 'REPLACE_CLERK_ISSUER'
    OR claims->>'azp' IS DISTINCT FROM 'REPLACE_FRONTEND_ORIGIN'
    OR claims->>'role' IS DISTINCT FROM 'authenticated'
    OR coalesce(claims->>'sid','')='' OR coalesce(claims->>'sub','')='' OR claims->>'sts'='pending'
  THEN RAISE insufficient_privilege; END IF;

  SELECT * INTO actor FROM profiles WHERE clerk_user_id=claims->>'sub' FOR UPDATE;
  IF NOT FOUND THEN
    IF action='profile' THEN RETURN 'null'; END IF;
    IF action<>'POST /reports/sync-profile' THEN RAISE insufficient_privilege; END IF;
    INSERT INTO profiles(clerk_user_id,email,full_name,role)
    VALUES(claims->>'sub', coalesce(nullif(claims->>'email',''),'user_'||(claims->>'sub')||'@publicwaste.local'),
      left(coalesce(nullif(claims->>'name',''),nullif(payload->>'fullName',''),'Citizen'),100),'citizen')
    ON CONFLICT(clerk_user_id) DO NOTHING;
    SELECT * INTO STRICT actor FROM profiles WHERE clerk_user_id=claims->>'sub';
  END IF;
  IF actor.is_active IS NOT TRUE OR actor.role NOT IN ('admin','citizen') THEN RAISE insufficient_privilege; END IF;
  is_admin:=actor.role='admin';
  IF is_admin AND coalesce((claims->'fva'->>1)::int,-1)<0 THEN RAISE insufficient_privilege; END IF;
  IF action IN ('profile','POST /reports/sync-profile') THEN
    IF action='POST /reports/sync-profile' THEN
      UPDATE profiles SET full_name=left(coalesce(nullif(claims->>'name',''),nullif(payload->>'fullName',''),full_name),100),
        email=coalesce(nullif(claims->>'email',''),email)
      WHERE id=actor.id RETURNING * INTO actor;
    END IF;
    RETURN jsonb_build_object('id',actor.id,'role',actor.role,'full_name',actor.full_name,'is_active',actor.is_active);
  END IF;
  IF action='GET /reports/board' THEN
    SELECT coalesce(jsonb_agg((jsonb_build_object('id',w.id,'report_number',w.report_number,'reporter_id',w.reporter_id,'category_id',w.category_id,
        'category_name',w.category_name,'latitude',w.latitude,'longitude',w.longitude,'address_description',w.address_description,
        'description',w.description,'photo_url',CASE WHEN is_admin AND w.photo_url='guest/'||w.id THEN
          (SELECT 'data:image/jpeg;base64,'||replace(encode(g.image,'base64'),chr(10),'') FROM pwm_wardless.guest_photos g WHERE g.report_id=w.id)
          ELSE w.photo_url END,'status',w.status,'priority',w.priority,'ui_state',w.ui_state,
        'proof_photo_url',w.proof_photo_url,'proof_submitted_at',w.proof_submitted_at,'verified_at',w.verified_at,
        'verification_notes',w.verification_notes,'resolved_at',w.resolved_at,'created_at',w.created_at,'updated_at',w.updated_at)) ||
      jsonb_build_object('assignment_id',x.id,'scheduled_date',x.scheduled_date,'assignment_status',x.status,
        'record_id',y.id,'verification_status',y.verification_status,'rating',f.rating,
        'reopened_count',coalesce(f.cycle,0),'audit_trail',CASE WHEN is_admin THEN w.audit_trail ELSE '[]'::jsonb END,
        'driver_name',CASE WHEN is_admin THEN w.driver_name END,
        'proof_notes',CASE WHEN is_admin THEN w.proof_notes END)
      ORDER BY w.created_at DESC),'[]') INTO result
    FROM waste_reports w LEFT JOIN LATERAL
      (SELECT * FROM collection_assignments WHERE report_id=w.id AND status<>'cancelled'
       AND w.status IN ('assigned','in_progress','completed','resolved') ORDER BY created_at DESC,id DESC LIMIT 1) x ON true
    LEFT JOIN collection_records y ON y.assignment_id=x.id
    LEFT JOIN pwm_wardless.cycles f ON f.report_id=w.id
    WHERE w.deleted_at IS NULL AND (is_admin OR w.reporter_id=actor.id);
    RETURN result;
  ELSIF action='GET /notifications' THEN
    SELECT jsonb_build_object('notifications',coalesce(jsonb_agg(n ORDER BY n.created_at DESC),'[]'),
      'unread_count',count(*) FILTER (WHERE NOT n.is_read)) INTO result FROM notifications n WHERE n.recipient_id=actor.id;
    RETURN result;
  ELSIF action='PATCH /notifications/read-all' OR action ~ '^PATCH /notifications/[^/]+/read$' THEN
    UPDATE notifications SET is_read=true,read_at=now() WHERE recipient_id=actor.id AND (id=target OR action='PATCH /notifications/read-all');
    RETURN '{}';
  ELSIF action='GET /assignments/options' AND is_admin THEN
    RETURN jsonb_build_object('operators',(SELECT coalesce(jsonb_agg(o),'[]') FROM
      (SELECT id,full_name FROM profiles WHERE role='admin' AND is_active) o),
      'vehicles',(SELECT coalesce(jsonb_agg(v),'[]') FROM
      (SELECT id,vehicle_number,assigned_driver_id FROM collection_vehicles WHERE status='available') v));
  ELSIF action='POST /reports/check-duplicate' THEN
    RETURN jsonb_build_object('is_duplicate',EXISTS(SELECT FROM waste_reports WHERE deleted_at IS NULL
      AND status NOT IN ('resolved','rejected') AND created_at>now()-interval '48 hours'
      AND category_id=payload->>'category_id' AND
      (latitude-(payload->>'latitude')::float)^2+((longitude-(payload->>'longitude')::float)*cos(radians(latitude)))^2 < (50.0/111320)^2));
  END IF;

  IF action='POST /reports' THEN
    photo:=payload->>'photo_url';
    IF coalesce(payload->>'idempotency_key','')='' OR coalesce(trim(payload->>'address_description'),'')=''
       OR coalesce(trim(payload->>'description'),'')='' OR photo IS NULL
       OR split_part(photo,'/',1)<>'reports' OR split_part(photo,'/',2)<>actor.id
       OR NOT EXISTS(SELECT FROM storage.objects WHERE bucket_id='pwm-wardless' AND name=photo)
    THEN RAISE invalid_parameter_value; END IF;
    rid:=gen_random_uuid()::text;
    INSERT INTO pwm_wardless.receipts VALUES(actor.id,payload->>'idempotency_key',rid,payload) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
      SELECT * INTO STRICT receipt FROM pwm_wardless.receipts WHERE subject=actor.id AND request_key=payload->>'idempotency_key';
      IF receipt.request<>payload THEN RAISE unique_violation; END IF;
      RETURN (SELECT jsonb_build_object('id',id,'report_number',report_number) FROM waste_reports WHERE id=receipt.report_id);
    END IF;
    INSERT INTO waste_reports(id,report_number,reporter_id,reporter_name,category_id,category_name,latitude,longitude,address_description,description,photo_url,priority)
      SELECT rid,'WR-'||rid,actor.id,actor.full_name,id,name,(payload->>'latitude')::numeric,(payload->>'longitude')::numeric,
        payload->>'address_description',payload->>'description',photo,coalesce(payload->>'priority','medium')
      FROM waste_categories WHERE id=payload->>'category_id' AND is_active RETURNING * INTO r;
    IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
  ELSE
    IF action ~ '^(POST|PATCH|DELETE) /reports/' THEN rid:=target;
    ELSIF is_admin AND action ~ '^PATCH /assignments/[^/]+/(start|complete)$' THEN
      SELECT report_id INTO rid FROM collection_assignments WHERE id=target;
    ELSIF is_admin AND action ~ '^PATCH /verification/[^/]+/(approve|reject)$' THEN
      SELECT x.report_id INTO rid FROM collection_records y JOIN collection_assignments x ON x.id=y.assignment_id WHERE y.id=target;
    ELSIF action<>'POST /assignments' OR NOT is_admin THEN RAISE insufficient_privilege; END IF;
    SELECT * INTO r FROM waste_reports WHERE id=rid AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND OR (NOT is_admin AND r.reporter_id IS DISTINCT FROM actor.id) THEN RAISE insufficient_privilege; END IF;
    prior:=r.status;
    INSERT INTO pwm_wardless.history(report_id,actor_id,prior_row) VALUES(rid,actor.id,to_jsonb(r));
    SELECT * INTO a FROM collection_assignments WHERE report_id=rid AND status<>'cancelled' ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE;
    SELECT * INTO c FROM collection_records WHERE assignment_id=a.id;
    IF action='POST /reports/'||rid||'/feedback' AND prior='resolved' AND r.reporter_id=actor.id AND (payload->>'rating')::int BETWEEN 1 AND 5 THEN
      INSERT INTO pwm_wardless.cycles(report_id,rating,notes) VALUES(rid,(payload->>'rating')::int,payload->>'comments')
        ON CONFLICT(report_id) DO UPDATE SET rating=excluded.rating,notes=excluded.notes;
      INSERT INTO pwm_wardless.ratings SELECT * FROM pwm_wardless.cycles WHERE report_id=rid
        ON CONFLICT(report_id,cycle) DO UPDATE SET rating=excluded.rating,notes=excluded.notes;
      RETURN '{}';
    ELSIF action='POST /reports/'||rid||'/reopen' AND prior='resolved' AND r.reporter_id=actor.id AND reason<>'' THEN
      INSERT INTO pwm_wardless.cycles(report_id,cycle) VALUES(rid,1)
        ON CONFLICT(report_id) DO UPDATE SET cycle=pwm_wardless.cycles.cycle+1,rating=NULL,notes=NULL;
      r.status:='submitted'; r.ui_state:='Reported'; r.resolved_at:=NULL; r.verified_at:=NULL;
      r.proof_photo_url:=NULL; r.driver_id:=NULL; r.driver_name:=NULL; r.proof_notes:=NULL; r.proof_submitted_at:=NULL; r.verification_notes:=NULL;
    ELSIF NOT is_admin THEN RAISE insufficient_privilege;
    ELSIF action='PATCH /reports/'||rid||'/status' AND prior IN ('submitted','verified') AND payload->>'status'='rejected' AND reason<>'' THEN
      r.status:='rejected'; r.verification_notes:=reason;
    ELSIF action='DELETE /reports/'||rid AND prior IN ('submitted','verified','resolved','rejected') THEN
      r.deleted_at:=now(); reason:='Archived';
    ELSIF action='POST /assignments' AND (prior IN ('submitted','verified')
      OR (prior='assigned' AND a.id=payload->>'replace_assignment_id' AND a.status='assigned')
      OR (prior='in_progress' AND c.verification_status='rejected' AND c.id=payload->>'rejected_record_id')) THEN
      SELECT id,full_name INTO STRICT r.driver_id,r.driver_name FROM profiles WHERE id=payload->>'driver_id' AND role='admin' AND is_active;
      PERFORM id FROM collection_vehicles WHERE id=payload->>'vehicle_id' AND status='available'
        AND (assigned_driver_id IS NULL OR assigned_driver_id=r.driver_id) FOR UPDATE;
      IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
      IF prior='assigned' THEN UPDATE collection_assignments SET status='cancelled' WHERE id=a.id; END IF;
      INSERT INTO collection_assignments(assignment_code,report_id,driver_id,vehicle_id,assigned_by,scheduled_date,notes)
      VALUES('AS-'||gen_random_uuid(),rid,r.driver_id,payload->>'vehicle_id',actor.id,coalesce((payload->>'scheduled_date')::date,current_date),payload->>'notes');
      r.status:='assigned'; r.ui_state:='Assigned'; r.proof_photo_url:=NULL; r.proof_notes:=NULL; r.proof_submitted_at:=NULL; r.verification_notes:=NULL;
    ELSIF action='PATCH /assignments/'||a.id||'/start' AND prior='assigned' AND a.status='assigned' THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('driver:'||a.driver_id,0));
      PERFORM pg_advisory_xact_lock(hashtextextended('vehicle:'||a.vehicle_id,0));
      IF EXISTS(SELECT FROM collection_assignments WHERE status='in_progress' AND (vehicle_id=a.vehicle_id OR driver_id=a.driver_id)) THEN RAISE unique_violation; END IF;
      UPDATE collection_assignments SET status='in_progress',started_at=now() WHERE id=a.id;
      r.status:='in_progress';
    ELSIF action='PATCH /assignments/'||a.id||'/complete' AND prior='in_progress' AND a.status='in_progress' THEN
      photo:=payload->>'after_photo_url';
      IF photo IS NULL OR split_part(photo,'/',1)<>'evidence' OR split_part(photo,'/',2)<>actor.id OR split_part(photo,'/',3)<>a.id
         OR NOT EXISTS(SELECT FROM storage.objects WHERE bucket_id='pwm-wardless' AND name=photo) THEN RAISE invalid_parameter_value; END IF;
      INSERT INTO collection_records(assignment_id,before_photo_url,after_photo_url,driver_notes) VALUES(a.id,r.photo_url,photo,payload->>'driver_notes');
      UPDATE collection_assignments SET status='completed',completed_at=now() WHERE id=a.id;
      r.proof_photo_url:=photo; r.proof_notes:=payload->>'driver_notes'; r.proof_submitted_at:=now(); r.ui_state:='Proof uploaded';
    ELSIF c.verification_status='pending' AND prior IN ('in_progress','completed') AND
        action IN ('PATCH /verification/'||c.id||'/approve','PATCH /verification/'||c.id||'/reject') THEN
      IF action LIKE '%/approve' THEN
        c.verification_status:='approved'; r.status:='resolved'; r.ui_state:='Verified'; r.resolved_at:=now(); reason:=payload->>'notes';
      ELSE
        IF reason='' THEN RAISE invalid_parameter_value; END IF;
        c.verification_status:='rejected'; r.status:='in_progress'; r.ui_state:='Assigned';
      END IF;
      r.verification_notes:=reason; r.verified_at:=now();
      UPDATE collection_records SET verification_status=c.verification_status,verified_by=actor.id,verified_at=now(),supervisor_notes=reason WHERE id=c.id;
    ELSE RAISE unique_violation; END IF;
  END IF;
  reason:=coalesce(nullif(reason,''),r.ui_state);
  INSERT INTO report_status_history(report_id,previous_status,new_status,changed_by,reason) VALUES(rid,prior,r.status,actor.id,reason);
  UPDATE waste_reports SET status=r.status,ui_state=r.ui_state,updated_at=now(),driver_id=r.driver_id,driver_name=r.driver_name,
    proof_photo_url=r.proof_photo_url,proof_notes=r.proof_notes,proof_submitted_at=r.proof_submitted_at,
    verification_notes=r.verification_notes,verified_at=r.verified_at,resolved_at=r.resolved_at,deleted_at=r.deleted_at,
    audit_trail=coalesce(audit_trail,'[]'::jsonb)||jsonb_build_array(jsonb_build_object('timestamp',now(),'action',reason,'actor_name',actor.full_name,'actor_role',actor.role))
    WHERE id=rid;
  INSERT INTO notifications(recipient_id,recipient_role,report_id,title,message)
    SELECT id,role,rid,r.report_number,reason FROM profiles WHERE is_active AND (role='admin' OR id=r.reporter_id);
  RETURN jsonb_build_object('id',rid,'report_number',r.report_number,'status',r.status);
END $$;
REVOKE ALL ON FUNCTION public.pwm_wardless_v1(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pwm_wardless_v1(text,jsonb) TO anon,authenticated;
-- The private bucket must be created separately using Supabase Storage.
CREATE FUNCTION pwm_wardless.photo_allowed(object_name text, uploading boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
 SELECT EXISTS(
   SELECT FROM profiles p WHERE p.clerk_user_id=auth.jwt()->>'sub' AND p.is_active
     AND auth.jwt()->>'iss'='REPLACE_CLERK_ISSUER' AND auth.jwt()->>'azp'='REPLACE_FRONTEND_ORIGIN'
     AND auth.jwt()->>'role'='authenticated' AND coalesce(auth.jwt()->>'sid','')<>''
     AND coalesce(auth.jwt()->>'sts','')<>'pending'
     AND (p.role='citizen' OR (p.role='admin' AND (auth.jwt()->'fva'->>1)::int>=0))
     AND CASE WHEN uploading THEN
       split_part(object_name,'/',2)=p.id AND
       (object_name ~ '^reports/[A-Za-z0-9_-]+/[a-f0-9-]{36}[.](jpg|webp|png)$' OR
        (p.role='admin' AND object_name ~ '^evidence/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[a-f0-9-]{36}[.](jpg|webp|png)$'
         AND EXISTS(SELECT FROM collection_assignments WHERE id=split_part(object_name,'/',3) AND status='in_progress')))
     ELSE EXISTS(SELECT FROM waste_reports w WHERE w.deleted_at IS NULL AND
       (w.reporter_id=p.id OR p.role='admin') AND object_name IN (w.photo_url,w.proof_photo_url))
     END
 )
$$;
REVOKE ALL ON FUNCTION pwm_wardless.photo_allowed(text,boolean) FROM PUBLIC;
GRANT USAGE ON SCHEMA pwm_wardless TO authenticated;
GRANT EXECUTE ON FUNCTION pwm_wardless.photo_allowed(text,boolean) TO authenticated;
CREATE POLICY pwm_wardless_insert ON storage.objects FOR INSERT TO authenticated
 WITH CHECK(bucket_id='pwm-wardless' AND pwm_wardless.photo_allowed(name,true));
CREATE POLICY pwm_wardless_read ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='pwm-wardless' AND pwm_wardless.photo_allowed(name,false));
COMMIT;
