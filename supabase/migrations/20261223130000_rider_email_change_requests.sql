-- Pending email changes for riders, confirmed from the address on file.
--
-- The registration match dialog lets a returning rider pick their existing
-- record. It used to overwrite that record's email with whatever the form
-- submitted, so anyone who typed a rider's name could redirect that rider's
-- club email to themselves. Now a rider who already has an email keeps it:
-- the registration is linked, a row is written here, and the address on file
-- gets a link. Only a confirm from that link moves the email.
--
-- `token` is a capability, like registrations.management_token. Nothing here
-- is readable by anon or by ordinary authenticated users; server actions use
-- the service role.
CREATE TABLE rider_email_change_requests (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id       UUID NOT NULL REFERENCES riders(id) ON DELETE CASCADE,
  previous_email TEXT NOT NULL,
  new_email      TEXT NOT NULL,
  token          UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  source         TEXT NOT NULL DEFAULT 'registration' CHECK (source IN ('registration')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_sent_at   TIMESTAMPTZ,
  expires_at     TIMESTAMPTZ NOT NULL,
  confirmed_at   TIMESTAMPTZ
);

CREATE INDEX idx_rider_email_change_requests_rider ON rider_email_change_requests(rider_id);

-- One open request per rider and address, so a repeat registration reuses the
-- row and cannot be used to flood the address on file.
CREATE UNIQUE INDEX rider_email_change_requests_one_open
  ON rider_email_change_requests (rider_id, lower(new_email))
  WHERE confirmed_at IS NULL;

ALTER TABLE rider_email_change_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON rider_email_change_requests FROM anon, authenticated;
GRANT SELECT ON rider_email_change_requests TO authenticated;

CREATE POLICY "rider_email_change_requests_select_admin" ON rider_email_change_requests
  FOR SELECT TO authenticated USING (is_admin());

COMMENT ON TABLE rider_email_change_requests IS
  'Email changes requested through the registration match dialog, pending confirmation from the address on file.';
