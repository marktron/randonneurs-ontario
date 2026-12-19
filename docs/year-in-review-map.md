# Year in review: season map

The map of every route a rider completed in a season, drawn on the year in
review page and the postcard. Design and rules:
`docs/plans/2026-12-05-year-in-review-design.md`. The data it reads comes from
the loader described in `docs/year-in-review.md`.

## Files

| Path                                       | What it does                                                                                                                                                                                    |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/year-in-review/map.ts`                | `buildSeasonMap(rides, options)`: frame, water, routes, dots, town labels, lake names, legend. Pure.                                                                                            |
| `lib/year-in-review/map-geometry.ts`       | Clipping a polygon to a box, length of a line in a box, point in polygon, the label point inside a polygon.                                                                                     |
| `lib/year-in-review/lakes.ts`              | Lake outlines (Natural Earth, public domain) as encoded polylines. Lake Michigan and Lake Superior are whole, not clipped to the reference's box; the file's header says how they were rebuilt. |
| `lib/year-in-review/relief.ts`             | Which shaded relief images cover a map frame, and the credit the terrain data asks for.                                                                                                         |
| `public/year-in-review/relief/`            | The relief images: `overview.jpg` and 28 two-degree cells. Built by `scripts/build-year-in-review-relief.py`.                                                                                   |
| `lib/year-in-review/colours.ts`            | Map ink per distance class, land, water, shoreline and lake name colours, legend order.                                                                                                         |
| `components/year-in-review/season-map.tsx` | `SeasonMap` (map and legend, for the page), `SeasonMapSvg` (map alone), `SeasonMapLegend`.                                                                                                      |

`buildSeasonMap` is a port of `season_map` in
`docs/plans/year-in-review-reference/generate.py`, which is the specification
for the frame, water, routes and dots. Both reference boards for Tiago match
it exactly on those. Town labels and lake names no longer follow the
reference: the reference let labels sit on routes and other starts' dots, and
dropped lake names where the water had room. They are placed by the rules
below, and the golden test no longer compares them.

## Using it

```tsx
// Page: 476 x 288 with the legend under it.
<SeasonMap rides={review.rides} />

// Year in review sheet: built at MAP_WIDTH (four of the six grid columns, 466)
// with the height from sheetLayout, and the sheet draws SeasonMapSvg and
// SeasonMapLegend itself so the map can scale on phones.
// See components/year-in-review/year-in-review-sheet.tsx.

