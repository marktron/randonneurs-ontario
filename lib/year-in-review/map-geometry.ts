/**
 * Small planar geometry helpers for the season map, standing in for the parts
 * of Python `shapely` that docs/plans/year-in-review-reference/generate.py
 * uses: clipping a polygon to a box, the length of a line inside a box, point
 * in polygon, and a label point inside a polygon. Pure: no I/O.
 *
 * Coordinates are plain `[x, y]` pairs. Rings are closed (the first point is
 * repeated at the end), as in GeoJSON. A polygon is `[exterior, ...holes]`.
 */

export type Pt = readonly [number, number]
export type Ring = readonly Pt[]
export type Polygon = readonly Ring[]

/** An axis-aligned box with `x0 < x1` and `y0 < y1`. */
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Shoelace area: positive when the ring runs counter-clockwise (y up). */
export function ringSignedArea(ring: Ring): number {
  let sum = 0
  for (let i = 0; i + 1 < ring.length; i++) {
    sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
  }
  return sum / 2
}

/** Area of a polygon: the exterior less its holes. */
export function polygonArea(poly: Polygon): number {
  if (poly.length === 0) return 0
  let area = Math.abs(ringSignedArea(poly[0]))
  for (let i = 1; i < poly.length; i++) area -= Math.abs(ringSignedArea(poly[i]))
  return area
}

/** Even-odd ray crossing test. Points on the ring itself may go either way. */
export function pointInRing(x: number, y: number, ring: Ring): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Inside the exterior and outside every hole. */
export function pointInPolygon(x: number, y: number, poly: Polygon): boolean {
  if (poly.length === 0 || !pointInRing(x, y, poly[0])) return false
  for (let i = 1; i < poly.length; i++) if (pointInRing(x, y, poly[i])) return false
  return true
}

/** Distance from a point to a segment, written as GEOS `Distance::pointToSegment`. */
function pointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  if (ax === bx && ay === by) return Math.hypot(px - ax, py - ay)
  const len2 = (bx - ax) * (bx - ax) + (by - ay) * (by - ay)
  const r = ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len2
  if (r <= 0) return Math.hypot(px - ax, py - ay)
  if (r >= 1) return Math.hypot(px - bx, py - by)
  const s = ((ay - py) * (bx - ax) - (ax - px) * (by - ay)) / len2
  return Math.abs(s) * Math.sqrt(len2)
}

/** Distance to the nearest ring edge: positive inside the polygon, negative outside. */
export function signedDistanceToBoundary(x: number, y: number, poly: Polygon): number {
  let best = Infinity
  for (const ring of poly) {
    for (let i = 0; i + 1 < ring.length; i++) {
      const d = pointToSegment(x, y, ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1])
      if (d < best) best = d
    }
  }
  return pointInPolygon(x, y, poly) ? best : -best
}

/**
 * Liang-Barsky: the part of segment a to b inside the box, as parameters
 * `[t0, t1]` along the segment, or null when it misses the box.
 */
export function clipSegmentToBox(a: Pt, b: Pt, box: Box): [number, number] | null {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const p = [-dx, dx, -dy, dy]
  const q = [a[0] - box.x0, box.x1 - a[0], a[1] - box.y0, box.y1 - a[1]]
  let t0 = 0
  let t1 = 1
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null
      continue
    }
    const r = q[i] / p[i]
    if (p[i] < 0) {
      if (r > t1) return null
      if (r > t0) t0 = r
    } else {
      if (r < t0) return null
      if (r < t1) t1 = r
    }
  }
  return [t0, t1]
}

/** True when any part of a polyline (or a closed ring) lies inside or on a box. */
export function lineTouchesBox(line: readonly Pt[], box: Box): boolean {
  for (let i = 0; i + 1 < line.length; i++) {
    if (clipSegmentToBox(line[i], line[i + 1], box)) return true
  }
  return line.length === 1 && clipSegmentToBox(line[0], line[0], box) !== null
}

/**
 * Length of a polyline inside a box, like shapely's
 * `line.intersection(box).length`. A segment repeated exactly (an out and back
 * on the same road) is counted once, as the overlay in shapely does.
 */
