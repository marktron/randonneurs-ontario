/**
 * Builds the validator's `RideSpec` for an event from what the database and
 * RideWithGPS hold: start time, controls in ride order and the route line.
 *
 * `assembleRideSpec` is pure (rows and a line in, a spec or a plain reason
 * out). `loadRideSpecForEvent` does the reading and is server only.
 * See docs/finish-validator.md, "How results get checked".
 */
import { getSupabaseAdmin } from '@/lib/supabase-server'
import { logError } from '@/lib/errors'
import { fetchRwgpsRouteMap } from '@/lib/rwgps'
import { loadRwgpsControlsForEvent } from '@/lib/events/import-controls'
import { computeEventStart } from '@/lib/brevet-card'
import { controlWindowDistancesKm, cumulativeLegDistanceKm } from '@/lib/controlPoints'
import {
  getNominalDistance,
  getNominalDistanceForRouteLength,
  type NominalDistance,
} from '@/lib/brmTimes'
import { haversineMeters } from '@/lib/geo'
import { decodePolyline, sourceRefFor } from '@/lib/route-geometry'
import { buildRouteLine, routeForRide, routeLengthKm } from './route'
import type { RideSpec, RoutePoint, ValidatorControl } from './types'

/**
 * Whether rides under 200 km are checked. Off: the club has not settled a
 * time limit for them (issue #186), and the engine would hold them to the
 * 200 km limit of 13h30, which could pass a ride an organizer would refuse.
 * Turn on only once the engine is given the club's limit for short rides.
 */
export const CHECK_RIDES_UNDER_200_KM = false

/** Precision of a full RideWithGPS track and of the simplified stored line, metres. */
export const RWGPS_ROUTE_PRECISION_M = 0
export const STORED_ROUTE_PRECISION_M = 400

/** How long one RideWithGPS request may take before the stored line is used instead. */
export const RWGPS_TIMEOUT_MS = 12_000

/** Check-in radius for a control that has none stored. Matches the `event_controls.radius_m` default. */
const DEFAULT_RADIUS_M = 500
/** A route this much shorter than the event's distance is the wrong route. */
const ROUTE_SHORT_TOLERANCE_KM = 5
/** Controls may sit this far past the end of the line (rounding, a finish beside the track's end). */
const CONTROL_PAST_END_TOLERANCE_KM = 2
/** Consecutive legs of a collection must meet within this distance. */
const LEG_JOIN_TOLERANCE_M = 2000

export type RouteSource = 'rwgps' | 'stored_geometry'
export type ControlsSource = 'event_controls' | 'rwgps' | 'none'

export type RideSpecResult =
  | {
      ok: true
      spec: RideSpec
      routeSource: RouteSource
      eventType: string
      /** Where the controls came from: saved on the event, read live from RideWithGPS, or none at all. */
      controlsSource: ControlsSource
      /** `sourceRefFor` of the event's route, e.g. `route:4711`: which RideWithGPS object was read. */
      routeRef: string | null
    }
  | { ok: false; reason: string }

/** The `events` columns the spec is built from. */
export interface RideSpecEvent {
  event_date: string
  start_time: string | null
  distance_km: number
  event_type: string
  direction: string
  start_offset_km: number | null
}

/** One control, already in ride order (see `loadRideSpecForEvent`). */
export interface RideSpecControl {
  id?: string
  name: string
  distance_km: number
  lat: number | null
  lng: number | null
  radius_m?: number | null
  leg_rwgps_id?: string | null
  leg_name?: string | null
}

/** A bare line, or one that already carries RideWithGPS's own distances. */
export type LinePoint = { lat: number; lng: number; km?: number }

export interface RouteLeg {
  rwgpsId: string
  points: LinePoint[]
}

export interface AssembleRideSpecInput {
  event: RideSpecEvent
  /** Controls in ride order: reversed and re-based for an alternate start already. */
  controls: RideSpecControl[]
  /**
   * The route as posted (before reversing or re-basing): one line, or the
   * legs of a collection in ride order.
   */
  route:
    | { kind: 'single'; points: LinePoint[]; totalKm?: number | null }
    | { kind: 'legs'; legs: RouteLeg[] }
  routePrecisionM: number
  submittedElapsedMin?: number | null
  /** The rider's approved pre-ride start, when they did not start with the event. */
  startOverride?: { date: string; time: string | null } | null
}

