/**
 * Track links: what a rider pastes instead of uploading a file. Works out
 * which service a link belongs to and, where the points can be had without
 * the rider's own login, fetches them.
 *
 * `classifyTrackLink` lives in `track-link-kind.ts` (pure, safe in the
 * browser) and is re-exported here. `fetchTrackFromLink` calls RideWithGPS
 * and is server only. See docs/finish-validator.md, "Track links".
 */
import { rwgpsApiHeaders } from '@/lib/rwgps'
import { BEHIND_LOGIN, classifyTrackLink, parseTrackUrl } from './track-link-kind'
import type { ParsedTrack, TrackPoint } from './types'

export {
  classifyTrackLink,
  isLoginOnlyTrackLink,
  type TrackLink,
  type TrackLinkProvider,
} from './track-link-kind'

export type TrackLinkFetch = { ok: true; track: ParsedTrack } | { ok: false; reason: string }

/** How long RideWithGPS may take to answer. */
export const TRACK_LINK_TIMEOUT_MS = 10_000

/**
 * The largest answer that is read. A 1200 km trip recorded every second is
 * some 30 MB of JSON; anything far beyond that is not a ride.
 */
export const TRACK_LINK_MAX_BYTES = 80 * 1024 * 1024

const ASK_FOR_FILE = 'Ask the rider to upload the GPX or FIT file of the ride instead.'

interface RwgpsTripPoint {
  x?: number // lng
  y?: number // lat
  t?: number // epoch seconds
  e?: number // elevation, metres
}

/** Both shapes RideWithGPS answers with: the trip at the top, or under `trip`. */
function tripPoints(body: unknown): RwgpsTripPoint[] | null {
  if (!body || typeof body !== 'object') return null
  const top = body as { trip?: unknown; track_points?: unknown; name?: unknown }
  const trip = (top.trip && typeof top.trip === 'object' ? top.trip : top) as {
    track_points?: unknown
  }
  return Array.isArray(trip.track_points) ? (trip.track_points as RwgpsTripPoint[]) : null
}

function tripName(body: unknown): string | null {
  const top = body as { trip?: { name?: unknown }; name?: unknown }
  const name = top?.trip?.name ?? top?.name
  return typeof name === 'string' && name.trim() ? name.trim() : null
}

/** A RideWithGPS trip body as a track. Null when the body carries no point list. Pure. */
export function parseRwgpsTrip(body: unknown): ParsedTrack | null {
  const raw = tripPoints(body)
  if (!raw) return null
  const points: TrackPoint[] = []
  let timed = 0
  for (const p of raw) {
    if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') continue
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
    if (Math.abs(p.y) > 90 || Math.abs(p.x) > 180) continue
    const t = typeof p.t === 'number' && Number.isFinite(p.t) && p.t > 0 ? p.t * 1000 : null
    if (t !== null) timed++
    points.push({
      lat: p.y,
      lng: p.x,
      t,
      ele: typeof p.e === 'number' && Number.isFinite(p.e) ? p.e : null,
    })
  }
  return {
    // RideWithGPS serves the trip as JSON; GPX is the nearest of the three formats.
    format: 'gpx',
    kind: timed > 0 ? 'track' : 'route',
    points,
    name: tripName(body),
    creator: 'RideWithGPS trip',
    warnings: [],
  }
}

async function getJson(
  url: string,
  headers: Record<string, string>
): Promise<{ status: number; body: unknown } | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TRACK_LINK_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', ...headers },
      signal: controller.signal,
      cache: 'no-store',
      // The site's credentials travel in custom headers, which a redirect
      // would carry to wherever it points. The API does not redirect.
      redirect: Object.keys(headers).length > 0 ? 'error' : 'follow',
    })
    if (!response.ok) return { status: response.status, body: null }
    const declared = Number(response.headers?.get('content-length') ?? 0)
    if (declared > TRACK_LINK_MAX_BYTES) return { status: response.status, body: null }
    return { status: response.status, body: await response.json().catch(() => null) }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function fetchRwgpsTrip(id: string, privacyCode: string | null): Promise<TrackLinkFetch> {
  const query = privacyCode ? `?privacy_code=${encodeURIComponent(privacyCode)}` : ''
  const attempts: { url: string; headers: Record<string, string> }[] = []
  try {
    attempts.push({
      url: `https://ridewithgps.com/api/v1/trips/${id}.json${query}`,
      headers: rwgpsApiHeaders(),
    })
  } catch {
    // No API credentials on this deployment: the public address still serves public trips.
  }
  attempts.push({ url: `https://ridewithgps.com/trips/${id}.json${query}`, headers: {} })

  let refused = false
  let reached = false
  for (const attempt of attempts) {
    const answer = await getJson(attempt.url, attempt.headers)
    if (!answer) continue
    reached = true
    if (answer.status === 401 || answer.status === 403 || answer.status === 404) {
      refused = true
      continue
    }
    const track = answer.body ? parseRwgpsTrip(answer.body) : null
    if (!track) continue
    if (track.points.length === 0) {
      return {
        ok: false,
        reason: `The RideWithGPS trip has no recorded points. ${ASK_FOR_FILE}`,
      }
    }
    return { ok: true, track }
  }
  if (refused) {
    return {
      ok: false,
      reason: `The RideWithGPS trip is private or has been deleted, so its points cannot be read. Ask the rider to make the trip public, or to upload the GPX or FIT file of the ride instead.`,
    }
  }
  if (!reached) {
    return {
      ok: false,
      reason: 'RideWithGPS could not be reached to read the trip. Check again later.',
    }
  }
  return {
    ok: false,
    reason: `RideWithGPS did not return the points of this trip. Check again later, or ask the rider to upload the GPX or FIT file of the ride.`,
  }
}

/**
 * The recording behind a pasted link, or the plain reason it cannot be had.
 * Only RideWithGPS trips are fetched. Strava, Garmin Connect and Komoot keep
 * the points behind the rider's login and are never scraped. Never throws.
 */
export async function fetchTrackFromLink(input: string): Promise<TrackLinkFetch> {
  try {
    const url = parseTrackUrl(input)
    if (!url) {
      return {
        ok: false,
        reason: `The link the rider pasted is not a web address. ${ASK_FOR_FILE}`,
      }
    }
    const link = classifyTrackLink(input)
    const service = BEHIND_LOGIN[link.provider]
    if (service) {
      return {
        ok: false,
        reason: `The rider pasted a ${service} link. ${service} keeps the points of a ride behind the rider's login, so the ride cannot be checked from the link. ${ASK_FOR_FILE}`,
      }
    }
    if (link.provider === 'ridewithgps_route') {
      return {
        ok: false,
        reason: `The rider pasted a RideWithGPS route link. A route is a plan, not a recording of a ride. ${ASK_FOR_FILE}`,
      }
    }
    if (link.provider === 'ridewithgps_trip' && link.id) {
      return await fetchRwgpsTrip(link.id, url.searchParams.get('privacy_code'))
    }
    return {
      ok: false,
      reason: `The link the rider pasted is not from a service the ride can be read from. ${ASK_FOR_FILE}`,
    }
  } catch {
    return { ok: false, reason: `The link could not be read. ${ASK_FOR_FILE}` }
  }
}