export function lengthInBox(line: readonly Pt[], box: Box): number {
  let total = 0
  const seen = new Set<string>()
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]
    const b = line[i + 1]
    const c = clipSegmentToBox(a, b, box)
    if (!c || c[1] <= c[0]) continue
    const key =
      a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1])
        ? `${a[0]},${a[1]},${b[0]},${b[1]}`
        : `${b[0]},${b[1]},${a[0]},${a[1]}`
    if (seen.has(key)) continue
    seen.add(key)
    total += (c[1] - c[0]) * Math.hypot(b[0] - a[0], b[1] - a[1])
  }
  return total
}

function outsideBox(p: Pt, box: Box): boolean {
  return p[0] < box.x0 || p[0] > box.x1 || p[1] < box.y0 || p[1] > box.y1
}

/**
 * Position of a point on the box outline, counter-clockwise from the
 * bottom-left corner: 0 to 1 along the bottom, 1 to 2 up the right side, 2 to
 * 3 along the top, 3 to 4 down the left side.
 */
function perimeterPosition(p: Pt, box: Box): number {
  const [x, y] = p
  const w = box.x1 - box.x0
  const h = box.y1 - box.y0
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const dB = Math.abs(y - box.y0)
  const dR = Math.abs(x - box.x1)
  const dT = Math.abs(y - box.y1)
  const dL = Math.abs(x - box.x0)
  const m = Math.min(dB, dR, dT, dL)
  if (m === dB) return clamp((x - box.x0) / w)
  if (m === dR) return 1 + clamp((y - box.y0) / h)
  if (m === dT) return 2 + clamp((box.x1 - x) / w)
  return 3 + clamp((box.y1 - y) / h)
}

function boxCorner(k: number, box: Box): Pt {
  switch (((k % 4) + 4) % 4) {
    case 1:
      return [box.x1, box.y0]
    case 2:
      return [box.x1, box.y1]
    case 3:
      return [box.x0, box.y1]
    default:
      return [box.x0, box.y0]
  }
}

interface Chain {
  pts: Pt[]
  entry: number
  exit: number
}

type RingClip = { kind: 'inside' } | { kind: 'outside' } | { kind: 'crossing'; chains: Chain[] }

/** Splits a ring into the runs that lie inside the box, each from entry to exit. */
function clipRing(ring: Ring, box: Box): RingClip {
  const n = ring.length - 1 // closed ring: n distinct vertices
  const firstOut = ring.slice(0, n).findIndex((p) => outsideBox(p, box))
  // The box is convex, so a ring with no vertex outside lies wholly inside.
  if (firstOut < 0) return { kind: 'inside' }

  const chains: Chain[] = []
  let cur: { pts: Pt[]; entry: number } | null = null
  for (let k = 0; k < n; k++) {
    const a = ring[(firstOut + k) % n]
    const b = ring[(firstOut + k + 1) % n]
    const c = clipSegmentToBox(a, b, box)
    if (!c || c[1] <= c[0]) {
      // Only reachable with an open chain when the last edge ended exactly on the outline.
      if (cur) {
        chains.push({ ...cur, exit: perimeterPosition(a, box) })
        cur = null
      }
      continue
    }
    const [t0, t1] = c
    if (!cur) {
      const e: Pt = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0]
      cur = { pts: [e], entry: perimeterPosition(e, box) }
    }
    if (t1 < 1) {
      const x: Pt = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1]
      cur.pts.push(x)
      chains.push({ ...cur, exit: perimeterPosition(x, box) })
      cur = null
    } else {
      cur.pts.push(b)
    }
  }
  if (cur) chains.push({ ...cur, exit: perimeterPosition(cur.pts[cur.pts.length - 1], box) })
  return chains.length ? { kind: 'crossing', chains } : { kind: 'outside' }
}

