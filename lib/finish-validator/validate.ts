/**
 * The finish validator's engine: compares a rider's recording with the route
 * and each control's window and returns a verdict with the reason for every
 * exception. Pure, no I/O, runs in Node and the browser.
 *
 * The one rule that outranks the rest: never validate a ride an organizer
 * would refuse. Anything the track does not prove is an exception for a
 * person, never a pass. See docs/finish-validator.md.
 */
import {
  computeControlTimes,
  formatControlTime,
  overallLimitMinutes,
  torontoDateString,
} from '@/lib/brmTimes'
import { haversineMeters } from '@/lib/geo'
import { pointAtKm, RouteIndex, routeLengthKm, type RouteCandidate } from './route'
import type {
  ControlPassage,
  ParsedTrack,
  RideSpec,
  ValidationException,
  ValidationResult,
  ValidationStats,
  ValidatorControl,
  ValidatorOptions,
} from './types'

export const VALIDATOR_VERSION = '2026.12.2'

export const DEFAULT_OPTIONS: Required<ValidatorOptions> = {
  corridorM: 150,
  maxGapKm: 1,
  maxTotalGapKm: 5,
  maxHopM: 1000,
  earlyStartToleranceMin: 2,
  controlCloseGraceMin: 0,
  enforceIntermediateClose: true,
  submittedTimeToleranceMin: 10,
  vehicleSpeedKmh: 50,
  vehicleWindowMin: 10,
  maxStartOffsetMin: 120,
  startCloseMin: 60,
  controlOpenGraceMin: 1,
  vehicleLongSpeedKmh: 40,
  vehicleLongWindowMin: 30,
  vehicleLongFactor: 1.5,
  sparseHopM: 250,
}

const MIN = 60_000
/** Points closer together than this (and sooner than THIN_S) add nothing. */
const THIN_M = 15
const THIN_S = 30
/** A hop faster than this is the GPS jumping, not the rider. */
const GLITCH_KMH = 150
const GLITCH_MIN_M = 200
/** Gaps shorter than this are GPS noise, not missing road. */
const GAP_FLOOR_KM = 0.05
/** Leaving the route and rejoining it within this distance along it skips nothing. */
const SAME_SPOT_KM = 0.15
/** Along-road distance from the closest approach that still counts as being at a control, metres. */
const AT_CONTROL_M = 30
/**
 * GPS wander allowed when standing at a control. Tighter for arrivals (an
 * arrival must never be credited early) than for departures.
 */
const ARRIVE_SLACK_M = 10
const DEPART_SLACK_M = 20
/** A rider who gets no closer to a control for this long has arrived where they are. */
const SETTLE_MS = 3 * 60_000
/** A step counts as crossing a control's distance when it ends within this of it, km. */
const CROSSING_KM = 0.03
/** Only the most recent stays at the start are tried as the departure. */
const MAX_START_OPTIONS = 12
/**
 * Invented times: the ride is cut into pieces of this length, and when nearly
 * all of them are at one speed to within the tolerance it is not a ride.
 * Real riders' 2 km speeds scatter by tens of percent.
 */
const SYNTHETIC_CHUNK_KM = 2
const SYNTHETIC_TOLERANCE = 0.02
const SYNTHETIC_SHARE = 0.85
const SYNTHETIC_MIN_CHUNKS = 10

interface Pt {
  lat: number
  lng: number
  t: number
  /** Distance ridden so far in the recording, km. */
  d: number
  /** Where on the route, km; null while off it. */
  pos: number | null
  /** Distance from the route line, metres; null while off it. */
  off: number | null
  cands: RouteCandidate[]
}

/**
 * The step from one on-route point to the next. 'forward' and 'backward'
 * steps prove the road between the two points was ridden, in that direction;
 * a 'jump' proves nothing about it.
 */
interface Hop {
  ia: number
  ib: number
  fromKm: number
  toKm: number
  straightKm: number
  kind: 'forward' | 'backward' | 'jump'
}

const clock = (ms: number) => formatControlTime(new Date(ms))

export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes))
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}

const km1 = (km: number) => (Math.round(km * 10) / 10).toFixed(1)

function minutesText(min: number): string {
  const m = Math.round(min)
  if (m < 120) return `${m} min`
  return `${formatDuration(m)} h`
}

function emptyStats(track: ParsedTrack, routeKm: number): ValidationStats {
  let timed = 0
  for (const p of track.points) if (p.t != null) timed++
  return {
    points: track.points.length,
    timedPoints: timed,
    trackKm: 0,
    coveredKm: 0,
    routeKm,
    maxOffRouteM: 0,
    longestSilenceMin: 0,
    firstPointAt: null,
    lastPointAt: null,
  }
}

/** Start and finish are always judged, even when the control list lacks them. */
function withEndpoints(controls: ValidatorControl[], routeKm: number): ValidatorControl[] {
  // Stable: controls listed at the same distance keep their order.
  const sorted = [...controls].sort((a, b) => a.km - b.km)
  const out = [...sorted]
  if (out.length === 0 || out[0].km > 1) {
    out.unshift({ name: 'Start', km: 0, lat: null, lng: null, radiusM: 500 })
  }
  if (out[out.length - 1].km < routeKm - 1.5 || out.length === 1) {
    out.push({ name: 'Finish', km: routeKm, lat: null, lng: null, radiusM: 500 })
  }
  return out
}

/** Sort by time only when the file is out of order; report how far the clock ran backwards. */
function orderByTime(points: { lat: number; lng: number; t: number }[]) {
  let worstBackMs = 0
  for (let i = 1; i < points.length; i++) {
    const back = points[i - 1].t - points[i].t
    if (back > worstBackMs) worstBackMs = back
  }
  if (worstBackMs > 0) points.sort((a, b) => a.t - b.t)
  return worstBackMs
}

/** Drop near-duplicate points and GPS jumps; keep everything that carries information. */
function thin(points: { lat: number; lng: number; t: number }[]) {
  const kept: { lat: number; lng: number; t: number }[] = []
  let glitches = 0
  let skippedRun = 0
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    if (kept.length === 0) {
      kept.push(p)
      continue
    }
    const last = kept[kept.length - 1]
    const distM = haversineMeters(last.lat, last.lng, p.lat, p.lng)
    const dtS = (p.t - last.t) / 1000
    if (dtS > 0 && distM > GLITCH_MIN_M && distM / dtS > GLITCH_KMH / 3.6 && skippedRun < 5) {
      // A jump the next few points do not confirm is noise. One they do
      // confirm (the recording really moved) is kept on the sixth point.
      glitches++
      skippedRun++
      continue
    }
    skippedRun = 0
    if (distM >= THIN_M || dtS >= THIN_S || i === points.length - 1) kept.push(p)
  }
  return { kept, glitches }
}

/**
 * Choose, for every on-route point, which pass of the route the rider is on.
 * Viterbi over the candidates: the cost of a step is how badly the progress
 * along the route disagrees with the distance actually ridden, so riding
 * forward is free, riding backwards costs double, and jumping to another
 * part of the route costs the length of the jump.
 */
