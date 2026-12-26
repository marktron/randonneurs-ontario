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
  getNominalDistanceForRouteLength,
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

export const VALIDATOR_VERSION = '2026.12.4'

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
  vehicleMovingSpeedKmh: 38,
}

/** Options that are lengths of time or ratios: zero would divide by zero and switch a test off. */
const MUST_BE_POSITIVE: ReadonlySet<string> = new Set([
  'vehicleWindowMin',
  'vehicleLongWindowMin',
  'vehicleLongFactor',
])

/**
 * The defaults with the caller's settings laid over them. A setting that is
 * missing, undefined, not a number, negative (or zero where that makes no
 * sense) is ignored and the default stands: a bad setting must never switch
 * a check off.
 */
export function resolveOptions(
  options: Partial<ValidatorOptions> = {}
): Required<ValidatorOptions> {
  const out: Record<string, number | boolean> = { ...DEFAULT_OPTIONS }
  for (const [key, fallback] of Object.entries(DEFAULT_OPTIONS)) {
    const given = (options as Record<string, unknown>)[key]
    if (typeof fallback === 'boolean') {
      if (typeof given === 'boolean') out[key] = given
    } else if (
      typeof given === 'number' &&
      Number.isFinite(given) &&
      (MUST_BE_POSITIVE.has(key) ? given > 0 : given >= 0)
    ) {
      out[key] = given
    }
  }
  return out as unknown as Required<ValidatorOptions>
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
/** A rider who gets no closer to a control for this long has arrived where they are... */
const SETTLE_MS = 3 * 60_000
/**
 * ...provided that is within this of the closest they come during the stay,
 * metres along the road. Stopping further short than this (a puncture, a
 * level crossing, a rest on the edge of the radius) is not arriving: the
 * arrival is when the rider gets to the place.
 */
const SETTLE_NEAR_M = 150
/** Within this of the closest they come, along the road, the rider is there, settled or not. */
const ARRIVED_M = 50
/** The same for leaving: within this of the closest they came, the rider has not left yet. */
const NOT_LEFT_M = 100
/**
 * A stretch of route this long with no proof, with a control on it that the
 * rider did not come within the corridor of, is a missed control whatever
 * the gap limits allow.
 */
const CONTROL_GAP_KM = 0.3
/** The steps of a recording may add up to this much less than the route they are credited with (corners cut between points), or `maxTotalGapKm` if that is more. */
const SHORTFALL_SHARE = 0.06
/** A step counts as crossing a control's distance when it ends within this of it, km. */
const CROSSING_KM = 0.03
/** Only the most recent stays at the start are tried as the departure. */
const MAX_START_OPTIONS = 12
/**
 * The rider leaves the start no further than this from it (or from the
 * closest they came, plus START_HOLD_SLACK_M, when the coordinates are
 * further than that from the road). Waiting further down the road is having
 * left, however large the start control's radius: an early start cannot bank
 * more road than this.
 */
const START_HOLD_M = 500
const START_HOLD_SLACK_M = 100
/**
 * The same bound along the route: a rider whose place on the route is
 * further than this past the start's own distance has left it, wherever
 * that puts them on the map. A route may come back inside the radius of its
 * start a kilometre or two later (a hook out of town, a lap round the block);
 * being there is not being at the start.
 */
const START_HOLD_KM = (START_HOLD_M + START_HOLD_SLACK_M) / 1000
/**
 * A route line that moves this much further between two points than its own
 * distances say is not one road: it jumps. (Legs of a collection may meet
 * up to 2 km apart; see ride-spec.ts.)
 */
const LINE_BREAK_M = 2000
/**
 * Invented times: the ride is cut into pieces of this length, and when nearly
 * all of them are at one speed to within the tolerance it is not a ride.
 * Real riders' 2 km speeds scatter by tens of percent.
 */
const SYNTHETIC_CHUNK_KM = 2
const SYNTHETIC_TOLERANCE = 0.02
const SYNTHETIC_SHARE = 0.85
const SYNTHETIC_MIN_CHUNKS = 10
/** This many pieces in a row at one speed (70 km) is invented too, whatever the rest of the ride is. */
const SYNTHETIC_RUN_CHUNKS = 35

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
function withEndpoints(
  controls: ValidatorControl[],
  routeKm: number
): { control: ValidatorControl; sourceIndex: number | null }[] {
  // Stable: controls listed at the same distance keep their order.
  const out = controls
    .map((control, sourceIndex): { control: ValidatorControl; sourceIndex: number | null } => ({
      control,
      sourceIndex,
    }))
    .sort((a, b) => a.control.km - b.control.km)
  if (out.length === 0 || out[0].control.km > 1) {
    out.unshift({
      control: { name: 'Start', km: 0, lat: null, lng: null, radiusM: 500 },
      sourceIndex: null,
    })
  }
  if (out[out.length - 1].control.km < routeKm - 1.5 || out.length === 1) {
    out.push({
      control: { name: 'Finish', km: routeKm, lat: null, lng: null, radiusM: 500 },
      sourceIndex: null,
    })
  }
  return out
}

/**
 * Where the route line jumps: the first step whose two ends are much further
 * apart on the ground than the line's own distances say. Null for a sound line.
 */
function lineBreak(route: RideSpec['route']): { km: number; jumpKm: number } | null {
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]
    const b = route[i]
    const groundM = haversineMeters(a.lat, a.lng, b.lat, b.lng)
    const lineM = Math.abs(b.km - a.km) * 1000
    if (groundM > LINE_BREAK_M + 1.1 * lineM) return { km: a.km, jumpKm: groundM / 1000 }
  }
  return null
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
 * When the rider arrives during a stay. Entering the radius is not arriving
 * (with a 500 m radius that would shave a minute off every arrival, and a
 * rider who stops 450 m short would be credited there). The arrival is the
 * first point at which the rider is as close to the place as they come in
 * the rest of the stay, to within ARRIVED_M along the road; or at which they
 * settle, getting no closer for SETTLE_MS, within SETTLE_NEAR_M of it (the
 * car park beside the door, sloppy coordinates). `from` skips points too
 * early to count, and `minKm` points that are not yet far enough along the
 * route to be at this control (a route that passes its finish and comes back
 * to it).
 */