/** Joins inside runs into closed rings by walking the box outline counter-clockwise. */
function linkChains(chains: Chain[], box: Box): Pt[][] {
  const rings: Pt[][] = []
  const used = chains.map(() => false)
  for (let start = 0; start < chains.length; start++) {
    if (used[start]) continue
    const ring: Pt[] = []
    let c = start
    for (;;) {
      used[c] = true
      ring.push(...chains[c].pts)
      const sExit = chains[c].exit
      let next = -1
      let bestD = Infinity
      for (let j = 0; j < chains.length; j++) {
        let d = (((chains[j].entry - sExit) % 4) + 4) % 4
        if (d === 0 && j === c) d = 4
        if (d < bestD) {
          bestD = d
          next = j
        }
      }
      for (let k = Math.floor(sExit) + 1; k < sExit + bestD; k++) ring.push(boxCorner(k, box))
      if (next === start || next < 0 || used[next]) break
      c = next
    }
    ring.push(ring[0])
    rings.push(ring)
  }
  return rings
}

/**
 * The parts of a polygon inside a box, as separate polygons, like the
 * polygons of shapely's `polygon.intersection(box)`. Parts with no area
 * (the polygon only touching the box) are left out.
 */
export function clipPolygonToBox(poly: Polygon, box: Box): Pt[][][] {
  if (poly.length === 0) return []
  // Exterior counter-clockwise and holes clockwise, so the interior is always on the left.
  const oriented = poly.map((ring, i) => {
    const ccw = ringSignedArea(ring) > 0
    return (i === 0) === ccw ? [...ring] : [...ring].reverse()
  })
  const chains: Chain[] = []
  const insideHoles: Pt[][] = []
  let exteriorInside = false
  let exteriorCoversBox = false
  const cx = (box.x0 + box.x1) / 2
  const cy = (box.y0 + box.y1) / 2
  for (let i = 0; i < oriented.length; i++) {
    const ring = oriented[i]
    const clip = clipRing(ring, box)
    if (clip.kind === 'crossing') chains.push(...clip.chains)
    else if (clip.kind === 'inside') {
      if (i === 0) exteriorInside = true
      else insideHoles.push(ring)
    } else if (pointInRing(cx, cy, ring)) {
      // A ring that misses the outline and holds the centre holds the whole box.
      if (i === 0) exteriorCoversBox = true
      else return []
    }
  }

  let exteriors: Pt[][]
  if (chains.length) exteriors = linkChains(chains, box)
  else if (exteriorInside) exteriors = [oriented[0]]
  else if (exteriorCoversBox)
    exteriors = [
      [
        boxCorner(0, box),
        boxCorner(1, box),
        boxCorner(2, box),
        boxCorner(3, box),
        boxCorner(0, box),
      ],
    ]
  else return []

  const pieces: Pt[][][] = exteriors.map((ext) => [ext])
  for (const hole of insideHoles) {
    const owner = pieces.find((p) => pointInRing(hole[0][0], hole[0][1], p[0]))
    if (owner) owner.push(hole)
  }
  return pieces.filter((p) => polygonArea(p) > 0)
}

function envelope(ring: Ring): Box {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const [x, y] of ring) {
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return { x0, y0, x1, y1 }
}

/**
 * An interior point, as GEOS `InteriorPointArea` finds it: the middle of the
 * widest inside stretch of a horizontal line placed between the two vertex
 * heights closest to the middle of the polygon.
 */
export function interiorPoint(poly: Polygon): Pt {
  const env = envelope(poly[0])
  const centreY = (env.y0 + env.y1) / 2
  let hiY = env.y1
  let loY = env.y0
  for (const ring of poly) {
    for (const [, y] of ring) {
      if (y <= centreY) {
        if (y > loY) loY = y
      } else if (y < hiY) hiY = y
    }
  }
  const scanY = (hiY + loY) / 2
  const crossings: number[] = []
  for (const ring of poly) {
    for (let i = 1; i < ring.length; i++) {
      const [x0, y0] = ring[i - 1]
      const [x1, y1] = ring[i]
      if ((y0 > scanY && y1 > scanY) || (y0 < scanY && y1 < scanY)) continue
      if (y0 === y1) continue
      if (y0 === scanY && y1 < scanY) continue
      if (y1 === scanY && y0 < scanY) continue
      crossings.push(x0 === x1 ? x0 : x0 + (scanY - y0) / ((y1 - y0) / (x1 - x0)))
    }
  }
  crossings.sort((a, b) => a - b)
  let best: Pt = poly[0][0]
  let bestWidth = -1
  for (let i = 0; i + 1 < crossings.length; i += 2) {
    const width = crossings[i + 1] - crossings[i]
    if (width > bestWidth) {
      bestWidth = width
      best = [(crossings[i] + crossings[i + 1]) / 2, scanY]
    }
  }
  return best
}

