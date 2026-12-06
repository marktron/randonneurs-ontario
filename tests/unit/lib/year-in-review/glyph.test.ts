import { describe, expect, it } from 'vitest'
import { buildRouteGlyph, type GlyphRide } from '@/lib/year-in-review/glyph'

const coords = (d: string) =>
  [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }))

function route(points: Array<[number, number]>, extra: Partial<GlyphRide> = {}): GlyphRide {
  return {
    cls: '200',
    line: [points.map(([lng, lat]) => ({ lat, lng }))],
    start: null,
    ...extra,
  }
}

describe('buildRouteGlyph', () => {
  it('draws north up: the northern end of a north-south line is at the top', () => {
    // South to north.
    const g = buildRouteGlyph(
      route([
        [-79.4, 43.6],
        [-79.4, 44.0],
      ]),
      44,
      34
    )
    if (g.kind !== 'route') throw new Error(g.kind)
    const [south, north] = coords(g.paths[0])
    expect(north.y).toBeLessThan(south.y)
    expect(south.x).toBe(north.x)
  })

  it('never rotates: an east-west line stays horizontal and east is right', () => {
    const g = buildRouteGlyph(
      route([
        [-80.0, 43.6],
        [-79.0, 43.6],
      ]),
      44,
      34
    )
    if (g.kind !== 'route') throw new Error(g.kind)
    const [west, east] = coords(g.paths[0])
    expect(east.x).toBeGreaterThan(west.x)
    expect(east.y).toBe(west.y)
  })

  it('scales the route to fit inside a 3px inset on its longer side', () => {
    const g = buildRouteGlyph(
      route([
        [-80.0, 43.5],
        [-79.0, 43.7],
        [-79.5, 43.9],
      ]),
      44,
      34
    )
    if (g.kind !== 'route') throw new Error(g.kind)
    const pts = coords(g.paths[0])
    const xs = pts.map((p) => p.x)
    const ys = pts.map((p) => p.y)
    expect(Math.min(...xs)).toBeCloseTo(3, 1)
    expect(Math.max(...xs)).toBeCloseTo(41, 1)
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(3)
    expect(Math.max(...ys)).toBeLessThanOrEqual(31)
  })

  it('puts the start dot on the ride start when it has its own start', () => {
    const g = buildRouteGlyph(
      route(
        [
          [-80.0, 43.5],
          [-79.0, 43.9],
        ],
        { start: { lng: -79.0, lat: 43.9 } }
      ),
      44,
      34
    )
    if (g.kind !== 'route') throw new Error(g.kind)
    const last = coords(g.paths[0]).at(-1)
    expect(g.start).toEqual(last)
  })

  it('gives a flèche the dashed arrow', () => {
    const g = buildRouteGlyph({ cls: 'fleche', line: null, start: null }, 44, 34)
    expect(g).toEqual({
      kind: 'fleche',
      width: 44,
      height: 34,
      shaft: 'M9.7,21.8 L34.3,12.2',
      head: 'M27.3,10.2 L34.3,12.2 L30.3,18.2',
    })
  })

  it('gives a ride with no stored line the placeholder', () => {
    expect(buildRouteGlyph({ cls: '300', line: null, start: null }, 44, 34).kind).toBe(
      'placeholder'
    )
    expect(buildRouteGlyph({ cls: '300', line: [[]], start: null }, 44, 34).kind).toBe(
      'placeholder'
    )
  })

  it('draws a one-point route without dividing by zero', () => {
    const g = buildRouteGlyph(route([[-79.4, 43.6]]), 44, 34)
    if (g.kind !== 'route') throw new Error(g.kind)
    expect(g.paths[0]).not.toMatch(/NaN|Infinity/)
  })
})
