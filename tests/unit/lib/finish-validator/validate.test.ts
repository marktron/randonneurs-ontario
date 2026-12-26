import { describe, expect, it } from 'vitest'
import { createTorontoDate } from '@/lib/brmTimes'
import {
  controlsAlong,
  makeLoopRoute,
  makeOutAndBackRoute,
  simulateRide,
} from '@/lib/finish-validator/simulate'
import { validateRide } from '@/lib/finish-validator/validate'
import type { RideSpec } from '@/lib/finish-validator/types'

const startAt = createTorontoDate(2026, 5, 13, 7, 0).getTime()
const loop = makeLoopRoute(44.1, -79.6, 203, 3)
const spec = (over: Partial<RideSpec> = {}): RideSpec => ({
  startAt,
  nominalKm: 200,
  routeKm: 203,
  route: loop,
  controls: controlsAlong(loop, 5),
  ...over,
})
const codes = (r: ReturnType<typeof validateRide>) =>
  r.exceptions.filter((e) => e.severity === 'blocker').map((e) => e.code)

describe('validateRide', () => {
  it('validates a clean ride and reports each control inside its window', () => {
    const track = simulateRide(loop, {
      startAt,
      stops: [
        { km: 50.8, minutes: 10 },
        { km: 101.5, minutes: 25 },
      ],
    })
    const r = validateRide(track, spec())
    expect(r.exceptions.filter((e) => e.severity === 'blocker')).toEqual([])
    expect(r.verdict).toBe('validated')
    expect(r.passages.map((p) => p.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok'])
    // 203 km at 22 km/h plus 35 min stopped
    expect(r.elapsedMin).toBeGreaterThanOrEqual(587)
    expect(r.elapsedMin).toBeLessThanOrEqual(591)
  })

  it('refuses a short cut and says how much road was skipped', () => {
    const track = simulateRide(loop, { startAt, cuts: [{ fromKm: 60, toKm: 90 }] })
    const r = validateRide(track, spec())
    expect(r.verdict).toBe('review')
    expect(codes(r)).toContain('route_gap_shortcut')
  })

  it('refuses a ride over the time limit', () => {
    const track = simulateRide(loop, { startAt, speedKmh: 14.5 })
    const r = validateRide(track, spec())
    expect(r.verdict).toBe('review')
    expect(codes(r)).toContain('over_time_limit')
  })

  it('refuses a stretch with no recording', () => {
    const track = simulateRide(loop, { startAt, silentKm: [{ fromKm: 120, toKm: 140 }] })
    const r = validateRide(track, spec())
    expect(codes(r)).toContain('route_gap_unrecorded')
  })

  it('refuses an abandon', () => {
    const track = simulateRide(loop, { startAt, stopAtKm: 150 })
    const r = validateRide(track, spec())
    expect(codes(r)).toContain('finish_not_reached')
  })

  it('refuses a lift in a car', () => {
    const track = simulateRide(loop, {
      startAt,
      speedOverrides: [{ fromKm: 100, toKm: 130, speedKmh: 80 }],
    })
    expect(codes(validateRide(track, spec()))).toContain('vehicle_speed')
  })

  it('refuses an early start and a clock that is hours off', () => {
    const early = simulateRide(loop, { startAt, leaveAfterMin: -15 })
    expect(codes(validateRide(early, spec()))).toContain('early_start')
    const shifted = simulateRide(loop, { startAt, clockOffsetMin: -240 })
    expect(codes(validateRide(shifted, spec()))).toEqual(['clock_shift'])
  })

  it('follows an out-and-back route through both passes of the same road', () => {
    const route = makeOutAndBackRoute(45.3, -75.9, 204, 5)
    const controls = controlsAlong(route, 5)
    const clean = simulateRide(route, { startAt })
    const ok = validateRide(clean, spec({ route, routeKm: 204, controls }))
    expect(ok.exceptions.filter((e) => e.severity === 'blocker')).toEqual([])
    // Turn round 30 km before the far end: nothing off the line, 60 km unridden.
    const turnedEarly = simulateRide(route, { startAt, cuts: [{ fromKm: 72, toKm: 132 }] })
    const bad = validateRide(turnedEarly, spec({ route, routeKm: 204, controls }))
    expect(bad.verdict).toBe('review')
    expect(codes(bad)).toContain('control_missed')
  })
})
