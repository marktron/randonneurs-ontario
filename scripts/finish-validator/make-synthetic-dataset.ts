/**
 * Build a dry-run scoring dataset from INVENTED rides, so the export → score
 * pipeline can be exercised without production data.
 *
 * The rides come from lib/finish-validator/simulate.ts and the rulings are
 * the ones an organizer would give. meta.json says `"kind": "synthetic"` and
 * score.ts prints "SYNTHETIC DATA: not a score" for it. Invented rides find
 * bugs; they never measure the validator.
 *
 * Usage:
 *   npx tsx scripts/finish-validator/make-synthetic-dataset.ts --out <dir>
 *
 * Writes <dir>/dev and <dir>/heldout, the same layout the real export writes.
 */
import { join } from 'node:path'
import { createTorontoDate, type NominalDistance } from '../../lib/brmTimes'
import {
  assignSplits,
  writeDataset,
  type DatasetCheckin,
  type DatasetRide,
  type DatasetRuling,
  type DatasetSplit,
  type DatasetTrackFile,
} from '../../lib/finish-validator/dataset'
import { classifyRuling } from '../../lib/finish-validator/scoring'
import {
  controlsAlong,
  makeLoopRoute,
  makeOutAndBackRoute,
  simulateRide,
  toGpx,
  type SimulatedRide,
} from '../../lib/finish-validator/simulate'
import type { RideSpec, RoutePoint } from '../../lib/finish-validator/types'
import { argValue, fail } from './args'

const outDir = argValue('out')
if (!outDir) fail('Usage: npx tsx scripts/finish-validator/make-synthetic-dataset.ts --out <dir>')

const SALT = 'synthetic'
const DEV_SHARE = 0.5

interface Course {
  nominalKm: NominalDistance
  route: RoutePoint[]
  routeKm: number
  startAt: number
  controls: number
}

const courses: Record<string, Course> = {
  loop200: {
    nominalKm: 200,
    route: makeLoopRoute(44.1, -79.6, 203, 3),
    routeKm: 203,
    startAt: createTorontoDate(2026, 5, 13, 7, 0).getTime(),
    controls: 5,
  },
  outback200: {
    nominalKm: 200,
    route: makeOutAndBackRoute(43.55, -80.25, 206, 5),
    routeKm: 206,
    startAt: createTorontoDate(2026, 6, 6, 7, 0).getTime(),
    controls: 5,
  },
  loop300: {
    nominalKm: 300,
    route: makeLoopRoute(45.3, -75.9, 304, 9),
    routeKm: 304,
    startAt: createTorontoDate(2026, 6, 20, 6, 0).getTime(),
    controls: 6,
  },
}

type Sim = Omit<SimulatedRide, 'startAt'>

interface Invented {
  course: keyof typeof courses
  sim: Sim
  /** What the organizer ruled. `finishTime: 'ridden'` means the time actually ridden. */
  ruling: Omit<DatasetRuling, 'finishTime'> & { finishTime: 'ridden' | null }
  /** Digital check-ins made a minute after reaching each control. */
  checkins?: boolean
  /** The rider sent a link that could not be fetched: no file in the dataset. */
  linkOnly?: string
}

const organizer = (status: string, note?: string): Invented['ruling'] => ({
  status,
  finishTime: status === 'finished' ? 'ridden' : null,
  organizerEdited: true,
  eventSubmitted: true,
  riderSubmitted: true,
  basis: 'organizer_stamp',
  ...(note ? { note } : {}),
})
const stood = (status: string): Invented['ruling'] => ({
  status,
  finishTime: status === 'finished' ? 'ridden' : null,
  organizerEdited: false,
  eventSubmitted: true,
  riderSubmitted: true,
  basis: 'event_submitted',
})