function arrivalIndex(
  pts: Pt[],
  visit: Visit,
  from: (t: number) => boolean,
  est: number[],
  minKm: number
): number | null {
  const n = visit.m.length
  /** Closest the rider comes from each point to the end of the stay. */
  const rest: number[] = new Array(n)
  for (let k = n - 1; k >= 0; k--)
    rest[k] = Math.min(visit.m[k], k + 1 < n ? rest[k + 1] : Infinity)
  for (let i = visit.first; i <= visit.last; i++) {
    if (!from(pts[i].t) || est[i] < minKm) continue
    const m = visit.m[i - visit.first]
    const best = rest[i - visit.first]
    if (m * m <= best * best + ARRIVED_M * ARRIVED_M) return i
    if (m * m > best * best + SETTLE_NEAR_M * SETTLE_NEAR_M) continue
    let closest = Infinity
    for (let j = i; j <= visit.last && pts[j].t - pts[i].t <= SETTLE_MS; j++) {
      const d = visit.m[j - visit.first]
      if (d < closest) closest = d
    }
    if (closeEnough(m, closest, ARRIVE_SLACK_M)) return i
  }
  return null
}

/** When the rider leaves: the last point at which they are still as close as they have been in the last few minutes. */
function departureIndex(pts: Pt[], visit: Visit, notBefore: number, maxM = Infinity): number {
  for (let i = visit.last; i > notBefore; i--) {
    // Too far away to still be "at" the place, whatever the radius.
    const m = visit.m[i - visit.first]
    if (m > maxM) continue
    // Still within a few steps of the closest they came: not gone yet (moving
    // from the door to where the group lines up is not leaving).
    if (m * m <= visit.minM * visit.minM + NOT_LEFT_M * NOT_LEFT_M) return i
    let closest = Infinity
    for (let j = i; j >= visit.first && pts[i].t - pts[j].t <= SETTLE_MS; j--) {
      const d = visit.m[j - visit.first]
      if (d < closest) closest = d
    }
    if (closeEnough(m, closest, DEPART_SLACK_M)) return i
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
): {
  share: number
  kmh: number
  chunks: number
  /** A long run of pieces in a row at one speed, wherever in the ride it is. */
  run: { fromKm: number; toKm: number; kmh: number } | null
} {
  // Measured along the route, not along the track: GPS scatter lengthens a
  // track by a varying amount but hardly moves a position on the route.
  const speeds: number[] = []
  const spans: [number, number][] = []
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
      if (h > 0 && km < 2 * SYNTHETIC_CHUNK_KM) {
        speeds.push(km / h)
        spans.push([pts[start].pos as number, pos])
      }
      start = i
    }
  }
  if (speeds.length === 0) return { share: 0, kmh: 0, chunks: 0, run: null }
  const sorted = [...speeds].sort((a, b) => a - b)
  const median = sorted[sorted.length >> 1]
  let even = 0
  for (const v of speeds) if (Math.abs(v - median) <= median * SYNTHETIC_TOLERANCE) even++
  // The longest stretch of neighbouring pieces whose speeds all sit within
  // the tolerance of their middle value.
  let run: { fromKm: number; toKm: number; kmh: number } | null = null
  let bestLen = SYNTHETIC_RUN_CHUNKS - 1
  for (let a = 0; a < speeds.length; a++) {
    let lo = speeds[a]
    let hi = speeds[a]
    let b = a
    while (b + 1 < speeds.length) {
      const v = speeds[b + 1]
      const nlo = Math.min(lo, v)
      const nhi = Math.max(hi, v)
      // Neighbouring pieces of road, and all within the band.
      if (Math.abs(spans[b + 1][0] - spans[b][1]) > 0.05) break
      if (nhi - nlo > SYNTHETIC_TOLERANCE * (nhi + nlo)) break
      lo = nlo
      hi = nhi
      b++
    }
    if (b - a + 1 > bestLen) {
      bestLen = b - a + 1
      run = { fromKm: spans[a][0], toKm: spans[b][1], kmh: (lo + hi) / 2 }
    }
  }
  return { share: even / speeds.length, kmh: median, chunks: speeds.length, run }
}

