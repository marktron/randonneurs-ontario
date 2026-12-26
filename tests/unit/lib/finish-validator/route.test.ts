import { describe, expect, it } from 'vitest'
import {
  buildRouteLine,
  pointAtKm,
  RouteIndex,
  routeForRide,
  routeLengthKm,
} from '@/lib/finish-validator/route'
import { makeLoopRoute, makeOutAndBackRoute } from '@/lib/finish-validator/simulate'

describe('RouteIndex.candidates', () => {
  const oab = makeOutAndBackRoute(45.3, -75.9, 204, 5)
  const T = routeLengthKm(oab)

  it('offers the way out and the way back as separate candidates, right up to the turnaround', () => {
    for (const corridorM of [150, 550]) {
      const index = new RouteIndex(oab, corridorM)
      for (const before of [0.1, 0.3, 0.5, 5, 60]) {
        const p = pointAtKm(oab, T / 2 - before)
        const kms = index
          .candidates(p.lat, p.lng, corridorM)
          .map((c) => c.km)
          .sort((a, b) => a - b)
        expect(kms).toHaveLength(2)
        expect(kms[0]).toBeCloseTo(T / 2 - before, 1)
        expect(kms[1]).toBeCloseTo(T / 2 + before, 1)
      }
    }
  })

  it('gives one candidate on a road passed once and none away from the route', () => {
    const loop = makeLoopRoute(44.1, -79.6, 203, 3)
    const index = new RouteIndex(loop, 150)
    const p = pointAtKm(loop, 77)
    const found = index.candidates(p.lat, p.lng, 150)
    expect(found).toHaveLength(1)
    expect(found[0].km).toBeCloseTo(77, 2)
    expect(found[0].distM).toBeLessThan(1)
    expect(index.candidates(p.lat + 0.05, p.lng, 150)).toEqual([])
    // Start and finish of a loop are the same place: both ends are offered.
    const s = pointAtKm(loop, 0)
    expect(
      index
        .candidates(s.lat, s.lng, 150)
        .map((c) => Math.round(c.km))
        .sort((a, b) => a - b)
    ).toEqual([0, 203])
  })
})

describe('routeForRide', () => {
  const loop = makeLoopRoute(44.1, -79.6, 203, 3)
  const T = routeLengthKm(loop)

  it('keeps the length and puts the same place at the transformed distance', () => {
    const cases = [
      { direction: 'reversed' as const, startOffsetKm: null, map: (d: number) => T - d },
      {
        direction: 'as_posted' as const,
        startOffsetKm: 77.3,
        map: (d: number) => (d - 77.3 + T) % T,
      },
      {
        direction: 'reversed' as const,
        startOffsetKm: 77.3,
        map: (d: number) => (77.3 - d + T) % T,
      },
    ]
    for (const c of cases) {
      const line = routeForRide(loop, c)
      expect(routeLengthKm(line)).toBeCloseTo(T, 6)
      for (let i = 1; i < line.length; i++)
        expect(line[i].km).toBeGreaterThanOrEqual(line[i - 1].km)
      for (const d of [10, 77, 78, 150, 200]) {
        const posted = pointAtKm(loop, d)
        const ridden = pointAtKm(line, c.map(d))
        expect(ridden.lat).toBeCloseTo(posted.lat, 4)
        expect(ridden.lng).toBeCloseTo(posted.lng, 4)
      }
    }
  })

  it('rescales a line to the official length only when the two nearly agree', () => {
    const raw = loop.map((p) => ({ lat: p.lat, lng: p.lng }))
    expect(routeLengthKm(buildRouteLine(raw, 205))).toBeCloseTo(205, 6)
    expect(routeLengthKm(buildRouteLine(raw, 300))).toBeCloseTo(T, 6)
  })
})
