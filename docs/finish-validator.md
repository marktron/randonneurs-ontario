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
start instead. If the registration cannot be read, the ride is refused
(`unavailable`) and is never judged against the event's start by default.
`createTorontoDate` (`lib/brmTimes.ts`) uses the UTC offset in force at the
start itself, so a start before 2 am on a day the clocks change is placed
correctly.

**Controls.** `event_controls` in `position` order. These rows are already in
ride order: both writers (the admin import and the import at permanent
registration, `lib/events/import-controls.ts`) pass the posted controls through
`transformControlsForRide` before anything is saved, so a reversed or
alternate-start ride's distances run from the ride's own start. An event with
no saved controls has them read live from RideWithGPS through the same
transform (`loadRwgpsControlsForEvent`); a route that marks no controls at all
is still checked, on its start, its finish and the road between, but never
validated: its spec carries `controlsKnown: false` and the engine adds the
`controls_unknown` exception. When that
live read warns that the rider's chosen start no longer fits the route
(`START_BEYOND_ROUTE_WARNING`, `START_OFF_TRACK_WARNING`), the ride is refused:
the controls and the line would not be measured from the same point. A control
without coordinates is passed with none, and the engine times it from the
route line. Each control sits at the distance the brevet card computes its
window from (`controlWindowDistancesKm`): the stored distance, or the sum over
the legs when every control carries a leg tag.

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

| Pill                       | Meaning                                                      |
| -------------------------- | ------------------------------------------------------------ |
| Track OK 10:26             | Validated, with the elapsed time the recording shows         |
| Check: 2 exceptions        | Needs a person; the count is of blockers, not notes          |
| Unreadable                 | The file is not a usable recording                           |
| No track data              | The check could not run; the dialog says why                 |
| Track changed, check again | The rider replaced the file or link after the check          |
| Event changed, check again | The event's start, controls or route changed after the check |
| Track not checked          | There is a file or link but no stored check                  |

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
track (`gpx_file_path`, else `gpx_url`).

A check is also out of date when the event is no longer what the ride was
judged against. Every check that ran stores a `basis` in its report: the start
of the rider's clock, the number of controls saved on the event and the
route's RideWithGPS reference. `getEventTrackChecksForAdmin` reads the event
as it is now (database only: the event, its pre-ride registrations and its
controls) and sets `eventChanged` on a check when the start differs (including
a pre-ride approved, moved or removed), when a control was added, removed or
edited after the check (`event_controls.created_at` / `updated_at`), or when
another route is linked. Such a check shows "Event changed, check again", its
dialog says so, and "Use this time" is not offered from it. It is not re-run
by itself. Not seen: a route edited on RideWithGPS under the same id.

The pure rules for the pill and for both kinds of staleness are in
`lib/finish-validator/track-check.ts` (`isTrackCheckStale`,
`eventChangedSince`).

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
  checks. They are marked "Event changed, check again" (see above); use
  "Check again".
- An organizer changing a result's status or time does not touch its check.
  The check compared the recording with the time the rider typed, so its
  "time differs" note can be out of date after such an edit.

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
without credentials. A `privacy_code` in the pasted link is passed on. The request
that carries the credentials does not follow redirects (they travel in custom
headers, which a redirect would carry along), and an answer declared larger
than 80 MB (`TRACK_LINK_MAX_BYTES`) is not read. The
points are `track_points` with `x` longitude, `y` latitude, `t` epoch seconds
and `e` elevation, at the top level or under `trip`; both shapes are read
(`parseRwgpsTrip`). A trip with no times is treated as a planned line. A 401,
403 or 404 from both addresses is reported as a private or deleted trip, with
the advice to make it public or upload the file.

The club's credentials see public trips and the club account's own. They do
not see another rider's private trip.

