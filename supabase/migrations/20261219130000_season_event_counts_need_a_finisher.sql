-- "Most Events Organized" on /records counted every non-permanent event marked
-- submitted, including ones nobody finished or that have no results at all.
-- The year in review club panel counts events with at least one finisher, so
-- the two disagreed for the same season (2026: 133 against 120).
--
-- get_season_event_counts now uses the panel's definition
-- (get_season_club_totals.events): a non-permanent event, outside the "other"
-- chapter, with at least one finished result, counted in the season of that
-- result. The event's own status no longer matters.
CREATE OR REPLACE FUNCTION get_season_event_counts(limit_count INTEGER DEFAULT 10)
RETURNS TABLE (
  rank   INTEGER,
  season INTEGER,
  value  BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    ROW_NUMBER() OVER (ORDER BY COUNT(DISTINCT res.event_id) DESC, res.season DESC)::INTEGER,
    res.season,
    COUNT(DISTINCT res.event_id)
  FROM results res
  JOIN events   e ON e.id = res.event_id
  LEFT JOIN chapters c ON c.id = e.chapter_id
  WHERE res.status = 'finished'
    AND res.season IS NOT NULL
    AND e.event_type <> 'permanent'
    AND c.slug IS DISTINCT FROM 'other'
  GROUP BY res.season
  ORDER BY COUNT(DISTINCT res.event_id) DESC, res.season DESC
  LIMIT limit_count;
$$;
