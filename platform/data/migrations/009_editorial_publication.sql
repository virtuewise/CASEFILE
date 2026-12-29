-- CASEFILE editorial drafting, review, approval and public publication outbox.
-- Private story bodies and source material never enter the public outbox.
BEGIN;

CREATE TABLE casefile_editorial_stories (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES casefile_workspaces(id),
  investigation_id text,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND length(slug) <= 160),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 240),
  dek text NOT NULL DEFAULT '' CHECK (length(dek) <= 1200),
  section text NOT NULL CHECK (section IN ('breaking','crime-watch','politics','world','business','culture','technology','investigations','opinion')),
  format text NOT NULL CHECK (format IN ('news','analysis','investigation','opinion','interview','explainer','live')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','changes_requested','approved','scheduled','published','withdrawn')),
  body jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(body) = 'array'),
  private_notes jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(private_notes) = 'object'),
  publication_payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(publication_payload) = 'object'),
  author_id uuid NOT NULL REFERENCES casefile_users(id),
  assigned_editor_id uuid REFERENCES casefile_users(id),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  approved_by uuid REFERENCES casefile_users(id),
  approved_at timestamptz,
  scheduled_for timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, slug),
  UNIQUE (workspace_id, id),
  CHECK ((status IN ('approved','scheduled','published')) = (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  CHECK ((status = 'published') = (published_at IS NOT NULL)),
  CHECK (status <> 'scheduled' OR scheduled_for IS NOT NULL),
  CHECK (approved_by IS NULL OR approved_by <> author_id),
  CHECK (publication_payload - ARRAY['id','slug','headline','dek','section','format','authors','body','topics','location','heroImage','publishedAt','scheduledAt','createdAt','updatedAt','relatedStoryIds','liveUpdates','corrections']::text[] = '{}'::jsonb),
  CHECK (status <> 'published' OR (publication_payload ? 'id' AND publication_payload ? 'slug' AND publication_payload ? 'headline' AND publication_payload ? 'section' AND publication_payload ? 'authors' AND publication_payload ? 'body'))
);

CREATE INDEX casefile_editorial_story_queue
  ON casefile_editorial_stories (workspace_id, status, updated_at DESC);
CREATE INDEX casefile_editorial_story_assignee
  ON casefile_editorial_stories (workspace_id, assigned_editor_id, status, updated_at DESC);
CREATE UNIQUE INDEX casefile_editorial_public_slug_unique
  ON casefile_editorial_stories (slug) WHERE status = 'published';
CREATE UNIQUE INDEX casefile_editorial_public_id_unique
  ON casefile_editorial_stories ((publication_payload ->> 'id')) WHERE status = 'published';

CREATE TABLE casefile_editorial_review_assignments (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL,
  story_id uuid NOT NULL,
  reviewer_id uuid NOT NULL,
  review_kind text NOT NULL CHECK (review_kind IN ('verification','legal','editorial')),
  assigned_by uuid NOT NULL REFERENCES casefile_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, story_id, reviewer_id, review_kind),
  FOREIGN KEY (workspace_id, story_id)
    REFERENCES casefile_editorial_stories(workspace_id, id),
  FOREIGN KEY (workspace_id, reviewer_id)
    REFERENCES casefile_workspace_memberships(workspace_id, user_id)
);
CREATE INDEX casefile_editorial_assignments_reviewer
  ON casefile_editorial_review_assignments (workspace_id, reviewer_id, review_kind);