Checked against the live service in December 2026: the public address
answers with the trip at the top level, points carrying `x`, `y`, `e`, `t`
(seconds) beside distance, speed, heart rate and cadence, sometimes a first
point with a time and no position (skipped); 403 with a "resource is private"
message for a private trip and 404 "Record not found" for one that does not
exist; the API answers 401 without valid credentials. The shape of the
authenticated API answer has not been checked against the live service.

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

## What the engine checks

`validateRide(track, ride, options)` in `lib/finish-validator/validate.ts`
takes the parsed recording, the ride (`RideSpec`: start time, route line,
controls) and the club settings, and returns a `ValidationResult`: a verdict,
one passage per control, and a list of exceptions. It reads nothing and writes
nothing.

The verdict is `validated` only when there is no blocker. A blocker is an
exception that needs a person. A note is shown but does not stop validation.
`unreadable` means the file is not a recording at all. Everything else is
`review`. The rule above all others: a ride an organizer would refuse must
never come out `validated`. What the recording does not prove is an exception,
not a pass.

The checks run in this order. Each lists its exception codes, the sentence the
organizer reads, and whether it blocks.

**1. Is the file a recording?** If not, nothing else is judged.

| Code                     | Sentence                                                                                                                                        | Blocks            |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `no_points`              | The file has no GPS points in it.                                                                                                               | Yes, `unreadable` |
| `route_not_recording`    | The file is a planned route, not a recording of a ride: none of its points has a time.                                                          | Yes, `unreadable` |
| `no_timestamps`          | Only N of M points in the file have a time, so passage times cannot be read from it.                                                            | Yes, `unreadable` |
| `unsupported_event`      | This event has no route line to compare the track with.                                                                                         | Yes               |
| `route_line_broken`      | The route line for this ride jumps N km from one point to the next at km K. … not judged.                                                       | Yes               |
| `ride_data_inconsistent` | The control "NAME" has no distance along the route… / The route line is N km long, but the ride is given as M km… The recording was not judged. | Yes               |
| `ride_data_inconsistent` | This ride is held to the time limit of a 300 km event (20:00 h), but its route is 203.0 km long. … (The ride is still judged.)                  | Yes               |

`route_line_broken` is what an alternate start on a route that is not a loop
produces: `routeForRide` wraps the line round from the posted finish to the
posted start, and on a point-to-point route there is no road between them.
The engine looks for a step of the line that is more than 2 km longer on the
ground than the line's own distances say, and stops there.

`ride_data_inconsistent` is the engine not trusting what it was given: a
control with no distance or no radius, a control more than 2 km past the end
of the route, a line 10% or more longer or shorter than the ride's stated
length, or a time-limit band the route is too short for (a 203 km route held
to the 300 km limit). The loader refuses most of these itself; the engine
checks again.

**2. What the file reader noticed, and the clock.**