const invented: Invented[] = [
  // Clean rides an organizer let stand.
  {
    course: 'loop200',
    sim: {
      stops: [
        { km: 50.8, minutes: 10 },
        { km: 101.5, minutes: 25 },
      ],
    },
    ruling: stood('finished'),
    checkins: true,
  },
  {
    course: 'loop200',
    sim: { speedKmh: 26, seed: 11, stops: [{ km: 101.5, minutes: 40 }] },
    ruling: stood('finished'),
  },
  {
    course: 'loop200',
    sim: { speedKmh: 18.5, seed: 12, stops: [{ km: 152.3, minutes: 15 }] },
    ruling: stood('finished'),
    checkins: true,
  },
  {
    course: 'outback200',
    sim: { speedKmh: 24, seed: 13, stops: [{ km: 103, minutes: 30 }] },
    ruling: stood('finished'),
    checkins: true,
  },
  {
    course: 'outback200',
    sim: { speedKmh: 20, seed: 14, intervalS: 1 },
    ruling: stood('finished'),
  },
  {
    course: 'loop300',
    sim: {
      speedKmh: 23,
      seed: 15,
      stops: [
        { km: 121.6, minutes: 45 },
        { km: 243.2, minutes: 30 },
      ],
    },
    ruling: stood('finished'),
    checkins: true,
  },
  {
    course: 'loop300',
    sim: { speedKmh: 19, seed: 16, intervalS: 10, noiseM: 8 },
    ruling: stood('finished'),
  },
  {
    course: 'loop200',
    sim: { speedKmh: 22, seed: 17, leaveAfterMin: 20 },
    ruling: organizer('finished', 'Left late, inside the start window.'),
  },
  // Good rides with imperfect evidence: the organizer accepted them on the card.
  {
    course: 'loop200',
    sim: { seed: 18, silentKm: [{ fromKm: 120, toKm: 141 }] },
    ruling: organizer('finished', 'Device paused for 21 km; card signed at both controls.'),
  },
  {
    course: 'outback200',
    sim: { seed: 19, recordFromKm: 6 },
    ruling: organizer('finished', 'Started recording late.'),
  },
  {
    course: 'loop300',
    sim: { seed: 20, speedKmh: 22, cuts: [{ fromKm: 80, toKm: 86, viaOffsetM: 2500 }] },
    ruling: organizer('finished', 'Road closed, signed detour.'),
  },
  {
    course: 'loop200',
    sim: { seed: 21, speedKmh: 23 },
    ruling: stood('finished'),
    linkOnly: 'strava',
  },
  // Rides the organizer refused.
  {
    course: 'loop200',
    sim: { seed: 22, cuts: [{ fromKm: 60, toKm: 90 }] },
    ruling: organizer('dq', 'Cut the course.'),
  },
  {
    course: 'outback200',
    sim: { seed: 23, speedKmh: 21, cuts: [{ fromKm: 95, toKm: 111 }] },
    ruling: organizer('dq', 'Turned short of the far control.'),
  },
  { course: 'loop200', sim: { seed: 24, speedKmh: 14.5 }, ruling: organizer('otl') },
  {
    course: 'loop300',
    sim: { seed: 25, speedKmh: 14.8, stops: [{ km: 150, minutes: 30 }] },
    ruling: organizer('otl'),
  },
  {
    course: 'loop200',
    sim: { seed: 26, speedOverrides: [{ fromKm: 110, toKm: 150, speedKmh: 85 }] },
    ruling: organizer('dq', 'Took a lift.'),
  },
  { course: 'loop300', sim: { seed: 27, stopAtKm: 180 }, ruling: organizer('dnf') },
  // Reported by the riders themselves, and left as they were.
  { course: 'loop200', sim: { seed: 28, stopAtKm: 97 }, ruling: stood('dnf') },
  { course: 'outback200', sim: { seed: 29, stopAtKm: 140 }, ruling: stood('dnf') },
  // Not in the score: no ruling yet.
  {
    course: 'loop200',
    sim: { seed: 30, speedKmh: 25 },
    ruling: {
      status: 'finished',
      finishTime: 'ridden',
      organizerEdited: false,
      eventSubmitted: false,
      riderSubmitted: true,
      basis: 'none',
    },
  },
]

/** Minutes from the official start to reaching `km`, for a ride at one speed with stops. */
function minutesTo(sim: Sim, km: number): number {
  const speed = sim.speedKmh ?? 22
  const stopped = (sim.stops ?? []).filter((s) => s.km < km).reduce((sum, s) => sum + s.minutes, 0)
  return (sim.leaveAfterMin ?? 0) + (km / speed) * 60 + stopped
}

const hhmm = (min: number) => {
  const m = Math.ceil(min)
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

const rides: (Omit<DatasetRide, 'split'> & { key: string })[] = []
const tracks = new Map<string, DatasetTrackFile>()

invented.forEach((inv, i) => {
  const course = courses[inv.course]
  const rideId = `synthetic-${String(i + 1).padStart(2, '0')}`
  const controls = controlsAlong(course.route, course.controls)
  const riddenMin = minutesTo(inv.sim, course.routeKm)
  const finishTime = inv.ruling.finishTime === 'ridden' ? hhmm(riddenMin) : null
  const spec: RideSpec = {
    startAt: course.startAt,
    nominalKm: course.nominalKm,
    routeKm: course.routeKm,
    route: course.route,
    controls,
    routePrecisionM: 0,
  }
  if (!inv.linkOnly) {
    const track = simulateRide(course.route, { ...inv.sim, startAt: course.startAt })
    tracks.set(rideId, { name: `${rideId}.gpx`, bytes: new TextEncoder().encode(toGpx(track)) })
  }
  let checkins: DatasetCheckin[] | undefined
  if (inv.checkins) {
    checkins = controls.map((c, controlIndex) => ({
      controlIndex,
      at: Math.round(course.startAt + (minutesTo(inv.sim, c.km) + 1) * 60_000),
      method: 'gps',
    }))
  }
  rides.push({
    key: rideId,
    rideId,
    event: {
      type: 'brevet',
      nominalKm: course.nominalKm,
      routeKm: course.routeKm,
      startAt: course.startAt,
      direction: 'as_posted',
      startOffsetKm: null,
    },
    spec,
    routeSource: 'synthetic',
    track: inv.linkOnly
      ? {
          file: null,
          link: inv.linkOnly,
          unavailableReason: 'The activity is private: the link could not be read.',
        }
      : { file: `tracks/${rideId}.gpx`, link: null },
    submittedElapsedMin:
      inv.ruling.organizerEdited || finishTime == null ? null : Math.ceil(riddenMin),
    ruling: { ...inv.ruling, finishTime },
    ...(checkins ? { checkins } : {}),
  })
})

const splits = assignSplits(
  rides.map((r) => ({ key: r.key, stratum: classifyRuling(r.ruling).organizer })),
  SALT,
  DEV_SHARE
)

for (const split of ['dev', 'heldout'] as DatasetSplit[]) {
  const mine: DatasetRide[] = rides
    .filter((r) => splits.get(r.key) === split)
    .map(({ key: _key, ...ride }) => ({ ...ride, split }))
  const meta = writeDataset(
    join(outDir!, split),
    {
      kind: 'synthetic',
      split,
      season: 2026,
      createdAt: new Date().toISOString(),
      devShare: DEV_SHARE,
      note: 'SYNTHETIC: invented rides from lib/finish-validator/simulate.ts with rulings an organizer would give. Not a score.',
    },
    mine,
    new Map([...tracks].filter(([id]) => mine.some((r) => r.rideId === id)))
  )
  console.log(`${join(outDir!, split)}: ${meta.rides} synthetic rides`)
}
console.log('SYNTHETIC DATA: for exercising the pipeline only. Not a score.')
