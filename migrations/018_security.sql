-- Apply using the migration owner. Grant group membership to dedicated logins separately.
DO $$
BEGIN
 IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='pwm_runtime') THEN CREATE ROLE pwm_runtime NOLOGIN; END IF;
 IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='pwm_worker') THEN CREATE ROLE pwm_worker NOLOGIN; END IF;
 IF EXISTS (SELECT FROM pg_roles WHERE rolname IN ('pwm_runtime','pwm_worker') AND (rolsuper OR rolbypassrls OR rolcanlogin)) THEN
   RAISE EXCEPTION 'Unsafe app group role';
 END IF;
END $$;
CREATE TABLE security_limits(bucket text PRIMARY KEY, hits integer NOT NULL, expires_at timestamptz NOT NULL);
CREATE INDEX security_limits_expiry ON security_limits(expires_at);
GRANT INSERT,UPDATE,DELETE ON security_limits TO pwm_runtime;
CREATE TABLE security_audit_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid, actor_id uuid,
 event_type text NOT NULL, resource_id uuid, http_status integer, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX security_audit_time ON security_audit_events(created_at DESC);
CREATE TABLE webhook_events(
 event_id text PRIMARY KEY, subject text NOT NULL, event_type text NOT NULL,
 occurred_at bigint NOT NULL, received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX webhook_subject ON webhook_events(subject,occurred_at DESC);
ALTER TABLE waste_reports ADD COLUMN photo_sha256 text CHECK(photo_sha256 ~ '^[a-f0-9]{64}$');
ALTER TABLE collection_records ADD COLUMN after_photo_sha256 text CHECK(after_photo_sha256 ~ '^[a-f0-9]{64}$');

CREATE FUNCTION pwm_guard_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR TG_TABLE_NAME IN ('security_audit_events','webhook_events','report_status_history') THEN
   RAISE EXCEPTION 'Immutable security record';
 ELSIF TG_TABLE_NAME='collection_records' THEN
   IF (NEW.assignment_id,NEW.before_photo_url,NEW.after_photo_url,NEW.after_photo_sha256,NEW.submitted_by)
      IS DISTINCT FROM (OLD.assignment_id,OLD.before_photo_url,OLD.after_photo_url,OLD.after_photo_sha256,OLD.submitted_by)
      OR OLD.verification_status <> 'pending' THEN RAISE EXCEPTION 'Immutable evidence'; END IF;
 ELSIF (NEW.reporter_id,NEW.photo_url,NEW.photo_sha256) IS DISTINCT FROM (OLD.reporter_id,OLD.photo_url,OLD.photo_sha256) THEN
   RAISE EXCEPTION 'Immutable report evidence';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_events BEFORE UPDATE OR DELETE ON security_audit_events FOR EACH ROW EXECUTE FUNCTION pwm_guard_evidence();
CREATE TRIGGER protect_delivery BEFORE UPDATE OR DELETE ON webhook_events FOR EACH ROW EXECUTE FUNCTION pwm_guard_evidence();
CREATE TRIGGER protect_history BEFORE UPDATE OR DELETE ON report_status_history FOR EACH ROW EXECUTE FUNCTION pwm_guard_evidence();
CREATE TRIGGER protect_proof BEFORE UPDATE OR DELETE ON collection_records FOR EACH ROW EXECUTE FUNCTION pwm_guard_evidence();
CREATE TRIGGER protect_photo BEFORE UPDATE OR DELETE ON waste_reports FOR EACH ROW EXECUTE FUNCTION pwm_guard_evidence();

CREATE FUNCTION pwm_profile_security() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.is_active AND EXISTS (SELECT FROM webhook_events WHERE subject=NEW.clerk_user_id AND event_type='user.deleted') THEN
   RAISE EXCEPTION 'Deleted identity' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' AND (OLD.role,OLD.is_active) IS DISTINCT FROM (NEW.role,NEW.is_active) THEN
   INSERT INTO security_audit_events(actor_id,event_type,resource_id)
   VALUES(NULLIF(current_setting('pwm.actor',true),'')::uuid,
   CASE WHEN OLD.role<>NEW.role THEN 'role_'||NEW.role ELSE CASE WHEN NEW.is_active THEN 'activated' ELSE 'deactivated' END END,NEW.id);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER profile_security BEFORE INSERT OR UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION pwm_profile_security();

GRANT USAGE ON SCHEMA public TO pwm_runtime,pwm_worker;
DO $$
DECLARE t text; r text;
BEGIN
 FOREACH t IN ARRAY ARRAY['security_limits','profiles','wards','bins','collection_vehicles','waste_categories','waste_reports','report_status_history',
 'collection_assignments','collection_records','notifications','supervisor_ward_assignments','supervisor_ward_assignment_history',
 'vehicle_locations','vehicle_alerts','report_feedback','security_audit_events','webhook_events'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t);
   FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
     EXECUTE format('REVOKE ALL ON public.%I FROM %I',t,r);
   END LOOP;
   EXECUTE format('CREATE POLICY runtime_access ON public.%I TO pwm_runtime USING(true) WITH CHECK(true)',t);
   EXECUTE format('GRANT SELECT ON public.%I TO pwm_runtime',t);
 END LOOP;
END $$;
GRANT INSERT,UPDATE ON wards TO pwm_runtime;
GRANT INSERT ON profiles,waste_reports,report_status_history,collection_assignments,collection_records,notifications,
 waste_categories,vehicle_locations,vehicle_alerts,report_feedback,security_audit_events,webhook_events TO pwm_runtime;
GRANT UPDATE ON profiles,waste_reports,collection_assignments,collection_records,notifications,waste_categories,collection_vehicles,bins,vehicle_alerts TO pwm_runtime;
GRANT INSERT, DELETE ON supervisor_ward_assignments TO pwm_runtime;
GRANT INSERT ON supervisor_ward_assignment_history TO pwm_runtime;
GRANT UPDATE(assigned_by) ON supervisor_ward_assignments TO pwm_runtime;
GRANT SELECT(id,report_number,ward_id,priority,sla_deadline,created_at,deleted_at,status,is_escalated) ON waste_reports TO pwm_worker;
GRANT SELECT(id,name) ON wards TO pwm_worker;
GRANT SELECT(id,role,is_active) ON profiles TO pwm_worker;
CREATE POLICY worker_wards ON wards FOR SELECT TO pwm_worker USING(true);
GRANT UPDATE(is_escalated,escalated_at,updated_at) ON waste_reports TO pwm_worker;
GRANT INSERT, SELECT(id,recipient_id,recipient_role,report_id,title,message,type,entity_type,entity_id,is_read,created_at) ON notifications TO pwm_worker;
CREATE POLICY worker_receipt ON notifications FOR SELECT TO pwm_worker USING(recipient_role='admin' AND type='system');
CREATE POLICY worker_reports ON waste_reports TO pwm_worker USING(true) WITH CHECK(true);
CREATE POLICY worker_profiles ON profiles FOR SELECT TO pwm_worker USING(role='admin' AND is_active);
CREATE POLICY worker_notify ON notifications FOR INSERT TO pwm_worker WITH CHECK(recipient_role='admin' AND type='system' AND EXISTS(SELECT FROM profiles WHERE id=recipient_id AND role='admin' AND is_active));
GRANT UPDATE(rating,comments,created_at) ON report_feedback TO pwm_runtime;
