// brmTimes.ts — ACP/BRM control times with 1200/1300 support

export type NominalDistance = 200 | 300 | 400 | 600 | 1000 | 1200 | 1300

export const TORONTO_TZ = 'America/Toronto'

/**
 * Create a Date object representing a specific local time in Toronto.
 * This ensures that formatting with Toronto timezone will show the intended time,
 * regardless of what timezone the server is running in.
 */
export function createTorontoDate(
  year: number,
  month: number, // 0-indexed (January = 0)
  day: number,
  hour: number,
  minute: number
): Date {
  // hourCycle 'h23', never hour12: false — the latter can yield hour "24"
  // at midnight on some ICU builds.
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: TORONTO_TZ,
    hour: 'numeric',
    hourCycle: 'h23',
  })
  // Hours Toronto is behind UTC at an instant (4 in summer, 5 in winter).
  const offsetHoursAt = (instant: Date) =>
    (instant.getUTCHours() - parseInt(formatter.format(instant), 10) + 24) % 24

  // First guess with the offset at noon UTC of the target day, then correct
  // with the offset in force at that guess. They differ only for a time
  // before the 2 am clock change on the two days a year the clocks move:
  // a 01:00 start on the spring-forward day is still on standard time.
  const noonOffset = offsetHoursAt(new Date(Date.UTC(year, month, day, 12, 0, 0)))
  const guess = new Date(Date.UTC(year, month, day, hour + noonOffset, minute, 0, 0))
  const offsetHours = offsetHoursAt(guess)

  // Create the date in UTC, adjusted so that when viewed in Toronto timezone
  // it shows the intended local time
  return new Date(Date.UTC(year, month, day, hour + offsetHours, minute, 0, 0))
}

export type Options = {
  /** Truncate distances to whole km before computing. Default: true */
  truncateKm?: boolean
}

export const FINISH_LIMITS_MIN: Record<NominalDistance, number> = {
  200: 13 * 60 + 30,
  300: 20 * 60,
  400: 27 * 60,
  600: 40 * 60,
  1000: 75 * 60,
  1200: 90 * 60,
  1300: 108 * 60 + 20, // 108h 20m
}

// Opening speeds by segment (km/h)
const OPEN_SEGMENTS = [
  { upToKm: 200, v: 34 },
  { upToKm: 400, v: 32 },
  { upToKm: 600, v: 30 },
  { upToKm: 1000, v: 28 },
  { upToKm: 1300, v: 26 },
] as const

/**
 * Closing time in hours for distance d (km):
 *  - 0 km (start): 1 hour
 *  - 1–60 km: 1 hour + d / 20 km/h
 *  - 60–600 km: 15 km/h (continuous with the previous band: 4h at 60 km)
 *  - 600–1000 km: 11.428 km/h
 *  - 1000–1300 km: 13.333 km/h
 */
export function closeHours(d: number): number {
  if (d <= 0) return 1 // 1 hour for start control (km 0)

  // 1–60 km at 1h + 20 km/h
  if (d <= 60) return 1 + d / 20

  let h = 4 // 1 + 60/20, matching the 60 km at 15 km/h band boundary
  let remaining = d - 60

  // 60–600 at 15 km/h
  const span1 = Math.min(remaining, 540)
  h += span1 / 15
  remaining -= span1
  if (remaining <= 0) return h

  // 600–1000 at 11.428 km/h
  const span2 = Math.min(remaining, 400) // up to 400 km in this band
  h += span2 / 11.428
  remaining -= span2
  if (remaining <= 0) return h

  // 1000–1300 at 13.333 km/h
  h += remaining / 13.333
  return h
}

function openHours(d: number): number {
  let remaining = d
  let hours = 0
  let lastEdge = 0
  for (const seg of OPEN_SEGMENTS) {
    const span = Math.max(0, Math.min(remaining, seg.upToKm - lastEdge))
    if (span > 0) {
      hours += span / seg.v
      remaining -= span
      lastEdge = seg.upToKm
    }
    if (remaining <= 0) break
  }
  // Past the last band the final speed carries on, so controls beyond
  // 1300 km keep opening later instead of all opening at the 1300 km time.
  if (remaining > 0) hours += remaining / OPEN_SEGMENTS[OPEN_SEGMENTS.length - 1].v
  return hours
}

/**
 * Shortest route held to the long-event rule. The banded table ends at
 * 1300 km, and a route measured a little over that is still a 1300.
 */
const LONG_EVENT_MIN_KM = 1400

