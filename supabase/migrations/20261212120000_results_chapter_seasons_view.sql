-- One-query source for the results year navigation.
--
-- The /results index and the year links on /results/[year]/[chapter] need, for
-- each results "chapter" (real chapters plus the permanent, fleche, pbp and
-- collection pseudo-chapters), the list of seasons that have events or results.
-- The app used to work that out with one PostgREST request per chapter, each
-- pulling every event with its nested results rows: ten requests and roughly
-- ten thousand rows to produce ten short lists of years, flagged by Sentry as
-- an N+1 API call (JAVASCRIPT-NEXTJS-2Y).
--
-- This view returns the distinct seasons per (chapter, event_type, collection,
-- is_pbp) group, a few dozen rows. The grouping columns are the ones the
-- pseudo-chapter rules in lib/data/results.ts (bucketChapterSeasons) filter on,
-- so the rules themselves stay in one place, in TypeScript.
--
-- Seasons come from events.season alone. The old query also unioned in
-- results.season, but the chapter/year page lists events by event_date, so a
-- result carrying a different season than its event could only ever produce a
-- year link to a page that does not show it. No such rows exist.
--
-- security_invoker: the anon role reads through its own RLS, so draft events
-- (hidden by events_select_public) contribute nothing, as before.

CREATE VIEW public.results_chapter_seasons
WITH (security_invoker = true) AS
SELECT
  c.slug AS chapter_slug,
  e.event_type,
  e.collection,
  (e.name = 'Paris-Brest-Paris') AS is_pbp,
  array_agg(DISTINCT e.season ORDER BY e.season DESC) AS seasons
FROM events e
JOIN chapters c ON c.id = e.chapter_id
WHERE e.season IS NOT NULL
GROUP BY c.slug, e.event_type, e.collection, (e.name = 'Paris-Brest-Paris');

COMMENT ON VIEW public.results_chapter_seasons IS
  'Distinct event seasons, grouped by the columns the results '
  'pseudo-chapter rules filter on. Read by lib/data/results.ts for year navigation.';

GRANT SELECT ON public.results_chapter_seasons TO anon, authenticated;