export function validateRide(
  track: ParsedTrack,
  ride: RideSpec,
  options: Partial<ValidatorOptions> = {}
): ValidationResult {
  const opt = resolveOptions(options)
  /** Length of the line we match against, and the length the event declares (control km are in the latter). */
  const routeKm = routeLengthKm(ride.route) || ride.routeKm
  const declaredKm = ride.routeKm || routeKm
  // Control distances are in the event's units. When the stored line measures
  // a little differently, look for each control at the same fraction of it.
  const lineScale =
    declaredKm > 0 && Math.abs(routeKm / declaredKm - 1) < 0.1 ? routeKm / declaredKm : 1
  const limitOverridden =
    ride.limitMinOverride != null &&
    Number.isFinite(ride.limitMinOverride) &&
    ride.limitMinOverride > 0
  const limitMin = limitOverridden
    ? (ride.limitMinOverride as number)
    : overallLimitMinutes(ride.nominalKm, Math.trunc(declaredKm))
  const listed = withEndpoints(ride.controls, declaredKm)
  const controls = listed.map((l) => l.control)
  const stats = emptyStats(track, routeKm)
  const blockers: ValidationException[] = []
  const notes: ValidationException[] = []
  const block = (e: Omit<ValidationException, 'severity'>) =>
    blockers.push({ ...e, severity: 'blocker' })
  const note = (e: Omit<ValidationException, 'severity'>) => notes.push({ ...e, severity: 'note' })

  const windows = controls.map((c, i) => {
    // Minutes from the start, added here: the dates `computeControlTimes`
    // returns are worked out on the wall clock of whatever time zone the
    // process runs in, which is an hour out across a clock change.
    const { openMin, closeMin } = computeControlTimes(
      new Date(ride.startAt),
      Math.min(c.km, declaredKm),
      ride.nominalKm,
      declaredKm
    )
    const openAt = ride.startAt + openMin * MIN
    const closeAt = ride.startAt + closeMin * MIN
    const isFinish = i === controls.length - 1
    const limitAt = ride.startAt + limitMin * MIN
    return {
      // A limit given in place of ACP's may be shorter than the ACP opening
      // time allows for; no control opens after the ride must be over.
      openAt: Math.min(openAt, limitAt),
      // The finish closes at the overall limit whatever its exact distance,
      // and no other control closes after it.
      closeAt: isFinish
        ? limitAt
        : i === 0
          ? ride.startAt + opt.startCloseMin * MIN
          : limitOverridden
            ? Math.min(closeAt, limitAt)
            : closeAt,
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
      sourceIndex: listed[i].sourceIndex,
      ...(c.id != null ? { id: c.id } : {}),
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
  // What the engine was given has to hold together before a ride is judged
  // against it. The loader (ride-spec.ts) refuses most of this itself; the
  // engine does not rely on that.
  const dataProblem = ((): string | null => {
    if (!Number.isFinite(ride.startAt)) return 'This ride has no start time.'
    for (const c of ride.controls) {
      if (!Number.isFinite(c.km) || c.km < 0) {
        return `The control "${c.name}" has no distance along the route, so its place and its window cannot be worked out.`
      }
      if (!Number.isFinite(c.radiusM) || c.radiusM <= 0) {
        return `The control "${c.name}" has no radius, so there is no saying how close a rider must come to it.`
      }
      if (c.km > declaredKm + 2) {
        return `The control "${c.name}" is at ${km1(c.km)} km, but the route is ${km1(declaredKm)} km long. The controls and the route do not match.`
      }
    }
    if (!(declaredKm > 0) || Math.abs(routeKm / declaredKm - 1) >= 0.1) {
      return `The route line is ${km1(routeKm)} km long, but the ride is given as ${km1(declaredKm)} km. The line is not the route of this ride, or not all of it.`
    }
    return null
  })()
  if (dataProblem) {
    block({
      code: 'ride_data_inconsistent',
      message: `${dataProblem} The recording was not judged.`,
    })
    return finish('review', `Needs review: ${dataProblem}`, blankPassages(), null, null)
  }
  // The wrong time-limit band is a blocker too, but the ride can still be
  // read against it: the organizer sees the times and decides.
  if (!limitOverridden && getNominalDistanceForRouteLength(declaredKm) < ride.nominalKm) {
    block({
      code: 'ride_data_inconsistent',
      message: `This ride is held to the time limit of a ${ride.nominalKm} km event (${formatDuration(limitMin)} h), but its route is ${km1(declaredKm)} km long. The distance of the event or its route is wrong, so the limit and the control windows used here may be too generous.`,
    })
  }
  const broken = lineBreak(ride.route)
  if (broken) {
    block({
      code: 'route_line_broken',
      km: broken.km,
      message: `The route line for this ride jumps ${km1(broken.jumpKm)} km from one point to the next at km ${km1(broken.km)}. That happens when a ride is given another start point on a route that does not end where it begins: there is no road from its end back to its beginning. The recording was not judged; check the event's route and start point.`,
    })
    return finish(
      'review',
      'Needs review: the route line for this ride has a break in it',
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
  const minKms: number[] = []
  const visitLists: { visit: Visit; gap: number }[][] = []
  /** Where the start is looked for: its coordinates, or the route at its distance. */
  let startPlace = { lat: ride.route[0].lat, lng: ride.route[0].lng }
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
    if (c === 0) startPlace = { lat, lng }
    // The rider is not at a control before they are this far along the route:
    // its distance, less its radius (coordinates may sit that far from where
    // the line passes) and a little for rounding. The start has no "before".
    minKms.push(
      c === 0 ? -Infinity : kc - (control.radiusM + (ride.routePrecisionM ?? 0)) / 1000 - 0.1
    )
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

  const foundIn = (visit: Visit, arrIdx: number, maxDepartM = Infinity): Found => {
    const depIdx = departureIndex(pts, visit, arrIdx, maxDepartM)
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
      const arrIdx = arrivalIndex(pts, visit, (t) => t >= after, est, minKms[c])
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
  //
  // The start is a point on the route as well as a place on the map. While
  // the rider's place on the route is past START_HOLD_KM they are down the
  // road, not at the start, even where the route brings them back inside its
  // radius: each stay near the start is cut down to the stretches in which
  // the rider is not down the road, and a stretch with nothing left is no
  // stay at all. Otherwise a pass at km 1.3 would be taken for the departure
  // (later than the real one, hiding an early start) and the road ridden
  // before it would not count.
  const startTolKm = controls[0].radiusM / 1000 + 1
  const lineEnd = ride.route[ride.route.length - 1]
  // On a loop the rider riding in over the last of the route is at the
  // start's place, at the far end of the line: not down the road.
  const endsAtStart =
    haversineMeters(startPlace.lat, startPlace.lng, lineEnd.lat, lineEnd.lng) <=
    controls[0].radiusM + (ride.routePrecisionM ?? 0)
  const downTheRoad = (pos: number) =>
    pos > kcs[0] + START_HOLD_KM && !(endsAtStart && pos >= routeKm - startTolKm)
  /** The parts of a stay near the start in which the rider is at the start, and whether the route shows it. */
  const atStart = (visit: Visit): { visit: Visit; shown: boolean }[] => {
    const parts: { visit: Visit; shown: boolean }[] = []
    let first = -1
    let shown = false
    const flush = (end: number) => {
      if (first < 0) return
      const m = visit.m.slice(first - visit.first, end - visit.first)
      let minM = Infinity
      let posMin = Infinity
      let posMax = -Infinity
      for (let k = 0; k < m.length; k++) {
        if (m[k] < minM) minM = m[k]
        if (est[first + k] < posMin) posMin = est[first + k]
        if (est[first + k] > posMax) posMax = est[first + k]
      }
      parts.push({ visit: { first, last: end - 1, minM, posMin, posMax, m }, shown })
      first = -1
      shown = false
    }
    // A point off the route is where the rider was last seen on it, within this stay.
    let down = false
    for (let i = visit.first; i <= visit.last; i++) {
      const pos = pts[i].pos
      if (pos != null) down = downTheRoad(pos)
      if (down) {
        flush(i)
        continue
      }
      if (first < 0) first = i
      if (pos != null) shown = true
    }
    flush(visit.last + 1)
    return parts
  }
  const optionIn = (visit: Visit): Found | null => {
    const arrIdx = arrivalIndex(pts, visit, () => true, est, -Infinity)
    if (arrIdx == null) return null
    return foundIn(visit, arrIdx, Math.max(START_HOLD_M, visit.minM + START_HOLD_SLACK_M))
  }
  /** Stays in which the route shows the rider at the start... */
  const shownOptions: Found[] = []
  /** ...and stays near it but off the route (a car park, coordinates away from the road). */
  const offRouteOptions: Found[] = []
  for (const { visit } of visitLists[0]) {
    for (const part of atStart(visit)) {
      const option = optionIn(part.visit)
      if (option) (part.shown ? shownOptions : offRouteOptions).push(option)
    }
  }
  const startOptions = shownOptions.length > 0 ? shownOptions : offRouteOptions
  if (startOptions.length === 0) {
    // A recording that begins inside the radius with the rider already down
    // the road: where they were is known, when they left is worked out from
    // it below (see `rolledOutAt`).
    const begun = visitLists[0].find(({ visit }) => visit.first === 0)
    const option = begun ? optionIn(begun.visit) : null
    if (option) startOptions.push(option)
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
      // A rider who has stood where they arrived for a minute has arrived:
      // walking the bike to the door afterwards is not part of the ride.
      const there = pts[f.arrIdx]
      for (let i = f.arrIdx; i <= f.lastIdx && pts[i].t - f.arrivedAt <= 3 * MIN; i++) {
        if (
          pts[i].t - there.t >= MIN &&
          haversineMeters(there.lat, there.lng, pts[i].lat, pts[i].lng) <= DEPART_SLACK_M
        ) {
          break
        }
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
  /** Over neighbouring points closer together than that: the route they are credited with, and the length of the steps themselves. */
  let closeCreditKm = 0
  let closeStepsKm = 0
  for (const h of hops) {
    if (h.ia < coverFrom || h.ib > coverTo) continue
    if (h.kind === 'forward') {
      covered.push([h.fromKm, h.toKm])
      if (h.straightKm * 1000 > opt.sparseHopM) {
        if (h.toKm - h.fromKm > h.straightKm) {
          sparseSlackKm += h.toKm - h.fromKm - h.straightKm
          sparseHops++
        }
      } else if (h.ib === h.ia + 1) {
        closeCreditKm += h.toKm - h.fromKm
        closeStepsKm += h.straightKm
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
  /** Kilometres of [a, b] that the ride proves, at whatever time of day. */
  const riddenWithin = (a: number, b: number) => {
    let km = 0
    for (const [c0, c1] of coveredUnion) km += Math.max(0, Math.min(c1, b) - Math.max(c0, a))
    return km
  }
  // The route is ridden in order: a rider who leaves it rejoins where they
  // left. Follow the ride through time and keep a frontier, the furthest
  // point reached with everything before it ridden first. A step counts when
  // it starts at or behind the frontier (riding on, or riding a stretch
  // again), or when the road between the frontier and the step is never
  // ridden at all (that road is a gap, reported as one below). A step that
  // starts ahead of the frontier, over road the rider rides at some other
  // time, is road taken out of turn and does not move the frontier: going
  // back for a skipped stretch does not make good what was ridden beyond it,
  // unless the rider then rides on from there.
  let frontierKm = 0
  let outOfTurn: { fromKm: number; aheadKm: number; at: number } | null = null
  for (const h of hops) {
    if (h.ia < coverFrom || h.ib > coverTo || h.kind !== 'forward') continue
    if (h.toKm <= frontierKm) continue
    if (
      h.fromKm <= frontierKm + GAP_FLOOR_KM ||
      riddenWithin(frontierKm, h.fromKm) <= GAP_FLOOR_KM
    ) {
      frontierKm = h.toKm
      outOfTurn = null
    } else if (!outOfTurn) {
      outOfTurn = { fromKm: frontierKm, aheadKm: h.fromKm, at: pts[h.ia].t }
    }
  }
  /** Road in the recording beyond the frontier: ridden, but not in its turn. */
  const outOfOrderKm = riddenWithin(frontierKm, routeKm)
  stats.coveredKm = coveredUnion.reduce((sum, [a, b]) => sum + (b - a), 0) - outOfOrderKm
  // Does the recording ride the length of the road it follows? Each step is
  // credited with the route between its two points, which may be up to half
  // as long again as the step itself (a bend between two points). Summed
  // over the ride the two must agree: GPS scatter only makes the steps
  // longer. A recording much shorter than the route it is credited with has
  // not ridden it, even with every point in the corridor (a line that winds
  // within the corridor's width can be followed straight down its middle).
  // Steps further apart than `sparseHopM` have their own count above.
  const shortfallKm = closeCreditKm - closeStepsKm
  const shortfallAllowedKm = Math.max(opt.maxTotalGapKm, SHORTFALL_SHARE * closeCreditKm)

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

    // A control on a stretch the ride does not prove, which the rider did not
    // come close to either (it is up a lane, round a block, across a bridge
    // they did not take): being within its radius from the main road is not
    // having been there, even when the stretch is short enough to be allowed.
    for (let c = 1; c < controls.length - 1; c++) {
      const f = chain.found[c]
      if (!f || f.minM == null || f.minM <= corridorM) continue
      const gap = gaps.find(([g0, g1]) => g0 <= kcs[c] && kcs[c] <= g1 && g1 - g0 >= CONTROL_GAP_KM)
      if (!gap) continue
      passages[c].status = 'missed'
      block({
        code: 'control_missed',
        controlIndex: c,
        km: controls[c].km,
        message: `${controls[c].name} (km ${km1(controls[c].km)}): the recording comes no closer to it than ${Math.round(f.minM)} m, and the stretch of route it is on (km ${km1(gap[0])} to ${km1(gap[1])}) is not in the recording. The rider did not go to the control.`,
      })
    }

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
        // One spot that the route passes twice (the road out and back, or a
        // junction a side loop returns to). Whether the rider turned round
        // there or rode straight through, the recording cannot say.
        block({
          code: 'route_gap_shortcut',
          km: g0,
          at: a.t,
          message: `At ${clock(a.t)} the recording goes straight from km ${km1(jump.fromKm)} of the route to km ${km1(jump.toKm)}, which are at the same place. The ${km1(len)} km of route between km ${km1(g0)} and km ${km1(g1)} was not ridden.`,
        })
      } else {
        // Where the rider really left and rejoined the route. That can be
        // behind the start of the unridden stretch, when they rode back
        // along the route before leaving it: the way they took is compared
        // with the route between those two points.
        const leftKm = jump.fromKm
        const backKm = jump.toKm
        const routeBetweenKm = backKm - leftKm
        const notRidden =
          Math.abs(leftKm - g0) < 0.05 && Math.abs(backKm - g1) < 0.05
            ? `${km1(len)} km of the route was not ridden`
            : `Km ${km1(g0)} to ${km1(g1)} of the route (${km1(len)} km) was not ridden`
        if (offKm >= routeBetweenKm - 0.05) {
          block({
            code: 'route_gap_detour',
            km: g0,
            at: a.t,
            message: `The rider left the route at km ${km1(leftKm)} (${clock(a.t)}) and rejoined it at km ${km1(backKm)} (${clock(b.t)}) after ${km1(offKm)} km off it. ${notRidden}; the way taken was ${offKm - routeBetweenKm < 0.05 ? 'as long' : `${km1(offKm - routeBetweenKm)} km longer`}.`,
          })
        } else {
          block({
            code: 'route_gap_shortcut',
            km: g0,
            at: a.t,
            message: `The rider left the route at km ${km1(leftKm)} (${clock(a.t)}) and rejoined it at km ${km1(backKm)} (${clock(b.t)}) after ${km1(offKm)} km. ${notRidden}: the way taken was ${km1(routeBetweenKm - offKm)} km shorter.`,
          })
        }
      }
    }
    if (outOfTurn && outOfOrderKm >= opt.maxGapKm) {
      // When is the road between in the recording: before this moment or after it?
      let between: number | null = null
      for (const h of hops) {
        if (h.ia < coverFrom || h.ib > coverTo || h.kind !== 'forward') continue
        const overlap =
          Math.min(h.toKm, outOfTurn.aheadKm) - Math.max(h.fromKm, outOfTurn.fromKm + GAP_FLOOR_KM)
        if (overlap > 0 && h.toKm > h.fromKm) {
          between = pts[h.ia].t
          break
        }
      }
      block({
        code: 'route_out_of_order',
        km: outOfTurn.fromKm,
        at: outOfTurn.at,
        message: `The route was not ridden in order. At ${clock(outOfTurn.at)} the rider is at km ${km1(outOfTurn.aheadKm)}, having ridden the route in order only as far as km ${km1(outOfTurn.fromKm)}; the road from km ${km1(outOfTurn.fromKm)} to km ${km1(outOfTurn.aheadKm)} is in the recording only ${between != null && between < outOfTurn.at ? `earlier (from ${clock(between)})` : between != null ? `later (from ${clock(between)})` : 'at another time'}. A rider who leaves the route rejoins it where they left, so the ${km1(outOfOrderKm)} km of route in the recording after km ${km1(outOfTurn.fromKm)} are not confirmed.`,
      })
    } else if (outOfOrderKm > GAP_FLOOR_KM) {
      // Too little to be worth a sentence of its own: held to the same total as short gaps.
      smallTotal += outOfOrderKm
      smallCount++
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
    } else if (shortfallKm > shortfallAllowedKm) {
      block({
        code: 'route_gaps_total',
        message: `The recording is shorter than the road it follows: where it is on the route, its points are ${km1(closeStepsKm)} km apart in all, but the route between them is ${km1(closeCreditKm)} km, ${km1(shortfallKm)} km more. A recording can stay within the ${Math.round(corridorM)} m allowed either side of a winding line without riding its length. More than ${km1(shortfallAllowedKm)} km of difference needs a person.`,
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
    } else if (movingKmh > opt.vehicleMovingSpeedKmh && movingKm >= 20) {
      // No one stretch stands out because the whole ride is at that speed.
      block({
        code: 'vehicle_speed',
        message: `Over the whole ride the recording moves at ${Math.round(movingKmh)} km/h whenever it moves (${km1(movingKm)} km in ${formatDuration(movingMs / MIN)} h, stops left out). That is faster than a bicycle holds for a whole ride.`,
      })
    }

    // ---- 12. A route line with invented times ---------------------------------
    const pace = evenPace(pts, rideFrom, rideTo)
    if (pace.chunks >= SYNTHETIC_MIN_CHUNKS && pace.share >= SYNTHETIC_SHARE) {
      block({
        code: 'synthetic_track',
        message: `The speed in this file hardly changes: ${Math.round(pace.share * 100)}% of the ride is at ${pace.kmh.toFixed(1)} km/h to within ${Math.round(SYNTHETIC_TOLERANCE * 100)}%, measured ${SYNTHETIC_CHUNK_KM} km at a time. A ride on a road does not hold one speed like that; a planned route with times added by a program does.`,
      })
    } else if (pace.run) {
      block({
        code: 'synthetic_track',
        km: pace.run.fromKm,
        message: `From km ${km1(pace.run.fromKm)} to km ${km1(pace.run.toKm)} the speed in this file hardly changes: every ${SYNTHETIC_CHUNK_KM} km of those ${km1(pace.run.toKm - pace.run.fromKm)} km is at ${pace.run.kmh.toFixed(1)} km/h to within ${Math.round(SYNTHETIC_TOLERANCE * 100)}%. A ride on a road does not hold one speed like that; a planned route with times added by a program does.`,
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

  // ---- 13b. What the check itself could not be given ---------------------------
  if ((ride.routePrecisionM ?? 0) > 0) {
    // True whether or not anything else was found: the other exceptions, if
    // any, are listed beside this one.
    block({
      code: 'coarse_route_line',
      message: `This ride was checked against a simplified copy of the route line (accurate to about ${Math.round(ride.routePrecisionM as number)} m), not against the full line. Short cuts smaller than that cannot be seen on it, so the ride cannot be confirmed from this check alone: check it again against the full route line.`,
    })
  }
  if (ride.controlsKnown === false) {
    block({
      code: 'controls_unknown',
      message:
        'No controls are known for this ride: the route marks none and none are saved on the event. Only the start, the finish and the road between them were checked, so the controls have to be confirmed by a person.',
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
