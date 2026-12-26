-- Riders may upload the FIT or TCX file of a ride as well as GPX, so the
-- finish validator can read what their device wrote (docs/finish-validator.md).
-- FIT has no registered media type; application/vnd.ant.fit is the one in
-- common use, and the upload form sets it from the file's content.
--
-- Adds to the bucket's list instead of replacing it, so anything added by
-- hand in production stays. A NULL list already allows every type.
-- Keep supabase/config.toml ([storage.buckets.rider-submissions]) in step.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY(
  SELECT DISTINCT t
  FROM unnest(
    allowed_mime_types || ARRAY['application/vnd.garmin.tcx+xml', 'application/vnd.ant.fit']
  ) AS t
  ORDER BY t
)
WHERE id = 'rider-submissions'
  AND allowed_mime_types IS NOT NULL;