| Code              | Sentence                                                                                                                      | Blocks |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------ |
| `file_damaged`    | (The reader's sentence about a failed checksum or damaged data.) A person should look at the recording before it is accepted. | Yes    |
| `file_warning`    | (Any other sentence from the reader, for example "The file is cut off before its end.")                                       | No     |
| `clock_irregular` | The recording's clock runs backwards by N min at one point, so its times cannot be trusted as they stand.                     | Yes    |
| `gps_glitch`      | N points where the GPS jumped were ignored. (Five or more.)                                                                   | No     |

A file that is cut off is only a note, because the rest of the checks work on
what was read: if the points stop before the finish, the finish is not
reached and the ride is not validated.

**3. Where on the route is each point?** Each point within `corridorM` of the
line is placed on it. On a road the route uses twice (an out-and-back, a
lollipop, a figure-eight) the engine picks the pass that fits the distance
ridden. Two neighbouring points prove the road between them when they are no
more than `maxHopM` apart and the route distance between them is about what
the straight line allows. Only steps in the route's direction count as riding
it.

| Code               | Sentence                                                                                                                                        | Blocks |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `wrong_direction`  | Most of the recording runs against the direction of the route (N km backwards, M km forwards). Was this ride registered in the wrong direction? | Yes    |
| `wrong_direction`  | Km A to B of the route (N km) is in the recording in the opposite direction to the route.                                                       | Yes    |
| `sparse_recording` | The recording has N points, typically X km and Y min apart. That is too few to show which roads were ridden between them.                       | Yes    |
| `not_on_route`     | The recording does not follow this route: only N km of the M km route appear in its K km.                                                       | Yes    |

**4. Controls, in order.** A start and a finish are added when the list has
none. For each control the engine finds the stays within its radius at the
right distance along the route. The start is the last time the rider leaves
it with the whole ride still to come; each later control must be reached
after the one before. A control whose coordinates are further from the route
than its radius, or that has none, is timed from the route line.

Entering the radius is not arriving. The arrival is the first moment the
rider is as close to the control as they come during that stay (to within
50 m along the road), or the moment they stop within 150 m of that and get no
closer for 3 minutes (the car park beside the door). A rider who stops 450 m
short and rides on to the control later arrives when they get there. A rider
is also not at a control before they are far enough along the route to be: a
route that passes its finish and loops back to it is timed at the end.

Leaving works the other way round: the rider has left once they are more than
100 m further away than the closest they came, or have moved off from where
they stood. The rider counts as leaving the start no more than 500 m from it,
whatever the radius, so an early start cannot be hidden by waiting down the
road.

The start is a point on the route as well as a place: a rider placed more
than 600 m along the route is down the road, not at the start, even where the
route brings them back inside the start's radius (a hook out of town that
passes 470 m from the start after a kilometre, a lap round the block). Such a
pass is never the departure, so the rider is timed from when they left km 0
and the road ridden since counts. (On a loop, riding in over the last
kilometres of the route is arriving at the start, not being down the road.)
If the recording begins inside the radius with the rider already down the
road, the departure is worked back from the distance and speed it shows.

Windows are the minutes `computeControlTimes` gives, added to the start
instant, so they do not depend on the time zone the code runs in.

| Code                         | Sentence                                                                                                                                                               | Blocks |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `control_location_off_route` | NAME: the stored location is N m from the route at km K, so the passage time is taken from the route instead. Check the control's coordinates.                         | No     |
| `control_missed`             | NAME (km K): the recording does not show the rider there.                                                                                                              | Yes    |
| `controls_out_of_order`      | NAME (km K): the recording shows the rider there, but not after the controls listed before it and before those listed after it.                                        | Yes    |
| `finish_not_reached`         | The recording does not show the rider reaching the finish: it is last on the route at km K of T.                                                                       | Yes    |
| `control_missed`             | NAME (km K): the recording comes no closer to it than N m, and the stretch of route it is on (km A to B) is not in the recording. The rider did not go to the control. | Yes    |

The last row is for a control on a short stretch the rider skipped (an info
control up a dead-end lane): passing within its radius on the main road does
not count when 300 m or more of route around the control is unproven and the
rider never came within the corridor of it. It is reported with the gaps in
step 8.

**5. Is this the right ride on the right clock?** Judged from when the rider
leaves the start.

| Code          | Sentence                                                                                                                                                                                                           | Blocks |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| `wrong_day`   | The rider leaves the start at TIME on DATE, but this ride started at TIME on DATE. It looks like a recording of a different ride.                                                                                  | Yes    |
| `clock_shift` | The rider leaves the start at TIME by the recording's clock, N h before/after the official start to within a few minutes. Either the device clock or time zone was wrong, or the ride started at a different time. | Yes    |
| `early_start` | The rider leaves the start at TIME, N min before the official start at TIME. (More than 30 min early.)                                                                                                             | Yes    |
| `late_start`  | The rider leaves the start at TIME, N after the official start. The start control closed at TIME. (More than `maxStartOffsetMin` late.)                                                                            | Yes    |