export type AssembleRideSpecResult = { ok: true; spec: RideSpec } | { ok: false; reason: string }

const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason })

const km1 = (km: number) => (Math.round(km * 10) / 10).toFixed(1)

function usable(p: LinePoint): boolean {
  return (
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lng) <= 180
  )
}

/**
 * A line with distances. RideWithGPS's own distances are kept when every
 * point has one and they never run backwards, because the controls are
 * measured in the same units; otherwise distances are measured here.
 */
function toRouteLine(points: LinePoint[], totalKm?: number | null): RoutePoint[] {
  const pts = points.filter(usable)
  let ownKm = pts.length >= 2 && pts.every((p) => typeof p.km === 'number' && Number.isFinite(p.km))
  if (ownKm) {
    for (let i = 1; i < pts.length; i++) {
      if ((pts[i].km as number) < (pts[i - 1].km as number)) {
        ownKm = false
        break
      }
    }
  }
  if (ownKm && (pts[pts.length - 1].km as number) > (pts[0].km as number)) {
    const first = pts[0].km as number
    return pts.map((p) => ({ lat: p.lat, lng: p.lng, km: (p.km as number) - first }))
  }
  return buildRouteLine(pts, totalKm)
}

function scaleLine(line: RoutePoint[], from: number, to: number, startKm: number): RoutePoint[] {
  const ratio = from > 0 ? to / from : 1
  return line.map((p) => ({ lat: p.lat, lng: p.lng, km: startKm + p.km * ratio }))
}

/**
 * The legs of a collection as one line, and its controls at their distance
 * from the event's start. Every leg's line is fitted to the span its controls
 * give it, so a control's distance on the line is the distance its window is
 * computed from on the brevet card (`cumulativeLegDistanceKm`).
 */
function assembleLegs(
  controls: RideSpecControl[],
  legs: RouteLeg[]
): { ok: true; line: RoutePoint[]; controlKm: number[] } | { ok: false; reason: string } {
  if (controls.length === 0) {
    return fail(
      'This event runs over several RideWithGPS routes and has no controls saved, so the order of its legs is not known. Import the controls leg by leg, then check again.'
    )
  }
  const cumulative = cumulativeLegDistanceKm(
    controls.map((c) => ({
      distanceKm: Number(c.distance_km),
      legRwgpsId: c.leg_rwgps_id ?? null,
      legName: c.leg_name ?? null,
    }))
  )
  if (!cumulative) {
    return fail(
      'This event runs over several RideWithGPS routes, but not every control says which leg it belongs to. Re-import the controls leg by leg, then check again.'
    )
  }

  // Leg order is the order the legs first appear in the controls.
  const spans: { id: string; first: number; last: number }[] = []
  controls.forEach((c, i) => {
    const id = c.leg_rwgps_id as string
    const current = spans[spans.length - 1]
    if (current && current.id === id) {
      current.last = i
      return
    }
    spans.push({ id, first: i, last: i })
  })
  if (new Set(spans.map((s) => s.id)).size !== spans.length) {
    return fail(
      'The controls of this multi-leg event are not grouped by leg, so the legs cannot be put in order. Re-import the controls leg by leg, then check again.'
    )
  }

  const line: RoutePoint[] = []
  let offset = 0
  for (let n = 0; n < spans.length; n++) {
    const span = spans[n]
    const legNo = n + 1
    const leg = legs.find((l) => l.rwgpsId === span.id)
    const legLine = leg ? toRouteLine(leg.points) : []
    const legKm = routeLengthKm(legLine)
    if (legLine.length < 2 || legKm <= 0) {
      return fail(
        `The route line of leg ${legNo} of this event could not be read from RideWithGPS.`
      )
    }
    // Stored distances restart at 0 on each leg. Older rows that already hold
    // distances from the event's start cannot be told apart safely.
    const local = controls.slice(span.first, span.last + 1).map((c) => Number(c.distance_km))
    const restarted = cumulative[span.first] - local[0]
    if (Math.abs(restarted - offset) > 0.05) {
      return fail(
        `The controls of leg ${legNo} do not measure their distances from the start of that leg, so they cannot be matched to its route. Re-import the controls leg by leg, then check again.`
      )
    }
    const lastLocal = Math.max(...local)
    const tolerance = Math.max(1.5, legKm * 0.02)
    if (Math.abs(lastLocal - legKm) > tolerance) {
      return fail(
        `Leg ${legNo} is ${km1(legKm)} km long on RideWithGPS, but its last control is at ${km1(lastLocal)} km. The controls and the route of that leg do not match.`
      )
    }
    if (line.length > 0) {
      const prev = line[line.length - 1]
      const gapM = haversineMeters(prev.lat, prev.lng, legLine[0].lat, legLine[0].lng)
      if (gapM > LEG_JOIN_TOLERANCE_M) {
        return fail(
          `Leg ${legNo} starts ${km1(gapM / 1000)} km from where leg ${legNo - 1} ends, so the legs do not form one route.`
        )
      }
    }
    for (const p of scaleLine(legLine, legKm, lastLocal, offset)) line.push(p)
    offset = Math.max(...cumulative.slice(span.first, span.last + 1))
  }
  return { ok: true, line, controlKm: cumulative }
}

