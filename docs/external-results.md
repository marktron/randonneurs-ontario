# Rides with Other Clubs (External Results)

## Overview

A member can have rides they finished with another club, such as Randonneurs
USA, shown on their rider page and in their year in review. These rides sit in
their own table, `external_results`, and are entered by an admin.

What they do:

- Appear on `/riders/[slug]`, mixed into the yearly tables by date, with the
  club and region in the Notes column ("Randonneurs USA · FL: Southern").
- Count in the personal totals on that page (rides, km, seasons) and in the
  page's metadata description.
- Appear in the rider's year in review and count in its totals, longest ride,
  timeline and share image. They have no route, so the map does not draw them.

What they never do:

- Count toward any award, record, leaderboard, club total or admin report.
- Assign a rider number, change `member_since`, or use up a Trial Member's
  ride.
- Put a rider on the public riders list or the year-in-review email list.
  Both still need at least one Randonneurs Ontario result.

A rider's totals on their own page can therefore be higher than the figures on
`/records` for the same rider. That is accepted (decided 2026-12-29).

## Why a separate table

Everything club-side reads `results`: the award reconcilers, the rider-number
and `member_since` triggers, the records RPCs, `get_season_club_totals`, the
admin report RPCs and the trial-membership check. Most of them filter by
status and season only. A ride stored in `results` under the `other` chapter
would have been picked up by First Brevet, Super Randonneur, about ten records
and the club totals, and each new function would have had to remember to
exclude it.

Nothing reads `external_results` except the three loaders listed below, so the
exclusion needs no filters. When adding a new reader of `results`, there is
nothing to do. When adding a new personal total, decide whether it should
include these rides and add the query if so.

## Schema

Migration: `supabase/migrations/20261229120000_external_results.sql`. The shape
follows section 4.3 of
`docs/superpowers/specs/2026-09-04-rider-accounts-design.md`, plus `region` and
`source_url`.

| Column                       | Notes                                                         |
| ---------------------------- | ------------------------------------------------------------- |
| `rider_id`                   | FK to `riders`, cascades on delete                            |
| `ride_date`                  | The season is the calendar year of this date                  |
| `organizer`                  | The club, e.g. "Randonneurs USA"                              |
| `region`                     | Optional, e.g. "FL: Southern"                                 |
| `event_name`                 | RUSA calls this the route name                                |
| `event_type`                 | `brevet`, `populaire`, `fleche` or `permanent`                |
| `distance_km`                | Whole km, 1 to 5000                                           |
| `finish_time`                | Interval, optional                                            |
| `homologation_number`        | The other club's certificate number, optional                 |
| `source_url`                 | Set by an import                                              |
| `status`                     | `pending`, `approved`, `rejected`. Admin entries are approved |
| `reviewed_by`, `reviewed_at` | Set on admin entry                                            |
| `created_by`                 | The admin who added it                                        |

Only finished rides are recorded, so there is no outcome column.

A unique index on `(rider_id, lower(organizer), lower(homologation_number))`
allows one row per certificate per club per rider. This is what makes a second
import of the same page update rows instead of duplicating them. Rows with no
certificate number are never duplicates of each other.

`status` exists for rider self-service (a later phase of rider accounts).
Today every row is written as `approved`.

### Access

RLS is the boundary, as it is for `riders`:

- `anon` and `authenticated` can select only the display columns, only for
  `approved` rows, and only when they can see the rider. The rider check runs
  under the caller's RLS on `riders`, so a hidden rider's rides are hidden with
  them (see [hidden-riders.md](hidden-riders.md)).
- `source_url`, `homologation_number` and the review columns are not granted
  to public roles.
- The public site reads the `public_external_results` view
  (`security_invoker`), which is the approved rows with the display columns.
- Admin code uses the service role.

## Entering rides

On `/admin/riders/[id]`, the "Rides with other clubs" card
(`components/admin/external-results-manager.tsx`). Full admins only.

