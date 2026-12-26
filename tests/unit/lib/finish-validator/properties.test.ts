/**
 * Property-style checks over a few hundred seeded, invented rides:
 *  - a clean ride with ordinary mess always validates;
 *  - a ride broken in any one way never does (short cuts, lifts, wrong clocks, road ridden out of order...);
 *  - whatever comes out as 'validated' satisfies the invariants a final result needs.
 * Invented rides find bugs; they are not a measure of the validator.
 */
import { describe, expect, it } from 'vitest'
import { closeHours, createTorontoDate } from '@/lib/brmTimes'
import { buildRouteLine, routeLengthKm } from '@/lib/finish-validator/route'
import {
  controlsAlong,
  makeFigureEightRoute,
  makeLollipopRoute,
  makeLoopRoute,
  makeOutAndBackRoute,
  routeSlice,
  seededRandom,
  simulateRide,
  type SimulatedRide,
} from '@/lib/finish-validator/simulate'
import { DEFAULT_OPTIONS, validateRide } from '@/lib/finish-validator/validate'
import type { RideSpec, RoutePoint, ValidationResult } from '@/lib/finish-validator/types'

const startAt = createTorontoDate(2026, 5, 13, 7, 0).getTime()
const routes: RoutePoint[][] = [
  makeLoopRoute(44.1, -79.6, 203, 3),
  makeLoopRoute(43.6, -80.4, 207, 8),
  makeOutAndBackRoute(45.3, -75.9, 204, 5),
  makeFigureEightRoute(44.1, -79.6, 120, 83, 4),
  makeLollipopRoute(44.1, -79.6, 60, 83, 4),
]

function specOf(route: RoutePoint[], controlCount: number): RideSpec {
  return {
    startAt,
    nominalKm: 200,
    routeKm: routeLengthKm(route),
    route,
    controls: controlsAlong(route, controlCount),
  }
}

/** A ride plan that is inside every window with minutes to spare, by arithmetic. */
function cleanPlan(rand: () => number, spec: RideSpec): SimulatedRide {
  const T = spec.routeKm
  for (;;) {
    const speedKmh = 16 + rand() * 14
    const stops: { km: number; minutes: number }[] = []
    const stopCount = Math.floor(rand() * 5)
    for (let i = 0; i < stopCount; i++)
      stops.push({ km: 5 + rand() * (T - 10), minutes: 1 + rand() * 40 })
    const leaveAfterMin = rand() < 0.3 ? rand() * 20 : 0
    const minutesAt = (km: number) =>
      leaveAfterMin +
      (km / speedKmh) * 60 +
      stops.filter((s) => s.km < km).reduce((sum, s) => sum + s.minutes, 0)
    const inTime = spec.controls.slice(1).every((c, i, all) => {
      const limit = i === all.length - 1 ? 13.5 * 60 : closeHours(Math.trunc(c.km)) * 60
      return minutesAt(c.km) < limit - 6
    })
    if (!inTime) continue
    return {
      startAt,
      speedKmh,
      stops,
      leaveAfterMin,
      noiseM: rand() * 15,
      // Mostly 8 to 30 s between points, as devices set to save battery
      // record; one ride in thirty at 1 to 3 s. (Recording every second has
      // its own tests in adversarial.test.ts; here it mostly costs time.)
      intervalS: rand() < 0.033 ? 1 + Math.floor(rand() * 3) : 8 + Math.floor(rand() * 23),
      seed: 1 + Math.floor(rand() * 1e6),
      preRollMin: rand() * 10,
      lingerMin: rand() * 10,
      dropStoppedPoints: rand() < 0.3,
      smartRecordingM: rand() < 0.2 ? 30 + rand() * 150 : undefined,
    }
  }
}

function checkInvariants(r: ValidationResult, label: string) {
  if (r.verdict !== 'validated') {
    // A review always says why.
    expect(
      r.exceptions.some((e) => e.severity === 'blocker'),
      label
    ).toBe(true)
    for (const e of r.exceptions) expect(e.message.length, label).toBeGreaterThan(10)
    return
  }
  expect(
    r.exceptions.filter((e) => e.severity === 'blocker'),
    label
  ).toEqual([])
  expect(
    r.passages.map((p) => p.status).every((s) => s === 'ok'),
    label
  ).toBe(true)
  expect(r.elapsedMin, label).not.toBeNull()
  expect(r.elapsedMin as number, label).toBeLessThanOrEqual(r.limitMin)
  expect(r.stats.coveredKm, label).toBeGreaterThanOrEqual(
    r.stats.routeKm - DEFAULT_OPTIONS.maxTotalGapKm - 0.5
  )
  for (let i = 1; i < r.passages.length; i++) {
    expect(r.passages[i].arrivedAt as number, label).toBeGreaterThanOrEqual(
      r.passages[i - 1].passageAt as number
    )
  }
  expect(r.passages[0].departedAt as number, label).toBeGreaterThanOrEqual(
    startAt - DEFAULT_OPTIONS.earlyStartToleranceMin * 60_000
  )
}

