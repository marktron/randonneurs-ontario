-- Record when an organizer last wrote a result, so the rider's own result link
-- cannot overwrite an organizer's ruling.
--
-- submitRiderResult is unauthenticated (the emailed token is the only check)
-- and used to accept any status for any row until the event was submitted to
-- ACP. A rider marked OTL, DQ or DNF by the organizer could set themselves
-- back to finished, which also fires the award triggers.
--
-- The existing markers say who else owns a row: submitted_at (the rider) and
-- prefilled_at (the digital card). organizer_edited_at is the third. The admin
-- result actions stamp it whenever they leave a row in a non-pending status,
-- and clear it when they set a row back to pending.
ALTER TABLE results ADD COLUMN organizer_edited_at TIMESTAMPTZ;

COMMENT ON COLUMN results.organizer_edited_at IS
  'When an organizer last wrote this row with a non-pending status. While set, the rider''s result link cannot change the row.';

-- No backfill. Rows an organizer entered before this column existed (not
-- pending, never submitted by the rider, not a card pre-fill) are already
-- refused by the app without the stamp, and an UPDATE across results would
-- fire update_results_updated_at and reset updated_at on the club's whole
-- results history.