/** Why this event cannot be checked whatever its route, or null. Needs no route or controls. */
function eventRefusal(
  event: RideSpecEvent,
  startOverride: AssembleRideSpecInput['startOverride']
): string | null {
  if (event.event_type === 'fleche') {
    return 'A flèche is a team ride on the team’s own route with its own rules, so it is not checked automatically.'
  }
  const startDate = startOverride ? startOverride.date : event.event_date
  const startTime = startOverride ? startOverride.time : event.start_time
  if (!startTime || !/^\d{1,2}:\d{2}/.test(startTime)) {
    return 'This event has no start time, so the control windows cannot be worked out. Set the start time on the event, then check again.'
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate ?? '')) {
    return 'This event has no date, so the control windows cannot be worked out.'
  }
  if (!Number.isFinite(computeEventStart(startDate, startTime).getTime())) {
    return 'The start date and time of this event could not be read.'
  }
  const distanceKm = Number(event.distance_km)
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    return 'This event has no distance, so its time limit is not known.'
  }
  if (distanceKm < 200 && !CHECK_RIDES_UNDER_200_KM) {
    return 'This ride is under 200 km. The club has not set a time limit for rides under 200 km, so it is not checked automatically.'
  }
  return null
}

/**
 * Rows and a line in, a `RideSpec` out, or the plain reason this ride cannot
 * be checked. Pure: no I/O.
 */
