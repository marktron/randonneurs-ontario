# Finish validator

Reads the GPS recording a rider submits with a result, compares it with the route and each control's opening and closing time, and returns a verdict with per-control passage times and a plain reason for every exception, so organizers review only the exceptions.

Code: `lib/finish-validator/`. Scoring against real rides is described in `docs/finish-validator-scoring.md`.

## How results get checked

A rider's result can carry a GPS recording: a file they uploaded, or a link
they pasted. The finish validator compares that recording with the event's
route and control windows and stores a verdict the organizer sees next to the
result. The engine and its rules are described in the other sections of this
document; this section covers when a check runs, what it reads, where the
outcome is kept and what organizers see.

### What is never automatic

A check is advice. `checkResultTrack` reads `results` and writes only
`result_track_checks`. It never changes `results.status` or
`results.finish_time`, no trigger reads the checks table, and no award,
email or public page depends on it. The organizer still sets every status and
time.

Whether a clean verdict may make a result final without a person is a club
decision that has not been made. `AUTO_FINALIZE_VALIDATED_RESULTS` in
`lib/finish-validator/check-result.ts` is the named place to build that
behind. It is `false` and nothing reads it.

### When a check runs

| Trigger                                                       | Where                                                       |
| ------------------------------------------------------------- | ----------------------------------------------------------- |
| A rider submits a finish that has a file or a link            | `submitRiderResult` (`lib/actions/rider-results.ts`)        |
| A rider adds a ride file to a finish that is already recorded | `confirmResultUpload`                                       |
| A rider removes the ride file from a recorded finish          | `deleteResultFile`                                          |
| An organizer clicks "Check again" or "Check now"              | `recheckResultTrack` (`lib/actions/result-track-checks.ts`) |

The three rider-side triggers call `scheduleResultTrackCheck`
(`lib/finish-validator/schedule.ts`), which uses `after()` from `next/server`,
the same pattern as `lib/route-geometry/schedule.ts`. The rider's response
does not wait for the file download, RideWithGPS or the check. `after()` is
best effort: a check lost to a timeout or a restart leaves no row, the result
shows "Track not checked", and the organizer's button runs it. A DNF or DNS
is not checked. A file uploaded before the rider presses Submit is checked
when they submit, not at upload, so one submission is one check.

### What a check does

`checkResultTrack(resultId)` in `lib/finish-validator/check-result.ts`:

1. Loads the result. With neither a file nor a link it deletes any old check
   and stops.
2. Picks the track. The uploaded file (`gpx_file_path`, bucket
   `rider-submissions`) comes first and is read with `parseTrackFile`. Only
   when there is no file is the link (`gpx_url`) tried, through
   `fetchTrackFromLink` (see "Track links").
3. Builds the ride with `loadRideSpecForEvent` (below), passing the time the
   rider typed (converted to minutes, compared and never trusted) and the
   rider, so an approved pre-ride start is used.
4. Runs `validateRide` with the default options.
5. Upserts the outcome into `result_track_checks` and returns the stored row.

It never throws. Each way a check can fail to run is stored with a plain
sentence in `summary`, so the organizer sees why:

| Stored verdict | Meaning                                                                                                                       |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `validated`    | The engine found nothing to question                                                                                          |
| `review`       | At least one exception needs a person; each has its reason in `report.exceptions`                                             |
| `unreadable`   | The file is not a ride recording (wrong format, no points, no times, a planned route)                                         |
| `unavailable`  | No check could run: a link behind a login, no route line, no start time, an event type not checked, a storage or engine error |

An engine error is stored as `unavailable`, never as a pass.

### Building the ride for an event

`loadRideSpecForEvent(eventId, { submittedElapsedMin, riderId })` in
`lib/finish-validator/ride-spec.ts` returns the engine's `RideSpec`, where the
route line came from and where the controls came from, or `{ ok: false, reason }`
with a sentence for the organizer. The reading is separate from the assembly:
`assembleRideSpec` is pure (rows and a line in, a spec or a reason out) and is
what the unit tests exercise.

**Start.** `events.event_date` and `start_time` in Toronto time
(`computeEventStart`, the same function the brevet card uses). When `riderId`
is given and that rider's registration has an approved pre-ride
(`pre_ride_date`, `pre_ride_start_time`), the clock runs from the pre-ride
start instead.

**Controls.** `event_controls` in `position` order. These rows are already in
ride order: both writers (the admin import and the import at permanent
registration, `lib/events/import-controls.ts`) pass the posted controls through
`transformControlsForRide` before anything is saved, so a reversed or
alternate-start ride's distances run from the ride's own start. An event with
no saved controls has them read live from RideWithGPS through the same
transform (`loadRwgpsControlsForEvent`); a route that marks no controls at all
is still checked, on its start, its finish and the road between. A control
without coordinates is passed with none, and the engine times it from the
route line.