interface Cell {
  x: number
  y: number
  h: number
  d: number
  max: number
}

/** A binary max-heap of cells ordered by the most distance they could hold. */
class CellQueue {
  private items: Cell[] = []
  get size(): number {
    return this.items.length
  }
  push(c: Cell): void {
    const a = this.items
    a.push(c)
    let i = a.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (a[p].max >= a[i].max) break
      ;[a[p], a[i]] = [a[i], a[p]]
      i = p
    }
  }
  /**
   * Removes the top the way libc++'s `pop_heap` does (Floyd: sink the hole to
   * a leaf, then move the last item into it and sift it up). Cells often tie
   * on a flat stretch of shore, and which tied cell comes out first decides
   * the label point, so the order matters for matching the reference.
   */
  pop(): Cell {
    const a = this.items
    const top = a[0]
    const len = a.length
    if (len === 1) {
      a.pop()
      return top
    }
    let hole = 0
    let child = 0
    for (;;) {
      child = 2 * child + 1
      if (child + 1 < len && a[child].max < a[child + 1].max) child++
      a[hole] = a[child]
      hole = child
      if (child > Math.trunc((len - 2) / 2)) break
    }
    const last = a.pop() as Cell
    if (hole !== len - 1) {
      a[hole] = last
      let i = hole
      while (i > 0) {
        const p = (i - 1) >> 1
        if (!(a[p].max < a[i].max)) break
        ;[a[p], a[i]] = [a[i], a[p]]
        i = p
      }
    }
    return top
  }
}

/**
 * The centre and radius of the largest circle inside a polygon (the pole of
 * inaccessibility), found to within `tolerance`. A port of GEOS
 * `MaximumInscribedCircle`, which is what shapely's `polylabel` calls:
 * branch and bound over square cells, starting from one cell over the
 * envelope and the interior point.
 */
export function maximumInscribedCircle(
  poly: Polygon,
  tolerance: number
): { x: number; y: number; radius: number } {
  const env = envelope(poly[0])
  const w = env.x1 - env.x0
  const h = env.y1 - env.y0
  const cellSize = Math.max(w, h)
  if (cellSize === 0) return { x: env.x0, y: env.y0, radius: 0 }
  const make = (x: number, y: number, hs: number): Cell => {
    const d = signedDistanceToBoundary(x, y, poly)
    return { x, y, h: hs, d, max: d + hs * Math.SQRT2 }
  }
  const queue = new CellQueue()
  queue.push(make((env.x0 + env.x1) / 2, (env.y0 + env.y1) / 2, cellSize / 2))
  const ip = interiorPoint(poly)
  let farthest = make(ip[0], ip[1], 0)

  const factor = Math.max(1, Math.trunc(Math.log(Math.hypot(w, h) / tolerance)))
  const maxIter = 2000 + 2000 * factor
  for (let iter = 0; queue.size > 0 && iter < maxIter; iter++) {
    const cell = queue.pop()
    if (cell.max < farthest.d) break
    if (cell.d > farthest.d) farthest = cell
    if (cell.max - farthest.d > tolerance) {
      const h2 = cell.h / 2
      queue.push(make(cell.x - h2, cell.y - h2, h2))
      queue.push(make(cell.x + h2, cell.y - h2, h2))
      queue.push(make(cell.x - h2, cell.y + h2, h2))
      queue.push(make(cell.x + h2, cell.y + h2, h2))
    }
  }
  return { x: farthest.x, y: farthest.y, radius: farthest.d }
}