When one of these fires, or the clock runs backwards, the control windows are
not judged: the times mean nothing until a person has decided what the clock
was.

**6. The start.**

| Code                 | Sentence                                                                                                                                                                         | Blocks |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `start_not_recorded` | The recording never shows the rider at the start: it first joins the route at km K, at TIME.                                                                                     | Yes    |
| `start_not_recorded` | The first N km of the route are not in the recording after the rider leaves the start.                                                                                           | Yes    |
| `early_start`        | The rider left the start at TIME, N min before the official start at TIME. (More than `earlyStartToleranceMin`.)                                                                 | Yes    |
| `early_start`        | The recording begins at TIME with the rider already N m along the route and moving. At the speed it shows, the rider left the start about TIME, N min before the official start. | Yes    |
| `late_start`         | The rider left the start at TIME, N min after the official start and after the start control closed at TIME. (More than `startCloseMin`.)                                        | Yes    |
| `late_departure`     | The rider left the start at TIME, N min after the official start. The clock still runs from TIME. (More than 10 min.)                                                            | No     |

**7. Each control's window, and the time limit.** A rider who arrives early
may wait: an intermediate control is early only if the rider has left before
it opens. The finish closes at the overall limit.

| Code              | Sentence                                                                                                   | Blocks                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `control_early`   | NAME (km K): passed at TIME, N min before it opened at TIME.                                               | Yes                                                         |
| `control_early`   | The rider reached the finish at TIME, N min before the finish control opened at TIME.                      | Yes                                                         |
| `control_late`    | NAME (km K): arrived at TIME, N min after it closed at TIME.                                               | Yes, unless `enforceIntermediateClose` is off (then a note) |
| `over_time_limit` | The rider reached the finish at TIME, H:MM after the official start. The limit is H:MM (TIME): N min over. | Yes                                                         |

**8. Is every kilometre ridden, in order?** Road counts from the rider's
arrival at the start to the end of their first stay at the finish; riding to
the start or home again proves nothing. Stretches of route with no proof are gaps. A gap of
`maxGapKm` or more is reported by what the rider did instead. Shorter gaps
are added up, together with the route distance that points recorded more than
`sparseHopM` apart cannot account for, and held to `maxTotalGapKm`.

The route must also be ridden in order. The engine follows the ride through
time and keeps the furthest point reached with everything before it ridden
first. Riding a stretch again, or going back for a dropped bottle and carrying
on, changes nothing. Jumping ahead and coming back later for the stretch
skipped does not count the road ridden beyond it, unless the rider then rides
on from there again.

Last, the recording must be as long as the road it follows. Each step between
two points is credited with the route between them, which can be longer than
the step (a bend). Over the whole ride the steps must add up to about the
route they are credited with: if they fall short by more than `maxTotalGapKm`
and more than 6%, the recording has followed a winding line from inside the
corridor without riding its length.

| Code                   | Sentence                                                                                                                                                                                                                                                                                                                           | Blocks |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `route_gap_shortcut`   | The rider left the route at km A (TIME) and rejoined it at km B (TIME) after N km. M km of the route was not ridden: the way taken was X km shorter.                                                                                                                                                                               | Yes    |
| `route_gap_shortcut`   | At TIME the recording goes straight from km A of the route to km B, which are at the same place. The N km of route between km A and km B was not ridden.                                                                                                                                                                           | Yes    |
| `route_gap_detour`     | The rider left the route at km A (TIME) and rejoined it at km B (TIME) after N km off it. M km of the route was not ridden; the way taken was X km longer.                                                                                                                                                                         | Yes    |
| `route_gap_unrecorded` | Km A to B (N km) of the route is not in the recording: between TIME and TIME it has a hole of X km with no point for Y min. The recording was paused or the device stopped.                                                                                                                                                        | Yes    |
| `route_gap_unrecorded` | Km A to B (N km) of the route is not in the recording between the start and the finish.                                                                                                                                                                                                                                            | Yes    |
| `finish_not_reached`   | The last N km of the route (from km K) are not in the recording before the rider is first seen at the finish (TIME).                                                                                                                                                                                                               | Yes    |
| `route_out_of_order`   | The route was not ridden in order. At TIME the rider is at km B, having ridden the route in order only as far as km A; the road from km A to km B is in the recording only earlier/later (from TIME). A rider who leaves the route rejoins it where they left, so the N km of route in the recording after km A are not confirmed. | Yes    |
| `route_gaps_total`     | N km of the route is missing from the recording in K short stretches, each under X km; and … That is more than the Y km allowed in total.                                                                                                                                                                                          | Yes    |
| `route_gaps_total`     | The recording is shorter than the road it follows: where it is on the route, its points are N km apart in all, but the route between them is M km, X km more. …                                                                                                                                                                    | Yes    |
| `small_gaps`           | N km of the route in K short stretches (each under X km) is off the line or unrecorded. Within the allowed Y km.                                                                                                                                                                                                                   | No     |