**Route line.** The full RideWithGPS track (`fetchRwgpsRouteMap`, precision
0 m), keeping RideWithGPS's own distances because the controls are measured in
them. When RideWithGPS cannot be reached, has no credentials or takes longer
than 12 seconds, the simplified `route_geometries` line is used instead at
400 m precision (see `docs/route-geometry.md`), stretched to the distance of
the last control. The stored line is used only when it has one segment, was
built from the route's current RideWithGPS id, and the event has saved
controls. The line is then re-expressed with `routeForRide` for a reversed or
alternate-start ride, so it matches the controls.

**Collections.** An event whose route is a RideWithGPS collection is checked
leg by leg: the legs are taken in the order they first appear in the controls
(`leg_rwgps_id`), each leg's track is fetched from RideWithGPS and fitted to
the span its controls give it, and controls sit at the cumulative distance
the brevet card computes their windows from (`cumulativeLegDistanceKm`). It
is refused, with the reason, when a control has no leg, when a later leg's
controls are measured from the event start (older rows), when a leg's track
and its last control disagree by more than 1.5 km or 2%, when two legs do not
meet within 2 km, or when the event is reversed or has an alternate start.
There is no stored-line fallback for collections.

**Time limit band.** The stricter of `getNominalDistance(events.distance_km)`
and `getNominalDistanceForRouteLength(route length)`, so a hand-entered 210 km
event on a 212 km route is held to the 200 km limit, not the 300 km one.

**Events that are not checked.** Each returns a reason and is stored as
`unavailable`:

