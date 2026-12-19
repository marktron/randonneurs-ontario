-- The club panel labels this figure "Super Randonneurs" beside "Riders", so it
-- should count people. It counted award rows, which put a rider who earned the
-- award twice in a season in the total twice (2026: 40 awards, 35 riders).
--
-- super_randonneurs is now the number of distinct recipients of the award in
-- the season. A name-only recipient (no rider_id) counts by recipient_name.
-- Nothing else in the function changes.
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
      SELECT COUNT(DISTINCT COALESCE(ra.rider_id::text, ra.recipient_name))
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