function assignPositions(pts: Pt[]): void {
  const onRoute: number[] = []
  for (let i = 0; i < pts.length; i++) if (pts[i].cands.length > 0) onRoute.push(i)
  if (onRoute.length === 0) return

  const costs: number[][] = []
  const back: number[][] = []
  for (let n = 0; n < onRoute.length; n++) {
    const cur = pts[onRoute[n]]
    const c: number[] = new Array(cur.cands.length)
    const b: number[] = new Array(cur.cands.length).fill(-1)
    if (n === 0) {
      for (let j = 0; j < cur.cands.length; j++) c[j] = cur.cands[j].distM / 2000
    } else {
      const prev = pts[onRoute[n - 1]]
      const ridden = cur.d - prev.d
      for (let j = 0; j < cur.cands.length; j++) {
        let best = Infinity
        let bestI = -1
        for (let i = 0; i < prev.cands.length; i++) {
          const advance = cur.cands[j].km - prev.cands[i].km
          const cost = costs[n - 1][i] + Math.abs(advance - ridden)
          if (cost < best) {
            best = cost
            bestI = i
          }
        }
        c[j] = best + cur.cands[j].distM / 2000
        b[j] = bestI
      }
    }
    costs.push(c)
    back.push(b)
  }

  let j = 0
  const lastCosts = costs[costs.length - 1]
  for (let i = 1; i < lastCosts.length; i++) if (lastCosts[i] < lastCosts[j]) j = i
  for (let n = onRoute.length - 1; n >= 0; n--) {
    const p = pts[onRoute[n]]
    p.pos = p.cands[j].km
    p.off = p.cands[j].distM
    j = back[n][j]
  }
}

