/**
 * The season map: every route a rider completed in a season, drawn over the
 * lakes, with a dot per start, town labels and lake names. Pure: no React, no
 * DOM. `buildSeasonMap` returns everything a renderer needs; see
 * components/year-in-review/season-map.tsx.
 *
 * A port of `season_map` in docs/plans/year-in-review-reference/generate.py,
 * which is the specification. The rules are in
 * docs/plans/2026-12-05-year-in-review-design.md ("Rules that must be computed
 * per rider"). Coordinates in pixels have y pointing down, as in SVG.
 */
import { LEGEND_CLASSES } from './colours'
import { LAKES } from './lakes'
import {
  clipPolygonToBox,
  lengthInBox,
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
  /**
   * Once two towns are named, a further town is named only when its best
   * label spot crosses no more than this much route (in SVG units of line
   * length). Null for no limit.
   */
  maxHits: number | null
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
  maxHits: null,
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
  maxHits: 40,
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
/** A lake name is dropped when more route than this crosses its box. */
const LAKE_MAX_HITS = 6
/** Search tolerance in degrees for the lake name point, as the reference passes to polylabel. */
const LAKE_LABEL_TOLERANCE = 0.01
/** The largest water must fit a circle this share of half the name's width. */
const LAKE_ROOM_SHARE = 0.55
/** Score added to a town label spot that overlaps a label already placed. */
const CLASH = 1000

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

function strokeWidth(cls: DistanceClass, routeScale: number): number {
  return Math.round((cls === '1000' ? 1.85 : 1.25) * routeScale * 100) / 100
}

function overlaps(a: Box, b: Box): boolean {
  return !(a.x1 < b.x0 || a.x0 > b.x1 || a.y1 < b.y0 || a.y0 > b.y1)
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

  // Every segment in pixels, for measuring how much route a label box covers.
  const lines: Pt[][] = drawn.flatMap(({ segs }) =>
    segs.map((seg) => seg.map(([x, y]): Pt => [fx(x), fy(y)]))
  )
  const hits = (b: Box) => lines.reduce((sum, line) => sum + lengthInBox(line, b), 0)
  const placed: Box[] = []
  const clash = (b: Box) => placed.some((q) => overlaps(b, q))

  // Water, then lake names inside the largest visible piece of each lake.
  const water: SeasonMapModel['water'] = []
  const lakeLabels: SeasonMapModel['lakeLabels'] = []
  for (const lake of LAKES) {
    const visible = lake.polygons.flatMap((poly) => clipPolygonToBox(poly, frame))
    if (visible.length === 0) continue
    let d = ''
    for (const poly of lake.polygons) for (const ring of poly) d += pathD(ring) + 'Z '
    water.push({ name: lake.name, d })

    let big = visible[0]
    let bigArea = polygonArea(big)
    for (const piece of visible.slice(1)) {
      const area = polygonArea(piece)
      if (area > bigArea) {
        big = piece
        bigArea = area
      }
    }
    const text = LAKE_SHORT_NAMES[lake.name] ?? lake.name
    const tw = [...text].length * LAKE_CHAR_WIDTH
    const centre = maximumInscribedCircle(big, LAKE_LABEL_TOLERANCE)
    // The name must sit on visible water with room to spare, clear of routes.
    const need = (tw / 2 / (KX * S)) * LAKE_ROOM_SHARE
    if (centre.radius <= need && maximumInscribedCircle(big, need / 1000).radius <= need) continue
    const px = Math.min(Math.max(fx(centre.x), tw / 2 + 6), W - tw / 2 - 6)
    const py = Math.min(Math.max(fy(centre.y), 16), H - 8)
    const bb: Box = { x0: px - tw / 2, y0: py - 11, x1: px + tw / 2, y1: py + 4 }
    if (hits(bb) > LAKE_MAX_HITS || clash(bb)) continue
    placed.push(bb)
    lakeLabels.push({ text, x: round0(px), y: round0(py) })
  }

  // Routes, longest ride underneath. A route ridden twice is drawn once.
  const routes: SeasonMapModel['routes'] = []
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
        strokeWidth: strokeWidth(ride.cls, opts.routeScale),
      })
    }
  }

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

  // Town labels: most-used starts pick first, each in whichever of four spots crosses least route.
  const uses = new Map<string, number>()
  for (const { ride } of drawn)
    if (ride.startTown) uses.set(ride.startTown, (uses.get(ride.startTown) ?? 0) + 1)
  const useCount = (name: string | null) => (name ? (uses.get(name) ?? 0) : 0)
  const townLabels: SeasonMapModel['townLabels'] = []
  const named = new Set<string>()
  const k = opts.labelSize / 11
  for (const s of [...starts].sort((a, b) => useCount(b.name) - useCount(a.name))) {
    if (!s.name || named.has(s.name)) continue
    if (opts.maxLabels !== null && townLabels.length >= opts.maxLabels) break
    const px = fx(s.x)
    const py = fy(s.y)
    const tw = [...s.name].length * TOWN_CHAR_WIDTH * k
    const candidates: Array<{ x: number; y: number; anchor: LabelAnchor; box: Box }> = [
      {
        x: px + 7,
        y: py + 4 * k,
        anchor: 'start',
        box: { x0: px + 5, y0: py - 6 * k, x1: px + 9 + tw, y1: py + 6 * k },
      },
      {
        x: px - 7,
        y: py + 4 * k,
        anchor: 'end',
        box: { x0: px - 9 - tw, y0: py - 6 * k, x1: px - 5, y1: py + 6 * k },
      },
      {
        x: px,
        y: py - 8,
        anchor: 'middle',
        box: { x0: px - tw / 2, y0: py - 8 - 11 * k, x1: px + tw / 2, y1: py - 6 },
      },
      {
        x: px,
        y: py + 6 + 10 * k,
        anchor: 'middle',
        box: { x0: px - tw / 2, y0: py + 6, x1: px + tw / 2, y1: py + 8 + 11 * k },
      },
    ]
    let best: { score: number; c: (typeof candidates)[number] } | null = null
    for (const c of candidates) {
      const b = c.box
      if (b.x0 < 3 || b.x1 > W - 3 || b.y0 < 3 || b.y1 > H - 3) continue
      const score = hits(b) + (clash(b) ? CLASH : 0)
      if (!best || score < best.score) best = { score, c }
    }
    if (!best || best.score >= CLASH) continue
    // The two most-used starts are always named; the rest need a clean spot.
    if (opts.maxHits !== null && best.score > opts.maxHits && townLabels.length >= 2) continue
    named.add(s.name)
    placed.push(best.c.box)
    const b = best.c.box
    const onWater = isWater(ix((b.x0 + b.x1) / 2), iy((b.y0 + b.y1) / 2))
    townLabels.push({
      text: s.name,
      x: round1(best.c.x),
      y: round1(best.c.y),
      anchor: best.c.anchor,
      halo: onWater ? 'water' : 'land',
    })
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
    water,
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