describe('finish validator properties', () => {
  it('clean rides with ordinary mess always validate', { timeout: 120_000 }, () => {
    const rand = seededRandom(20260513)
    for (let n = 0; n < 150; n++) {
      const route = routes[n % routes.length]
      const spec = specOf(route, 2 + Math.floor(rand() * 6))
      const plan = cleanPlan(rand, spec)
      const r = validateRide(simulateRide(route, plan), spec)
      const label = `clean #${n}: ${JSON.stringify(plan)} -> ${r.summary}`
      expect(r.verdict, label).toBe('validated')
      checkInvariants(r, label)
    }
  })

  it('a ride broken in one way never validates', { timeout: 120_000 }, () => {
    const rand = seededRandom(777)
    const seen = new Map<string, number>()
    for (let n = 0; n < 220; n++) {
      const routeIdx = n % routes.length
      let route = routes[routeIdx]
      const spec = specOf(route, 2 + Math.floor(rand() * 6))
      const T = spec.routeKm
      const plan = cleanPlan(rand, spec)
      const kinds = [
        'cut',
        'detour',
        'silence',
        'early',
        'late',
        'abandon',
        'slow',
        'car',
        'lateStartRecording',
        'otherDay',
        'backwards',
        'evenPace',
        'outOfOrder',
      ]
      const kind = kinds[Math.floor(rand() * kinds.length)]
      if (kind === 'cut') {
        // A chord long enough to leave the corridor on these gently curving routes.
        const len = 25 + rand() * 30
        const from = 5 + rand() * (T - len - 10)
        plan.cuts = [{ fromKm: from, toKm: from + len }]
        // On an out-and-back a chord between the two legs is no shorter: cut across the turn instead.
        if (routeIdx === 2) plan.cuts = [{ fromKm: T / 2 - len / 2, toKm: T / 2 + len / 2 }]
        if (routeIdx === 4 && from < 60) plan.cuts = [{ fromKm: 65, toKm: 65 + len }]
      } else if (kind === 'detour') {
        const len = 2.6 + rand() * 6
        const from = 5 + rand() * (T - len - 10)
        plan.cuts = [{ fromKm: from, toKm: from + len, viaOffsetM: 700 + rand() * 2000 }]
      } else if (kind === 'silence') {
        const len = 2 + rand() * 30
        const from = 5 + rand() * (T - len - 10)
        plan.silentKm = [{ fromKm: from, toKm: from + len }]
        plan.smartRecordingM = undefined
      } else if (kind === 'early') {
        plan.clockOffsetMin = -(4 + rand() * 500) - (plan.leaveAfterMin ?? 0)
      } else if (kind === 'late') {
        plan.clockOffsetMin = 62 + rand() * 600
      } else if (kind === 'abandon') {
        plan.stopAtKm = 10 + rand() * (T - 13)
      } else if (kind === 'slow') {
        plan.speedKmh = 10 + rand() * 4.5
      } else if (kind === 'car') {
        const from = 10 + rand() * (T - 40)
        plan.speedOverrides = [
          { fromKm: from, toKm: from + 12 + rand() * 15, speedKmh: 62 + rand() * 40 },
        ]
      } else if (kind === 'lateStartRecording') {
        plan.recordFromKm = 2 + rand() * 40
      } else if (kind === 'otherDay') {
        plan.clockOffsetMin = (rand() < 0.5 ? -1 : 1) * (1 + Math.floor(rand() * 20)) * 24 * 60
      } else if (kind === 'backwards') {
        if (routeIdx === 2) continue // an out-and-back reads the same both ways
        route = buildRouteLine(routeSlice(route, T, 0))
      } else if (kind === 'evenPace') {
        plan.paceVariation = 0
        plan.stops = plan.stops?.slice(0, 2)
      } else if (kind === 'outOfOrder') {
        // Jump ahead, ride on, come back for the stretch skipped, jump ahead again.
        const a = 5 + rand() * (T - 60)
        const b = a + 8 + rand() * 20
        const c = b + 8 + rand() * 20
        route = buildRouteLine([
          ...routeSlice(route, 0, a),
          ...routeSlice(route, b, c),
          ...routeSlice(route, a, b),
          ...routeSlice(route, c, T),
        ])
        plan.stops = []
      }
      const r = validateRide(simulateRide(route, plan), spec)
      const label = `${kind} #${n}: ${JSON.stringify(plan)} -> ${r.summary}`
      expect(r.verdict, label).not.toBe('validated')
      checkInvariants(r, label)
      seen.set(kind, (seen.get(kind) ?? 0) + 1)
    }
    // Every kind of breakage was actually exercised.
    expect(seen.size).toBe(13)
  })
})
