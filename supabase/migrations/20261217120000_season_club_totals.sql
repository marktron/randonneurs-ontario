-- Club-wide totals for one season, shown above a rider's year in review page.
--
-- One row, always (zeros for a season with no results):
--   distance_km        sum of results.distance_km over finished results
--   riders             distinct riders with a finished result
--   rides              finished results
--   events             events with at least one finished result, leaving out
--                      permanents (one rider's own ride, not a club event) and
--                      the "other" chapter (events the club did not run, e.g. PBP)
--   super_randonneurs  Super Randonneur award rows for the season; a rider who
--                      earned it twice counts twice
--
-- Hidden riders are counted: these are aggregates and name no one.
CREATE OR REPLACE FUNCTION get_season_club_totals(p_season INTEGER)
RETURNS TABLE (
  distance_km       BIGINT,
  riders            BIGINT,
  rides             BIGINT,
  events            BIGINT,
  super_randonneurs BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COALESCE(SUM(res.distance_km), 0)::BIGINT,
    COUNT(DISTINCT res.rider_id),
    COUNT(*),
    COUNT(DISTINCT res.event_id)
      FILTER (WHERE e.event_type <> 'permanent' AND c.slug IS DISTINCT FROM 'other'),
    (
      SELECT COUNT(*)
      FROM rider_awards ra
      JOIN awards a ON a.id = ra.award_id
      WHERE a.slug = 'super-randonneur'
        AND ra.season = p_season
    )
  FROM results res
  JOIN events   e ON e.id = res.event_id
  LEFT JOIN chapters c ON c.id = e.chapter_id
  WHERE res.status = 'finished'
    AND res.season = p_season;
$$;

GRANT EXECUTE ON FUNCTION get_season_club_totals(INTEGER) TO anon, authenticated, service_role;