export function assembleRideSpec(input: AssembleRideSpecInput): AssembleRideSpecResult {
  const { event, controls } = input
  const override = input.startOverride ?? null
  const refusal = eventRefusal(event, override)
  if (refusal) return fail(refusal)
  const startAt = computeEventStart(
    override ? override.date : event.event_date,
    override ? override.time : event.start_time
  ).getTime()
  const distanceKm = Number(event.distance_km)

  const reversed = event.direction === 'reversed'
  const offsetKm = event.start_offset_km == null ? null : Number(event.start_offset_km)

  let posted: RoutePoint[]
  let controlKm: number[]
  if (input.route.kind === 'legs') {
    if (reversed || offsetKm != null) {
      return fail(
        'This event runs over several RideWithGPS routes and is ridden reversed or from another start. That combination is not checked automatically.'
      )
    }
    const joined = assembleLegs(controls, input.route.legs)
    if (!joined.ok) return joined
    posted = joined.line
    controlKm = joined.controlKm
  } else {
    posted = toRouteLine(input.route.points, input.route.totalKm)
    // The distance the brevet card computes each window from: stored as is,
    // or summed over the legs when every control is tagged with a leg.
    controlKm = controlWindowDistancesKm(
      controls.map((c) => ({
        distanceKm: Number(c.distance_km),
        legRwgpsId: c.leg_rwgps_id ?? null,
        legName: c.leg_name ?? null,
      }))
    )
    // The simplified stored line cuts corners, so it measures short. Stretch
    // it to the distance of the last control when that is plausibly the finish.
    if (input.routePrecisionM > 0 && controlKm.length > 0) {
      const lineKm = routeLengthKm(posted)
      const lastKm = Math.max(...controlKm)
      if (lineKm > 0 && lastKm >= lineKm && lastKm <= lineKm * 1.15) {
        posted = scaleLine(posted, lineKm, lastKm, 0)
      }
    }
  }

  const postedKm = routeLengthKm(posted)
  if (posted.length < 2 || postedKm <= 0) {
    return fail('The route of this event has no line to compare the ride with.')
  }
  if (offsetKm != null && offsetKm >= postedKm) {
    return fail(
      `The rider's start point is ${km1(offsetKm)} km along the route, but the route is only ${km1(postedKm)} km long. Set the start again on the event, then check again.`
    )
  }

  // Stored controls are already in ride order; the line has to follow.
  const route = routeForRide(posted, {
    direction: reversed ? 'reversed' : 'as_posted',
    startOffsetKm: offsetKm,
  })
  const routeKm = routeLengthKm(route)

  if (routeKm < distanceKm - ROUTE_SHORT_TOLERANCE_KM) {
    return fail(
      `The route line is ${km1(routeKm)} km long, but this is a ${distanceKm} km event. The route linked to the event looks like the wrong one.`
    )
  }
  if (routeKm > distanceKm * 1.25 + ROUTE_SHORT_TOLERANCE_KM) {
    return fail(
      `The route line is ${km1(routeKm)} km long, but this is a ${distanceKm} km event. The route linked to the event looks like the wrong one.`
    )
  }

  const specControls: ValidatorControl[] = []
  for (let i = 0; i < controls.length; i++) {
    const c = controls[i]
    const km = controlKm[i]
    if (!Number.isFinite(km) || km < 0) {
      return fail(`The control "${c.name}" has no distance, so its window cannot be worked out.`)
    }
    if (km > routeKm + CONTROL_PAST_END_TOLERANCE_KM) {
      return fail(
        `The control "${c.name}" is at ${km1(km)} km, but the route is only ${km1(routeKm)} km long. The controls and the route do not match.`
      )
    }
    const hasCoords =
      c.lat != null && c.lng != null && Number.isFinite(c.lat) && Number.isFinite(c.lng)
    const radius = Number(c.radius_m)
    specControls.push({
      ...(c.id ? { id: c.id } : {}),
      name: c.name,
      km: Math.min(km, routeKm),
      // Without coordinates the engine times the passage from the route line.
      lat: hasCoords ? (c.lat as number) : null,
      lng: hasCoords ? (c.lng as number) : null,
      radiusM: Number.isFinite(radius) && radius > 0 ? radius : DEFAULT_RADIUS_M,
    })
  }
  specControls.sort((a, b) => a.km - b.km)

  // The stored event distance is nominal, but a hand-entered 210 must not be
  // given the 300 km limit: take the stricter of the two readings.
  const fromEvent = getNominalDistance(distanceKm)
  const fromRoute = getNominalDistanceForRouteLength(routeKm)
  const nominalKm = Math.min(fromEvent, fromRoute) as NominalDistance

  return {
    ok: true,
    spec: {
      startAt,
      nominalKm,
      routeKm,
      route,
      controls: specControls,
      routePrecisionM: input.routePrecisionM,
      submittedElapsedMin: input.submittedElapsedMin ?? null,
    },
  }
}

// ============================================================================
// Loading
// ============================================================================

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`RideWithGPS took longer than ${ms} ms`)), ms)
  })
  try {
    return await Promise.race([work, timedOut])
  } finally {
    clearTimeout(timer)
  }
}

interface EventRow extends RideSpecEvent {
  id: string
  route_id: string | null
  routes: { id: string; rwgps_id: string | null; rwgps_collection_id: string | null } | null
}

interface ControlRow {
  id: string
  position: number
  name: string
  distance_km: number
  lat: number | null
  lng: number | null
  radius_m: number
  leg_rwgps_id: string | null
  leg_name: string | null
}