/** Merge [a,b] intervals and return them sorted. */
function union(intervals: [number, number][]): [number, number][] {
  const sorted = intervals.filter(([a, b]) => b >= a).sort((x, y) => x[0] - y[0])
  const out: [number, number][] = []
  for (const [a, b] of sorted) {
    const last = out[out.length - 1]
    if (last && a <= last[1] + 1e-9) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}

/** One stretch of the recording spent within a control's radius. */
interface Visit {
  first: number
  last: number
  minM: number
  posMin: number
  posMax: number
  /** Distance from the control of each point of the stay, from `first` to `last`, metres. */
  m: number[]
}

/** Every stretch of the recording spent within `radiusM` of a place. */
function visitsNear(pts: Pt[], est: number[], lat: number, lng: number, radiusM: number): Visit[] {
  const visits: Visit[] = []
  let first = -1
  let m: number[] = []
  const flush = () => {
    if (first < 0) return
    let minM = Infinity
    let posMin = Infinity
    let posMax = -Infinity
    for (let k = 0; k < m.length; k++) {
      if (m[k] < minM) minM = m[k]
      if (est[first + k] < posMin) posMin = est[first + k]
      if (est[first + k] > posMax) posMax = est[first + k]
    }
    visits.push({ first, last: first + m.length - 1, minM, posMin, posMax, m })
    first = -1
    m = []
  }
  for (let i = 0; i < pts.length; i++) {
    const d = haversineMeters(lat, lng, pts[i].lat, pts[i].lng)
    if (d <= radiusM) {
      if (first < 0) first = i
      m.push(d)
    } else flush()
  }
  flush()
  return visits
}

/**
 * "As close as it gets": within AT_CONTROL_M along the road of the closest
 * point, or within `slackM` of the closest distance (a GPS standing still
 * wanders by a few metres, and must not look like coming and going).
 */
const closeEnough = (m: number, closest: number, slackM: number) =>
  m * m <= closest * closest + AT_CONTROL_M * AT_CONTROL_M || m <= closest + slackM

/**
 * When the rider arrives during a stay: the first point from which they get
 * no closer to the control in the next few minutes. Entering the radius is
 * not arriving (with a 500 m radius that would shave a minute off every
 * arrival); rolling up to the door, stopping a little short of sloppy
 * coordinates, and riding past without stopping all give the moment the
 * rider is really there. `from` skips points that are too early to count.
 */
function arrivalIndex(pts: Pt[], visit: Visit, from: (t: number) => boolean): number | null {
  for (let i = visit.first; i <= visit.last; i++) {
    if (!from(pts[i].t)) continue
    let closest = Infinity
    for (let j = i; j <= visit.last && pts[j].t - pts[i].t <= SETTLE_MS; j++) {
      const d = visit.m[j - visit.first]
      if (d < closest) closest = d
    }
    if (closeEnough(visit.m[i - visit.first], closest, ARRIVE_SLACK_M)) return i
  }
  return null
}

/** When the rider leaves: the last point at which they are still as close as they have been in the last few minutes. */
function departureIndex(pts: Pt[], visit: Visit, notBefore: number): number {
  for (let i = visit.last; i > notBefore; i--) {
    let closest = Infinity
    for (let j = i; j >= visit.first && pts[i].t - pts[j].t <= SETTLE_MS; j--) {
      const d = visit.m[j - visit.first]
      if (d < closest) closest = d
    }
    if (closeEnough(visit.m[i - visit.first], closest, DEPART_SLACK_M)) return i
  }
  return notBefore
}

/** Where and when one control was passed, with the points that show it. */
interface Found {
  arrivedAt: number
  departedAt: number
  /** Indices of the points at arrival and departure. */
  arrIdx: number
  depIdx: number
  /** The whole stay within the radius (equal to arrIdx/depIdx for a crossing). */
  firstIdx: number
  lastIdx: number
  minM: number | null
}

/**
 * Share of the ride ridden at one unvarying speed. A person's pace over two
 * kilometres changes with every hill, junction and gust; a planner that
 * invents times for a route line produces the same speed all day.
 */
function evenPace(
  pts: Pt[],
  from: number,
  to: number
): { share: number; kmh: number; chunks: number } {
  // Measured along the route, not along the track: GPS scatter lengthens a
  // track by a varying amount but hardly moves a position on the route.
  const speeds: number[] = []
  let start = -1
  for (let i = from; i <= to; i++) {
    const pos = pts[i].pos
    if (pos == null) continue
    if (start < 0) {
      start = i
      continue
    }
    const km = pos - (pts[start].pos as number)
    if (km < 0) {
      // Doubled back or moved to another pass of the road: measure afresh.
      start = i
    } else if (km >= SYNTHETIC_CHUNK_KM) {
      const h = (pts[i].t - pts[start].t) / 3_600_000
      // A piece that hides a jump along the route is not a speed.
      if (h > 0 && km < 2 * SYNTHETIC_CHUNK_KM) speeds.push(km / h)
      start = i
    }
  }
  if (speeds.length === 0) return { share: 0, kmh: 0, chunks: 0 }
  const sorted = [...speeds].sort((a, b) => a - b)
  const median = sorted[sorted.length >> 1]
  let even = 0
  for (const v of speeds) if (Math.abs(v - median) <= median * SYNTHETIC_TOLERANCE) even++
  return { share: even / speeds.length, kmh: median, chunks: speeds.length }
}

export function validateRide(
  track: ParsedTrack,
  ride: RideSpec,
  options: Partial<ValidatorOptions> = {}
): ValidationResult {
  const opt: Required<ValidatorOptions> = { ...DEFAULT_OPTIONS, ...options }
  /** Length of the line we match against, and the length the event declares (control km are in the latter). */
  const routeKm = routeLengthKm(ride.route) || ride.routeKm
  const declaredKm = ride.routeKm || routeKm
  // Control distances are in the event's units. When the stored line measures
  // a little differently, look for each control at the same fraction of it.
  const lineScale =
    declaredKm > 0 && Math.abs(routeKm / declaredKm - 1) < 0.1 ? routeKm / declaredKm : 1
  const limitMin = overallLimitMinutes(ride.nominalKm, Math.trunc(declaredKm))
  const controls = withEndpoints(ride.controls, declaredKm)
  const stats = emptyStats(track, routeKm)
  const blockers: ValidationException[] = []
  const notes: ValidationException[] = []
  const block = (e: Omit<ValidationException, 'severity'>) =>
    blockers.push({ ...e, severity: 'blocker' })
  const note = (e: Omit<ValidationException, 'severity'>) => notes.push({ ...e, severity: 'note' })

  const windows = controls.map((c, i) => {
    const { openAt, closeAt } = computeControlTimes(
      new Date(ride.startAt),
      Math.min(c.km, declaredKm),
      ride.nominalKm,
      declaredKm
    )
    const isFinish = i === controls.length - 1
    return {
      openAt: openAt.getTime(),
      // The finish closes at the overall limit whatever its exact distance.
      closeAt: isFinish
        ? ride.startAt + limitMin * MIN
        : i === 0
          ? ride.startAt + opt.startCloseMin * MIN
          : closeAt.getTime(),
    }
  })
  const blankPassages = (): ControlPassage[] =>
    controls.map((c, i) => ({
      name: c.name,
      km: c.km,
      openAt: windows[i].openAt,
      closeAt: windows[i].closeAt,
      arrivedAt: null,
      departedAt: null,
      passageAt: null,
      status: 'missed',
      closestM: null,
      basis: null,
    }))

  const finish = (
    verdict: ValidationResult['verdict'],
    summary: string,
    passages: ControlPassage[],
    elapsedMin: number | null,
    finishAt: number | null
  ): ValidationResult => ({
    verdict,
    summary,
    elapsedMin,
    finishAt,
    limitMin,
    passages,
    exceptions: [
      ...blockers.sort((a, b) => (a.km ?? -1) - (b.km ?? -1)),
      ...notes.sort((a, b) => (a.km ?? -1) - (b.km ?? -1)),
    ],
    stats,
    validatorVersion: VALIDATOR_VERSION,
  })

  // ---- 1. Is this a recording at all? -------------------------------------
  if (track.points.length === 0) {
    block({ code: 'no_points', message: 'The file has no GPS points in it.' })
    return finish('unreadable', 'Unreadable: no GPS points', blankPassages(), null, null)
  }
  if (ride.route.length < 2) {
    block({
      code: 'unsupported_event',
      message: 'This event has no route line to compare the track with.',
    })
    return finish(
      'review',
      'Needs review: no route line for this event',
      blankPassages(),
      null,
      null
    )
  }
  const timed: { lat: number; lng: number; t: number }[] = []
  for (const p of track.points) {
    if (p.t != null && Number.isFinite(p.t)) timed.push({ lat: p.lat, lng: p.lng, t: p.t })
  }
  if (track.kind === 'route' || timed.length < 2 || timed.length < track.points.length * 0.5) {
    block({
      code: timed.length === 0 ? 'route_not_recording' : 'no_timestamps',
      message:
        timed.length === 0
          ? 'The file is a planned route, not a recording of a ride: none of its points has a time.'
          : track.kind === 'route'
            ? 'The file holds a planned route, not a recording of a ride, so its times were not used.'
            : `Only ${timed.length} of ${track.points.length} points in the file have a time, so passage times cannot be read from it.`,
    })
    return finish('unreadable', 'Unreadable: the file has no times', blankPassages(), null, null)
  }

  // What the file reader noticed. A file whose checksum fails or whose data
  // is broken may have been edited after the device wrote it, and what was
  // read may not be all of it: that needs a person. The rest is passed on.
  const timesReadAsUtc = track.warnings.some((w) => /no time zone/i.test(w))
  for (const w of track.warnings) {
    if (/checksum|damaged/i.test(w)) {
      block({
        code: 'file_damaged',
        message: `${w} A person should look at the recording before it is accepted.`,
      })
    } else {
      note({ code: 'file_warning', message: w })
    }
  }

  const worstBackMs = orderByTime(timed)
  if (worstBackMs > MIN) {
    block({
      code: 'clock_irregular',
      message: `The recording's clock runs backwards by ${minutesText(worstBackMs / MIN)} at one point, so its times cannot be trusted as they stand.`,
    })
  }

  const { kept, glitches } = thin(timed)
  if (glitches >= 5) {
    note({
      code: 'gps_glitch',
      message: `${glitches} points where the GPS jumped were ignored.`,
    })
  }

  // ---- 2. Where on the route is each point? --------------------------------
  const corridorM = opt.corridorM + (ride.routePrecisionM ?? 0)
  const index = new RouteIndex(ride.route, corridorM)
  const pts: Pt[] = []
  let ridden = 0
  for (let i = 0; i < kept.length; i++) {
    const p = kept[i]
    if (i > 0) ridden += haversineMeters(kept[i - 1].lat, kept[i - 1].lng, p.lat, p.lng) / 1000
    pts.push({
      lat: p.lat,
      lng: p.lng,
      t: p.t,
      d: ridden,
      pos: null,
      off: null,
      cands: index.candidates(p.lat, p.lng, corridorM),
    })
  }
  assignPositions(pts)

  stats.trackKm = ridden
  stats.firstPointAt = pts[0].t
  stats.lastPointAt = pts[pts.length - 1].t
  for (let i = 1; i < pts.length; i++) {
    const silence = (pts[i].t - pts[i - 1].t) / MIN
    if (silence > stats.longestSilenceMin) stats.longestSilenceMin = silence
  }

  // ---- 3. Which steps of the recording prove road? ---------------------------
  // A step between two on-route points proves the road between them when the
  // points are neighbours in the recording, close enough together, and the
  // route distance between them is about what a straight line allows. Only
  // steps in the direction of the route count as riding it: by continuity a
  // rider who went from the start to the finish has stepped forward over
  // every kilometre, however often they doubled back.
  const onRoute: number[] = []
  for (let i = 0; i < pts.length; i++) if (pts[i].pos != null) onRoute.push(i)
  const hops: Hop[] = []
  for (let n = 1; n < onRoute.length; n++) {
    const ia = onRoute[n - 1]
    const ib = onRoute[n]
    const a = pts[ia]
    const b = pts[ib]
    const advance = (b.pos as number) - (a.pos as number)
    const straightKm = haversineMeters(a.lat, a.lng, b.lat, b.lng) / 1000
    const adjacent = ib === ia + 1
    // Back where they left the route (a shop, a wrong turn): nothing skipped.
    const sameSpot = Math.abs(advance) <= SAME_SPOT_KM
    const provenHop =
      adjacent && straightKm * 1000 <= opt.maxHopM && Math.abs(advance) <= 1.5 * straightKm + 0.2
    hops.push({
      ia,
      ib,
      fromKm: a.pos as number,
      toKm: b.pos as number,
      straightKm,
      kind: sameSpot || provenHop ? (advance >= 0 ? 'forward' : 'backward') : 'jump',
    })
  }
  {
    const either: [number, number][] = []
    for (const h of hops) {
      if (h.kind !== 'jump') either.push([Math.min(h.fromKm, h.toKm), Math.max(h.fromKm, h.toKm)])
    }
    stats.coveredKm = union(either).reduce((sum, [a, b]) => sum + (b - a), 0)
  }
  /** Kilometres of the line the recording is on, in either direction, at any time. */
  const onLineKm = stats.coveredKm
  // A ride that mostly runs against the route is one problem, not a dozen:
  // every control "missed" and the start "left" at the end of the day are
  // only its shadows, so they are not reported separately.
  let allForwardKm = 0
  let allBackwardKm = 0
  for (const h of hops) {
    if (h.kind === 'forward') allForwardKm += h.toKm - h.fromKm
    else if (h.kind === 'backward') allBackwardKm += h.fromKm - h.toKm
  }
  const mostlyBackwards = allBackwardKm > Math.max(5, 0.2 * routeKm) && allBackwardKm > allForwardKm
  if (mostlyBackwards) {
    block({
      code: 'wrong_direction',
      message: `Most of the recording runs against the direction of the route (${km1(allBackwardKm)} km backwards, ${km1(allForwardKm)} km forwards). Was this ride registered in the wrong direction? The controls and times were not judged.`,
    })
  }

  for (const p of pts) {
    if (p.off != null && p.off > stats.maxOffRouteM) stats.maxOffRouteM = p.off
  }
  if (pts.length - onRoute.length > 0) stats.maxOffRouteM = Math.max(stats.maxOffRouteM, corridorM)

  // Position estimate for every point: its own, else the last known, else the first known.
  const est: number[] = new Array(pts.length)
  let lastPos: number | null = null
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].pos != null) lastPos = pts[i].pos
    est[i] = lastPos ?? NaN
  }
  const firstPos = onRoute.length > 0 ? (pts[onRoute[0]].pos as number) : NaN
  for (let i = 0; i < pts.length && Number.isNaN(est[i]); i++) est[i] = firstPos

  // ---- 4. Controls ----------------------------------------------------------
  // For each control: every stay near it at the right distance along the
  // route, and every forward step across its distance (used only when the
  // rider is never seen near the place itself).
  const passages = blankPassages()
  const kcs = controls.map((c) => Math.min(c.km * lineScale, routeKm))
  const bases: ControlPassage['basis'][] = []
  const visitLists: { visit: Visit; gap: number }[][] = []
  const crossingLists: { ia: number; ib: number; at: number }[][] = []
  for (let c = 0; c < controls.length; c++) {
    const control = controls[c]
    const kc = kcs[c]
    const onLine = pointAtKm(ride.route, kc)
    let lat = onLine.lat
    let lng = onLine.lng
    let basis: ControlPassage['basis'] = 'on_route'
    if (control.lat != null && control.lng != null) {
      const fromLineM = haversineMeters(control.lat, control.lng, onLine.lat, onLine.lng)
      if (fromLineM <= control.radiusM + (ride.routePrecisionM ?? 0)) {
        lat = control.lat
        lng = control.lng
        basis = 'at_control'
      } else {
        // The stored coordinates are not where the route passes at this
        // distance. That is a data problem, not the rider's: judge the
        // passage by the route instead, and say so.
        note({
          code: 'control_location_off_route',
          controlIndex: c,
          km: control.km,
          message: `${control.name}: the stored location is ${Math.round(fromLineM)} m from the route at km ${km1(control.km)}, so the passage time is taken from the route instead. Check the control's coordinates.`,
        })
      }
    }
    bases.push(basis)
    const tolKm = control.radiusM / 1000 + 1
    visitLists.push(
      visitsNear(pts, est, lat, lng, control.radiusM)
        .filter((v) => v.posMin - tolKm <= kc && kc <= v.posMax + tolKm)
        .map((visit) => ({
          visit,
          gap: kc < visit.posMin ? visit.posMin - kc : kc > visit.posMax ? kc - visit.posMax : 0,
        }))
    )
    const crossings: { ia: number; ib: number; at: number }[] = []
    for (const h of hops) {
      if (h.kind !== 'forward' || kc < h.fromKm - CROSSING_KM || kc > h.toKm + CROSSING_KM) continue
      const a = pts[h.ia]
      const b = pts[h.ib]
      const span = h.toKm - h.fromKm
      const f = span > 0 ? Math.min(1, Math.max(0, (kc - h.fromKm) / span)) : 1
      // Between two points a few seconds apart the crossing is read off the
      // line between them. Across a longer silence only the later point is
      // certain: an arrival is never credited before the rider is seen there.
      crossings.push({ ia: h.ia, ib: h.ib, at: b.t - a.t <= 2 * MIN ? a.t + (b.t - a.t) * f : b.t })
    }
    crossingLists.push(crossings)
  }

  const foundIn = (visit: Visit, arrIdx: number): Found => {
    const depIdx = departureIndex(pts, visit, arrIdx)
    return {
      arrivedAt: pts[arrIdx].t,
      departedAt: pts[depIdx].t,
      arrIdx,
      depIdx,
      firstIdx: visit.first,
      lastIdx: visit.last,
      minM: visit.minM,
    }
  }

  /**
   * The first time control `c` is passed after `after`. Normally the rider
   * must come to the control after that moment: a stay that had already
   * begun does not count, which on a loop is what keeps the finish from
   * being credited while the rider is still at the start. `samePlace` is for
   * a control that shares its spot with the one before it (a turnaround
   * listed twice): there the same stay serves both.
   */
  const locate = (c: number, after: number, samePlace: boolean): Found | null => {
    let best: Found | null = null
    let bestGap = Infinity
    for (const { visit, gap } of visitLists[c]) {
      if (gap >= bestGap - 1e-9) continue
      if (!samePlace && pts[visit.first].t <= after) continue
      const arrIdx = arrivalIndex(pts, visit, (t) => t >= after)
      if (arrIdx == null) continue
      best = foundIn(visit, arrIdx)
      bestGap = gap
    }
    if (best) return best
    for (const x of crossingLists[c]) {
      if (samePlace ? x.at < after : x.at <= after) continue
      return {
        arrivedAt: x.at,
        departedAt: x.at,
        arrIdx: x.ib,
        depIdx: x.ia,
        firstIdx: x.ia,
        lastIdx: x.ib,
        minM: null,
      }
    }
    return null
  }

  /** Controls after the start, taken in order from a given departure. */
  const chainFrom = (start: Found | null): { found: (Found | null)[]; matched: number } => {
    const found: (Found | null)[] = [start]
    let after = start ? start.departedAt : -Infinity
    let matched = start ? 1 : 0
    for (let c = 1; c < controls.length; c++) {
      const samePlace = kcs[c] - kcs[c - 1] <= controls[c].radiusM / 1000 + 1
      const f = locate(c, after, samePlace)
      found.push(f)
      if (f) {
        matched++
        after = f.arrivedAt
      }
    }
    return { found, matched }
  }

  // The start is the last time the rider is seen leaving it with the whole
  // ride still to come. Everything is judged from that departure, so a rider
  // who rode to the start with the device on, or went back for something
  // forgotten, is timed from when they really set off; and nothing ridden
  // before it counts towards the route.
  const startOptions: Found[] = []
  for (const { visit } of visitLists[0]) {
    const arrIdx = arrivalIndex(pts, visit, () => true)
    if (arrIdx != null) startOptions.push(foundIn(visit, arrIdx))
  }
  if (startOptions.length === 0) {
    const x = crossingLists[0][0]
    if (x)
      startOptions.push({
        arrivedAt: x.at,
        departedAt: x.at,
        arrIdx: x.ib,
        depIdx: x.ia,
        firstIdx: x.ia,
        lastIdx: x.ib,
        minM: null,
      })
  }
  let chain = chainFrom(null)
  for (const option of startOptions.slice(-MAX_START_OPTIONS)) {
    const candidate = chainFrom(option)
    if (candidate.matched >= chain.matched) chain = candidate
  }
  for (let c = 0; c < controls.length; c++) {
    const f = chain.found[c]
    if (!f) continue
    if (c === controls.length - 1 && f.minM != null) {
      // The finish is the end of the route as well as a place. When its
      // coordinates sit a little before the end of the line, the closest
      // approach comes early; if the rider is seen rolling on to the end
      // within a few minutes, that later moment is the arrival.
      for (let i = f.arrIdx; i <= f.lastIdx && pts[i].t - f.arrivedAt <= 3 * MIN; i++) {
        if (pts[i].pos != null && (pts[i].pos as number) >= kcs[c] - CROSSING_KM) {
          f.arrivedAt = pts[i].t
          f.arrIdx = i
          if (f.departedAt < f.arrivedAt) {
            f.departedAt = f.arrivedAt
            f.depIdx = i
          }
          break
        }
      }
    }
    const passage = passages[c]
    passage.arrivedAt = f.arrivedAt
    passage.departedAt = f.departedAt
    passage.passageAt = c === 0 ? f.departedAt : f.arrivedAt
    // Seen near the place itself, or only riding past its distance on the route.
    passage.basis = f.minM != null ? bases[c] : 'on_route'
    passage.closestM = bases[c] === 'at_control' && f.minM != null ? Math.round(f.minM) : null
    passage.status = 'ok'
  }
  const startFound = chain.found[0]
  const finishFound = chain.found[controls.length - 1]
  /** The ride itself: from leaving the start to reaching the finish. Riding to the start and home again is outside it. */
  const rideFrom = startFound ? startFound.depIdx : 0
  const rideTo = finishFound ? finishFound.arrIdx : pts.length - 1
  /**
   * Road counts from the rider's arrival at the start to their last moment
   * at the finish, so the metres around either door are included but nothing
   * ridden on the way there or home is.
   */
  const coverFrom = startFound ? startFound.arrIdx : 0
  const coverTo = finishFound ? Math.max(finishFound.depIdx, finishFound.arrIdx) : pts.length - 1

  // ---- 5. Which kilometres of the route does the ride prove? ----------------
  const covered: [number, number][] = []
  const backwards: [number, number][] = []
  const jumps: Hop[] = []
  /** Route distance beyond the straight line between points recorded far apart: road the recording cannot show. */
  let sparseSlackKm = 0
  let sparseHops = 0
  for (const h of hops) {
    if (h.ia < coverFrom || h.ib > coverTo) continue
    if (h.kind === 'forward') {
      covered.push([h.fromKm, h.toKm])
      if (h.straightKm * 1000 > opt.sparseHopM && h.toKm - h.fromKm > h.straightKm) {
        sparseSlackKm += h.toKm - h.fromKm - h.straightKm
        sparseHops++
      }
    } else if (h.kind === 'backward') {
      // Riding back along the route proves nothing ridden; see the gap report below.
    } else {
      jumps.push(h)
    }
  }
  const coveredUnion = union(covered)
  // Anywhere in the recording, so that a stretch ridden the wrong way is
  // named as that and not as missing.
  for (const h of hops) if (h.kind === 'backward') backwards.push([h.toKm, h.fromKm])
  const backwardUnion = union(backwards)
  const forwardAnywhere = union(
    hops.filter((h) => h.kind === 'forward').map((h): [number, number] => [h.fromKm, h.toKm])
  )
  stats.coveredKm = coveredUnion.reduce((sum, [a, b]) => sum + (b - a), 0)

  // ---- 6. Is the recording from this ride, on this clock? ------------------
  const startPassage = passages[0]
  const leftStartAt = startPassage.departedAt ?? pts[0].t
  const offsetMin = (leftStartAt - ride.startAt) / MIN
  const startClosesAt = ride.startAt + opt.startCloseMin * MIN
  let clockTrusted = worstBackMs <= MIN
  if (mostlyBackwards) {
    clockTrusted = false
  } else if (offsetMin < -30 || offsetMin > opt.maxStartOffsetMin) {
    clockTrusted = false
    const hours = Math.round(offsetMin / 60)
    const wholeHours =
      Math.abs(offsetMin - hours * 60) <= 5 && Math.abs(hours) >= 1 && Math.abs(hours) <= 14
    const what =
      startPassage.departedAt != null ? 'The rider leaves the start' : 'The recording begins'
    if (Math.abs(offsetMin) >= 20 * 60) {
      block({
        code: 'wrong_day',
        at: leftStartAt,
        message: `${what} at ${clock(leftStartAt)} on ${torontoDateString(new Date(leftStartAt))}, but this ride started at ${clock(ride.startAt)} on ${torontoDateString(new Date(ride.startAt))}. It looks like a recording of a different ride.`,
      })
    } else if (wholeHours) {
      block({
        code: 'clock_shift',
        at: leftStartAt,
        message: `${what} at ${clock(leftStartAt)} by the recording's clock, ${Math.abs(hours)} h ${hours < 0 ? 'before' : 'after'} the official start at ${clock(ride.startAt)} to within a few minutes. Either the device clock or time zone was wrong, or the ride started at a different time than recorded for the event.${timesReadAsUtc ? ' The times in the file carry no time zone and were read as UTC, which by itself would put them 4 or 5 hours out.' : ''}`,
      })
    } else if (offsetMin < 0) {
      block({
        code: 'early_start',
        at: leftStartAt,
        message: `${what} at ${clock(leftStartAt)}, ${minutesText(-offsetMin)} before the official start at ${clock(ride.startAt)}.`,
      })
    } else {
      block({
        code: 'late_start',
        at: leftStartAt,
        message: `${what} at ${clock(leftStartAt)}, ${minutesText(offsetMin)} after the official start at ${clock(ride.startAt)}. The start control closed at ${clock(startClosesAt)}.`,
      })
    }
  }

  // ---- 7. Does the track follow this route at all? -------------------------
  // Points mostly further apart than a provable step cannot show a road,
  // whatever route they lie on: say that, not that the route was not ridden.
  const steps: number[] = []
  for (let i = 1; i < pts.length; i++) {
    const km = pts[i].d - pts[i - 1].d
    if (km > THIN_M / 1000) steps.push(km) // standing still is not a step
  }
  steps.sort((a, b) => a - b)
  const medianStepKm = steps.length > 0 ? steps[steps.length >> 1] : 0
  const tooSparse = medianStepKm * 1000 > opt.maxHopM
  const followsRoute = !tooSparse && onLineKm >= routeKm * 0.1
  if (tooSparse) {
    const gapsMin: number[] = []
    for (let i = 1; i < pts.length; i++) gapsMin.push((pts[i].t - pts[i - 1].t) / MIN)
    gapsMin.sort((a, b) => a - b)
    block({
      code: 'sparse_recording',
      message: `The recording has ${pts.length} points, typically ${km1(medianStepKm)} km and ${minutesText(gapsMin[gapsMin.length >> 1])} apart. That is too few to show which roads were ridden between them (points must be within ${km1(opt.maxHopM / 1000)} km of each other).`,
    })
  } else if (!followsRoute) {
    block({
      code: 'not_on_route',
      message: `The recording does not follow this route: only ${km1(onLineKm)} km of the ${km1(routeKm)} km route appear in its ${km1(stats.trackKm)} km. It may be a different ride, or the result may be on the wrong event.`,
    })
  }

  // ---- 8. Start --------------------------------------------------------------
  if (followsRoute && clockTrusted) {
    if (startPassage.status === 'missed') {
      block({
        code: 'start_not_recorded',
        controlIndex: 0,
        km: 0,
        message: Number.isNaN(firstPos)
          ? 'The recording never shows the rider at the start.'
          : `The recording never shows the rider at the start: it first joins the route at km ${km1(firstPos)}, at ${clock(pts[onRoute[0]].t)}.`,
      })
    } else {
      const early = (ride.startAt - leftStartAt) / MIN
      // A recording that begins with the rider already rolling away from the
      // start shows where they were, not when they left: work back from the
      // distance and the speed it shows.
      let rolledOutAt: number | null = null
      const firstOn = onRoute.length > 0 ? onRoute[0] : -1
      if (
        startFound &&
        startFound.firstIdx === 0 &&
        firstOn >= 0 &&
        firstOn <= startFound.lastIdx
      ) {
        const p0 = pts[firstOn]
        const kmOut = (p0.pos as number) - kcs[0]
        let j = firstOn
        while (j + 1 < pts.length && pts[j].t - p0.t < 2 * MIN) j++
        const kmh = pts[j].t > p0.t ? ((pts[j].d - p0.d) / (pts[j].t - p0.t)) * 3_600_000 : 0
        if (kmOut > 0.1 && kmOut < 2 && kmh >= 10 && p0.t <= leftStartAt + MIN) {
          rolledOutAt = p0.t - (kmOut / Math.min(kmh, 40)) * 3_600_000
        }
      }
      if (
        rolledOutAt != null &&
        (ride.startAt - rolledOutAt) / MIN > opt.earlyStartToleranceMin &&
        early <= opt.earlyStartToleranceMin
      ) {
        startPassage.status = 'early'
        block({
          code: 'early_start',
          controlIndex: 0,
          km: 0,
          at: pts[firstOn].t,
          message: `The recording begins at ${clock(pts[firstOn].t)} with the rider already ${Math.round(((pts[firstOn].pos as number) - kcs[0]) * 1000)} m along the route and moving. At the speed it shows, the rider left the start about ${clock(rolledOutAt)}, ${minutesText((ride.startAt - rolledOutAt) / MIN)} before the official start at ${clock(ride.startAt)}.`,
        })
      } else if (early > opt.earlyStartToleranceMin) {
        startPassage.status = 'early'
        block({
          code: 'early_start',
          controlIndex: 0,
          km: 0,
          at: leftStartAt,
          message: `The rider left the start at ${clock(leftStartAt)}, ${minutesText(early)} before the official start at ${clock(ride.startAt)}.`,
        })
      } else if (-early > opt.startCloseMin + opt.controlCloseGraceMin) {
        startPassage.status = 'late'
        block({
          code: 'late_start',
          controlIndex: 0,
          km: 0,
          at: leftStartAt,
          message: `The rider left the start at ${clock(leftStartAt)}, ${minutesText(-early)} after the official start and after the start control closed at ${clock(startClosesAt)}.`,
        })
      } else if (-early > 10) {
        note({
          code: 'late_departure',
          controlIndex: 0,
          km: 0,
          at: leftStartAt,
          message: `The rider left the start at ${clock(leftStartAt)}, ${minutesText(-early)} after the official start. The clock still runs from ${clock(ride.startAt)}.`,
        })
      }
    }
  }

  // ---- 9. Intermediate controls and the finish ------------------------------
  let elapsedMin: number | null = null
  let finishAt: number | null = null
  for (let c = 1; c < controls.length; c++) {
    const control = controls[c]
    const passage = passages[c]
    const isFinish = c === controls.length - 1
    if (passage.status === 'missed') {
      if (!followsRoute || mostlyBackwards) continue
      if (isFinish) {
        const lastOn = onRoute.length > 0 ? pts[onRoute[onRoute.length - 1]] : null
        block({
          code: 'finish_not_reached',
          controlIndex: c,
          km: control.km,
          message: lastOn
            ? `The recording does not show the rider reaching the finish: it is last on the route at km ${km1(lastOn.pos as number)} of ${km1(routeKm)}, at ${clock(lastOn.t)}.`
            : 'The recording does not show the rider reaching the finish.',
        })
      } else {
        // Never there, or there only at the wrong point of the ride?
        const seenSometime = visitLists[c].length > 0 || crossingLists[c].length > 0
        block({
          code: seenSometime ? 'controls_out_of_order' : 'control_missed',
          controlIndex: c,
          km: control.km,
          message: seenSometime
            ? `${control.name} (km ${km1(control.km)}): the recording shows the rider there, but not after the controls listed before it and before those listed after it.`
            : `${control.name} (km ${km1(control.km)}): the recording does not show the rider there.`,
        })
      }
      continue
    }
    const arrived = passage.arrivedAt as number
    const departed = passage.departedAt as number
    if (isFinish) {
      finishAt = arrived
      // Whole minutes ridden; the limit itself is judged to the second below.
      elapsedMin = Math.floor((arrived - ride.startAt) / MIN)
    }
    if (!clockTrusted) continue
    // A rider who reaches a control early may wait for it to open, so an
    // intermediate control is early only if they have left before then.
    // There is no leaving the finish: reaching it before it opens is early.
    const seenUntil = isFinish ? arrived : departed
    if (arrived > passage.closeAt + opt.controlCloseGraceMin * MIN) {
      passage.status = 'late'
      const lateMin = Math.ceil((arrived - passage.closeAt) / MIN)
      if (isFinish) {
        block({
          code: 'over_time_limit',
          controlIndex: c,
          km: control.km,
          at: arrived,
          message: `The rider reached the finish at ${clock(arrived)}, ${formatDuration(elapsedMin as number)} after the official start. The limit is ${formatDuration(limitMin)} (${clock(passage.closeAt)}): ${lateMin <= 1 ? 'under a minute' : minutesText(lateMin)} over.`,
        })
      } else {
        const e = {
          code: 'control_late' as const,
          controlIndex: c,
          km: control.km,
          at: arrived,
          message: `${control.name} (km ${km1(control.km)}): arrived at ${clock(arrived)}, ${minutesText(lateMin)} after it closed at ${clock(passage.closeAt)}.`,
        }
        if (opt.enforceIntermediateClose) block(e)
        else note(e)
      }
    } else if (seenUntil < passage.openAt - opt.controlOpenGraceMin * MIN) {
      passage.status = 'early'
      block({
        code: 'control_early',
        controlIndex: c,
        km: control.km,
        at: seenUntil,
        message: isFinish
          ? `The rider reached the finish at ${clock(arrived)}, ${minutesText((passage.openAt - arrived) / MIN)} before the finish control opened at ${clock(passage.openAt)}.`
          : `${control.name} (km ${km1(control.km)}): passed at ${clock(departed)}, ${minutesText((passage.openAt - departed) / MIN)} before it opened at ${clock(passage.openAt)}.`,
      })
    }
  }

  // ---- 10. Road not proven ----------------------------------------------------
  if (followsRoute && !mostlyBackwards) {
    const gaps: [number, number][] = []
    let cursor = 0
    for (const [a, b] of coveredUnion) {
      if (a - cursor > GAP_FLOOR_KM) gaps.push([cursor, a])
      cursor = Math.max(cursor, b)
    }
    if (routeKm - cursor > GAP_FLOOR_KM) gaps.push([cursor, routeKm])

    let smallTotal = 0
    let smallCount = 0
    const firstKm = coveredUnion.length > 0 ? coveredUnion[0][0] : routeKm
    const lastKm = coveredUnion.length > 0 ? coveredUnion[coveredUnion.length - 1][1] : 0
    for (const [g0, g1] of gaps) {
      const len = g1 - g0
      if (len < opt.maxGapKm) {
        smallTotal += len
        smallCount++
        continue
      }
      // In the recording, but only the other way round?
      let againstKm = 0
      for (const [b0, b1] of backwardUnion)
        againstKm += Math.max(0, Math.min(b1, g1) - Math.max(b0, g0))
      let withKm = 0
      for (const [f0, f1] of forwardAnywhere)
        withKm += Math.max(0, Math.min(f1, g1) - Math.max(f0, g0))
      if (againstKm >= 0.5 * len && withKm < 0.5 * len) {
        block({
          code: 'wrong_direction',
          km: g0,
          message: `Km ${km1(g0)} to ${km1(g1)} of the route (${km1(len)} km) is in the recording in the opposite direction to the route, not in the route's own direction.`,
        })
        continue
      }
      if (g1 <= firstKm + 1e-6) {
        // Before the first proven kilometre: reported as the start.
        if (!blockers.some((e) => e.code === 'start_not_recorded')) {
          block({
            code: 'start_not_recorded',
            km: 0,
            message: `The first ${km1(len)} km of the route are not in the recording${startFound ? ' after the rider leaves the start' : ''}.`,
          })
        }
        continue
      }
      if (g0 >= lastKm - 1e-6) {
        if (!blockers.some((e) => e.code === 'finish_not_reached')) {
          block({
            code: 'finish_not_reached',
            km: g0,
            message: `The last ${km1(len)} km of the route (from km ${km1(g0)}) are not in the recording${finishFound ? ` before the rider is first seen at the finish (${clock(finishFound.arrivedAt)})` : ''}.`,
          })
        }
        continue
      }
      // What was the rider doing while this stretch went unproven? Look at
      // the step of the recording that passes over most of it.
      let jump: Hop | null = null
      let overlapBest = 0
      for (const j of jumps) {
        const overlap = Math.min(j.toKm, g1) - Math.max(j.fromKm, g0)
        if (overlap > overlapBest) {
          overlapBest = overlap
          jump = j
        }
      }
      if (!jump) {
        block({
          code: 'route_gap_unrecorded',
          km: g0,
          message: `Km ${km1(g0)} to ${km1(g1)} (${km1(len)} km) of the route is not in the recording between the start and the finish.`,
        })
        continue
      }
      const a = pts[jump.ia]
      const b = pts[jump.ib]
      let biggestHopM = 0
      let biggestHopMin = 0
      for (let i = jump.ia + 1; i <= jump.ib; i++) {
        const hop = haversineMeters(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng)
        if (hop > biggestHopM) {
          biggestHopM = hop
          biggestHopMin = (pts[i].t - pts[i - 1].t) / MIN
        }
      }
      const offKm = b.d - a.d
      const awayMin = (b.t - a.t) / MIN
      if (biggestHopM > opt.maxHopM) {
        // The recording itself has a hole here: it cannot say which way the
        // rider went, so nothing is claimed about a short cut.
        const kmh = awayMin > 0 ? (len / awayMin) * 60 : Infinity
        block({
          code: 'route_gap_unrecorded',
          km: g0,
          at: a.t,
          message: `Km ${km1(g0)} to ${km1(g1)} (${km1(len)} km) of the route is not in the recording: between ${clock(a.t)} and ${clock(b.t)} it has a hole of ${km1(biggestHopM / 1000)} km with no point for ${minutesText(biggestHopMin)}. The recording was paused or the device stopped${kmh > 40 ? `; riding the missing stretch in the ${minutesText(awayMin)} it took would need ${Math.round(kmh)} km/h` : ''}.`,
        })
      } else if (offKm < 0.5 && haversineMeters(a.lat, a.lng, b.lat, b.lng) < 300) {
        // The same spot on a road the route uses twice: the rider turned round early.
        block({
          code: 'route_gap_shortcut',
          km: g0,
          at: a.t,
          message: `The rider turned round at km ${km1(g0)} (${clock(a.t)}), on a road the route comes back along at km ${km1(g1)}. The ${km1(len)} km of route in between was not ridden.`,
        })
      } else if (offKm >= len - 0.05) {
        block({
          code: 'route_gap_detour',
          km: g0,
          at: a.t,
          message: `The rider left the route at km ${km1(g0)} (${clock(a.t)}) and rejoined it at km ${km1(g1)} (${clock(b.t)}) after ${km1(offKm)} km off it. ${km1(len)} km of the route was not ridden; the way taken was ${offKm - len < 0.05 ? 'as long' : `${km1(offKm - len)} km longer`}.`,
        })
      } else {
        block({
          code: 'route_gap_shortcut',
          km: g0,
          at: a.t,
          message: `The rider left the route at km ${km1(g0)} (${clock(a.t)}) and rejoined it at km ${km1(g1)} (${clock(b.t)}) after ${km1(offKm)} km. ${km1(len)} km of the route was not ridden: the way taken was ${km1(len - offKm)} km shorter.`,
        })
      }
    }
    if (smallTotal + sparseSlackKm > opt.maxTotalGapKm) {
      const parts: string[] = []
      if (smallTotal >= 0.05) {
        parts.push(
          `${km1(smallTotal)} km of the route is missing from the recording in ${smallCount} short ${smallCount === 1 ? 'stretch' : 'stretches'}, each under ${km1(opt.maxGapKm)} km`
        )
      }
      if (sparseSlackKm >= 0.05) {
        parts.push(
          `${sparseHops} ${sparseHops === 1 ? 'pair' : 'pairs'} of points recorded more than ${opt.sparseHopM} m apart leave ${km1(sparseSlackKm)} km of route unaccounted for (the route between them is that much longer than the straight line)`
        )
      }
      block({
        code: 'route_gaps_total',
        message: `${parts.join('; and ')}. That is more than the ${km1(opt.maxTotalGapKm)} km allowed in total.`,
      })
    } else if (smallTotal >= 0.3) {
      note({
        code: 'small_gaps',
        message: `${km1(smallTotal)} km of the route in ${smallCount} short ${smallCount === 1 ? 'stretch' : 'stretches'} (each under ${km1(opt.maxGapKm)} km) is off the line or unrecorded. Within the allowed ${km1(opt.maxTotalGapKm)} km.`,
      })
    }
  }

  // ---- 11. Faster than a bicycle -----------------------------------------------
  // Judged on the ride only: the drive to the start and home is not the ride.
  {
    // Speeds are measured between points about a minute apart, in straight
    // lines: GPS scatter adds false distance to every step of a track, and
    // under trees that can turn a cyclist into a car.
    const anchors: number[] = [rideFrom]
    for (let i = rideFrom + 1; i <= rideTo; i++) {
      if (pts[i].t - pts[anchors[anchors.length - 1]].t >= MIN || i === rideTo) anchors.push(i)
    }
    const run: number[] = [0]
    for (let k = 1; k < anchors.length; k++) {
      const a = pts[anchors[k - 1]]
      const b = pts[anchors[k]]
      run.push(run[k - 1] + haversineMeters(a.lat, a.lng, b.lat, b.lng) / 1000)
    }
    /** Fastest average over any window of `windowMin` within the ride. */
    const fastest = (windowMin: number) => {
      const windowMs = windowMin * MIN
      let worst = 0
      let from = -1
      let to = -1
      let km = 0
      let j = 0
      for (let i = 0; i < anchors.length; i++) {
        if (j < i) j = i
        while (j + 1 < anchors.length && pts[anchors[j]].t - pts[anchors[i]].t < windowMs) j++
        const dt = pts[anchors[j]].t - pts[anchors[i]].t
        if (dt < windowMs) break
        // A window that spans a silence counts too: covering 15 km in ten
        // unrecorded minutes is as much a car as doing it on the record.
        const kmh = ((run[j] - run[i]) / dt) * 3_600_000
        if (kmh > worst) {
          worst = kmh
          from = anchors[i]
          to = anchors[j]
          km = run[j] - run[i]
        }
      }
      return { kmh: worst, from, to, km }
    }
    // How fast this rider moves when moving, over the whole ride.
    let movingKm = 0
    let movingMs = 0
    for (let k = 1; k < anchors.length; k++) {
      const dt = pts[anchors[k]].t - pts[anchors[k - 1]].t
      const km = run[k] - run[k - 1]
      if (dt > 0 && dt <= 5 * MIN && (km / dt) * 3_600_000 >= 5) {
        movingKm += km
        movingMs += dt
      }
    }
    const movingKmh = movingMs > 0 ? (movingKm / movingMs) * 3_600_000 : 0
    const where = (i: number) => (Number.isNaN(est[i]) ? '' : ` (around km ${km1(est[i])})`)

    const short = fastest(opt.vehicleWindowMin)
    const long = fastest(opt.vehicleLongWindowMin)
    if (short.kmh > opt.vehicleSpeedKmh && short.from >= 0) {
      const a = pts[short.from]
      const b = pts[short.to]
      block({
        code: 'vehicle_speed',
        km: Number.isNaN(est[short.from]) ? undefined : est[short.from],
        at: a.t,
        message: `Between ${clock(a.t)} and ${clock(b.t)} the recording covers ${km1(short.km)} km, an average of ${Math.round(short.kmh)} km/h${where(short.from)}. That is faster than a bicycle holds for ${opt.vehicleWindowMin} minutes.`,
      })
    } else if (
      long.kmh > opt.vehicleLongSpeedKmh &&
      long.kmh > opt.vehicleLongFactor * movingKmh &&
      long.from >= 0
    ) {
      // Slower than the first test catches, but held for longer and far
      // above this rider's own pace: a fast group on a tailwind is fast all
      // day, a lift is fast once.
      const a = pts[long.from]
      const b = pts[long.to]
      block({
        code: 'vehicle_speed',
        km: Number.isNaN(est[long.from]) ? undefined : est[long.from],
        at: a.t,
        message: `Between ${clock(a.t)} and ${clock(b.t)} the recording covers ${km1(long.km)} km, an average of ${Math.round(long.kmh)} km/h${where(long.from)}. Over the whole ride the rider moves at ${Math.round(movingKmh)} km/h.`,
      })
    }

    // ---- 12. A route line with invented times ---------------------------------
    const pace = evenPace(pts, rideFrom, rideTo)
    if (pace.chunks >= SYNTHETIC_MIN_CHUNKS && pace.share >= SYNTHETIC_SHARE) {
      block({
        code: 'synthetic_track',
        message: `The speed in this file hardly changes: ${Math.round(pace.share * 100)}% of the ride is at ${pace.kmh.toFixed(1)} km/h to within ${Math.round(SYNTHETIC_TOLERANCE * 100)}%, measured ${SYNTHETIC_CHUNK_KM} km at a time. A ride on a road does not hold one speed like that; a planned route with times added by a program does.`,
      })
    }
  }

  // ---- 13. The time the rider typed ---------------------------------------------
  if (elapsedMin != null && ride.submittedElapsedMin != null && clockTrusted) {
    const diff = Math.abs(elapsedMin - ride.submittedElapsedMin)
    if (diff > opt.submittedTimeToleranceMin) {
      block({
        code: 'submitted_time_differs',
        km: routeKm,
        message: `The rider entered a time of ${formatDuration(ride.submittedElapsedMin)}; the recording shows ${formatDuration(elapsedMin)} from the official start to the finish, a difference of ${minutesText(diff)}.`,
      })
    }
  }

  if ((ride.routePrecisionM ?? 0) > 0) {
    note({
      code: 'coarse_route_line',
      message: `Checked against a simplified route line (accurate to about ${Math.round(ride.routePrecisionM as number)} m), so short cuts smaller than that cannot be seen.`,
    })
  }

  // ---- 14. Verdict ----------------------------------------------------------------
  const okControls = passages.filter((p) => p.status === 'ok').length
  // Belt and braces: nothing is final unless every control is in its window
  // and the finish is inside the limit, whatever the checks above reported.
  // (A late intermediate control is let through only when the club has
  // chosen not to enforce intermediate closing times.)
  const acceptable = passages.every(
    (p, i) =>
      p.status === 'ok' ||
      (p.status === 'late' && !opt.enforceIntermediateClose && i > 0 && i < passages.length - 1)
  )
  if (blockers.length === 0 && (!acceptable || elapsedMin == null || elapsedMin > limitMin)) {
    block({
      code: 'finish_not_reached',
      message: 'The recording does not show a complete ride inside the time limit.',
    })
  }
  if (blockers.length === 0) {
    return finish(
      'validated',
      `Validated: ${km1(routeKm)} km in ${formatDuration(elapsedMin as number)}, ${okControls} of ${passages.length} controls in their windows`,
      passages,
      elapsedMin,
      finishAt
    )
  }
  const first = [...blockers].sort((a, b) => (a.km ?? -1) - (b.km ?? -1))[0]
  return finish(
    'review',
    `Needs review (${blockers.length} ${blockers.length === 1 ? 'exception' : 'exceptions'}): ${first.message}`,
    passages,
    elapsedMin,
    finishAt
  )
}