CREATE TABLE casefile_editorial_reviews (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL,
  story_id uuid NOT NULL,
  reviewer_id uuid NOT NULL REFERENCES casefile_users(id),
  review_kind text NOT NULL CHECK (review_kind IN ('verification','legal','editorial')),
  decision text NOT NULL CHECK (decision IN ('approved','changes_requested','rejected')),
  rationale text NOT NULL CHECK (length(btrim(rationale)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, story_id)
    REFERENCES casefile_editorial_stories(workspace_id, id)
);
CREATE INDEX casefile_editorial_reviews_story
  ON casefile_editorial_reviews (workspace_id, story_id, review_kind, created_at DESC);

CREATE TABLE casefile_editorial_publication_outbox (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL,
  story_id uuid NOT NULL,
  story_revision integer NOT NULL CHECK (story_revision > 0),
  event_type text NOT NULL CHECK (event_type IN ('publish','update','correction','withdraw')),
  public_payload jsonb NOT NULL CHECK (jsonb_typeof(public_payload) = 'object'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','published','failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  locked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE (story_id, story_revision, event_type),
  FOREIGN KEY (workspace_id, story_id)
    REFERENCES casefile_editorial_stories(workspace_id, id),
  CHECK (public_payload ? 'id' AND public_payload ? 'slug' AND public_payload ? 'headline' AND public_payload ? 'section' AND public_payload ? 'authors'),
  CHECK (public_payload - ARRAY['id','slug','headline','dek','section','format','authors','body','topics','location','heroImage','publishedAt','scheduledAt','createdAt','updatedAt','relatedStoryIds','liveUpdates','corrections']::text[] = '{}'::jsonb)
);
CREATE INDEX casefile_editorial_outbox_pending
  ON casefile_editorial_publication_outbox (created_at, id) WHERE status IN ('pending','failed');

CREATE TABLE casefile_editorial_corrections (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL,
  story_id uuid NOT NULL,
  correction text NOT NULL CHECK (length(btrim(correction)) BETWEEN 1 AND 4000),
  corrected_at timestamptz NOT NULL DEFAULT now(),
  corrected_by uuid NOT NULL REFERENCES casefile_users(id),
  FOREIGN KEY (workspace_id, story_id)
    REFERENCES casefile_editorial_stories(workspace_id, id)
);
CREATE INDEX casefile_editorial_corrections_story
  ON casefile_editorial_corrections (workspace_id, story_id, corrected_at DESC);

ALTER TABLE casefile_editorial_stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE casefile_editorial_stories FORCE ROW LEVEL SECURITY;
ALTER TABLE casefile_editorial_review_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE casefile_editorial_review_assignments FORCE ROW LEVEL SECURITY;
ALTER TABLE casefile_editorial_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE casefile_editorial_reviews FORCE ROW LEVEL SECURITY;
ALTER TABLE casefile_editorial_publication_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE casefile_editorial_publication_outbox FORCE ROW LEVEL SECURITY;
ALTER TABLE casefile_editorial_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE casefile_editorial_corrections FORCE ROW LEVEL SECURITY;

CREATE POLICY casefile_editorial_story_read ON casefile_editorial_stories FOR SELECT
  USING (casefile_has_workspace_access(workspace_id, ARRAY['owner','administrator','investigator','editor','reviewer']));
CREATE POLICY casefile_editorial_story_create ON casefile_editorial_stories FOR INSERT
  WITH CHECK (author_id = NULLIF(current_setting('casefile.actor_id', true), '')::uuid
    AND casefile_has_workspace_access(workspace_id, ARRAY['owner','administrator','investigator','editor']));
CREATE POLICY casefile_editorial_story_update ON casefile_editorial_stories FOR UPDATE
  USING (casefile_has_workspace_access(workspace_id, ARRAY['owner','administrator','investigator','editor']))
  WITH CHECK (casefile_has_workspace_access(workspace_id, ARRAY['owner','administrator','investigator','editor']));

CREATE POLICY casefile_editorial_assignment_read ON casefile_editorial_review_assignments FOR SELECT
  USING (casefile_has_workspace_access(workspace_id, ARRAY['owner','administrator','editor','reviewer']));
CREATE POLICY casefile_editorial_assignment_create ON casefile_editorial_review_assignments FOR INSERT
  WITH CHECK (
    assigned_by = NULLIF(current_setting('casefile.actor_id', true), '')::uuid
    AND casefile_has_workspace_access(workspace_id, ARRAY['owner','administrator','editor'])
    AND EXISTS (
      SELECT 1 FROM casefile_workspace_memberships AS member
      WHERE member.workspace_id = casefile_editorial_review_assignments.workspace_id
        AND member.user_id = casefile_editorial_review_assignments.reviewer_id
        AND member.status = 'active' AND member.role = 'reviewer'
    )
  );
CREATE POLICY casefile_editorial_review_read ON casefile_editorial_reviews FOR SELECT
  USING (casefile_has_workspace_access(workspace_id, ARRAY['owner','administrator','editor','reviewer']));
CREATE POLICY casefile_editorial_review_create ON casefile_editorial_reviews FOR INSERT
  WITH CHECK (
    reviewer_id = NULLIF(current_setting('casefile.actor_id', true), '')::uuid
    AND casefile_has_workspace_access(workspace_id, ARRAY['reviewer'])
    AND EXISTS (
      SELECT 1 FROM casefile_editorial_review_assignments AS assignment
      WHERE assignment.workspace_id = casefile_editorial_reviews.workspace_id
        AND assignment.story_id = casefile_editorial_reviews.story_id
        AND assignment.reviewer_id = casefile_editorial_reviews.reviewer_id
        AND assignment.review_kind = casefile_editorial_reviews.review_kind
    )
  );

CREATE POLICY casefile_editorial_outbox_read ON casefile_editorial_publication_outbox FOR SELECT
  USING (casefile_has_workspace_access(workspace_id, ARRAY['owner','administrator','editor']));
CREATE POLICY casefile_editorial_outbox_enqueue ON casefile_editorial_publication_outbox FOR INSERT
  WITH CHECK (casefile_has_workspace_access(workspace_id, ARRAY['owner','editor']));
CREATE POLICY casefile_editorial_outbox_update ON casefile_editorial_publication_outbox FOR UPDATE
  USING (casefile_has_workspace_access(workspace_id, ARRAY['owner','administrator','editor']))
  WITH CHECK (casefile_has_workspace_access(workspace_id, ARRAY['owner','administrator','editor']));

CREATE POLICY casefile_editorial_correction_read ON casefile_editorial_corrections FOR SELECT
  USING (casefile_has_workspace_access(workspace_id, ARRAY['owner','administrator','editor','reviewer']));
-- Editors need to inspect editorial audit history while the baseline audit policy
-- intentionally withholds general workspace audit events from the editor role.
CREATE POLICY casefile_editorial_audit_read ON casefile_audit_events FOR SELECT
  USING (
    resource_type = 'editorial_story'
    AND casefile_has_workspace_access(workspace_id, ARRAY['owner','administrator','editor','reviewer'])
  );

CREATE POLICY casefile_editorial_correction_create ON casefile_editorial_corrections FOR INSERT
  WITH CHECK (
    corrected_by = NULLIF(current_setting('casefile.actor_id', true), '')::uuid
    AND casefile_has_workspace_access(workspace_id, ARRAY['owner','administrator','editor'])
  );

-- Review decisions and corrections are append-only evidence of editorial actions.
CREATE FUNCTION casefile_reject_editorial_history_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $editorial_history$
BEGIN
  RAISE EXCEPTION 'CASEFILE editorial review and correction history is append-only' USING ERRCODE = '55000';
END;
$editorial_history$;
CREATE TRIGGER casefile_editorial_reviews_immutable BEFORE UPDATE OR DELETE ON casefile_editorial_reviews
  FOR EACH ROW EXECUTE FUNCTION casefile_reject_editorial_history_mutation();
CREATE TRIGGER casefile_editorial_reviews_no_truncate BEFORE TRUNCATE ON casefile_editorial_reviews
  FOR EACH STATEMENT EXECUTE FUNCTION casefile_reject_editorial_history_mutation();
CREATE TRIGGER casefile_editorial_corrections_immutable BEFORE UPDATE OR DELETE ON casefile_editorial_corrections
  FOR EACH ROW EXECUTE FUNCTION casefile_reject_editorial_history_mutation();
CREATE TRIGGER casefile_editorial_corrections_no_truncate BEFORE TRUNCATE ON casefile_editorial_corrections
  FOR EACH STATEMENT EXECUTE FUNCTION casefile_reject_editorial_history_mutation();

-- Approval is a separate human decision, by someone other than the author,
-- and requires successful verification, legal and editorial review records.
CREATE FUNCTION casefile_guard_editorial_approval()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $editorial_approval$
DECLARE
  review_count integer;
  actor uuid;
  actor_role text;
BEGIN
  actor := NULLIF(current_setting('casefile.actor_id', true), '')::uuid;
  SELECT role INTO actor_role FROM public.casefile_workspace_memberships
    WHERE workspace_id = NEW.workspace_id AND user_id = actor AND status = 'active';

  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved','scheduled','published','withdrawn') THEN
    IF actor_role IS NULL OR actor_role NOT IN ('owner','editor') THEN
      RAISE EXCEPTION 'CASEFILE publication transitions require an authorised editor' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.status IN ('approved','scheduled','published') AND
     (TG_OP = 'INSERT' OR OLD.status NOT IN ('approved','scheduled','published')) THEN
    IF NEW.approved_by IS NULL OR NEW.approved_by <> actor OR NEW.approved_by = NEW.author_id THEN
      RAISE EXCEPTION 'CASEFILE authors cannot approve their own stories' USING ERRCODE = '42501';
    END IF;
    SELECT count(*) INTO review_count FROM (
      SELECT DISTINCT ON (review_kind) review_kind, decision
      FROM public.casefile_editorial_reviews
      WHERE workspace_id = NEW.workspace_id AND story_id = NEW.id
      ORDER BY review_kind, created_at DESC, id DESC
    ) AS latest_reviews WHERE decision = 'approved';
    IF review_count <> 3 THEN
      RAISE EXCEPTION 'CASEFILE requires approved verification, legal and editorial reviews' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'published'
     AND NEW.status = 'published'
     AND (NEW.body IS DISTINCT FROM OLD.body OR NEW.private_notes IS DISTINCT FROM OLD.private_notes
       OR NEW.title IS DISTINCT FROM OLD.title OR NEW.dek IS DISTINCT FROM OLD.dek
       OR NEW.slug IS DISTINCT FROM OLD.slug OR NEW.section IS DISTINCT FROM OLD.section
       OR NEW.format IS DISTINCT FROM OLD.format OR NEW.publication_payload IS DISTINCT FROM OLD.publication_payload) THEN
    RAISE EXCEPTION 'CASEFILE published story content is immutable; use a correction or revision workflow' USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.publication_payload IS DISTINCT FROM OLD.publication_payload
     AND (NEW.status <> 'published' OR actor_role IS NULL OR actor_role NOT IN ('owner','editor')) THEN
    RAISE EXCEPTION 'CASEFILE public projection can only be set by an authorised publisher' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$editorial_approval$;
CREATE TRIGGER casefile_editorial_approval_guard BEFORE INSERT OR UPDATE ON casefile_editorial_stories
  FOR EACH ROW EXECUTE FUNCTION casefile_guard_editorial_approval();

-- A publish transition emits only the separately curated public projection.
-- Draft body, private notes, source records and reviewer rationale never enter
-- the outbox. The outbox is consumed by a separate publisher with no DB access
-- to private workspace tables.
CREATE FUNCTION casefile_enqueue_editorial_publication()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $editorial_outbox$
BEGIN
  IF NEW.status = 'published' AND (TG_OP = 'INSERT' OR OLD.status <> 'published') THEN
    INSERT INTO public.casefile_editorial_publication_outbox (
      id, workspace_id, story_id, story_revision, event_type, public_payload
    ) VALUES (
      gen_random_uuid(), NEW.workspace_id, NEW.id, NEW.revision, 'publish',
      NEW.publication_payload
    );
  END IF;
  RETURN NEW;
END;
$editorial_outbox$;
CREATE TRIGGER casefile_editorial_publish_outbox AFTER INSERT OR UPDATE ON casefile_editorial_stories
  FOR EACH ROW EXECUTE FUNCTION casefile_enqueue_editorial_publication();

-- State changes are mirrored into the existing append-only workspace audit log.
CREATE FUNCTION casefile_audit_editorial_transition()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $editorial_audit$
DECLARE
  actor uuid;
BEGIN
  actor := NULLIF(current_setting('casefile.actor_id', true), '')::uuid;
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.casefile_audit_events (
      id, workspace_id, actor_id, action, resource_type, resource_id,
      occurred_at, request_id, summary, metadata
    ) VALUES (
      gen_random_uuid(), NEW.workspace_id, actor,
      CASE WHEN TG_OP = 'INSERT' THEN 'editorial.story.created' ELSE 'editorial.story.' || NEW.status END,
      'editorial_story', NEW.id::text, now(),
      coalesce(nullif(current_setting('casefile.request_id', true), ''), txid_current()::text),
      'Editorial story state changed',
      jsonb_build_object('status', NEW.status, 'revision', NEW.revision)
    );
  END IF;
  RETURN NEW;
END;
$editorial_audit$;
CREATE TRIGGER casefile_editorial_story_audit AFTER INSERT OR UPDATE ON casefile_editorial_stories
  FOR EACH ROW EXECUTE FUNCTION casefile_audit_editorial_transition();

REVOKE ALL ON casefile_editorial_stories, casefile_editorial_review_assignments, casefile_editorial_reviews,
  casefile_editorial_publication_outbox, casefile_editorial_corrections FROM PUBLIC;
-- Assignment, review and correction records also create audit entries.
CREATE FUNCTION casefile_audit_editorial_record()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $editorial_record_audit$
DECLARE
  actor uuid;
  action_name text;
  summary_text text;
  metadata_value jsonb;
BEGIN
  actor := NULLIF(current_setting('casefile.actor_id', true), '')::uuid;
  IF TG_TABLE_NAME = 'casefile_editorial_review_assignments' THEN
    action_name := 'editorial.review.assigned';
    summary_text := 'Editorial reviewer assigned';
    metadata_value := jsonb_build_object('reviewerId', NEW.reviewer_id, 'reviewKind', NEW.review_kind);
  ELSIF TG_TABLE_NAME = 'casefile_editorial_reviews' THEN
    action_name := 'editorial.review.' || NEW.decision;
    summary_text := 'Editorial review decision recorded';
    metadata_value := jsonb_build_object('reviewKind', NEW.review_kind, 'decision', NEW.decision);
  ELSE
    action_name := 'editorial.correction.recorded';
    summary_text := 'Editorial correction recorded';
    metadata_value := jsonb_build_object('correctionId', NEW.id);
  END IF;
  INSERT INTO public.casefile_audit_events (
    id, workspace_id, actor_id, action, resource_type, resource_id,
    occurred_at, request_id, summary, metadata
  ) VALUES (
    gen_random_uuid(), NEW.workspace_id, actor, action_name, 'editorial_story',
    NEW.story_id::text, now(),
    coalesce(nullif(current_setting('casefile.request_id', true), ''), txid_current()::text),
    summary_text, metadata_value
  );
  RETURN NEW;
END;
$editorial_record_audit$;
CREATE TRIGGER casefile_editorial_assignment_audit AFTER INSERT ON casefile_editorial_review_assignments
  FOR EACH ROW EXECUTE FUNCTION casefile_audit_editorial_record();
CREATE TRIGGER casefile_editorial_review_audit AFTER INSERT ON casefile_editorial_reviews
  FOR EACH ROW EXECUTE FUNCTION casefile_audit_editorial_record();
CREATE TRIGGER casefile_editorial_correction_audit AFTER INSERT ON casefile_editorial_corrections
  FOR EACH ROW EXECUTE FUNCTION casefile_audit_editorial_record();

CREATE FUNCTION casefile_audit_editorial_outbox()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $editorial_outbox_audit$
DECLARE
  actor uuid;
BEGIN
  actor := NULLIF(current_setting('casefile.actor_id', true), '')::uuid;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.casefile_audit_events (
      id, workspace_id, actor_id, action, resource_type, resource_id,
      occurred_at, request_id, summary, metadata
    ) VALUES (
      gen_random_uuid(), NEW.workspace_id, actor,
      'editorial.publication.delivery.' || NEW.status,
      'editorial_story', NEW.story_id::text, now(),
      coalesce(nullif(current_setting('casefile.request_id', true), ''), txid_current()::text),
      'Editorial publication delivery state changed',
      jsonb_build_object('outboxId', NEW.id, 'attempts', NEW.attempts, 'status', NEW.status)
    );
  END IF;
  RETURN NEW;
END;
$editorial_outbox_audit$;
CREATE TRIGGER casefile_editorial_outbox_audit AFTER UPDATE ON casefile_editorial_publication_outbox
  FOR EACH ROW EXECUTE FUNCTION casefile_audit_editorial_outbox();

REVOKE ALL ON FUNCTION casefile_reject_editorial_history_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION casefile_guard_editorial_approval() FROM PUBLIC;
REVOKE ALL ON FUNCTION casefile_enqueue_editorial_publication() FROM PUBLIC;
REVOKE ALL ON FUNCTION casefile_audit_editorial_transition() FROM PUBLIC;
REVOKE ALL ON FUNCTION casefile_audit_editorial_record() FROM PUBLIC;
REVOKE ALL ON FUNCTION casefile_audit_editorial_outbox() FROM PUBLIC;
COMMIT;