// Postcard: 468 x 250 drawn at 936 x 500, no legend.
<SeasonMapSvg model={buildSeasonMap(review.rides, POSTCARD_MAP_OPTIONS)} width={936} height={500} />
```

## Rules

- **Frame.** The bounding box of every drawn route, padded (16 on the page, 18
  on the postcard), longitude scaled by cos(43.3°). A season with nothing to
  draw uses `DEFAULT_BOUNDS`, southern Ontario from Windsor to Ottawa.
- **Rides with no line** (a flèche, or a missing or stale geometry) add nothing
  to the map: no route, dot or label, and they do not count towards which
  start is most used. They do count for the legend, which lists every class
  the rider rode (never the flèche), because the timeline uses the same
  colours.
- **Routes.** Longest ride drawn first so it sits underneath. A route ridden
  twice is drawn once. Every line is 1.3 units wide (times `routeScale`),
  whatever its class, and drawn solid.
- **Route contrast.** Every route colour has at least 4.5:1 contrast against
  both the land and the water. WCAG 2.2 asks 3:1 for lines (1.4.11); the
  higher bar is because the lines are thin. The populaire, 200 km and 300 km
  inks are darker than the reference's for this reason, and
  `tests/unit/lib/year-in-review/colours.test.ts` fails if any ink drops
  below 4.5:1. The classes still differ mainly in hue, so the map does not
  tell them apart in greyscale; the ride record gives every distance as text.
- **Dots.** One per distinct start, using the ride's own start (a permanent's
  chosen start) when it has one. Starts within 6 km share a dot.
- **Town labels.** Most-used towns pick first. One label per town name; when
  a town has several starts and its first start gets no label, the next one is
  tried. Each label tries sixteen spots around its dot: right, left, above,
  below, the four diagonals, then the same eight again 6 units further out.
  The first four are the reference's spots, so a label with room stays where
  the reference put it. A spot scores the length of route under its box (in
  SVG units, every drawn route), plus 12 for each other start's dot it covers,
  plus 20 when another town's dot is less than 1.5 times as far from the
  label's edge facing its dot as its own dot is (the name could read as that
  town's), plus 4 for the outer ring, plus 1000 when it
  overlaps a label already placed. A spot that leaves the frame or covers its
  own dot is never used. The lowest score wins, and on a tie the earlier spot
  in that order wins. A label on the outer ring gets a short leader line from
  its dot (`leader` on the label), so it does not read as floating; a label
  beside its dot has none.
- **Dropping a town label.** If the best spot still overlaps a label, could
  read as another town's, or has more route under it than half the label
  box's width or two roads crossing it upright (twice the box height),
  whichever is more, the town has no spot beside its dot. A start used once
  is then left unnamed and its dot stays. These are `AMBIGUOUS_REACH`,
  `LABEL_DROP_ROUTE_SHARE` and `LABEL_DROP_CROSSINGS` in `map.ts`. In a dense
  cluster of starts this leaves some dots bare, which reads better than names
  on top of routes.
- **Moving a town label out of a crowd.** A start used twice or more
  (`RESCUE_MIN_USES`) that has no spot beside its dot is tried further out
  instead: the same eight directions at 14, 22 and 32 units (`RESCUE_STEPS`),
  nearest first, with a leader line back to its dot. It takes the first spot
  that, with 3 units of air all round, is inside the frame, clear of every
  label and dot, and has almost no route under it (`RESCUE_ROUTE_LIMIT`). The
  same is tried for a label that fits beside its dot but has route under more
  than a quarter of its width (`UNTIDY_ROUTE_SHARE`); with no clean spot it
  stays where it was. Before this, the most-used start of a dense season
  could go unnamed while towns at the edge kept their names.
- **Postcard.** Same rules, larger labels, and at most five town labels.
- **Shorelines.** Every lake's shoreline is stroked first, at twice
  `shoreWidth`, then every lake is filled over them with no stroke. Each fill
  hides the inner half of the strokes, so the line that shows is `shoreWidth`
  wide on the land side. Neighbouring pieces of water (Lake Huron, Georgian
  Bay, the North Channel and Saginaw Bay are separate outlines) therefore
  meet with no line between them; a stroke on each fill drew one across the
  open water.
- **Relief.** The land is shaded: slopes facing away from a north-west
  light are darkened, and flat or sunlit land keeps the plain land colour.
  The deepest shade is 0.89 of the land colour (`RELIEF_DARKEST`). Every
  route colour has at least 3:1 against it, which is what WCAG asks of
  lines; against plain land and water the routes keep 4.5:1.
  The shading is a set of JPEGs in `public/year-in-review/relief/`, in the
  map's own projection, so an image fits any frame by position and size.
  `reliefImages(frame)` picks them: a frame inside 86°W to 72°W, 40°N to 48°N
  that needs six or fewer of the two-degree cells (480 px a degree of
  latitude) uses those, and any wider frame uses `overview.jpg` (92°W to
  70°W, 39.5°N to 50°N, 200 px a degree). A frame off the overview has plain
  land. Cells overlap their neighbours by 0.02° so no seam shows. The model
  lists them in `relief`, placed in SVG units; they are drawn over the land
  rectangle and under the shorelines. The page draws them as SVG `<image>`
  elements. The shareable image cannot fetch, so its route reads the files
  from disk and passes data URIs to `postcardCard` (`relief`); a file that
  cannot be read is logged and that land stays plain. `next.config.ts` traces
  the files into the route's bundle.
  To rebuild: `python3 scripts/build-year-in-review-relief.py <tile-cache-dir>`
  (numpy and Pillow). Elevation is the Terrain Tiles open dataset
  (registry.opendata.aws/terrain-tiles), which in this region is Natural
  Resources Canada and USGS data. Its sources ask for credit, so the page
  carries a line under the sheet (`RELIEF_CREDIT`). The shareable image
  carries no credit line.
- **Rivers.** `lib/year-in-review/rivers.ts` holds thirteen rivers as centre
  lines (Natural Earth, public domain). The model lists those whose extent
  reaches the frame (`rivers`). Four are `major`: the Ottawa, the St.
  Lawrence above Cornwall, the Niagara and the St. Clair. A major river is
  drawn as water with a shoreline each side, about 2 km wide at the map's
  scale and never under 1 or over 3 units (`riverWidth`), so it widens as a
  season zooms in. The others (Rideau, Gatineau, Madawaska, Trent, Severn,
  Grand, Thames, French, Richelieu) are a single shoreline-coloured line.
  River banks are drawn before the lakes are filled and major river water
  after, so no bank is drawn across the mouth where a river meets a lake.
  Rivers sit under the routes, and labels are placed as if they were not
  there. The St. Lawrence below Cornwall is wide enough to be an outline and
  is the last entry in `lakes.ts`. Without rivers an Ottawa season sat on
  blank land with no Ottawa River.
- **Order.** Town labels beside their dots are placed first, with no limit
  on their number, then the lake names around them, then the town labels
  again in a final pass that keeps 6 units (`LAKE_TOWN_GAP`) from every lake
  name and may move a label out of a crowd. So a moved label goes around a
  lake name, never the other way.
- **Lake names.** Placed after the first pass of town labels. A name tries the largest visible
  piece of its lake first, then smaller pieces. In a piece it takes the spot
  nearest the point farthest from the shore (the reference's label point)
  where its box, with 3 units of open water all round, lies wholly on the
  water inside the frame, stays 4 units clear of every route and dot, and
  6 units clear of every town label. Spots are tried on a 4 unit grid. When no spot
  fits, the lake is drawn without a name.

## Where it differs from the reference

- **Town labels and lake names.** Placed by the rules above, not the
  reference's. Two reference rules dropped lake names that had room. It
  measured room as the largest circle that fits in the water, worked out in
  unscaled degrees, so a wide but shallow stretch of water failed even when
  the name fitted across it (Lake Ontario on Fred's postcard). And it tried
  one spot only, so a route through that spot dropped the name instead of
  moving it. Lake Huron on Fred's postcard was dropped that way, and is still
  unnamed: the strip of it in that frame is too narrow for the name. The design doc's postcard rule that the two most-used starts
  are always named is gone too: every label follows the drop rule.
- **Town label halos.** The reference strokes a label in one colour taken from
  the middle of the label, so a label across a shoreline shows a patch of the
  wrong colour. The component draws the halo in the land colour, then in the
  water colour clipped to the lakes. The model still carries the reference's
  `halo` value.
- **Lake label point.** The preferred spot for a lake name is still the
  reference's point. Shapely's `polylabel` is GEOS
  `MaximumInscribedCircle`. The port follows it step by step, including the
  order in which libc++ pops tied cells, because on a stretch of water whose
  nearest edge is the straight frame edge many points tie and the first one
  popped wins. A shapely built against libstdc++ (Linux) can pick a different
  point on such a stretch.

## Fonts

Lake names are italic Noto Serif. `app/layout.tsx` loads Noto Serif with
`style: ['normal', 'italic']`, so they use the real italic face rather than a
slanted upright one.

## Tests

- `tests/unit/lib/year-in-review/map.test.ts`: one test per rule.
- `tests/unit/lib/year-in-review/map-golden.test.ts`: Tiago's page and
  postcard boards (frame, water, routes and dots; not labels).
- `tests/unit/lib/year-in-review/map-geometry.test.ts`: the geometry helpers.
- `tests/unit/lib/year-in-review/relief.test.ts`: which images a frame uses,
  that every file exists, placement, and route contrast on the deepest shade.
- `tests/unit/components/year-in-review/season-map.test.tsx`: the markup.
- `tests/fixtures/year-in-review.ts`: both reference riders as `ReviewRide[]`.
