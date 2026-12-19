/**
 * The small route outline beside each ride in the year in review list and
 * overview: north up, scaled to fit, never rotated. Pure: no React, no DOM.
 * See components/year-in-review/route-glyph.tsx.
 *
 * A port of `glyph` in docs/plans/year-in-review-reference/generate.py. A
 * flèche gets the reference's dashed arrow instead of a line. A ride whose
 * stored geometry is missing or stale gets a dashed placeholder loop.
 */
import { fixed, KX } from './map'
import type { DistanceClass, ReviewRide } from './types'

/** Space kept clear on each side of the outline. */
const INSET = 3

export type GlyphRide = Pick<ReviewRide, 'cls' | 'line' | 'start'>

export type RouteGlyphModel =
  | {
      kind: 'route'
      width: number
      height: number
      cls: DistanceClass
      /** One path per segment (a collection has one per leg). */
      paths: string[]
      start: { x: number; y: number }
    }
  | {
      kind: 'fleche'
      width: number
      height: number
      /** The dashed shaft and the arrow head. */
      shaft: string
      head: string
    }
  | { kind: 'placeholder'; width: number; height: number; cx: number; cy: number; r: number }

export function buildRouteGlyph(ride: GlyphRide, width: number, height: number): RouteGlyphModel {
  const w = width
  const h = height
  if (ride.cls === 'fleche') {
    const y = h / 2
    const ax = w * 0.22
    const bx = w * 0.78
    const ay = y + h * 0.14
    const by = y - h * 0.14
    return {
      kind: 'fleche',
      width: w,
      height: h,
      shaft: `M${fixed(ax, 1)},${fixed(ay, 1)} L${fixed(bx, 1)},${fixed(by, 1)}`,
      head:
        `M${fixed(bx - 7, 1)},${fixed(by - 2, 1)} L${fixed(bx, 1)},${fixed(by, 1)} ` +
        `L${fixed(bx - 4, 1)},${fixed(by + 6, 1)}`,
    }
  }

  const segments = (ride.line ?? []).filter((s) => s.length > 0)
  if (segments.length === 0) {
    return {
      kind: 'placeholder',
      width: w,
      height: h,
      cx: w / 2,
      cy: h / 2,
      r: Math.min(w, h) / 2 - INSET - 3,
    }
  }

  const all = segments.flat()
  const x0 = Math.min(...all.map((p) => p.lng))
  const x1 = Math.max(...all.map((p) => p.lng))
  const y0 = Math.min(...all.map((p) => p.lat))
  const y1 = Math.max(...all.map((p) => p.lat))
  const gw = (x1 - x0) * KX
  const gh = y1 - y0
  // A line running exactly north-south or east-west has no extent on one axis.
  const scales = [
    gw > 0 ? (w - 2 * INSET) / gw : Infinity,
    gh > 0 ? (h - 2 * INSET) / gh : Infinity,
  ]
  const S = Number.isFinite(Math.min(...scales)) ? Math.min(...scales) : 1
  const ox = (w - gw * S) / 2
  const oy = (h - gh * S) / 2
  const fx = (lng: number) => ox + (lng - x0) * KX * S
  const fy = (lat: number) => oy + (y1 - lat) * S

  const paths = segments.map(
    (seg) => 'M' + seg.map((p) => `${fixed(fx(p.lng), 1)},${fixed(fy(p.lat), 1)}`).join(' L')
  )
  // The rider's own start (a permanent's chosen start) when known.
  const start = ride.start ?? segments[0][0]
  return {
    kind: 'route',
    width: w,
    height: h,
    cls: ride.cls,
    paths,
    start: { x: Number(fixed(fx(start.lng), 1)), y: Number(fixed(fy(start.lat), 1)) },
  }
}
