/**
 * The season map: every route a rider completed in a season, drawn over the
 * lakes, with a dot per start, town labels and lake names. Pure: no React, no
 * DOM. `buildSeasonMap` returns everything a renderer needs; see
 * components/year-in-review/season-map.tsx.
 *
 * A port of `season_map` in docs/plans/year-in-review-reference/generate.py,
 * which is the specification for the frame, water, routes and dots. Town
 * labels and lake names are placed by our own rules (docs/year-in-review-map.md)
 * and no longer match the reference. The rules are in
 * docs/plans/2026-12-05-year-in-review-design.md ("Rules that must be computed
 * per rider"). Coordinates in pixels have y pointing down, as in SVG.
 */
import { LEGEND_CLASSES } from './colours'
import { LAKES } from './lakes'
import { reliefImages } from './relief'
import { RIVERS } from './rivers'
import {
  clipPolygonToBox,
  lengthInBox,
  lineTouchesBox,
  maximumInscribedCircle,
  pointInPolygon,
  polygonArea,
  type Box,
  type Pt,
} from './map-geometry'
import type { DistanceClass, ReviewRide } from './types'

export interface SeasonMapOptions {
  /** Width and height of the map in SVG units. */
  width: number
  height: number
  /** Space kept between the routes' bounding box and the edge, in SVG units. */
  pad: number
  /** Multiplies route stroke widths. */
  routeScale: number
  /** Town label font size. Label boxes scale with it. */
  labelSize: number
  /** Shoreline stroke width. */
  shoreWidth: number
  /** Width of the halo stroked behind town labels. */
  haloWidth: number
  /** At most this many town labels; null for no limit. */
  maxLabels: number | null
}

/** The page map: 476 x 288 beside the overview. */
export const PAGE_MAP_OPTIONS: SeasonMapOptions = {
  width: 476,
  height: 288,
  pad: 16,
  routeScale: 1,
  labelSize: 11,
  shoreWidth: 1,
  haloWidth: 3,
  maxLabels: null,
}

/**
 * The postcard map: heavier routes, larger town labels and a lighter
 * shoreline so it survives at phone width. Drawn at 936 x 500 on the card.
 */
export const POSTCARD_MAP_OPTIONS: SeasonMapOptions = {
  width: 468,
  height: 250,
  pad: 18,
  routeScale: 1.35,
  labelSize: 13,
  shoreWidth: 0.6,
  haloWidth: 4.5,
  maxLabels: 5,
}

export interface MapBounds {
  minLng: number
  minLat: number
  maxLng: number
  maxLat: number
}

/**
 * The frame for a season with nothing to draw (every ride a flèche or
 * without stored geometry): southern Ontario from Windsor to Ottawa, which
 * covers the four chapters and shows Lakes Huron, Erie and Ontario.
 */
export const DEFAULT_BOUNDS: MapBounds = {
  minLng: -83.1,
  minLat: 41.9,
  maxLng: -75.6,
  maxLat: 45.5,
}

export type LabelAnchor = 'start' | 'middle' | 'end'
export type LegendClass = Exclude<DistanceClass, 'fleche'>

