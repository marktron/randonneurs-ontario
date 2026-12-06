# Year in review: design brief

Status: draft for review. No feature code exists yet.

A member can generate a one-page record of their season: a map of every route
they completed, headline figures, a timeline and the full ride list. It is
viewable online, printable as a Letter page, and has a 1080 x 1350 postcard
variant for sharing.

The designs live on the canvas "Year in review map concepts"
(https://claude.ai/code/artifact/3a6ecb4e-b135-4f4b-b9d2-8672fbfe386d):

- `D · Map and ride list` (Fred Chagnon, 2026): the chosen page layout.
- `D · Tiago Varella-Cid`: the same layout generated with no hand placement.
- `Postcard · Fred Chagnon` and `Postcard · Tiago Varella-Cid`: the social card.

Boards A, B and C on that canvas are rejected explorations.

## Scope of a page

One rider, one season. Only completed rides count. A DNF is left off the map,
the timeline, the list and every total.

## Page layout (Letter portrait, top to bottom)

1. **Header.** Club logo, an eyebrow reading `2026 Season in review • Rider No 833`,
   the rider's name in the serif, then the season's awards as one line of plain
   text separated by middle dots. No award pills and no award colours. A rider
   with no awards that season has no line.
2. **Map and overview, side by side.**
   - Map: warm off-white land, pale blue-grey water, thin shoreline, no border.
     Every route drawn in its distance colour, longest routes underneath.
     A legend row sits directly under the map and lists only the distances the
     rider rode. Flèche is not in the legend.
   - Overview column, no card: total distance large in the serif, then
     completed rides and elapsed time (`341h 42m`), then the longest brevet
     with its route outline, name, date and time.
3. **Timeline.** January to December on every page. One bar per ride, coloured
   by distance.
4. **Ride record.** Two columns in date order. Each row: date, route outline,
   ride name, ride type and start town, distance, time (`H:MM`, as the results
   pages show it).

Gaps between sections grow when the page has spare room, up to a cap, so a
short season reads as a looser version of the same page.

## Rules that must be computed per rider

These were hand-tuned on Fred's board and then written as rules for Tiago's.

- **Longest brevet.** Greatest distance; on a tie, the longer elapsed time wins.
- **Map frame.** Fit to the bounding box of the rider's routes with padding.
- **Route outlines in the list.** North up, scaled to fit, never rotated.
- **Town labels.** One dot per distinct start. One label per town name, placed
  in whichever of four positions crosses the least route. On the postcard, at
  most five labels; the two most-used starts are always named and the rest only
  when a clean spot exists.
- **Lake names.** Italic serif, placed inside the visible water, skipped when
  there is no room or a route crosses the spot.
- **Timeline vertical scale.** The top of the axis is the rider's longest ride,
  with two or three gridlines at round steps. Each page celebrates its own
  season and is not measured against other riders.
- **Timeline bar width.** 5px by default, narrowing to 3.5px only when the
  rider has rides on neighbouring days.
- **Timeline annotations.** Always label the longest brevet. Label Devil Week
  with a bracket when the rider completed it. Never more than three.
- **Total distance size.** Steps down one size at 10,000 km and above.

## Colours

Route colours on this page are a muted "map ink" set, not the medal tokens:

| Class     | Colour                        |
| --------- | ----------------------------- |
| Populaire | `#3f6f94`                     |
| 200 km    | `#a88410`                     |
| 300 km    | `#5c7a36`                     |
| 400 km    | `#7a5596`                     |
| 600 km    | `#a3352b`                     |
| 1000 km+  | `#262626`                     |
| Flèche    | `#6a7282` (timeline bar only) |

Land `#f7f4ec`, water `#e1e8ec`, shoreline `#b4c0c8`, lake names `#566978`.

None of these are in the design system yet. The style guide says populaires
stay neutral, and the blue here contradicts that.

## Postcard (1080 x 1350)

Club name and logo, rider name, season, total distance at about 196px, the
map, then three figures: rides, elapsed time rounded to the nearest hour
(`342h`), longest ride (`1,000 km`). Awards as one text line when present.

The header, headline distance and map hold the same positions for every rider.
Only the bottom adapts. The map uses heavier routes, larger town labels and a
lighter shoreline than the page so it survives at phone width. No legend,
timeline or ride list.

## Data

### What exists

- `routes.rwgps_id` and `routes.rwgps_collection_id` (mutually exclusive).
- `lib/rwgps.ts`: authenticated v1 client that already returns track points
  and resolves collections.
- `lib/data/route-track.ts`: loads one route's full track and caches it for 24
  hours. Built for the permanent start picker.

### What is missing: stored route geometry

A page needs every route a rider rode at once. Fred's 2026 season is 18 rides
over 16 routes, one of them a three-part collection. Fetching those on a cold
cache would make the page, the PDF and the postcard depend on about 18
RideWithGPS calls succeeding. The existing cache suits one route in a picker,
not this.

Proposed table, one row per route:

```sql
-- Simplified route lines for maps that draw many routes at once
-- (year in review). One row per route; rebuilt when the RWGPS ref changes.
CREATE TABLE route_geometries (
  route_id     UUID PRIMARY KEY REFERENCES routes(id) ON DELETE CASCADE,
  -- Which RWGPS object this was built from, e.g. 'route:47170397' or
  -- 'collection:10827827'. A mismatch with routes.rwgps_* means stale.
  source_ref   TEXT NOT NULL,
  -- Array of encoded polylines (precision 5), one per segment.
  -- A plain route has one; a collection has one per member route.
  segments     JSONB NOT NULL,
  min_lat      DOUBLE PRECISION NOT NULL,
  min_lng      DOUBLE PRECISION NOT NULL,
  max_lat      DOUBLE PRECISION NOT NULL,
  max_lng      DOUBLE PRECISION NOT NULL,
  start_lat    DOUBLE PRECISION NOT NULL,
  start_lng    DOUBLE PRECISION NOT NULL,
  fetched_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT route_geometries_segments_is_array
    CHECK (jsonb_typeof(segments) = 'array' AND jsonb_array_length(segments) > 0)
);
ALTER TABLE route_geometries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "route_geometries_select_public" ON route_geometries
  FOR SELECT USING (true);
COMMENT ON TABLE route_geometries IS 'Simplified route lines (encoded polylines) for maps that draw many routes at once.';
```

This SQL is not a migration file yet and has not been run. It should land in
the same pull request as its real-database test and the `types/supabase.ts`
update, so CI's real-database job checks it.

Simplification: Douglas-Peucker at about 400 m. On the test data that took
routes from 2,000 to 17,500 points down to 25 to 170, under 2 KB each.

How rows get written:

- When an admin saves a route and its RideWithGPS reference changed.
- A one-time backfill script in `scripts/`.
- A page that finds a missing or stale row draws the dashed placeholder. It
  does not call RideWithGPS.

## Open questions

1. **Hidden riders.** `riders.hidden` must keep a rider's page and postcard
   off every public surface. Who can generate a page: only the signed-in
   rider, or anyone for any visible rider? The postcard is built to be shared
   publicly, so generating it should be the rider's own choice.
2. **Start town names.** `routes` has no start locality. The names on the
   boards came from RideWithGPS's public page data, not from the v1 API usage
   in `lib/rwgps.ts`. Either add a start-town field for admins or label only
   what the club already stores.
3. **Permanents with an alternate start.** The start dot should use the
   rider's chosen start, not the route's posted one.
4. **Route edits over time.** One geometry per route means an edited route
   redraws past seasons. The stricter option snapshots geometry onto each
   event when results are finalised.
5. **Flèche routes.** No geometry unless a team can attach a RideWithGPS link
   to its result. Today the page shows a dashed arrow and the team name.
6. **Short seasons.** Tiago's five rides leave the lower 40% of the page
   empty. Needs a rule, such as a larger map or a single list column.
7. **Long names.** On the postcard the logo floats beside the name, so a name
   near full width collides with it. Needs wrap or shrink.
8. **Devil Week ride names.** The list uses short names (`DW: Niagara Ramble`)
   because the full names wrap and overflow Fred's page.
9. **Outlined versus plain awards.** The page uses a plain text line; the
   website uses coloured pills. The design system only documents the pills.
10. **Two time formats.** The overview shows `341h 42m`, the list shows
    `65:25`, and the postcard rounds to `342h`.
11. **First JSON column.** Nothing else in the schema stores data as `jsonb`.

## Suggested order of work

1. Route geometry: migration, simplifier, save hook, backfill, tests, docs.
2. The page for one rider and season, with the print layout.
3. The postcard image.