**9. Faster than a bicycle, or too even to be a ride.** Measured between the
start and the finish only.

| Code              | Sentence                                                                                                                                                                                                          | Blocks |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `vehicle_speed`   | Between TIME and TIME the recording covers N km, an average of V km/h (around km K). That is faster than a bicycle holds for 10 minutes.                                                                          | Yes    |
| `vehicle_speed`   | Between TIME and TIME the recording covers N km, an average of V km/h (around km K). Over the whole ride the rider moves at W km/h.                                                                               | Yes    |
| `synthetic_track` | The speed in this file hardly changes: P% of the ride is at V km/h to within 2%, measured 2 km at a time. A ride on a road does not hold one speed like that; a planned route with times added by a program does. | Yes    |
| `synthetic_track` | From km A to km B the speed in this file hardly changes: every 2 km of those N km is at V km/h to within 2%. … (70 km or more in a row.)                                                                          | Yes    |
| `vehicle_speed`   | Over the whole ride the recording moves at V km/h whenever it moves (N km in H:MM h, stops left out). That is faster than a bicycle holds for a whole ride.                                                       | Yes    |

**10. The time the rider typed.**

| Code                     | Sentence                                                                                                                 | Blocks |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ------ |
| `submitted_time_differs` | The rider entered a time of H:MM; the recording shows H:MM from the official start to the finish, a difference of N min. | Yes    |

**11. What the check itself was missing.** These block however clean the ride
looks.

| Code                | Sentence                                                                                                                                                                                                                                                                      | Blocks |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `coarse_route_line` | This ride was checked against a simplified copy of the route line (accurate to about 400 m), not against the full line. Short cuts smaller than that cannot be seen on it, so the ride cannot be confirmed from this check alone: check it again against the full route line. | Yes    |
| `controls_unknown`  | No controls are known for this ride: the route marks none and none are saved on the event. Only the start, the finish and the road between them were checked, so the controls have to be confirmed by a person.                                                               | Yes    |

`coarse_route_line` appears when `RideSpec.routePrecisionM` is above zero,
which today means RideWithGPS could not be reached and the stored 400 m line
was used. `controls_unknown` appears when `RideSpec.controlsKnown` is `false`.

**12. Verdict.** With no blocker, every passage must still be `ok` and the
finish inside the limit, or the engine adds a last `finish_not_reached`
("The recording does not show a complete ride inside the time limit."). The
summary line is "Validated: 203.0 km in 10:26, 5 of 5 controls in their
windows" or "Needs review (N exceptions):" followed by the first blocker.

### Passages and the caller's controls

`passages` is in ride order. That is not always the order of
`RideSpec.controls`: the engine sorts controls by distance and adds a start
or a finish when the list has none. Each passage therefore carries
`sourceIndex`, its place in the caller's `controls` (null for one the engine
added), and the control's `id` when the caller gave one. An exception's
`controlIndex` points into `passages`. To get from a passage to an
`event_controls` row, use `id`; to get to `spec.controls`, use `sourceIndex`.
The scorer's check-in comparison (`checkinDiffsMin`) does the latter.

