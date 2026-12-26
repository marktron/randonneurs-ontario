/**
 * The engine on the geometry of a real club route, offline: RideWithGPS
 * route 35854243 (Wiarton Willy 200, a public route on the club's calendar)
 * as `scripts/finish-validator/demo-page/build-events.ts` writes it for the
 * try-it page. Invented routes are smooth; a real one has town streets,
 * switchbacks and points up to 700 m apart.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createTorontoDate, overallLimitMinutes } from '@/lib/brmTimes'
import { transformControlsForRide } from '@/lib/controlPoints'
import { buildRouteLine, routeForRide, routeLengthKm } from '@/lib/finish-validator/route'
import { simulateRide, type SimulatedRide } from '@/lib/finish-validator/simulate'
import type { RideSpec, ValidationResult } from '@/lib/finish-validator/types'
import { validateRide } from '@/lib/finish-validator/validate'

const file = JSON.parse(
  readFileSync(
    join(process.cwd(), 'tests/fixtures/finish-validator/rwgps-route-35854243.json'),
    'utf8'
  )
) as {
  totalKm: number
  line: [number, number][]
  controls: { name: string; km: number; lat: number; lng: number }[]
}

const posted = buildRouteLine(
  file.line.map(([lat, lng]) => ({ lat, lng })),
  file.totalKm
)
const T = routeLengthKm(posted)
// A Saturday in June, 08:00 in Toronto. The date only has to be a real one.
const startAt = createTorontoDate(2026, 5, 13, 8, 0).getTime()

function spec(direction: 'as_posted' | 'reversed'): RideSpec {
  const controls =
    direction === 'as_posted'
      ? file.controls.map((c) => ({ ...c, radiusM: 500 }))
      : transformControlsForRide(
          file.controls.map((c) => ({
            name: c.name,
            distanceKm: c.km,
            lat: c.lat,
            lng: c.lng,
            notes: null,
            legRwgpsId: null,
            legName: null,
          })),
          { direction, totalKm: Math.round(T * 10) / 10, start: null }
        ).map((c) => ({ name: c.name, km: c.distanceKm, lat: c.lat, lng: c.lng, radiusM: 500 }))
  return {
    startAt,
    nominalKm: 200,
    routeKm: T,
    route: routeForRide(posted, { direction, startOffsetKm: null }),
    controls,
  }
}

function ride(ridden: RideSpec, how: Partial<SimulatedRide>): ValidationResult {
  const stops = ridden.controls.slice(1, -1).map((c) => ({ km: c.km, minutes: 10 }))
  const track = simulateRide(ridden.route, {
    startAt,
    speedKmh: 22,
    intervalS: 5,
    seed: 1,
    stops,
    ...how,
  })
  return validateRide(track, ridden)
}

const blockers = (result: ValidationResult) =>
  result.exceptions.filter((e) => e.severity === 'blocker').map((e) => e.code)

describe('a real club route (RideWithGPS 35854243)', () => {
  it('is the route the fixture says it is', () => {
    expect(T).toBeCloseTo(204.7, 1)
    expect(file.controls.map((c) => c.km)).toEqual([0, 52.1, 114.1, 170.8, 204.7])
  })

  it.each([1, 2, 3])(
    'validates a clean ride with every control in its window (seed %i)',
    (seed) => {
      const result = ride(spec('as_posted'), { seed })

      expect(blockers(result)).toEqual([])
      expect(result.verdict).toBe('validated')
      expect(result.passages.map((p) => p.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok'])
      expect(result.passages.every((p) => p.basis === 'at_control')).toBe(true)
      expect(result.stats.coveredKm).toBeGreaterThan(T - 1)
    }
  )

  it('validates the same ride done in reverse', () => {
    const result = ride(spec('reversed'), {})

    expect(blockers(result)).toEqual([])
    expect(result.verdict).toBe('validated')
  })

  it('does not validate a short cut across the peninsula', () => {
    const result = ride(spec('as_posted'), { cuts: [{ fromKm: T * 0.3, toKm: T * 0.41 }] })

    expect(result.verdict).toBe('review')
    expect(blockers(result)).toContain('route_gap_shortcut')
  })

  it('does not validate a ride abandoned at 70% of the route', () => {
    const ridden = spec('as_posted')
    const result = ride(ridden, {
      stops: ridden.controls
        .slice(1, -1)
        .filter((c) => c.km < T * 0.7)
        .map((c) => ({ km: c.km, minutes: 10 })),
      stopAtKm: T * 0.7,
    })

    expect(result.verdict).toBe('review')
    expect(blockers(result)).toContain('finish_not_reached')
  })

  it('does not validate a complete ride that takes longer than the limit', () => {
    const limitH = overallLimitMinutes(200, T) / 60
    const result = ride(spec('as_posted'), { stops: [], speedKmh: T / (limitH * 1.06) })

    expect(result.verdict).toBe('review')
    expect(blockers(result)).toContain('over_time_limit')
    expect(blockers(result)).not.toContain('route_gap_shortcut')
  })
})

/**
 * RideWithGPS route 52138447 (Simcoe County Ramble 200): its first kilometre
 * leaves the 500 m radius of the start and comes back inside it, and so does
 * its last. A clean ride of it was refused ("the first 1.3 km of the route
 * are not in the recording after the rider leaves the start"): the pass back
 * through the radius was taken for the departure.
 */
