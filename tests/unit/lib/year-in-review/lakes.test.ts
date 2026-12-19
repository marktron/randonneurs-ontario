import { describe, expect, it } from 'vitest'
import { LAKES } from '@/lib/year-in-review/lakes'

const lake = (name: string) => LAKES.find((l) => l.name === name)!
const points = (name: string) => lake(name).polygons.flatMap((poly) => poly.flat())

describe('year in review lake outlines', () => {
  it('closes every ring', () => {
    for (const l of LAKES)
      for (const poly of l.polygons)
        for (const ring of poly) {
          expect(ring.length).toBeGreaterThan(3)
          expect(ring[ring.length - 1]).toEqual(ring[0])
        }
  })

  // The outlines were once clipped to a box at 85.5°W and 46.5°N. A season
  // framed wider than that (Karl Caris, 2026) showed Lake Michigan and Lake
  // Superior ending in straight lines.
  it('draws Lake Michigan whole, to Chicago and Green Bay', () => {
    const lngs = points('Lake Michigan').map((p) => p[0])
    const lats = points('Lake Michigan').map((p) => p[1])
    expect(Math.min(...lngs)).toBeLessThan(-87.9)
    expect(Math.min(...lats)).toBeLessThan(41.7)
  })

  it('draws Lake Superior whole, to Duluth and Nipigon Bay', () => {
    const lngs = points('Lake Superior').map((p) => p[0])
    const lats = points('Lake Superior').map((p) => p[1])
    expect(Math.min(...lngs)).toBeLessThan(-92)
    expect(Math.max(...lats)).toBeGreaterThan(48.9)
  })

  it('has no long edge running straight along the old clip lines', () => {
    for (const l of LAKES)
      for (const poly of l.polygons)
        for (const ring of poly)
          for (let i = 0; i + 1 < ring.length; i++) {
            const [ax, ay] = ring[i]
            const [bx, by] = ring[i + 1]
            const alongWest = Math.abs(ax + 85.5) < 0.001 && Math.abs(bx + 85.5) < 0.001
            const alongNorth = Math.abs(ay - 46.5) < 0.001 && Math.abs(by - 46.5) < 0.001
            if (alongWest) expect(Math.abs(ay - by), l.name).toBeLessThan(0.05)
            if (alongNorth) expect(Math.abs(ax - bx), l.name).toBeLessThan(0.05)
          }
  })
})