/** The full track from RideWithGPS, or null when it cannot be had (no credentials, an error, too slow). */
async function fetchFullLine(
  rwgpsId: string,
  eventId: string
): Promise<{ points: LinePoint[]; totalKm: number } | null> {
  try {
    const map = await withTimeout(fetchRwgpsRouteMap(rwgpsId), RWGPS_TIMEOUT_MS)
    if (map.points.length < 2) return null
    return { points: map.points, totalKm: map.totalKm }
  } catch (err) {
    logError(err, {
      operation: 'loadRideSpecForEvent.rwgps',
      context: { eventId, rwgpsId },
      skipSentry: true,
    })
    return null
  }
}

/**
 * Everything the validator needs to know about one event's ride.
 *
 * Controls come from `event_controls` in position order. Those rows are
 * already in ride order: both writers (the admin import and the permanent
 * registration import, `lib/events/import-controls.ts`) pass the posted
 * controls through `transformControlsForRide` before they are saved, so a
 * reversed or alternate-start ride's distances run from the ride's own start.
 * An event with none saved has its controls read live from RideWithGPS
 * through the same transform; a route with no controls marked at all is still
 * checked, on its start, its finish and the road between.
 *
 * The line is the full RideWithGPS track when it can be fetched, else the
 * simplified `route_geometries` line (one segment only).
 *
 * `riderId` applies that rider's approved pre-ride start, if they have one.
 * Never throws.
 */
