# Year in review: data and access

The page itself is described in `docs/plans/2026-12-05-year-in-review-design.md`.
This file covers the code behind it.

## Loader

`loadSeasonReview(slug, year)` in `lib/year-in-review/load.ts` returns a
`SeasonReview` (`lib/year-in-review/types.ts`) or null for an unknown slug.

- Service role, not cached. `riders.hidden` is ignored on purpose: the page is
  private to the rider, so a hidden rider still gets their own page. Do not use
  it from a public page.
- Rides are the rider's `finished` results with `results.season = year`, the
  same grouping the rider page uses, so totals match `/riders/[slug]`. A flèche
  uses `results.distance_km`; every other ride uses the event's distance.
- `line` comes from `route_geometries` only when its `source_ref` equals
  `sourceRefFor(route)`. A missing or stale row gives `line: null`. RideWithGPS
  is never called. A flèche never has a line.
- `start` is the event's `start_lat`/`start_lng` if set, else the end of the
  last segment when `direction = 'reversed'`, else the geometry's start.
  `startTown` is the geometry's `start_locality`, null when the event has its
  own start coordinates.
- `awards` are the season's result awards plus `rider_awards` for the year,
  counted (`Super Randonneur × 2`), with First Brevet dropped and Devil Week
  counted once.
- A query error throws. No partial page is returned.

Pure helpers (distance class, totals, longest ride, time formats, award lines)
are in `lib/year-in-review/summary.ts`; geometry resolution is in
`lib/year-in-review/geometry.ts`.

## Signed links

`lib/year-in-review/link.ts` signs `v1:<year>:<slug>` with HMAC-SHA256 under
`YEAR_IN_REVIEW_SECRET` (32+ characters) and keeps 128 bits, base64url. The link
is `/year-in-review/<year>/<slug>?k=<key>`. With no usable secret, signing
throws and verifying returns false.

```bash
npx tsx scripts/year-in-review-link.ts fred-chagnon 2026
npx tsx scripts/year-in-review-link.ts fred-chagnon 2026 --base=https://www.randonneursontario.ca --env-file=.env.production.local
```

Changing the secret invalidates every link already shared.

## Local test data

`scripts/seed-year-in-review-local.ts` loads the two riders in
`docs/plans/year-in-review-reference/season-data.json` (2026) into the local
database. It refuses to run against anything but 127.0.0.1 or localhost, makes
no RideWithGPS call, and `--remove` deletes what it made. See the file header
for the details (collection rides, Audax mapping, awards).
