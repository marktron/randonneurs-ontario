import { describe, expect, it } from 'vitest'
import { LAKES } from '@/lib/year-in-review/lakes'
import { RIVERS } from '@/lib/year-in-review/rivers'

const river = (name: string) => RIVERS.find((r) => r.name === name)!

describe('year in review rivers', () => {
  it('gives every river at least one line of two or more points', () => {
    expect(RIVERS.length).toBeGreaterThan(0)
    for (const r of RIVERS) {
      expect(r.lines.length, r.name).toBeGreaterThan(0)
      for (const line of r.lines) expect(line.length, r.name).toBeGreaterThanOrEqual(2)
    }
  })

  it('marks the lakes waterway and the Ottawa River as major, and nothing else', () => {
    expect(RIVERS.filter((r) => r.major).map((r) => r.name)).toEqual([
      'Ottawa River',
      'St. Lawrence River',
      'Niagara River',
      'St. Clair River',
    ])
  })

  it('runs the Ottawa River past Ottawa to the edge of Montreal', () => {
    const pts = river('Ottawa River').lines.flat()
    // Past the city (75.7°W, 45.4°N), within a few km of it.
    expect(pts.some(([x, y]) => Math.abs(x + 75.7) < 0.1 && Math.abs(y - 45.45) < 0.1)).toBe(true)
    expect(Math.max(...pts.map((p) => p[0]))).toBeGreaterThan(-74.5)
  })

  it('hands the St. Lawrence over to its outline at Cornwall with no gap', () => {
    const line = river('St. Lawrence River').lines.flat()
    const east = line.reduce((a, b) => (b[0] > a[0] ? b : a))
    const outline = LAKES.find((l) => l.name === 'St. Lawrence River')!.polygons.flatMap((p) =>
      p.flat()
    )
    const gap = Math.min(...outline.map(([x, y]) => Math.hypot(x - east[0], y - east[1])))
    expect(gap).toBeLessThan(0.02)
  })

  it("keeps to the Ontario Grand River, not Michigan's", () => {
    expect(
      Math.min(
        ...river('Grand River')
          .lines.flat()
          .map((p) => p[0])
      )
    ).toBeGreaterThan(-81)
  })
})
