-- Simplified route lines for maps that draw many routes at once
-- (year in review). One row per route; rebuilt when the RWGPS ref changes.
CREATE TABLE route_geometries (
  route_id     UUID PRIMARY KEY REFERENCES routes(id) ON DELETE CASCADE,
  -- Which RWGPS object this was built from, e.g. 'route:47170397' or
  -- 'collection:10827827'. A mismatch with routes.rwgps_* means stale.
  source_ref   TEXT NOT NULL,
  -- Array of encoded polylines (precision 5), one per segment.
  -- A plain route has one; a collection has one per member route.
  segments     JSONB NOT NULL,
  min_lat      DOUBLE PRECISION NOT NULL,
  min_lng      DOUBLE PRECISION NOT NULL,
  max_lat      DOUBLE PRECISION NOT NULL,
  max_lng      DOUBLE PRECISION NOT NULL,
  start_lat    DOUBLE PRECISION NOT NULL,
  start_lng    DOUBLE PRECISION NOT NULL,
  -- Town to label the start with on maps; null when unknown.
  start_locality TEXT,
  fetched_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT route_geometries_segments_is_array
    CHECK (jsonb_typeof(segments) = 'array' AND jsonb_array_length(segments) > 0)
);
ALTER TABLE route_geometries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "route_geometries_select_public" ON route_geometries
  FOR SELECT USING (true);
COMMENT ON TABLE route_geometries IS 'Simplified route lines (encoded polylines) for maps that draw many routes at once.';