/** Overall average a long event must hold (km/h). */
const LONG_EVENT_MIN_AVERAGE_KMH = 12

/**
 * Overall time limit in minutes. The nominal band sets it up to 1300 km;
 * events of 1400 km and up are held to a 12 km/h overall average of the route.
 */
export function overallLimitMinutes(nominalKm: NominalDistance, routeKm: number): number {
  if (routeKm >= LONG_EVENT_MIN_KM) {
    return Math.round((routeKm / LONG_EVENT_MIN_AVERAGE_KMH) * 60)
  }
  return FINISH_LIMITS_MIN[nominalKm]
}

function addMinutes(t: Date, minutes: number): Date {
  const d = new Date(t)
  d.setMinutes(d.getMinutes() + minutes)
  return d
}

/**
 * Compute opening & closing times for a control.
 * - Opening: 34/32/30/28/26 km/h by segment (to 1300)
 * - Closing: 1h + d/20 for first 60 km, then 15 km/h to 600, 11.428 to 1000, 13.333 to 1300
 * - Finish control is clamped to the overall limit: the nominal band up to
 *   1300 km, a 12 km/h overall average from 1400 km
 */
export function computeControlTimes(
  start: Date,
  controlKm: number,
  nominalKm: NominalDistance,
  routeKm?: number,
  opts: Options = {}
) {
  const { truncateKm = true } = opts

  const dCtrl = truncateKm ? Math.trunc(controlKm) : controlKm
  const dRoute = routeKm == null ? nominalKm : truncateKm ? Math.trunc(routeKm) : routeKm

  // Opening
  const openMin = Math.round(openHours(dCtrl) * 60)
  const openAt = addMinutes(start, openMin)

  // Closing
  let closeMin = Math.round(closeHours(dCtrl) * 60)

  // Finish detection should use the *route length* (actual if provided, else nominal),
  // but the cutoff must use the *nominal* distance.
  const isFinish = dCtrl >= dRoute - 1e-4
  if (isFinish) {
    closeMin = overallLimitMinutes(nominalKm, dRoute)
  }

  const closeAt = addMinutes(start, closeMin)
  return { openAt, closeAt, openMin, closeMin }
}

/**
 * Format minutes as HH:MM
 */
export function formatHM(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/**
 * Get the nominal BRM distance for a given actual distance
 */
export function getNominalDistance(distance: number): NominalDistance {
  if (distance <= 200) return 200
  if (distance <= 300) return 300
  if (distance <= 400) return 400
  if (distance <= 600) return 600
  if (distance <= 1000) return 1000
  if (distance <= 1200) return 1200
  return 1300
}

/** How far short of a band a measured route may fall and still count as it. */
const ROUTE_LENGTH_TOLERANCE_KM = 5

/**
 * The BRM category of a measured route length: the longest band the route
 * covers. A 204.6 km route is a 200, not a 300. Use this for lengths read
 * from a map, and `getNominalDistance` for a stored event distance, which is
 * already nominal.
 */
export function getNominalDistanceForRouteLength(routeKm: number): NominalDistance {
  const bands: NominalDistance[] = [1300, 1200, 1000, 600, 400, 300, 200]
  return bands.find((band) => routeKm >= band - ROUTE_LENGTH_TOLERANCE_KM) ?? 200
}

/**
 * Format a date/time for control card display
 * Returns format like "Thu 04:30" in Toronto timezone
 */
export function formatControlTime(date: Date): string {
  // Format day of week in Toronto timezone
  const day = date.toLocaleDateString('en-US', {
    weekday: 'short',
    timeZone: TORONTO_TZ,
  })

  // Format time in Toronto timezone (24-hour). hourCycle 'h23' (not
  // hour12: false) — hour12 resolves to the h24 cycle on some ICU builds,
  // rendering midnight as "24:19" on the server and "00:19" in the browser,
  // which caused hydration mismatches on the brevet card.
  const time = date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: TORONTO_TZ,
  })

  return `${day} ${time}`
}

/**
 * The Toronto calendar date of an instant as `YYYY-MM-DD` — the form
 * `events.event_date` and the other DATE columns are stored in, so it is
 * directly comparable in a query filter.
 */
export function torontoDateString(date: Date): string {
  return date.toLocaleDateString('en-CA', {
    timeZone: TORONTO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

/**
 * Format a date for card display (e.g., "Apr 18 2026") in Toronto timezone
 */
export function formatCardDate(date: Date): string {
  return date
    .toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      timeZone: TORONTO_TZ,
    })
    .replace(',', '')
}