export interface SeasonMapModel {
  width: number
  height: number
  /** The routes' bounding box (DEFAULT_BOUNDS when nothing is drawn). The frame adds padding. */
  bounds: MapBounds
  /** True when no ride has a line, so the frame is DEFAULT_BOUNDS. */
  empty: boolean
  shoreWidth: number
  haloWidth: number
  labelSize: number
  /** 500 on the postcard (labels over 11), 400 on the page. */
  labelWeight: 400 | 500
  /**
   * One path per lake that shows in the frame. The path is the lake's whole
   * outline (holes included, draw with even-odd fill) and runs past the frame.
   */
  water: Array<{ name: string; d: string }>
  /**
   * Shaded relief images that cover the frame, in drawing order, each placed
   * in SVG units. They are the land itself: drawn over the plain land colour
   * and under the water. Empty for a frame off the relief.
   */
  relief: Array<{ file: string; x: number; y: number; width: number; height: number }>
  /**
   * Rivers that cross the frame, as centre lines. A `major` river is drawn
   * as water `riverWidth` wide with a shoreline each side; the others as a
   * single shoreline-coloured line.
   */
  rivers: Array<{ name: string; major: boolean; d: string }>
  /** Width of a major river's water, in SVG units. */
  riverWidth: number
  /** Route lines in drawing order, longest ride first so it sits underneath. */
  routes: Array<{ d: string; cls: DistanceClass; strokeWidth: number }>
  /** One per distinct start, in ride order. */
  dots: Array<{ x: number; y: number }>
  /**
   * One per town name. `halo` is the reference's single halo colour, from
   * what lies under the label's middle; the component draws a two-tone halo
   * instead (see components/year-in-review/season-map.tsx).
   */
  townLabels: Array<{
    text: string
    x: number
    y: number
    anchor: LabelAnchor
    halo: 'land' | 'water'
    /**
     * A short line from the dot to the label, for a label that had to sit a
     * step away from its dot. Null when the label is right beside the dot.
     */
    leader: { x1: number; y1: number; x2: number; y2: number } | null
  }>
  /** Lake names, centred on `x`, baseline at `y`. */
  lakeLabels: Array<{ text: string; x: number; y: number }>
  /** Distance classes the rider rode, in legend order. Flèche is never listed. */
  legend: LegendClass[]
}

/** Longitude is scaled by the cosine of this latitude, the middle of southern Ontario. */
const PROJECTION_LAT = 43.3
export const KX = Math.cos(PROJECTION_LAT * (Math.PI / 180))
const KM_PER_DEGREE = 111
/** Starts closer than this (east-west and north-south) share one dot. */
const SAME_START_KM = 6
/** Below this span in degrees the frame is widened so one point still has a scale. */
const MIN_SPAN_DEGREES = 0.05

const LAKE_SHORT_NAMES: Record<string, string> = { 'Lake Saint Clair': 'L. St. Clair' }
/** Estimated width of one character of a lake name (13px italic serif, 0.08em tracking). */
const LAKE_CHAR_WIDTH = 7.6
/** Estimated width of one character of an 11px town label; scales with label size. */
const TOWN_CHAR_WIDTH = 6
/** Search tolerance in degrees for the lake name point, as the reference passes to polylabel. */
const LAKE_LABEL_TOLERANCE = 0.01
/** Spacing in SVG units of the grid of spots tried for a lake name when its best point has no room. */
const LAKE_SEARCH_STEP = 4
/** Open water kept between a lake name's box and the shore or the frame edge. */
const LAKE_SHORE_GAP = 3
/** Space kept clear of routes and start dots around a lake name's box. */
const LAKE_ROUTE_GAP = 4
/** Score added to a town label spot that overlaps a label already placed. Dominates every other cost. */
const CLASH = 1000
/**
 * Score added for each other start's dot a town label would cover, in the same
 * units as route length (SVG units). About one route crossing the label's full
 * height, so a label moves off a dot unless that costs it more route.
 */
const DOT_COST = 12
/**
 * Score added when the name could read as another town's: that town's dot is
 * less than AMBIGUOUS_REACH times as far from the label's edge facing its dot
 * as its own dot is. Worse than covering a dot, since the map then says
 * something wrong. When the best spot still does this, the label is dropped.
 */
const WRONG_DOT_COST = 20
const AMBIGUOUS_REACH = 1.5
/** Score added to the outer ring of spots, so the near ring wins unless the far spot is clearly cleaner. */
const FAR_SPOT_COST = 4
/** How far out the outer ring of town label spots sits, in SVG units. */
const FAR_SPOT_STEP = 6
/** A label box closer than this to a dot's centre covers it (dot radius 2.5, stroke 1, a little air). */
const DOT_REACH = 3.5
/**
 * A town label is left off (its dot stays) when even its best spot has more
 * route under it than this share of the label box's width, or than
 * LABEL_DROP_CROSSINGS roads crossing the label upright, whichever is more.
 * That lets a road or two cross a label, which the halo keeps readable, but
 * not a road running along it or a tangle of routes. The crossing floor stops
 * a short name like "Ayr" being dropped for a single road.
 */