export async function loadRideSpecForEvent(
  eventId: string,
  opts: { submittedElapsedMin?: number | null; riderId?: string | null } = {}
): Promise<RideSpecResult> {
  try {
    const supabase = getSupabaseAdmin()
    const { data: eventData, error: eventError } = await supabase
      .from('events')
      .select(
        'id, event_date, start_time, distance_km, event_type, direction, start_offset_km, route_id, routes (id, rwgps_id, rwgps_collection_id)'
      )
      .eq('id', eventId)
      .single()
    if (eventError || !eventData) return fail('The event of this result could not be found.')
    const event = eventData as unknown as EventRow

    let startOverride: AssembleRideSpecInput['startOverride'] = null
    if (opts.riderId) {
      const { data: registration, error: registrationError } = await supabase
        .from('registrations')
        .select('pre_ride_date, pre_ride_start_time')
        .eq('event_id', eventId)
        .eq('rider_id', opts.riderId)
        .maybeSingle()
      // Never fall back to the event's start on a failed read: a pre-ride
      // would be judged against the wrong clock.
      if (registrationError) {
        return fail(
          'Whether this rider has an approved pre-ride start could not be read, so the start of their clock is not known. Try again.'
        )
      }
      const pre = registration as {
        pre_ride_date: string | null
        pre_ride_start_time: string | null
      } | null
      if (pre?.pre_ride_date) {
        startOverride = { date: pre.pre_ride_date, time: pre.pre_ride_start_time }
      }
    }

    // Cheap refusals first, before anything is fetched.
    const refusal = eventRefusal(event, startOverride)
    if (refusal) return fail(refusal)

    if (!event.routes) {
      return fail(
        'This event has no route, so there is nothing to compare the ride with. Link the event to its route, then check again.'
      )
    }

    const { data: controlData, error: controlError } = await supabase
      .from('event_controls')
      .select('id, position, name, distance_km, lat, lng, radius_m, leg_rwgps_id, leg_name')
      .eq('event_id', eventId)
      .order('position', { ascending: true })
    if (controlError) return fail('The controls of this event could not be read. Try again.')
    let controls: RideSpecControl[] = (controlData ?? []) as unknown as ControlRow[]
    let controlsSource: ControlsSource = controls.length > 0 ? 'event_controls' : 'none'

    const { rwgps_id: rwgpsId, rwgps_collection_id: collectionId } = event.routes
    let route: AssembleRideSpecInput['route']
    let routeSource: RouteSource = 'rwgps'
    let routePrecisionM = RWGPS_ROUTE_PRECISION_M

    if (!rwgpsId && collectionId) {
      // A collection: one RideWithGPS route per leg, named by the controls.
      const legIds: string[] = []
      for (const c of controls) {
        if (c.leg_rwgps_id && !legIds.includes(c.leg_rwgps_id)) legIds.push(c.leg_rwgps_id)
      }
      if (legIds.length === 0) {
        return fail(
          'This event runs over several RideWithGPS routes and its controls do not say which leg they belong to. Import the controls leg by leg, then check again.'
        )
      }
      const legs: RouteLeg[] = []
      for (const id of legIds) {
        const line = await fetchFullLine(id, eventId)
        if (!line) {
          return fail(
            'This event runs over several RideWithGPS routes and one of them could not be fetched from RideWithGPS just now. Check again later.'
          )
        }
        legs.push({ rwgpsId: id, points: line.points })
      }
      route = { kind: 'legs', legs }
    } else if (rwgpsId) {
      const full = await fetchFullLine(rwgpsId, eventId)
      if (full) {
        route = { kind: 'single', points: full.points, totalKm: full.totalKm }
      } else {
        const { data: geometry } = await supabase
          .from('route_geometries')
          .select('source_ref, segments')
          .eq('route_id', event.routes.id)
          .maybeSingle()
        const stored = geometry as { source_ref: string; segments: unknown } | null
        const segments = Array.isArray(stored?.segments) ? (stored.segments as unknown[]) : []
        if (!stored || segments.length === 0) {
          return fail(
            'The route could not be fetched from RideWithGPS just now and no copy of its line is stored. Check again later.'
          )
        }
        if (stored.source_ref !== sourceRefFor(event.routes)) {
          return fail(
            'The route could not be fetched from RideWithGPS just now and the stored copy of its line is for an older route. Check again later.'
          )
        }
        if (segments.length !== 1 || typeof segments[0] !== 'string') {
          return fail(
            'The route could not be fetched from RideWithGPS just now and the stored copy of its line is in several pieces, which cannot be put in order safely. Check again later.'
          )
        }
        route = { kind: 'single', points: decodePolyline(segments[0]) }
        routeSource = 'stored_geometry'
        routePrecisionM = STORED_ROUTE_PRECISION_M
      }
    } else {
      return fail(
        'The route of this event has no RideWithGPS link, so there is no line to compare the ride with.'
      )
    }

    // No controls saved: read them from RideWithGPS as the import would.
    if (controls.length === 0 && rwgpsId) {
      try {
        const imported = await withTimeout(loadRwgpsControlsForEvent(eventId), RWGPS_TIMEOUT_MS)
        // The import could not place the rider's own start on today's route
        // (it has changed since they chose it), so these controls and the
        // line below would not be measured from the same point.
        if (imported.ok && imported.warning) {
          return fail(
            'This event has no controls saved, and the route has changed since the rider chose their start, so the controls cannot be worked out safely. Import the controls on the event and check them, then check again.'
          )
        }
        if (imported.ok && imported.controls.length > 0) {
          controls = imported.controls.map((c) => ({
            name: c.name,
            distance_km: c.distanceKm,
            lat: c.lat,
            lng: c.lng,
            radius_m: DEFAULT_RADIUS_M,
          }))
          controlsSource = 'rwgps'
        }
      } catch (err) {
        // A route with no controls marked is still judged on its start, its
        // finish and the road between. Any other failure is not "no controls".
        const message = err instanceof Error ? err.message : ''
        if (!message.startsWith('No control points found')) {
          return fail(
            'This event has no controls saved and they could not be read from RideWithGPS just now. Check again later.'
          )
        }
      }
    }
    if (controls.length === 0 && routeSource === 'stored_geometry') {
      return fail(
        'The route could not be fetched from RideWithGPS just now and this event has no controls saved, so there is too little to judge the ride on. Check again later.'
      )
    }

    const assembled = assembleRideSpec({
      event,
      controls,
      route,
      routePrecisionM,
      submittedElapsedMin: opts.submittedElapsedMin ?? null,
      startOverride,
    })
    if (!assembled.ok) return assembled
    return {
      ok: true,
      // No control list at all: the engine checks start, finish and road, and
      // never validates (`controls_unknown`).
      spec:
        controlsSource === 'none' ? { ...assembled.spec, controlsKnown: false } : assembled.spec,
      routeSource,
      eventType: event.event_type,
      controlsSource,
      routeRef: sourceRefFor(event.routes),
    }
  } catch (err) {
    logError(err, { operation: 'loadRideSpecForEvent', context: { eventId } })
    return fail('The ride could not be prepared for checking. Try again.')
  }
}