describe('a real club route that comes back inside the radius of its start (RideWithGPS 52138447)', () => {
  const hooked = JSON.parse(
    readFileSync(
      join(process.cwd(), 'tests/fixtures/finish-validator/rwgps-route-52138447.json'),
      'utf8'
    )
  ) as typeof file
  const line = buildRouteLine(
    hooked.line.map(([lat, lng]) => ({ lat, lng })),
    hooked.totalKm
  )
  const km = routeLengthKm(line)
  const hookedSpec = (direction: 'as_posted' | 'reversed'): RideSpec => ({
    startAt,
    nominalKm: 200,
    routeKm: km,
    route: routeForRide(line, { direction, startOffsetKm: null }),
    controls:
      direction === 'as_posted'
        ? hooked.controls.map((c) => ({ ...c, radiusM: 500 }))
        : transformControlsForRide(
            hooked.controls.map((c) => ({
              name: c.name,
              distanceKm: c.km,
              lat: c.lat,
              lng: c.lng,
              notes: null,
              legRwgpsId: null,
              legName: null,
            })),
            { direction, totalKm: Math.round(km * 10) / 10, start: null }
          ).map((c) => ({ name: c.name, km: c.distanceKm, lat: c.lat, lng: c.lng, radiusM: 500 })),
  })

  it('is the route the fixture says it is', () => {
    expect(km).toBeCloseTo(200.3, 1)
    expect(hooked.controls).toHaveLength(5)
  })

  describe.each(['as_posted', 'reversed'] as const)('%s', (direction) => {
    it.each([1, 2, 3])(
      'validates a clean ride, timed from the real departure (seed %i)',
      (seed) => {
        const result = ride(hookedSpec(direction), { seed })

        expect(blockers(result)).toEqual([])
        expect(result.verdict).toBe('validated')
        expect(result.passages[0].closestM as number).toBeLessThanOrEqual(50)
        expect(Math.abs((result.passages[0].departedAt as number) - startAt)).toBeLessThanOrEqual(
          45_000
        )
        expect(result.stats.coveredKm).toBeGreaterThan(km - 1)
      }
    )

    it('does not validate a start four minutes early', () => {
      const result = ride(hookedSpec(direction), { leaveAfterMin: -4 })

      expect(result.verdict).toBe('review')
      expect(blockers(result)).toEqual(['early_start'])
    })

    it('does not validate a short cut or an abandon', () => {
      const ridden = hookedSpec(direction)
      const cut = ride(ridden, { cuts: [{ fromKm: km * 0.3, toKm: km * 0.41 }] })
      const abandon = ride(ridden, {
        stops: ridden.controls
          .slice(1, -1)
          .filter((c) => c.km < km * 0.7)
          .map((c) => ({ km: c.km, minutes: 10 })),
        stopAtKm: km * 0.7,
      })

      expect(cut.verdict).toBe('review')
      expect(abandon.verdict).toBe('review')
      expect(blockers(abandon)).toContain('finish_not_reached')
    })
  })
})