const LABEL_DROP_ROUTE_SHARE = 0.5
const LABEL_DROP_CROSSINGS = 2
/**
 * When a town has no acceptable spot beside its dot (a busy cluster of
 * starts), its label is tried further out on a leader line, at these
 * distances in SVG units, nearest first. Without this the most-used start of
 * a dense season went unnamed while quiet towns at the edge kept their names.
 */
const RESCUE_STEPS = [14, 22, 32] as const
/** A rescued label must be this clean: at most this much route, and no dot or label, within the gap around it. */
const RESCUE_ROUTE_LIMIT = 3
const RESCUE_GAP = 3
/**
 * Only a start used at least this often is worth a leader line. A one-off
 * start lost in a crowd stays an unnamed dot.
 */
const RESCUE_MIN_USES = 2
/**
 * A label beside its dot with more route under it than this share of its
 * width is legible but untidy, so a clean spot further out is preferred
 * when there is one.
 */
const UNTIDY_ROUTE_SHARE = 0.25
/** Space kept between a lake name and a town label, so the two do not read as one. */
const LAKE_TOWN_GAP = 6

/**
 * Formats like Python's `f'{v:.Nf}'` for N of 0 or 1: correctly rounded, with
 * exact ties going to the even digit (`toFixed` sends them up).
 */
export function fixed(v: number, digits: 0 | 1): string {
  // A double is exactly halfway only at .5 (0 digits) or .25 and .75 (1 digit).
  // Scaling by 2 or 4 is exact, so these checks are too.
  const tie =
    digits === 0
      ? Number.isInteger(v * 2) && !Number.isInteger(v)
      : Number.isInteger(v * 4) && !Number.isInteger(v * 2)
  if (!tie) return v.toFixed(digits)
  const scale = digits === 0 ? 1 : 10
  const down = Math.floor(v * scale)
  const n = down % 2 === 0 ? down : down + 1
  const s = (n / scale).toFixed(digits)
  return n === 0 && v < 0 ? `-${s}` : s
}

const round1 = (v: number) => Number(fixed(v, 1))
const round0 = (v: number) => Number(fixed(v, 0))
const round2 = (v: number) => Math.round(v * 100) / 100

/**
 * Route line width before `routeScale`, the same for every distance class.
 * A thin line reads fainter than its contrast ratio, so this is heavier than
 * the reference's 1.25. The reference also drew 1000 km routes heavier
 * still (1.85); here colour alone marks them, so a long ride does not
 * dominate the map.
 */
const ROUTE_WIDTH = 1.3
/**
 * A major river's water is drawn about 2 km wide at the map's scale, so it
 * widens as a season zooms in, and never under 1 or over 3 SVG units.
 */
const RIVER_WIDTH_DEGREES = 0.018
const RIVER_WIDTH_MIN = 1
const RIVER_WIDTH_MAX = 3

function strokeWidth(routeScale: number): number {
  return Math.round(ROUTE_WIDTH * routeScale * 100) / 100
}

function overlaps(a: Box, b: Box): boolean {
  return !(a.x1 < b.x0 || a.x0 > b.x1 || a.y1 < b.y0 || a.y0 > b.y1)
}

function grow(b: Box, by: number): Box {
  return { x0: b.x0 - by, y0: b.y0 - by, x1: b.x1 + by, y1: b.y1 + by }
}

