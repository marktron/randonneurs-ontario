-- Finish validator: the outcome of checking a rider's GPS recording against
-- the route and each control's window. One row per result, replaced on every
-- check. See docs/finish-validator.md.
--
-- A check is advice for the organizer. Nothing here changes results.status or
-- results.finish_time, and no trigger reads this table.
--
-- Access model: written only by server code using the service role
-- (lib/finish-validator/check-result.ts). Admins may read. The anon role gets
-- nothing: the report holds times and places derived from the rider's track.
CREATE TABLE result_track_checks (
  result_id         UUID PRIMARY KEY REFERENCES results(id) ON DELETE CASCADE,
  -- validated: every check passed. review: at least one exception for a
  -- person. unreadable: the file or link gave no usable recording.
  -- unavailable: the check could not be run (no route line, a link whose
  -- points are behind a login, an event type that is not checked).
  verdict           TEXT NOT NULL
    CHECK (verdict IN ('validated', 'review', 'unreadable', 'unavailable')),
  -- One plain line for the results list.
  summary           TEXT NOT NULL,
  -- Official start to arrival at the finish, when the track shows a finish.
  elapsed_minutes   INTEGER CHECK (elapsed_minutes IS NULL OR elapsed_minutes >= 0),
  -- The whole ValidationResult (lib/finish-validator/types.ts), or
  -- {"reason": "..."} when the check could not be run.
  report            JSONB NOT NULL CHECK (jsonb_typeof(report) = 'object'),
  source            TEXT NOT NULL CHECK (source IN ('file', 'link')),
  -- The results.gpx_file_path or results.gpx_url that was checked. When it no
  -- longer matches the result, the rider has replaced the track and the check
  -- is stale.
  track_ref         TEXT,
  -- 'rwgps' (full track) or 'stored_geometry' (simplified line); null when no
  -- route was loaded.
  route_source      TEXT CHECK (route_source IS NULL OR route_source IN ('rwgps', 'stored_geometry')),
  validator_version TEXT NOT NULL,
  checked_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE result_track_checks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON result_track_checks FROM anon, authenticated;
GRANT SELECT ON result_track_checks TO authenticated;
-- Explicit, so the table does not depend on the default privileges a given
-- Supabase CLI version bootstraps for the service role.
GRANT ALL ON result_track_checks TO service_role;

CREATE POLICY "result_track_checks_select_admin" ON result_track_checks
  FOR SELECT TO authenticated USING (is_admin());

COMMENT ON TABLE result_track_checks IS
  'Finish validator verdict for a result''s GPS track. Advice for organizers; never changes the result.';
