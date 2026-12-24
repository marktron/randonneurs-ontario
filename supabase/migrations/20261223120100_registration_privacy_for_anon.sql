-- Close two ways the anon role could read private registration data.
--
-- 1. public_registrations exposed `notes` (the rider's private "notes for the
--    organizer") and `rider_id`. The view runs with owner rights and has no
--    row filter, so anyone with the public anon key could read every note,
--    and could embed riders(...) through rider_id to name riders who did not
--    tick "share my registration".
--
-- 2. get_registered_riders returned first_name / last_name / slug for every
--    registrant and left it to the app to print "Anonymous". Only hidden
--    riders were masked in SQL.
--
-- After this migration the view carries no rider identity at all, and the RPC
-- is the only public source of registrant names. It masks them in SQL unless
-- the rider shared their registration and is not hidden. It also returns
-- team_name and is_team_captain so the fleche team lists can use it in place
-- of the riders(...) embed the view no longer supports.

DROP VIEW public_registrations;

CREATE VIEW public_registrations AS
SELECT
  id,
  event_id,
  registered_at,
  status,
  share_registration,
  team_name,
  is_team_captain,
  cancelled_at
FROM registrations;

GRANT SELECT ON public_registrations TO anon, authenticated;

-- CREATE OR REPLACE cannot change a RETURNS TABLE shape, so drop and recreate.
DROP FUNCTION IF EXISTS get_registered_riders(UUID);

CREATE FUNCTION get_registered_riders(p_event_id UUID)
RETURNS TABLE (
  first_name TEXT,
  last_name TEXT,
  share_registration BOOLEAN,
  slug TEXT,
  team_name TEXT,
  is_team_captain BOOLEAN
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    CASE WHEN shown.named THEN r.first_name END,
    CASE WHEN shown.named THEN r.last_name END,
    shown.named AS share_registration,
    CASE WHEN shown.named THEN r.slug END,
    reg.team_name,
    reg.is_team_captain
  FROM registrations reg
  JOIN riders r ON reg.rider_id = r.id
  CROSS JOIN LATERAL (
    SELECT (COALESCE(reg.share_registration, false) AND r.hidden IS NOT TRUE) AS named
  ) shown
  WHERE reg.event_id = p_event_id
    AND reg.status = 'registered'
  ORDER BY reg.registered_at;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION get_registered_riders(UUID) TO anon, authenticated;
