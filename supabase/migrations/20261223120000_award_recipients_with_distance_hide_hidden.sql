-- Restore the hidden-rider filter on get_award_recipients_with_distance.
--
-- 20260628120000_add_rider_hidden_flag.sql added `AND r.hidden IS NOT TRUE` to
-- both branches. 20260921130100_award_distance_excludes_other_chapter.sql
-- rewrote the function to use ontario_season_distance_km and dropped the
-- filter, so a hidden rider holding an award was listed by name and slug on
-- the awards page. The function is SECURITY DEFINER, so the riders RLS policy
-- does not apply and the filter has to be explicit.
CREATE OR REPLACE FUNCTION get_award_recipients_with_distance(p_award_slug TEXT)
RETURNS TABLE (
  rider_slug TEXT,
  rider_name TEXT,
  award_year INTEGER,
  season_distance BIGINT
) AS $$
BEGIN
  RETURN QUERY
  -- Season-scoped awards (from rider_awards)
  SELECT
    r.slug AS rider_slug,
    TRIM(CONCAT(r.first_name, ' ', r.last_name)) AS rider_name,
    ra.season AS award_year,
    ontario_season_distance_km(r.id, ra.season) AS season_distance
  FROM rider_awards ra
  JOIN awards a ON ra.award_id = a.id
  JOIN riders r ON ra.rider_id = r.id
  WHERE a.slug = p_award_slug
    AND a.award_type = 'season'
    AND r.hidden IS NOT TRUE
  GROUP BY r.id, r.slug, r.first_name, r.last_name, ra.season

  UNION ALL

  -- Result-scoped awards (from result_awards)
  SELECT
    r.slug AS rider_slug,
    TRIM(CONCAT(r.first_name, ' ', r.last_name)) AS rider_name,
    res.season AS award_year,
    ontario_season_distance_km(r.id, res.season) AS season_distance
  FROM result_awards rsa
  JOIN awards a ON rsa.award_id = a.id
  JOIN results res ON rsa.result_id = res.id
  JOIN riders r ON res.rider_id = r.id
  WHERE a.slug = p_award_slug
    AND a.award_type = 'result'
    AND r.hidden IS NOT TRUE
  GROUP BY r.id, r.slug, r.first_name, r.last_name, res.season

  ORDER BY award_year DESC, rider_name ASC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

ALTER FUNCTION get_award_recipients_with_distance(TEXT) SET search_path = public;
GRANT EXECUTE ON FUNCTION get_award_recipients_with_distance(TEXT) TO anon, authenticated;
