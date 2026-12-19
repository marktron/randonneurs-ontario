# Year in review: design brief

Status: design agreed. Phase 1
(the `route_geometries` table, the route-line library, the refresh logic, the
admin save hook and the backfill script) is merged to main and the production backfill has run
(2026-12-06). See `docs/route-geometry.md`. Phase 2, the rider page at
`/year-in-review/[year]/[slug]` with its print layout, is built on the
`feat/year-in-review-page` branch (2026-12-06); see `docs/year-in-review.md`.
Phase 3, the postcard (a 1080 x 1350 PNG from
`/year-in-review/[year]/[slug]/postcard`), is built on the same branch
(2026-12-09); see "Postcard" in `docs/year-in-review.md`.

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

Exports of the four chosen boards, the generator that produced them and the
test data are in [`year-in-review-reference/`](year-in-review-reference/).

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
  -- Town to label the start with on maps; null when unknown.
  start_locality TEXT,
  fetched_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT route_geometries_segments_is_array
    CHECK (jsonb_typeof(segments) = 'array' AND jsonb_array_length(segments) > 0)
);
ALTER TABLE route_geometries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "route_geometries_select_public" ON route_geometries
  FOR SELECT USING (true);
COMMENT ON TABLE route_geometries IS 'Simplified route lines (encoded polylines) for maps that draw many routes at once.';
```

This SQL is now the migration
`supabase/migrations/20261206120000_route_geometries.sql`, with its
real-database test in `tests/integration-real/route-geometries.test.ts`.

Simplification: Douglas-Peucker at about 400 m. On the test data that took
routes from 2,000 to 17,500 points down to 25 to 170, under 2 KB each.

How rows get written:

- When an admin saves a route and its RideWithGPS reference changed.
- A one-time backfill script in `scripts/`.
- A page that finds a missing or stale row draws the dashed placeholder. It
  does not call RideWithGPS.

## Decisions (Mark, 2026-12-06)

1. **Access.** The page is available only to the rider it is about, and they
   choose whether to share it. Because of that, `riders.hidden` is ignored
   here: a hidden rider can still generate their own page.
2. **URL.** `/year-in-review/[year]/[rider-slug]`, for example
   `/year-in-review/2026/fred-chagnon`.
3. **Start town names.** Try RideWithGPS's own place data first, or a simple
   coordinate-to-town lookup. See "Start town names" below.
4. **Permanents with an alternate start.** The start dot uses the rider's
   chosen start.
5. **Route edits over time.** Overwriting old route geometry is fine. One
   geometry per route, no per-event snapshot.
6. **Flèche.** Dashed arrow and team name, no route line.
7. **Short seasons.** Left to the implementer. See the proposal below.
8. **Long names on the postcard.** Shrink the name slightly first; wrap to two
   lines only if it still does not fit.
9. **Devil Week ride names.** The short `DW:` names are fine.
10. **Awards.** Outlined: coloured outline and coloured text, no fill, using
    each award's ink colour. The boards currently show the later plain-text
    line, so confirm with Mark which one ships before building this part.
11. **Time formats.** `341h 42m` in the overview, `H:MM` in the list and `342h`
    on the postcard are all fine.
12. **JSON column.** Fine, provided it is tested well: the real-database test
    should cover the array check, an empty array, a non-array value, cascade
    on route delete, and anonymous read access.

## Decisions (Mark, 2026-12-06, after phase 1)

- **Access is a signed link.** The URL carries a signature derived from a
  server secret (`/year-in-review/2026/fred-chagnon?k=...`). Whoever holds the
  link sees the page, so sharing the link is how a rider shares it. No rider
  login and no new table. How the rider receives the link (a "send me my link"
  form or a season-end email) is a later step.
- **Awards are the plain-text line** shown on the boards. This replaces
  decision 10.
- **Flèche keeps its dashed arrow.** The arrow is the fixed glyph in the ride
  list where a route outline would go, with the team name beside it. A flèche
  has no coordinates in the database, so it is not drawn on the map.
- **Season totals match the rider page**, which counts every finished ride
  including out-of-province ones such as PBP.

## Start town names

Recommendation: store a nullable `start_locality` on `route_geometries`, filled
when the geometry is fetched, in this order:

1. The route's `locality` from RideWithGPS. The public route JSON returns it;
   the authenticated v1 response used by `lib/rwgps.ts` does return it
   (verified 2026-12-06), and `fetchRwgpsRouteLine` stores it.
   Known limits: it names municipalities ("Middlesex Centre", "Woolwich",
   "Chatham-Kent") where riders would say a town, and it was blank for one of
   the 21 test routes.
2. If blank, the nearest place from a small bundled list of Ontario towns,
   matched within a few kilometres of the start point. This needs no network
   call and gives the same answer every time.
3. Otherwise null, and the start dot is drawn without a label.

Step 2 was deferred by Mark's decision on 2026-12-06 until the backfill showed
how many localities are blank or are municipality names rather than towns.

### What the production backfill showed (2026-12-06)

305 of 307 routes were stored. The locality names are accurate about which
municipality a start is in, but about a quarter of routes get a label riders
would not use:

- **Unusable, 9 routes.** 6 are blank and 3 say only "Ont."
- **A municipality where riders name a community, about 80 routes.** Vaughan
  (27, the Maple and Concord starts), Lasalle (11), Chatham-Kent (8), Saugeen
  Shores (8), Woolwich (7 across "Woolwich" and "Township of Woolwich"),
  Mississippi Mills (4), Middlesex Centre (3), New Tecumseth (3) and a long
  tail of townships.
- **Not fit to print.** "Brudenell, Lyndoch and Raglan" (4), "Unorganized
  Centre Parry Sound" (1) and a Dysart township name that arrives cut off
  mid-word (1).
- **Inconsistent spellings.** "Saint Thomas" and "St. Thomas"; "Thornhill,
  Ontario".

The rest are fine as stored: Ottawa (53), Toronto (25), Markham (17), Barrie
(11), Oakville (10), London (9) and others.

Two routes failed with a 404 from RideWithGPS, a dead or private link in the
route data: Cottage (id 36680694) and Scoops (id 52184879). Each has a
same-named sibling route that worked. Fixing the link in admin rebuilds the
geometry through the save hook.

### Phase 2 task: label starts by start point

The original step 2, a towns list used only when the locality is blank, would
fix 9 routes and leave the 80. A table mapping locality names to town names
does not work either, because "Vaughan" is Maple for some starts and Concord
for others.

Proposed instead:

1. A short hand-kept list of the club's start locations, each a coordinate and
   the name to print. A route whose start point is within about 2 km of an
   entry takes that name. The club reuses a small number of starts, so the
   list should be short, and Mark knows the names.
2. If no entry matches, use the stored RideWithGPS `start_locality`, except
   for values known to be unusable ("Ont.", names over a length limit).
3. Otherwise no label.

To size the list, count the distinct start clusters in production
`route_geometries` (one read-only query), draft the list from that and have
Mark correct it. Decide then whether the result is stored in
`start_locality` at refresh time or resolved when the page is built. Nothing
reads `start_locality` yet, so this does not block the page layout work.

Done 2026-12-08. Production has 99 start clusters at 2 km, 49 of them used by
one route. The locality was already right for most, so the list holds only the
starts where it is wrong or blank (about 40 entries), and the name is resolved
when the page is built. See "Start labels" in `docs/year-in-review.md`.

## Short seasons (proposal)

With eight or fewer rides the ride record has spare height. Proposed rule:

- Use a single list column at full width, so names and towns have room.
- Let the map row grow from 288px to as much as 400px tall, with the overview
  column matching it.
- Keep the flexible gaps already in the layout.

This is not drawn on the canvas. Tiago's board shows the unadjusted layout.

## Suggested order of work

1. Route geometry: migration, simplifier, save hook, backfill, tests, docs.
2. The page for one rider and season, with the print layout.
3. The postcard image.
