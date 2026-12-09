import { describe, expect, it } from 'vitest'
import {
  clipPolygonToBox,
  lengthInBox,
  lineTouchesBox,
  maximumInscribedCircle,
  pointInPolygon,
  polygonArea,
  type Box,
  type Pt,
} from '@/lib/year-in-review/map-geometry'

const BOX: Box = { x0: 0, y0: 0, x1: 10, y1: 10 }
const square = (x0: number, y0: number, x1: number, y1: number): Pt[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
]

describe('clipPolygonToBox', () => {
  it('keeps a polygon wholly inside the box', () => {
    const pieces = clipPolygonToBox([square(2, 2, 4, 4)], BOX)
    expect(pieces).toHaveLength(1)
    expect(polygonArea(pieces[0])).toBeCloseTo(4)
  })

  it('cuts a polygon across a corner to the overlap', () => {
    const pieces = clipPolygonToBox([square(5, -5, 15, 5)], BOX)
    expect(pieces).toHaveLength(1)
    expect(polygonArea(pieces[0])).toBeCloseTo(25)
  })

  it('returns the box when the polygon covers it, keeping holes inside', () => {
    const pieces = clipPolygonToBox([square(-5, -5, 15, 15), square(4, 4, 6, 6)], BOX)
    expect(pieces).toHaveLength(1)
    expect(polygonArea(pieces[0])).toBeCloseTo(96)
    expect(pointInPolygon(5, 5, pieces[0])).toBe(false)
    expect(pointInPolygon(1, 1, pieces[0])).toBe(true)
  })

  it('returns nothing when the box sits inside a hole or outside the polygon', () => {
    expect(clipPolygonToBox([square(-20, -20, 30, 30), square(-5, -5, 15, 15)], BOX)).toEqual([])
    expect(clipPolygonToBox([square(20, 20, 30, 30)], BOX)).toEqual([])
  })

  it('splits a U that dips out of the box into separate pieces', () => {
    // A U opening downward: two legs inside the box, joined above it.
    const u: Pt[] = [
      [1, 2],
      [3, 2],
      [3, 12],
      [7, 12],
      [7, 2],
      [9, 2],
      [9, 14],
      [1, 14],
      [1, 2],
    ]
    const pieces = clipPolygonToBox([u], BOX)
    expect(pieces).toHaveLength(2)
    expect(pieces.map(polygonArea).sort()).toEqual([16, 16])
  })

  it('cuts a hole that crosses the box edge out of the piece', () => {
    const pieces = clipPolygonToBox([square(-5, -5, 15, 15), square(8, 4, 12, 6)], BOX)
    expect(pieces).toHaveLength(1)
    expect(polygonArea(pieces[0])).toBeCloseTo(96)
    expect(pointInPolygon(9, 5, pieces[0])).toBe(false)
  })
})

describe('lengthInBox', () => {
  it('measures only the part of a line inside the box', () => {
    expect(
      lengthInBox(
        [
          [-5, 5],
          [15, 5],
        ],
        BOX
      )
    ).toBeCloseTo(10)
    expect(
      lengthInBox(
        [
          [-5, 20],
          [15, 20],
        ],
        BOX
      )
    ).toBe(0)
  })

  it('counts a segment ridden out and back once', () => {
    expect(
      lengthInBox(
        [
          [2, 5],
          [8, 5],
          [2, 5],
        ],
        BOX
      )
    ).toBeCloseTo(6)
  })
})

describe('lineTouchesBox', () => {
  it('finds a line that crosses the box, or a ring around it, but not one beside it', () => {
    const across: Pt[] = [
      [-5, 5],
      [15, 5],
    ]
    const beside: Pt[] = [
      [-5, 12],
      [15, 12],
    ]
    expect(lineTouchesBox(across, BOX)).toBe(true)
    expect(lineTouchesBox(beside, BOX)).toBe(false)
    // A ring round the box does not touch it; one cutting through its corner does.
    expect(lineTouchesBox(square(-5, -5, 15, 15), BOX)).toBe(false)
    expect(lineTouchesBox(square(8, 8, 20, 20), BOX)).toBe(true)
  })

  it('treats a single point as a line', () => {
    expect(lineTouchesBox([[5, 5]], BOX)).toBe(true)
    expect(lineTouchesBox([[50, 5]], BOX)).toBe(false)
  })
})

describe('maximumInscribedCircle', () => {
  it('finds the centre of a rectangle to within the tolerance', () => {
    const c = maximumInscribedCircle([square(0, 0, 10, 4)], 0.01)
    expect(c.radius).toBeGreaterThan(2 - 0.01)
    expect(c.y).toBeCloseTo(2, 1)
  })

  it('keeps out of a hole', () => {
    const c = maximumInscribedCircle([square(0, 0, 10, 10), square(3, 3, 7, 7)], 0.01)
    expect(pointInPolygon(c.x, c.y, [square(0, 0, 10, 10), square(3, 3, 7, 7)])).toBe(true)
    // The widest spot is a corner: touching both outer sides and the hole's corner.
    expect(c.radius).toBeCloseTo((3 * Math.SQRT2) / (1 + Math.SQRT2), 1)
  })
})
