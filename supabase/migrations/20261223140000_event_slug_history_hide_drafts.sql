-- Hide the old slugs of draft events from the public.
--
-- event_slug_history was readable by everyone (USING (true)). An old slug
-- spells out the event name, distance and former date, and updateEvent writes
-- one whenever a draft is renamed or rescheduled, so anyone with the anon key
-- could list unpublished events straight from this table. The app's redirect
-- lookup was already safe because it inner-joins events.
--
-- A history row is now visible only when its event is. The subquery runs
-- under the caller's own RLS on events (events_select_public hides drafts),
-- so the two can't drift apart. Admins see every row. The service role, which
-- the draft preview uses, bypasses RLS and keeps redirecting draft links.
--
-- Rows are kept, not deleted: a draft's old links start redirecting again as
-- soon as the event is published.
DROP POLICY IF EXISTS "event_slug_history_select_public" ON event_slug_history;

CREATE POLICY "event_slug_history_select_public" ON event_slug_history
  FOR SELECT USING (
    is_admin()
    OR EXISTS (SELECT 1 FROM events e WHERE e.id = event_slug_history.event_id)
  );