function extent(ring: readonly Pt[]): Box {
  const xs = ring.map((q) => q[0])
  const ys = ring.map((q) => q[1])
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

/** True when a box comes within DOT_REACH of a dot's centre. */
function boxReachesDot(b: Box, d: { x: number; y: number }): boolean {
  const nx = Math.min(Math.max(d.x, b.x0), b.x1)
  const ny = Math.min(Math.max(d.y, b.y0), b.y1)
  return Math.hypot(d.x - nx, d.y - ny) < DOT_REACH
}

interface TownSpot {
  /** Text position: `x` per `anchor`, `y` the baseline. */
  x: number
  y: number
  anchor: LabelAnchor
  /** The space the text and a little air take up. */
  box: Box
  /** On the outer ring. */
  far: boolean
  /** The middle of the label's edge facing its dot: where a reader looks for the dot. */
  tip: Pt
}

/**
 * The spots a town label can take around its dot at (px, py), in order of
 * preference: right, left, above, below, then the four diagonals, then the
 * same eight again FAR_SPOT_STEP further out. The first four are the
 * reference's spots, so a label with room keeps the reference position.
 */
function townSpots(
  px: number,
  py: number,
  tw: number,
  k: number,
  steps: readonly number[] = [0, FAR_SPOT_STEP]
): TownSpot[] {
  /** Text at (x, baseline y); the box spans the cap height and descenders, 2 units wider each side. */
  const spot = (x: number, y: number, anchor: 'start' | 'end', far: boolean): TownSpot => {
    const x0 = anchor === 'start' ? x - 2 : x - tw - 2
    const x1 = anchor === 'start' ? x + tw + 2 : x + 2
    const tip: Pt = [anchor === 'start' ? x0 : x1, y - 4 * k]
    return { x, y, anchor, far, tip, box: { x0, y0: y - 10 * k, x1, y1: y + 2 * k } }
  }
  const ring = (f: number): TownSpot[] => {
    const far = f > 0
    const above: TownSpot = {
      x: px,
      y: py - 8 - f,
      anchor: 'middle',
      far,
      tip: [px, py - 6 - f],
      box: { x0: px - tw / 2, y0: py - 8 - f - 11 * k, x1: px + tw / 2, y1: py - 6 - f },
    }
    const below: TownSpot = {
      x: px,
      y: py + 6 + 10 * k + f,
      anchor: 'middle',
      far,
      tip: [px, py + 6 + f],
      box: { x0: px - tw / 2, y0: py + 6 + f, x1: px + tw / 2, y1: py + 8 + 11 * k + f },
    }
    return [
      spot(px + 7 + f, py + 4 * k, 'start', far),
      spot(px - 7 - f, py + 4 * k, 'end', far),
      above,
      below,
      spot(px + 5 + f, py - 5 - f, 'start', far),
      spot(px - 5 - f, py - 5 - f, 'end', far),
      spot(px + 5 + f, py + 3 + 10 * k + f, 'start', far),
      spot(px - 5 - f, py + 3 + 10 * k + f, 'end', far),
    ]
  }
  return steps.flatMap((f) => ring(f))
}

/** `[lng, lat]` points of a ride's segments; empty when the ride has no line. */
function segmentsOf(ride: ReviewRide): Pt[][] {
  return (ride.line ?? [])
    .filter((seg) => seg.length > 0)
    .map((seg) => seg.map((p): Pt => [p.lng, p.lat]))
}

export function buildSeasonMap(
  rides: readonly ReviewRide[],
  options: Partial<SeasonMapOptions> = {}
): SeasonMapModel {
  const opts: SeasonMapOptions = { ...PAGE_MAP_OPTIONS, ...options }
  const { width: W, height: H, pad } = opts

  const drawn = rides
    .map((ride) => ({ ride, segs: segmentsOf(ride) }))
    .filter((r) => r.segs.length > 0)
  const empty = drawn.length === 0

  // Frame: the routes' bounding box with padding, longitude scaled by cos(43.3).
  let bounds: MapBounds
  if (empty) bounds = DEFAULT_BOUNDS
  else {
    bounds = { minLng: Infinity, minLat: Infinity, maxLng: -Infinity, maxLat: -Infinity }
    for (const { segs } of drawn)
      for (const seg of segs)
        for (const [x, y] of seg) {
          if (x < bounds.minLng) bounds.minLng = x
          if (x > bounds.maxLng) bounds.maxLng = x
          if (y < bounds.minLat) bounds.minLat = y
          if (y > bounds.maxLat) bounds.maxLat = y
        }
  }
  let { minLng: x0, maxLng: x1, minLat: y0, maxLat: y1 } = bounds
  if (Math.max((x1 - x0) * KX, y1 - y0) < MIN_SPAN_DEGREES) {
    const mx = (x0 + x1) / 2
    const my = (y0 + y1) / 2
    x0 = mx - MIN_SPAN_DEGREES / KX / 2
    x1 = mx + MIN_SPAN_DEGREES / KX / 2
    y0 = my - MIN_SPAN_DEGREES / 2
    y1 = my + MIN_SPAN_DEGREES / 2
  }
  // Pixels per degree of latitude. A zero span on one axis divides to Infinity and loses the min.
  const S = Math.min((W - 2 * pad) / ((x1 - x0) * KX), (H - 2 * pad) / (y1 - y0))
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const fx = (x: number) => W / 2 + (x - cx) * KX * S
  const fy = (y: number) => H / 2 - (y - cy) * S
  const ix = (px: number) => cx + (px - W / 2) / (KX * S)
  const iy = (py: number) => cy - (py - H / 2) / S
  const frame: Box = { x0: ix(0), y0: iy(H), x1: ix(W), y1: iy(0) }
  const pathD = (points: readonly Pt[]) =>
    'M' + points.map(([x, y]) => `${fixed(fx(x), 1)},${fixed(fy(y), 1)}`).join(' L')

  // Routes, longest ride underneath. A route ridden twice is drawn once.
  const routes: SeasonMapModel['routes'] = []
  // The same segments in pixels, for measuring how much route a label box covers.
  const lines: Pt[][] = []
  const seen = new Set<string>()
  const byLength = [...drawn].sort((a, b) => b.ride.distanceKm - a.ride.distanceKm)
  for (const { ride, segs } of byLength) {
    for (const seg of segs) {
      const key = `${ride.routeId ?? `ride:${ride.resultId}`}|${seg.length}|${seg[0][0]},${seg[0][1]}`
      if (seen.has(key)) continue
      seen.add(key)
      routes.push({
        d: pathD(seg),
        cls: ride.cls,
        strokeWidth: strokeWidth(opts.routeScale),
      })
      lines.push(seg.map(([x, y]): Pt => [fx(x), fy(y)]))
    }
  }
  const hits = (b: Box) => lines.reduce((sum, line) => sum + lengthInBox(line, b), 0)
  let placed: Box[] = []
  const clash = (b: Box) => placed.some((q) => overlaps(b, q))

  // Starts: one dot per distinct start (the rider's chosen start when the ride has one).
  const starts: Array<{ x: number; y: number; name: string | null }> = []
  for (const { ride, segs } of drawn) {
    const [x, y]: Pt = ride.start ? [ride.start.lng, ride.start.lat] : segs[0][0]
    const near = starts.some(
      (s) =>
        Math.abs(x - s.x) * KX * KM_PER_DEGREE < SAME_START_KM &&
        Math.abs(y - s.y) * KM_PER_DEGREE < SAME_START_KM
    )
    if (!near) starts.push({ x, y, name: ride.startTown })
  }
  const dots = starts.map((s) => ({ x: round1(fx(s.x)), y: round1(fy(s.y)) }))
  const dotsUnder = (b: Box) => dots.filter((d) => boxReachesDot(b, d)).length

  // Town labels: most-used starts pick first, each from a ring of spots around its dot.
  const uses = new Map<string, number>()
  for (const { ride } of drawn)
    if (ride.startTown) uses.set(ride.startTown, (uses.get(ride.startTown) ?? 0) + 1)
  const timesUsed = (name: string | null) => (name ? (uses.get(name) ?? 0) : 0)
  const k = opts.labelSize / 11
  const byUse = [...starts].sort((a, b) => timesUsed(b.name) - timesUsed(a.name))
  /**
   * Places town labels into `placed`, most-used start first. `rescue` lets a
   * town with no acceptable spot beside its dot try further out on a leader.
   */
  const placeTowns = (rescue: boolean, cap: number | null): SeasonMapModel['townLabels'] => {
    const townLabels: SeasonMapModel['townLabels'] = []
    const named = new Set<string>()
    for (const s of byUse) {
      if (!s.name || named.has(s.name)) continue
      if (cap !== null && townLabels.length >= cap) break
      const px = fx(s.x)
      const py = fy(s.y)
      const own = { x: px, y: py }
      const tw = [...s.name].length * TOWN_CHAR_WIDTH * k
      let best: { score: number; route: number; misleads: boolean; spot: TownSpot } | null = null
      for (const spot of townSpots(px, py, tw, k)) {
        const b = spot.box
        if (b.x0 < 3 || b.x1 > W - 3 || b.y0 < 3 || b.y1 > H - 3) continue
        if (boxReachesDot(b, own)) continue
        const route = hits(b)
        const [tx, ty] = spot.tip
        const reach = Math.hypot(tx - px, ty - py)
        const misleads = dots.some(
          (d, i) =>
            starts[i].name !== s.name && Math.hypot(tx - d.x, ty - d.y) < reach * AMBIGUOUS_REACH
        )
        const score =
          route +
          dotsUnder(b) * DOT_COST +
          (misleads ? WRONG_DOT_COST : 0) +
          (spot.far ? FAR_SPOT_COST : 0) +
          (clash(b) ? CLASH : 0)
        if (!best || score < best.score) best = { score, route, misleads, spot }
      }
      // Even the best spot beside the dot may clash, hide too much route or
      // point at another town's dot.
      const acceptable = (c: NonNullable<typeof best>) => {
        const box = c.spot.box
        const tolerated = Math.max(
          LABEL_DROP_ROUTE_SHARE * (box.x1 - box.x0),
          LABEL_DROP_CROSSINGS * (box.y1 - box.y0)
        )
        return c.score < CLASH && c.route <= tolerated && !c.misleads
      }
      const near = best && acceptable(best) ? best : null
      const untidy =
        near !== null && near.route > UNTIDY_ROUTE_SHARE * (near.spot.box.x1 - near.spot.box.x0)
      best = near
      if (rescue && (!near || untidy) && timesUsed(s.name) >= RESCUE_MIN_USES) {
        // Try further out, on a leader line that says whose name it is. The
        // first clean spot wins. With none, an untidy label stays beside its
        // dot, and a town with no spot at all goes unnamed.
        for (const spot of townSpots(px, py, tw, k, RESCUE_STEPS)) {
          const air = grow(spot.box, RESCUE_GAP)
          if (air.x0 < 3 || air.x1 > W - 3 || air.y0 < 3 || air.y1 > H - 3) continue
          if (clash(air)) continue
          if (dots.some((d) => boxReachesDot(air, d))) continue
          if (hits(air) > RESCUE_ROUTE_LIMIT) continue
          best = { score: 0, route: hits(spot.box), misleads: false, spot }
          break
        }
      }
      if (!best) continue
      const b = best.spot.box
      named.add(s.name)
      placed.push(b)
      const onWater = isWater(ix((b.x0 + b.x1) / 2), iy((b.y0 + b.y1) / 2))
      townLabels.push({
        text: s.name,
        x: round1(best.spot.x),
        y: round1(best.spot.y),
        anchor: best.spot.anchor,
        halo: onWater ? 'water' : 'land',
        leader: best.spot.far
          ? {
              x1: round1(px),
              y1: round1(py),
              x2: round1(best.spot.tip[0]),
              y2: round1(best.spot.tip[1]),
            }
          : null,
      })
    }
    return townLabels
  }

  // First pass: every town that fits beside its dot, so the lake names can
  // keep clear of them.
  placeTowns(false, null)
  const townBoxes = placed.length

  /**
   * Where a lake name goes in one visible piece of water: the spot nearest the
   * point farthest from the shore (the reference's label point) whose box, with
   * a gap all round, lies wholly on the water and clear of routes, dots and
   * town labels. Null when no spot fits.
   */
  const lakeSpot = (piece: Pt[][], tw: number): { x: number; y: number; box: Box } | null => {
    const rings = piece.map((ring) => ring.map(([x, y]): Pt => [fx(x), fy(y)]))
    const centre = maximumInscribedCircle(piece, LAKE_LABEL_TOLERANCE)
    const best: Pt = [fx(centre.x), fy(centre.y)]
    const { x0: left, y0: top, x1: right, y1: bottom } = extent(rings[0])
    // The label point first, then every grid point in the piece's extent, nearest first.
    const spots: Array<{ at: Pt; dist: number }> = [{ at: best, dist: -1 }]
    for (let y = top; y <= bottom; y += LAKE_SEARCH_STEP)
      for (let x = left; x <= right; x += LAKE_SEARCH_STEP)
        spots.push({ at: [x, y], dist: Math.hypot(x - best[0], y - best[1]) })
    // A stable sort, so equal distances keep grid order and the result is deterministic.
    spots.sort((a, b) => a.dist - b.dist)
    for (const { at } of spots) {
      // Rounded first, so the box tested is the box drawn.
      const x = round0(at[0])
      const y = round0(at[1])
      const box: Box = { x0: x - tw / 2, y0: y - 11, x1: x + tw / 2, y1: y + 4 }
      if (!pointInPolygon(x, y, rings)) continue
      const shore = grow(box, LAKE_SHORE_GAP)
      if (rings.some((ring) => lineTouchesBox(ring, shore))) continue
      if (clash(grow(box, LAKE_TOWN_GAP))) continue
      const clear = grow(box, LAKE_ROUTE_GAP)
      if (dotsUnder(clear) > 0) continue
      if (lines.some((line) => lineTouchesBox(line, clear))) continue
      return { x, y, box }
    }
    return null
  }

  // Water, then lake names. Towns beside their dots picked first: a start's name matters more than a lake's.
  const water: SeasonMapModel['water'] = []
  const lakeLabels: SeasonMapModel['lakeLabels'] = []
  for (const lake of LAKES) {
    const visible = lake.polygons.flatMap((poly) => clipPolygonToBox(poly, frame))
    if (visible.length === 0) continue
    let d = ''
    for (const poly of lake.polygons) for (const ring of poly) d += pathD(ring) + 'Z '
    water.push({ name: lake.name, d })

    const text = LAKE_SHORT_NAMES[lake.name] ?? lake.name
    const tw = [...text].length * LAKE_CHAR_WIDTH
    // Largest piece first; a smaller piece is tried only when the larger ones have no room.
    const pieces = visible
      .map((piece, i) => ({ piece, i, area: polygonArea(piece) }))
      .sort((a, b) => b.area - a.area || a.i - b.i)
    for (const { piece } of pieces) {
      const spot = lakeSpot(piece, tw)
      if (!spot) continue
      placed.push(spot.box)
      lakeLabels.push({ text, x: spot.x, y: spot.y })
      break
    }
  }

  // Final pass, around the lake names. The towns beside their dots land
  // where they did before; the ones with no room there now go further out.
  placed = placed.slice(townBoxes).map((b) => grow(b, LAKE_TOWN_GAP))
  const townLabels = placeTowns(true, opts.maxLabels)

  const relief: SeasonMapModel['relief'] = empty
    ? []
    : reliefImages({ lng0: frame.x0, lng1: frame.x1, lat0: frame.y0, lat1: frame.y1 }).map((r) => ({
        file: r.file,
        x: round2(fx(r.lng0)),
        y: round2(fy(r.lat1)),
        width: round2(fx(r.lng1) - fx(r.lng0)),
        height: round2(fy(r.lat0) - fy(r.lat1)),
      }))

  // Rivers whose extent reaches the frame. Labels and routes take no notice of them.
  const rivers: SeasonMapModel['rivers'] = []
  for (const river of RIVERS) {
    const lines = river.lines.filter((line) => overlaps(extent(line), frame))
    if (lines.length === 0) continue
    rivers.push({ name: river.name, major: river.major, d: lines.map((l) => pathD(l)).join(' ') })
  }

  const present = new Set(rides.map((r) => r.cls))
  const legend = LEGEND_CLASSES.map((l) => l.cls).filter((cls) => present.has(cls))

  return {
    width: W,
    height: H,
    bounds,
    empty,
    shoreWidth: opts.shoreWidth,
    haloWidth: opts.haloWidth,
    labelSize: opts.labelSize,
    labelWeight: opts.labelSize > 11 ? 500 : 400,
    relief,
    water,
    rivers,
    riverWidth: round1(
      Math.min(Math.max(RIVER_WIDTH_DEGREES * S, RIVER_WIDTH_MIN), RIVER_WIDTH_MAX)
    ),
    routes,
    dots,
    townLabels,
    lakeLabels,
    legend,
  }
}

function isWater(lng: number, lat: number): boolean {
  return LAKES.some((lake) => lake.polygons.some((poly) => pointInPolygon(lng, lat, poly)))
}
