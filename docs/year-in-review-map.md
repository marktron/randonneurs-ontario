# Year in review: season map

The map of every route a rider completed in a season, drawn on the year in
review page and the postcard. Design and rules:
`docs/plans/2026-12-05-year-in-review-design.md`. The data it reads comes from
the loader described in `docs/year-in-review.md`.

## Files

| Path                                       | What it does                                                                                                |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `lib/year-in-review/map.ts`                | `buildSeasonMap(rides, options)`: frame, water, routes, dots, town labels, lake names, legend. Pure.        |
| `lib/year-in-review/map-geometry.ts`       | Clipping a polygon to a box, length of a line in a box, point in polygon, the label point inside a polygon. |
| `lib/year-in-review/lakes.ts`              | Lake outlines (Natural Earth, public domain) as encoded polylines.                                          |
| `lib/year-in-review/colours.ts`            | Map ink per distance class, land, water, shoreline and lake name colours, legend order.                     |
| `components/year-in-review/season-map.tsx` | `SeasonMap` (map and legend, for the page), `SeasonMapSvg` (map alone), `SeasonMapLegend`.                  |

`buildSeasonMap` is a port of `season_map` in
`docs/plans/year-in-review-reference/generate.py`, which is the specification.
Both reference boards for Tiago and fresh generator output for both riders
match it exactly: same route paths, dots, town labels and lake names.

## Using it

```tsx
// Page: 476 x 288 with the legend under it.
<SeasonMap rides={review.rides} />

// Year in review sheet: the map height comes from sheetLayout, and the sheet
// draws SeasonMapSvg and SeasonMapLegend itself so the map can scale on phones.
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
  twice is drawn once. 1000 km lines are heavier.
- **Dots.** One per distinct start, using the ride's own start (a permanent's
  chosen start) when it has one. Starts within 6 km share a dot.
- **Town labels.** Most-used towns pick first. Each is tried right, left,
  above and below the dot and goes where it crosses the least route without
  overlapping another label. One label per town name. On the postcard at most
  five, and after the first two a town is named only when its spot crosses
  little route (`maxHits`).
- **Lake names.** Placed at the point of the largest visible piece of water
  farthest from its shore and the frame edge, skipped when that piece cannot
  fit the name, a route crosses the spot, or it overlaps another name.

## Where it differs from the reference

- **Town label halos.** The reference strokes a label in one colour taken from
  the middle of the label, so a label across a shoreline shows a patch of the
  wrong colour. The component draws the halo in the land colour, then in the
  water colour clipped to the lakes. The model still carries the reference's
  `halo` value.
- **Lake label point.** Shapely's `polylabel` is GEOS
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
  postcard boards.
- `tests/unit/lib/year-in-review/map-geometry.test.ts`: the geometry helpers.
- `tests/unit/components/year-in-review/season-map.test.tsx`: the markup.
- `tests/fixtures/year-in-review.ts`: both reference riders as `ReviewRide[]`.
