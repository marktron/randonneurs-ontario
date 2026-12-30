-- Rides a member finished with another club (Randonneurs USA, Audax UK, ...).
--
-- They live in their own table, not in `results`, so nothing that reads
-- `results` can pick them up: the award reconcilers, rider-number and
-- member_since triggers, the records RPCs, club totals, admin reports and the
-- trial-membership check all stay Randonneurs Ontario only by construction.
-- They are shown on the rider's profile page and year in review, and count in
-- the personal totals on those two pages. See docs/external-results.md.
--
-- Shape follows section 4.3 of
-- docs/superpowers/specs/2026-09-04-rider-accounts-design.md, with `region`
-- and `source_url` added. This first version is admin-entered, so rows are
-- inserted as 'approved'; the status column is there for rider self-service
-- later. Only finished rides are recorded, so there is no outcome column.

CREATE TYPE external_result_status AS ENUM ('pending', 'approved', 'rejected');

CREATE TABLE external_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id UUID NOT NULL REFERENCES riders(id) ON DELETE CASCADE,
  ride_date DATE NOT NULL,
  -- The club that ran the ride, e.g. 'Randonneurs USA'.
  organizer TEXT NOT NULL CHECK (char_length(organizer) BETWEEN 1 AND 120),
  -- The organizer's region or chapter, e.g. 'FL: Southern'. Often unknown.
  region TEXT CHECK (region IS NULL OR char_length(region) BETWEEN 1 AND 120),
  event_name TEXT NOT NULL CHECK (char_length(event_name) BETWEEN 1 AND 160),
  event_type TEXT NOT NULL CHECK (event_type IN ('brevet', 'populaire', 'fleche', 'permanent')),
  distance_km INTEGER NOT NULL CHECK (distance_km BETWEEN 1 AND 5000),
  finish_time INTERVAL CHECK (
    finish_time IS NULL OR (finish_time > INTERVAL '0' AND finish_time < INTERVAL '30 days')
  ),
  homologation_number TEXT CHECK (
    homologation_number IS NULL OR char_length(homologation_number) BETWEEN 1 AND 40
  ),
  -- Where the row was imported from, when it was imported.
  source_url TEXT CHECK (source_url IS NULL OR char_length(source_url) <= 500),
  status external_result_status NOT NULL DEFAULT 'pending',
  reviewed_by UUID REFERENCES admins(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_by UUID REFERENCES admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT external_results_review_state CHECK (
    (status = 'pending' AND reviewed_at IS NULL) OR
    (status <> 'pending' AND reviewed_at IS NOT NULL)
  )
);

COMMENT ON TABLE external_results IS
  'Rides finished with other clubs. Display and personal totals only: never '
  'read by awards, records, club totals or membership checks.';

CREATE INDEX idx_external_results_rider_date ON external_results(rider_id, ride_date);

-- One row per certificate per club per rider, so importing the same page twice
-- updates rows instead of duplicating them.
CREATE UNIQUE INDEX uq_external_results_homologation
  ON external_results(rider_id, lower(organizer), lower(homologation_number))
  WHERE homologation_number IS NOT NULL;

CREATE TRIGGER update_external_results_updated_at
  BEFORE UPDATE ON external_results
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================================
-- Access
-- ============================================================================
-- Same model as `riders` / `public_riders`: RLS is the boundary and the view is
-- security_invoker. Public roles get column-level SELECT on the display
-- columns only (no source_url, certificate number or review fields), and only
-- for approved rows whose rider they can see. The rider lookup runs under the
-- caller's RLS on `riders`, so a hidden rider's rides are hidden with them
-- without exposing the `hidden` column.

ALTER TABLE external_results ENABLE ROW LEVEL SECURITY;

CREATE POLICY external_results_select_public ON external_results
  FOR SELECT USING (
    is_admin()
    OR (
      status = 'approved'
      AND EXISTS (SELECT 1 FROM riders r WHERE r.id = external_results.rider_id)
    )
  );

CREATE POLICY external_results_admin_write ON external_results
  FOR ALL USING (is_admin()) WITH CHECK (is_admin());

REVOKE ALL ON external_results FROM anon, authenticated;
GRANT SELECT (
  id, rider_id, ride_date, organizer, region, event_name, event_type, distance_km, finish_time,
  status
) ON external_results TO anon, authenticated;
GRANT ALL ON external_results TO service_role;

CREATE VIEW public_external_results
WITH (security_invoker = true, security_barrier = true)
AS
SELECT
  id, rider_id, ride_date, organizer, region, event_name, event_type, distance_km, finish_time
FROM external_results
WHERE status = 'approved';

GRANT SELECT ON public_external_results TO anon, authenticated;
