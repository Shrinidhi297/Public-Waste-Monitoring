-- Only one collection can be in progress per operator and vehicle.
-- A date is a queue, not an exclusive booking of a whole working day.
CREATE UNIQUE INDEX running_vehicle ON collection_assignments(vehicle_id) WHERE status='in_progress';
CREATE UNIQUE INDEX running_operator ON collection_assignments(driver_id) WHERE status='in_progress';
CREATE INDEX open_sla_deadline ON waste_reports(sla_deadline)
 WHERE deleted_at IS NULL AND NOT is_escalated AND status NOT IN ('resolved','rejected');
CREATE INDEX board_by_owner ON waste_reports(reporter_id,created_at DESC,id) WHERE deleted_at IS NULL;

-- Preserve feedback from earlier resolutions while keeping one rating per cycle.
ALTER TABLE report_feedback ADD COLUMN cycle integer NOT NULL DEFAULT 0;
UPDATE report_feedback f SET cycle=r.reopened_count FROM waste_reports r
 WHERE f.report_id=r.id AND r.status='resolved';
ALTER TABLE report_feedback DROP CONSTRAINT report_feedback_report_id_key;
ALTER TABLE report_feedback ADD UNIQUE(report_id,cycle);
CREATE FUNCTION check_feedback_cycle() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE current_report waste_reports%ROWTYPE;
BEGIN
 SELECT * INTO current_report FROM waste_reports WHERE id=NEW.report_id FOR UPDATE;
 IF NOT FOUND OR current_report.deleted_at IS NOT NULL OR current_report.status<>'resolved'
 OR current_report.reporter_id<>NEW.citizen_id THEN
   RAISE EXCEPTION 'Report no longer eligible for feedback' USING ERRCODE='23514';
 END IF;
 NEW.cycle:=current_report.reopened_count;
 RETURN NEW;
END $$;
CREATE TRIGGER check_feedback BEFORE INSERT ON report_feedback FOR EACH ROW EXECUTE FUNCTION check_feedback_cycle();

CREATE FUNCTION workflow_stage(report_state text,decision text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE WHEN report_state='resolved' THEN 'Verified'
 WHEN report_state='in_progress' AND decision='pending' THEN 'Proof uploaded'
 WHEN report_state IN ('assigned','in_progress') THEN 'Assigned' ELSE 'Reported' END
$$;

-- Keep active attempts and verification decisions consistent even on direct SQL writes.
CREATE FUNCTION enforce_workflow() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status<>NEW.status AND NOT (
   (OLD.status='submitted' AND NEW.status IN ('verified','rejected')) OR
   (OLD.status='verified' AND NEW.status IN ('assigned','rejected')) OR
   (OLD.status='assigned' AND NEW.status='in_progress') OR
   (OLD.status='in_progress' AND NEW.status IN ('assigned','resolved')) OR
   (OLD.status='resolved' AND NEW.status='submitted' AND NEW.reopened_count=OLD.reopened_count+1)
 ) THEN RAISE EXCEPTION 'Invalid workflow transition. An approved collection is required' USING ERRCODE='23514'; END IF;
 IF OLD.status<>NEW.status AND NEW.status IN ('assigned','in_progress') AND NOT EXISTS(
   SELECT FROM collection_assignments WHERE report_id=NEW.id AND status=NEW.status
 ) THEN RAISE EXCEPTION 'Missing matching assignment' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER enforce_workflow BEFORE UPDATE OF status ON waste_reports FOR EACH ROW EXECUTE FUNCTION enforce_workflow();
