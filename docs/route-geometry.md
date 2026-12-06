# Route Geometry

## What it is for

`route_geometries` stores a small, simplified line for each route so a page can
draw many routes at once (the year in review map, see
`docs/plans/2026-12-05-year-in-review-design.md`) without calling RideWithGPS.
Readers must never call RideWithGPS. They read this table, and for a missing or
stale row they draw a placeholder instead.

## Row shape

One row per route (`route_id` is the primary key, and the row is deleted with
its route). Created in `supabase/migrations/20261206120000_route_geometries.sql`.

| Column                                     | Meaning                                                                                            |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `source_ref`                               | What the row was built from: `route:<rwgps_id>` or `collection:<rwgps_collection_id>`              |
| `segments`                                 | JSON array of encoded polylines (precision 5). A plain route has one, a collection has one per leg |
| `min_lat`, `min_lng`, `max_lat`, `max_lng` | Bounding box of all segments, rounded to 5 decimals                                                |
| `start_lat`, `start_lng`                   | First point of the first segment                                                                   |
| `start_locality`                           | RideWithGPS's `locality` for the route (the first leg for a collection); null when blank           |
| `fetched_at`                               | When the row was last written                                                                      |

The table is publicly readable and writable only with the service role.

## How rows get written

Both paths go through `refreshRouteGeometry` in `lib/route-geometry/refresh.ts`.
It never throws and returns one of `updated`, `unchanged`, `removed` or
`failed`. A failure leaves any existing row as it was, and a collection is never
stored with a missing leg.

- **Admin save hook.** `createRoute`, `updateRoute` (only when the RideWithGPS
  link is part of the update) and `mergeRoutes` in `lib/actions/routes.ts` call
  `scheduleRouteGeometryRefresh` (`lib/route-geometry/schedule.ts`). It uses
  `after()` from `next/server`, so the save does not wait on RideWithGPS. The
  refresh does not force, so an unchanged reference costs one small database read
  and no RideWithGPS call. A failed refresh is logged and never changes the
  result of the save. It is not sent to Sentry; the backfill repairs it.
- **Backfill script.** `scripts/backfill-route-geometries.ts`, see below.

`lib/route-geometry/index.ts` is pure (no network or database imports).
`refresh.ts` and `schedule.ts` are deliberately not exported from it.

## What stale means

A row is stale when its `source_ref` differs from what `routes.rwgps_id` or
`routes.rwgps_collection_id` gives now (`sourceRefFor`). A route with no
RideWithGPS reference should have no row. A missing row is treated the same way
as a stale one.

## Decoding a segment

Each segment is a standard Google encoded polyline at precision 5.
`decodePolyline` in `lib/route-geometry` returns `{ lat, lng }[]`. A collection's
segments are in leg order (natural-sorted by route name, as
`fetchRwgpsCollection` returns them).

## Simplification

Tracks are reduced with Douglas-Peucker at 400 m (`DEFAULT_TOLERANCE_M`). A
20-route local run took 134,057 points down to 1,615, about 130 to 1,100 bytes
per route. That is enough to recognise a route on a province-wide map and not
enough to follow a road. Do not use these lines for navigation or distance.

## Known limits

- An edit made on RideWithGPS under the same route id is not detected, because
  the reference has not changed. Rerun the backfill with `--all` before each
  season's pages go out.
- `start_locality` is whatever RideWithGPS reports. It can be a municipality
  rather than a town, and for a route that starts in a small place it may name a
  nearby city. Check the distinct list the backfill prints.
  The production findings and the plan for better labels are in the
  "Start town names" section of
  `docs/plans/2026-12-05-year-in-review-design.md`.
- Routes whose RideWithGPS id no longer resolves (deleted or made private)
  fail with a 404 and keep any old row. They show up under Failures in the
  backfill summary.

## Backfill commands

The script needs `RWGPS_API_KEY` and `RWGPS_AUTH_TOKEN`. It prints the database
URL first; check it before a real run. It waits about 300 ms between routes
(a collection fetches its legs back to back).

```bash
# Local database (default env files), list what would be fetched
npx tsx scripts/backfill-route-geometries.ts --dry-run

# Local, first 20 routes only
npx tsx scripts/backfill-route-geometries.ts --limit=20

# Local, everything missing or stale
npx tsx scripts/backfill-route-geometries.ts

# Production: pull env, dry run, then run for real
vercel env pull .env.production.local
npx tsx scripts/backfill-route-geometries.ts --env-file=.env.production.local --dry-run
npx tsx scripts/backfill-route-geometries.ts --env-file=.env.production.local

# Refetch every route with a reference, and drop rows for routes that lost theirs
npx tsx scripts/backfill-route-geometries.ts --env-file=.env.production.local --all
```

The migration must be deployed before a production run. The summary lists
counts by status, failures with their errors, the number of blank localities and
the distinct locality names with counts.