- A flèche: a team ride on the team's own route with its own rules.
- An event with no start time, no route, or a route with no RideWithGPS link.
- A ride under 200 km. The club has not set a time limit for these (issue
  #186) and the engine would hold them to the 200 km limit of 13h30, which
  could pass a ride an organizer would refuse. `CHECK_RIDES_UNDER_200_KM` in
  `ride-spec.ts` is the switch, off until the engine is given the club's
  limit.
- A route line more than 5 km shorter than the event distance, or more than
  25% longer: the wrong route is linked.
- A control more than 2 km past the end of the line, or an alternate start
  beyond it: the controls and the route do not match.

### What organizers see

On the event's admin page (`components/admin/event-results-manager.tsx`), each
result with a file or a link shows a pill beside the evidence icons. The
label and icon carry the meaning; colour only repeats it.

| Pill                       | Meaning                                              |
| -------------------------- | ---------------------------------------------------- |
| Track OK 10:26             | Validated, with the elapsed time the recording shows |
| Check: 2 exceptions        | Needs a person; the count is of blockers, not notes  |
| Unreadable                 | The file is not a usable recording                   |
| No track data              | The check could not run; the dialog says why         |
| Track changed, check again | The rider replaced the file or link after the check  |
| Track not checked          | There is a file or link but no stored check          |

Clicking the pill opens `TrackCheckDialog`
(`components/admin/track-check-dialog.tsx`): the summary, the exceptions with
their reasons, a table of controls (name, km, open to close, detected passage,
status), the engine's notes and anything the file reader noticed. Times are
Toronto time, formatted with `formatControlTime`.

- **Check again** runs `recheckResultTrack` and updates the pill. It is
  allowed on a submitted event, because it changes no result, and writes no
  audit entry.
- **Use this time** puts the tracked time into the row's Time field and
  focuses it. It saves nothing: the field saves on Enter or on leaving it, as
  it always has. It is disabled unless the row's status is Finished, hidden on
  a submitted event, and not offered from a stale check.

The page loads all checks for the event in one read
(`getEventTrackChecksForAdmin`). Both actions require an admin.

A check is stale when its `track_ref` no longer equals the result's current
track (`gpx_file_path`, else `gpx_url`). The pure rules for the pill and for
staleness are in `lib/finish-validator/track-check.ts`.

### Rider side

The result form accepts GPX, TCX and FIT files up to 100 MB (see "Rider
Submissions Bucket" in `docs/file-uploads.md`). When a rider pastes a Strava,
Garmin Connect or Komoot link and has not uploaded a file, the form shows one
line saying that a file lets the ride be confirmed automatically. It does not
block the submission.

### Limits to know about

- A check downloads and parses the whole file in memory inside the request's
  `after()` window. A 100 MB GPX is the worst case.
- Every check fetches the route from RideWithGPS; nothing is cached between
  checks.
- The rider's file is stored in the public `rider-submissions` bucket, as
  before. The check's own output is admin only.
- Changing the route, controls or start time of an event does not re-run its
  checks. Use "Check again".

## Track links

`classifyTrackLink(url)` (`lib/finish-validator/track-link-kind.ts`, pure and
used by the rider form; re-exported from `track-link.ts`) names the service a
link belongs to. `fetchTrackFromLink(url)` (`lib/finish-validator/track-link.ts`)
returns the recording or a sentence saying why not. It never throws and
allows RideWithGPS 10 seconds per request.

| Link                                 | Provider            | Fetched? | Why                                                                                   |
| ------------------------------------ | ------------------- | -------- | ------------------------------------------------------------------------------------- |
| `ridewithgps.com/trips/{id}`         | `ridewithgps_trip`  | Yes      | A recording. Read as JSON; see below                                                  |
| `ridewithgps.com/routes/{id}`        | `ridewithgps_route` | No       | A route is a plan, not a recording of a ride                                          |
| `strava.com/activities/{id}`         | `strava_activity`   | No       | Strava serves the points only to the logged-in rider (or an app the rider authorised) |
| `strava.app.link/...`                | `strava_short`      | No       | A share link to the same thing                                                        |
| `connect.garmin.com/...`             | `garmin`            | No       | Behind the rider's Garmin login                                                       |
| `komoot.com/tour/{id}` (any country) | `komoot`            | No       | Behind the rider's Komoot login                                                       |
| Anything else                        | `other`             | No       | The server does not fetch addresses it does not know                                  |

For the services behind a login, the stored reason tells the organizer exactly
that and to ask the rider for the GPX or FIT file. The pages are not scraped:
the points are not in them for a logged-out visitor, and doing so would break
the services' terms. Reading Strava properly would need each rider to
authorise a club Strava app; that is not built.

An unknown address is never fetched, whatever it ends in. A rider-supplied URL
fetched from the server could be pointed at an internal address.

**RideWithGPS trips.** The trip is requested from
`https://ridewithgps.com/api/v1/trips/{id}.json` with the site's API
credentials (`RWGPS_API_KEY`, `RWGPS_AUTH_TOKEN`, the same headers as the
route fetchers in `lib/rwgps.ts`). If that is refused, or the deployment has no
credentials, the public `https://ridewithgps.com/trips/{id}.json` is tried
without credentials. A `privacy_code` in the pasted link is passed on. The
points are `track_points` with `x` longitude, `y` latitude, `t` epoch seconds
and `e` elevation, at the top level or under `trip`; both shapes are read
(`parseRwgpsTrip`). A trip with no times is treated as a planned line. A 401,
403 or 404 from both addresses is reported as a private or deleted trip, with
the advice to make it public or upload the file.

The club's credentials see public trips and the club account's own. They do
not see another rider's private trip.

## Schema

`result_track_checks`, created in
`supabase/migrations/20261226120000_result_track_checks.sql`. One row per
result, replaced on every check, deleted with the result.

| Column              | Type                   | Meaning                                                                                                                 |
| ------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `result_id`         | UUID, primary key      | The result; `ON DELETE CASCADE`                                                                                         |
| `verdict`           | TEXT, not null         | `validated`, `review`, `unreadable` or `unavailable` (CHECK)                                                            |
| `summary`           | TEXT, not null         | One plain line for the list                                                                                             |
| `elapsed_minutes`   | INTEGER                | Official start to arrival at the finish; null when no finish was seen. Not negative (CHECK)                             |
| `report`            | JSONB object, not null | The whole `ValidationResult` plus `track` (format, name, creator, reader warnings), or `{ "reason" }` when no check ran |
| `source`            | TEXT, not null         | `file` or `link` (CHECK)                                                                                                |
| `track_ref`         | TEXT                   | The `gpx_file_path` or `gpx_url` that was checked; compared with the result to detect a stale check                     |
| `route_source`      | TEXT                   | `rwgps` or `stored_geometry` (CHECK); null when no route was loaded                                                     |
| `validator_version` | TEXT, not null         | `VALIDATOR_VERSION` at the time of the check                                                                            |
| `checked_at`        | TIMESTAMPTZ, not null  | When the check ran                                                                                                      |

Access: row level security is on. Every grant to `anon` and `authenticated`
is revoked, then `authenticated` gets `SELECT` with a policy `USING (is_admin())`,
the same shape as `rider_email_change_requests`. `service_role` is granted
explicitly. Server code writes with the service role; nothing else can. The
table is kept from `anon` because the report holds times and places taken from
the rider's recording.

`types/supabase.ts` carries the table (added by hand, in the generated
format).

A second migration, `20261226120100_rider_submissions_accept_fit_tcx.sql`,
adds `application/vnd.ant.fit` and `application/vnd.garmin.tcx+xml` to the
`rider-submissions` bucket's allowed types (`supabase/config.toml` matches).

Tests: `tests/integration-real/result-track-checks.test.ts` covers the
constraints, the cascade, the anon refusals and `checkResultTrack` against
the real schema. The unit tests are under `tests/unit/lib/finish-validator/`
(`ride-spec`, `track-link`, `track-check`, `check-result`, `upload-format`,
`schedule`), `tests/unit/lib/result-track-checks-actions.test.ts` and
`tests/unit/components/track-check-dialog.test.tsx`.