- **Add ride**: one ride by hand, for any club.
- **Import from RUSA**: paste the member's RUSA results link
  (`https://rusa.org/cgi-bin/resultsearch_PF.pl?mid=...`). The page is read and
  shown as a list. Nothing is saved until the admin reviews it and chooses
  Import. Each row has a tick box, and the name, region, type and distance can
  be corrected first. Rides already on file start unticked.
- Edit and delete are on each row.

The preview shows the member name from RUSA's page beside the rider's name, so
a link for the wrong person is easy to catch. There is no other verification
step: the admin's judgement is the check.

Actions are in `lib/actions/external-results.ts`. Each write busts the
`rider-<slug>` cache tag and writes an audit log entry against the rider.

An import is saved by `import_external_results` in one transaction: every ride
or none. Rides with no certificate number cannot be matched on a second run,
so a half-saved import would duplicate them when retried. The preview and the
save both match the club and certificate number ignoring case.

If the card cannot read the rider's rides it says so and offers no Add or
Import, so a failed read is never taken for an empty history.

### RUSA import details

`lib/external-results/rusa.ts` parses the page. RUSA has no export, so this
reads the HTML table; if RUSA changes its markup the parser returns no rides
and the import says so. A trimmed copy of a real page, with the member details
changed, is in `tests/fixtures/rusa-results-page.html`.

- The server fetches a URL rebuilt from the member id in the pasted link, never
  the pasted link itself, and refuses redirects.
- Type mapping: a route that links to RUSA's permanent page, or a certificate
  starting `RUSA-T`, is a permanent. A type code ending in `F` (`ACPF`) is a
  flèche. `RUSAP` is a populaire. Everything else (`ACPB`, `RM`) is a brevet,
  or a populaire when under 200 km.
- Cells are found by column heading. RUSA leaves the Climbing column out for a
  member with no climbing data, so positions differ from page to page.
- RUSA also lists rides it did not run, such as Paris-Brest-Paris, which the
  club records as its own result. A ride dated the same day as one of the
  rider's club results is marked "Club result on this date" and starts
  unticked, because importing it would count the ride twice.
- Permanents have no region on RUSA; the state is in the route name
  ("FL: Hail Mary 203K").
- A flèche prints "min 360 / actual 376": the actual distance is used. RUSA
  prints "?" for its route, so the admin has to type a name before importing.

Other clubs have no importer. Use Add ride.

## Where the rides are read

| Reader                                             | Used by                               |
| -------------------------------------------------- | ------------------------------------- |
| `getRiderResults` (`lib/data/results.ts`)          | Rider page. Anon client, public view  |
| `loadSeasonReview` (`lib/year-in-review/load.ts`)  | Year in review page and share image   |
| `loadSeasonRiders` (`lib/year-in-review/email.ts`) | Ride count and km in the season email |

`loadSeasonRiders` must stay in step with `loadSeasonReview`, or the email will
quote totals the page does not show.

On the rider page an external ride has `club` set on `RiderEventResult`, never
links to a results page (the club's flèche and permanent results pages do not
list it), and never carries awards.

`mergeRiders` moves these rows to the kept rider. A ride the kept rider already
has, by club and certificate number, is dropped. The move and the deletion of
the merged-away riders are one database transaction, `finish_rider_merge`
(`supabase/migrations/20261229120100_external_results_atomic_writes.sql`). The
rider FK cascades, so a ride not moved before the delete would be lost; doing
both in the database means neither the API's 1000 row limit nor a ride added
at the same moment can leave one behind.

## Not built

- Rider self-service (submit with evidence, admin approval). Waits for rider
  accounts.
- Counting these rides in leaderboards. May be revisited.
- Importers for clubs other than RUSA.
- Using these rides to check O-12 applications.

## Tests

- `tests/unit/lib/external-results/` — the parser and the validation rules.
- `tests/unit/app/riders-slug-page-links.test.tsx` — no link, club in Notes.
- `tests/integration-real/external-results.test.ts` — public access, hidden
  riders, the unique index, that nothing club-side reacts, the admin actions,
  the three readers and the merge.
