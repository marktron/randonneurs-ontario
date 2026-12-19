import { describe, it, expect } from 'vitest'
import { simplifyTrack, DEFAULT_TOLERANCE_M } from '@/lib/route-geometry/simplify'

// 0.001 degrees of latitude is about 111.2 m.
const straight = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ lat: 44 + i * 0.001, lng: -79 }))

describe('simplifyTrack', () => {
  it('defaults to a 400 m tolerance', () => {
    expect(DEFAULT_TOLERANCE_M).toBe(400)
  })

  it('reduces a straight line of many points to its two endpoints', () => {
    const pts = straight(500)
    expect(simplifyTrack(pts)).toEqual([pts[0], pts[pts.length - 1]])
  })

  it('keeps a point 1 km off the line', () => {
    const pts = [
      { lat: 44, lng: -79 },
      { lat: 44.05, lng: -79 + 0.0125 }, // about 1 km east
      { lat: 44.1, lng: -79 },
    ]
    expect(simplifyTrack(pts)).toEqual(pts)
  })

  it('drops a point 100 m off the line', () => {
    const pts = [
      { lat: 44, lng: -79 },
      { lat: 44.05, lng: -79 + 0.00125 }, // about 100 m east
      { lat: 44.1, lng: -79 },
    ]
    expect(simplifyTrack(pts)).toEqual([pts[0], pts[2]])
  })

  it('respects a custom tolerance', () => {
    const pts = [
      { lat: 44, lng: -79 },
      { lat: 44.05, lng: -79 + 0.00125 },
      { lat: 44.1, lng: -79 },
    ]
    expect(simplifyTrack(pts, 50)).toEqual(pts)
  })

  it('always keeps the first and last points', () => {
    const pts = straight(10)
    const out = simplifyTrack(pts, 1_000_000)
    expect(out[0]).toEqual(pts[0])
    expect(out[out.length - 1]).toEqual(pts[9])
  })

  it('drops non-finite points before simplifying', () => {
    const pts = [
      { lat: 44, lng: -79 },
      { lat: NaN, lng: -79 },
      { lat: 44.01, lng: Infinity },
      { lat: 44.1, lng: -79 },
    ]
    expect(simplifyTrack(pts)).toEqual([pts[0], pts[3]])
  })

  it('returns two or fewer points unchanged, after filtering', () => {
    expect(simplifyTrack([])).toEqual([])
    const one = [{ lat: 44, lng: -79 }]
    expect(simplifyTrack(one)).toEqual(one)
    const two = [
      { lat: 44, lng: -79 },
      { lat: 44, lng: -79 },
    ]
    expect(simplifyTrack(two)).toEqual(two)
    expect(simplifyTrack([{ lat: NaN, lng: 1 }, ...two])).toEqual(two)
  })

  it('does not collapse a closed loop to a degenerate line', () => {
    // A square about 5 km on a side that returns to its start.
    const d = 0.045
    const loop = [
      { lat: 44, lng: -79 },
      { lat: 44, lng: -79 + d },
      { lat: 44 + d, lng: -79 + d },
      { lat: 44 + d, lng: -79 },
      { lat: 44, lng: -79 },
    ]
    expect(simplifyTrack(loop)).toEqual(loop)
  })

  it('handles a 20,000 point track without overflowing the stack, quickly', () => {
    const pts = Array.from({ length: 20_000 }, (_, i) => ({
      lat: 44 + i * 0.00001,
      lng: -79 + Math.sin(i / 50) * 0.01,
    }))
    const t0 = performance.now()
    const out = simplifyTrack(pts)
    expect(performance.now() - t0).toBeLessThan(1000)
    expect(out.length).toBeGreaterThan(2)
    expect(out.length).toBeLessThan(pts.length)
    expect(out[0]).toEqual(pts[0])
    expect(out[out.length - 1]).toEqual(pts[pts.length - 1])
  })

  it('handles a fully zigzagging 20,000 point track (worst-case depth)', () => {
    const pts = Array.from({ length: 20_000 }, (_, i) => ({
      lat: 44 + i * 0.001,
      lng: -79 + (i % 2) * 0.05,
    }))
    expect(simplifyTrack(pts).length).toBeGreaterThan(19_000)
    // Worst case for the algorithm: about 1.5 s on a laptop and past the 5 s
    // default on a loaded CI runner. The test is about depth, not speed.
  }, 30_000)
})