### A time limit that is not ACP's

`RideSpec.limitMinOverride` (minutes) replaces the ACP limit for the ride: it
is the limit in the report and the closing time of the finish, and no
intermediate control closes after it. It exists for rides under 200 km, which
the ACP table in `lib/brmTimes.ts` does not cover. Nothing sets it today.
`CHECK_RIDES_UNDER_200_KM` in `ride-spec.ts` stays off until the club has
chosen a limit (issue #186); the switch can then be turned on with that limit
passed here.

## Club settings

The options of `validateRide`, with the defaults in `DEFAULT_OPTIONS`
(`validate.ts`). "To confirm" marks a value the club has not yet agreed; it
is a first guess and should be set against real rides and organizers'
rulings.

| Option                                                             | Default              | Meaning                                                                                                               | Status     |
| ------------------------------------------------------------------ | -------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------- |
| `corridorM`                                                        | 150 m                | How far from the route line a point may be and still count as on the route                                            | To confirm |
| `maxGapKm`                                                         | 1 km                 | Longest single stretch of route that may go unridden or unrecorded                                                    | To confirm |
| `maxTotalGapKm`                                                    | 5 km                 | Most of the route that may go unproven in total, over all short gaps                                                  | To confirm |
| `enforceIntermediateClose`                                         | on                   | Whether arriving at an intermediate control after it closed blocks. Off, it is a note; the finish limit always blocks | To confirm |
| `submittedTimeToleranceMin`                                        | 10 min               | How far the time the rider typed may be from the recording's before a person looks                                    | To confirm |
| Control radius                                                     | 500 m                | Per control (`event_controls.radius_m`), not an option: how close the recording must come to count as at the control  | To confirm |
| `maxHopM`                                                          | 1000 m               | Two neighbouring points further apart than this prove nothing about the road between them                             |            |
| `sparseHopM`                                                       | 250 m                | Points further apart than this are sparse: route beyond the straight line between them counts as unproven             |            |
| `earlyStartToleranceMin`                                           | 2 min                | How long before the official start the rider may be seen leaving                                                      |            |
| `startCloseMin`                                                    | 60 min               | When the start control closes, after the official start                                                               |            |
| `maxStartOffsetMin`                                                | 120 min              | A departure later than this is a wrong clock or another ride, and the control times are not judged                    |            |
| `controlOpenGraceMin`                                              | 1 min                | How long before a control opens the rider may be seen leaving it                                                      |            |
| `controlCloseGraceMin`                                             | 0 min                | Grace on a control's closing time and on the finish limit                                                             |            |
| `vehicleSpeedKmh`, `vehicleWindowMin`                              | 50 km/h, 10 min      | An average above this over this long is not a bicycle                                                                 |            |
| `vehicleLongSpeedKmh`, `vehicleLongWindowMin`, `vehicleLongFactor` | 40 km/h, 30 min, 1.5 | A second test: this fast for this long and this many times the rider's own moving pace                                |            |
| `vehicleMovingSpeedKmh`                                            | 38 km/h              | A third test: the speed the rider moves at over the whole ride, stops left out                                        |            |

A setting that is missing, `undefined`, not a number or negative is ignored
and the default is used (`resolveOptions`); so is a zero for the vehicle
windows and factor. A bad setting never switches a check off.

Fixed in the code, not options: the arrival and departure distances (50 m,
150 m, 100 m, 3 minutes); the rider leaves the start within 500 m of it
(`START_HOLD_M`); 300 m of unproven route around a control the rider did not
come near is a missed control (`CONTROL_GAP_KM`); a route-line step more than
2 km longer on the ground than on the line is a break (`LINE_BREAK_M`); the
recording may be 6% shorter than the route it is credited with
(`SHORTFALL_SHARE`); the even-pace test (2 km pieces, 2%, 85% of the ride or
70 km in a row).

A simplified route line widens the corridor by its precision (150 m + 400 m),
and is never validated against.

`VALIDATOR_VERSION` (`2026.12.4`) is stored with every check. Bump it whenever
a rule or a default changes, so stored verdicts can be told apart.

## What it cannot see

The engine compares positions and times in a file with a line and a table of
windows. It cannot tell:

- **A uniform time shift.** Every timestamp moved by the same amount looks
  like the same ride started earlier or later. A shift that shows the rider
  leaving more than 2 minutes early, or that is hours long, is caught. A
  rider who really left late can move the times back as far as the official
  start and gain that much; this is not seen.
- **Whose recording it is.** A file recorded by another rider on the same
  ride, or by the same rider on another bicycle's computer, passes.
- **A spliced recording.** Two real recordings joined at a point where place
  and time both fit cannot be told from one.
- **A careful fake.** An exported route given times that vary with slope and
  include stops passes the even-pace test. That test only catches the lazy
  kind, and only when it runs for 70 km or most of the ride.
- **A slow or short lift.** A car at bicycle speed (under 38 km/h all day),
  or a fast lift shorter than the 10 and 30 minute windows, or one hidden in
  a recording gap shorter than `maxGapKm`, is not seen.
- **Cuts inside the corridor or under the gap limits.** A short cut that
  stays within `corridorM` of the line, or skips less than `maxGapKm` at a
  time and `maxTotalGapKm` in all, passes. So does up to 500 m banked at the
  start, and a recording up to 6% shorter than a line that winds inside the
  corridor.
- **What happened at a control.** Passing within the radius counts. The
  engine does not know whether the rider stopped, bought anything or had a
  card signed.
- **Rules outside the track.** Outside support, lights, drafting a vehicle,
  membership, registration.
- **GPS spoofing.** A device or app fed false positions in real time is out
  of scope.

These are reasons a clean verdict is advice to an organizer until the club
decides otherwise (see "What is never automatic").

## The try-it page

`scripts/finish-validator/demo-page/` is a standalone page that runs the same
engine in the browser (nothing is uploaded). It is not part of the site.

```
npx tsx scripts/finish-validator/demo-page/build-events.ts   # once: real events, into .finish-check-data
node scripts/finish-validator/demo-page/build.mjs <out-dir> [<data-dir>]
```

`build-events.ts` reads the public calendar in `supabase/seed.sql` (events and
routes only), keeps the season's brevets of 200 km and more that have a start
time and a route with one RideWithGPS id, and fetches each route once (calls
300 ms apart, cached, `--max-routes` 60 by default). It writes `events.json`
and one `routes/<rwgpsId>.json` per route: the full line (thinned to 15 m only
when a file would pass 400 KB) and the controls. An event the site itself
would refuse (`assembleRideSpec`: under 200 km, a route far from the event's
distance) is left out and listed in the summary.

With `RWGPS_API_KEY` and `RWGPS_AUTH_TOKEN` set, routes come through
`fetchRwgpsRouteForImport`, exactly as the site imports controls. Without
them the script reads the public `ridewithgps.com/routes/<id>.json` and
reshapes it for the same `extractControlsWithCoords`: there a pin's type is
`poi_type_name`, and its passes are the track points that carry its id as
`poi_id`. A control pin that is not attached to the track has no distance
that way and is skipped (the summary counts them); routes that also mark
their controls as course points lose nothing.

`build.mjs` copies `events.json` and `routes/` beside the page when the data
folder has them. The page fetches them relatively; opened from a file, or
built without data, it offers its two invented example routes only.

`tests/unit/lib/finish-validator/real-route.test.ts` runs the engine offline
on one of these files (`tests/fixtures/finish-validator/rwgps-route-35854243.json`).
