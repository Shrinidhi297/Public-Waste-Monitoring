-- Root migrations are authoritative. Never infer final approval from legacy 'verified'.
DO $$
BEGIN
  IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public'
    AND table_name='waste_reports' AND column_name IN ('ui_state','proof_photo_url'))
    OR EXISTS (SELECT FROM waste_reports WHERE status='completed') THEN
    RAISE EXCEPTION 'Legacy portal data requires reconciliation before cutover';
  END IF;
END $$;

DROP INDEX IF EXISTS idx_waste_reports_idempotency_key;
CREATE UNIQUE INDEX report_retry_per_owner ON waste_reports(reporter_id,idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX report_attempts ON collection_assignments(report_id,created_at DESC);
CREATE UNIQUE INDEX unique_managed_proof ON collection_records(after_photo_url)
  WHERE after_photo_url LIKE 'evidence/%';

-- A deferred check permits approval and resolution in either order within one transaction.
CREATE FUNCTION check_report_resolution() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='resolved' AND NOT EXISTS (
    SELECT FROM collection_assignments a JOIN collection_records c ON c.assignment_id=a.id
    WHERE a.report_id=NEW.id AND a.status='completed' AND c.verification_status='approved'
      AND length(trim(c.after_photo_url))>0 AND a.id=(
        SELECT id FROM collection_assignments WHERE report_id=NEW.id ORDER BY created_at DESC,id DESC LIMIT 1)
  ) THEN RAISE EXCEPTION 'An approved collection is required' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER check_resolution AFTER INSERT OR UPDATE OF status ON waste_reports
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_report_resolution();

-- Capture proof events even when the report remains in_progress.
CREATE FUNCTION log_proof_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE task collection_assignments%ROWTYPE;
BEGIN
  SELECT * INTO task FROM collection_assignments WHERE id=NEW.assignment_id;
  IF task.report_id IS NOT NULL AND NEW.verification_status IN ('pending','rejected') THEN
    INSERT INTO report_status_history(report_id,previous_status,new_status,changed_by,reason)
    VALUES(task.report_id,'in_progress','in_progress',coalesce(NEW.verified_by,NEW.submitted_by,task.driver_id),
      CASE WHEN NEW.verification_status='pending' THEN 'Proof uploaded'
        ELSE 'Recollection required: '||NEW.supervisor_notes END);
  END IF;
  RETURN NEW;
END $$;
ALTER TABLE collection_records ADD COLUMN submitted_by UUID REFERENCES profiles(id);
CREATE TRIGGER record_proof_event AFTER INSERT OR UPDATE OF verification_status ON collection_records
  FOR EACH ROW EXECUTE FUNCTION log_proof_event();

CREATE FUNCTION notify_report_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE label text;
BEGIN
  IF NEW.new_status='verified' AND NEW.previous_status<>'resolved' THEN RETURN NEW; END IF;
  label := CASE WHEN NEW.previous_status=NEW.new_status THEN left(NEW.reason,130)
    WHEN NEW.new_status='resolved' THEN 'Collection verified'
    WHEN NEW.new_status='assigned' THEN 'Collection assigned'
    WHEN NEW.new_status='in_progress' THEN 'Collection started'
    WHEN NEW.new_status='rejected' THEN 'Report rejected'
    WHEN NEW.previous_status='resolved' THEN 'Report reopened'
    ELSE 'New waste report' END;
  INSERT INTO notifications(recipient_id,recipient_role,report_id,title,message,type,entity_type,entity_id)
    SELECT p.id,p.role,r.id,label,r.report_number||' · '||label,
      CASE WHEN NEW.previous_status IS NULL THEN 'NEW_REPORT'
           WHEN NEW.new_status='assigned' THEN 'TASK_ASSIGNED'
           WHEN label='Proof uploaded' THEN 'TASK_COMPLETED' ELSE 'report_update' END,
      'waste_report',r.id
    FROM waste_reports r JOIN profiles p ON (p.role='admin' OR p.id=r.reporter_id)
    WHERE r.id=NEW.report_id AND p.is_active AND (NEW.previous_status IS NOT NULL OR p.role='admin');
  RETURN NEW;
END $$;
CREATE TRIGGER notify_report_event AFTER INSERT ON report_status_history
  FOR EACH ROW EXECUTE FUNCTION notify_report_event();

-- Express owns these resources. Client-supplied role/recipient RPCs are retired.
REVOKE ALL ON FUNCTION get_scoped_notifications(text,text,boolean),
 mark_scoped_notification_read(text,text,text),mark_all_scoped_notifications_read(text,text)
 FROM PUBLIC;
REVOKE ALL ON profiles,waste_reports,report_status_history,collection_assignments,collection_records,
 notifications,collection_vehicles,report_feedback,wards,bins,waste_categories,vehicle_alerts,vehicle_locations
 FROM PUBLIC;

DO $$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION get_scoped_notifications(text,text,boolean),mark_scoped_notification_read(text,text,text),mark_all_scoped_notifications_read(text,text) FROM %I',client_role);
    EXECUTE format('REVOKE ALL ON profiles,waste_reports,report_status_history,collection_assignments,collection_records,notifications,collection_vehicles,report_feedback,wards,bins,waste_categories,vehicle_alerts,vehicle_locations FROM %I',client_role);
  END LOOP;
END $$;

-- Fail closed for new writes without invalidating pre-existing historical rows.
ALTER TABLE collection_records ADD CONSTRAINT proof_decision_reason
 CHECK (verification_status<>'rejected' OR length(trim(coalesce(supervisor_notes,'')))>0) NOT VALID;
CREATE FUNCTION check_new_report() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM waste_categories WHERE id=NEW.category_id AND is_active)
    OR length(trim(coalesce(NEW.photo_url,'')))=0 THEN
    RAISE EXCEPTION 'Active category and photograph required' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER new_report_contract BEFORE INSERT ON waste_reports FOR EACH ROW EXECUTE FUNCTION check_new_report();
