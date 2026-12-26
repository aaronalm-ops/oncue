-- V23: who has opened which service's chart.
--
-- One record per person per service: the newest chart version they opened.
-- It powers three things:
--   * the "New chart" / "Chart updated" tag on Home
--   * the dot on the Home tab
--   * "Seen by 9 of 14" on the service page (leaders, admins, master)
--
-- "Version" is services.uploaded_at. ingest_chart already sets it to now() on
-- every Excel upload, so nothing about uploading changes here. A setlist draft
-- (source_filename = 'setlist-draft') has no conductor chart yet, so it is
-- never "new" and opening it is not recorded.
--
-- Safe to run more than once. The app works before this is run: the tags, the
-- dot and "Seen by" simply don't appear.

CREATE TABLE IF NOT EXISTS service_views (
  service_id   uuid NOT NULL REFERENCES services ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES profiles ON DELETE CASCADE,
  seen_version timestamptz NOT NULL,               -- services.uploaded_at of the chart they opened
  seen_at      timestamptz NOT NULL DEFAULT now(), -- when they first opened that version
  PRIMARY KEY (service_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_service_views_user ON service_views (user_id);

-- Members can read their own rows and nobody else's. No insert/update/delete
-- policy: rows are only written by record_service_view() below.
ALTER TABLE service_views ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Own views only" ON service_views;
CREATE POLICY "Own views only" ON service_views
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
REVOKE ALL ON service_views FROM public, anon, authenticated;
GRANT SELECT ON service_views TO authenticated;

-- ------------------------------------------------------------
-- "I opened this chart." p_version is the version that was on the caller's
-- screen, which can be older than the live one (a phone showing a saved copy
-- of the page), so it never counts as having seen a newer upload.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION record_service_view(p_service_id uuid, p_version timestamptz)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  INSERT INTO service_views (service_id, user_id, seen_version)
  SELECT s.id, p.id, least(p_version, s.uploaded_at)
  FROM services s
  JOIN profiles p ON p.id = auth.uid()
  WHERE s.id = p_service_id
    AND p_version IS NOT NULL
    AND s.uploaded_at IS NOT NULL
    AND s.source_filename <> 'setlist-draft'
  ON CONFLICT (service_id, user_id) DO UPDATE
    SET seen_version = excluded.seen_version, seen_at = now()
    WHERE excluded.seen_version > service_views.seen_version;
$$;

-- ------------------------------------------------------------
-- The caller's unopened charts, today onwards (Dubai). Past services are left
-- out so nobody meets a wall of tags on day one.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION my_unseen_charts()
RETURNS TABLE (service_id uuid, service_date date, status text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
  SELECT s.id, s.service_date,
         CASE WHEN v.user_id IS NULL THEN 'new' ELSE 'updated' END
  FROM services s
  LEFT JOIN service_views v ON v.service_id = s.id AND v.user_id = (SELECT auth.uid())
  WHERE s.service_date >= (now() AT TIME ZONE 'Asia/Dubai')::date
    AND s.source_filename <> 'setlist-draft'
    AND (v.user_id IS NULL OR v.seen_version < s.uploaded_at)
  ORDER BY s.service_date;
$$;

-- ------------------------------------------------------------
-- Who has and hasn't opened the LATEST chart. Worship leaders, admins and
-- master only; anyone else gets no rows, whatever the app shows.
-- status: 'seen' | 'earlier' (opened an older version only) | 'not_opened'
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION service_seen_by(p_service_id uuid)
RETURNS TABLE (user_id uuid, display_name text, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT p.id, p.display_name,
         CASE WHEN v.user_id IS NULL THEN 'not_opened'
              WHEN v.seen_version >= s.uploaded_at THEN 'seen'
              ELSE 'earlier' END
  FROM services s
  CROSS JOIN profiles p
  LEFT JOIN service_views v ON v.service_id = s.id AND v.user_id = p.id
  WHERE s.id = p_service_id
    AND s.source_filename <> 'setlist-draft'
    AND can_edit_content()
  ORDER BY lower(p.display_name) NULLS LAST, p.id;
$$;

REVOKE ALL ON FUNCTION record_service_view(uuid, timestamptz) FROM public, anon;
REVOKE ALL ON FUNCTION my_unseen_charts() FROM public, anon;
REVOKE ALL ON FUNCTION service_seen_by(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION record_service_view(uuid, timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION my_unseen_charts() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION service_seen_by(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
