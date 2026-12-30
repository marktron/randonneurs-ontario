/**
 * Shared shapes and validation for out-of-club rides (`external_results`).
 * No I/O, safe to import from client components. See docs/external-results.md.
 */

export const EXTERNAL_EVENT_TYPES = ['brevet', 'populaire', 'fleche', 'permanent'] as const
export type ExternalEventType = (typeof EXTERNAL_EVENT_TYPES)[number]

export const EXTERNAL_EVENT_TYPE_LABELS: Record<ExternalEventType, string> = {
  brevet: 'Brevet',
  populaire: 'Populaire',
  fleche: 'Flèche',
  permanent: 'Permanent',
}

/** What an admin enters, or an import produces, for one ride. */
export interface ExternalResultInput {
  /** `YYYY-MM-DD`. */
  rideDate: string
  organizer: string
  region?: string | null
  eventName: string
  eventType: ExternalEventType
  distanceKm: number
  /** `H:MM` or `HH:MM`, hours not capped at 24. Empty or null for none. */
  finishTime?: string | null
  homologationNumber?: string | null
}

/**
 * The same ride, trimmed and checked, in column terms. A type alias, not an
 * interface, so it is assignable to the JSON argument of the import RPC.
 */
export type ExternalResultColumns = {
  ride_date: string
  organizer: string
  region: string | null
  event_name: string
  event_type: ExternalEventType
  distance_km: number
  finish_time: string | null
  homologation_number: string | null
}

export type Validated = { ok: true; value: ExternalResultColumns } | { ok: false; error: string }

function isRealDate(value: string): boolean {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return false
  const [, y, m, d] = match.map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

/**
 * Check one ride against the same limits as the table's CHECK constraints, so
 * the admin gets a sentence instead of a constraint name. `today` is
 * `YYYY-MM-DD`; a ride cannot be dated after it.
 */
export function validateExternalResult(input: ExternalResultInput, today: string): Validated {
  const organizer = (input.organizer ?? '').trim()
  const eventName = (input.eventName ?? '').trim()
  const region = (input.region ?? '').trim() || null
  const homologation = (input.homologationNumber ?? '').trim() || null
  const time = (input.finishTime ?? '').trim()

  if (!isRealDate(input.rideDate)) return { ok: false, error: 'Enter the ride date' }
  if (input.rideDate > today) return { ok: false, error: 'The ride date is in the future' }
  if (!organizer) return { ok: false, error: 'Enter the organizing club' }
  if (organizer.length > 120) return { ok: false, error: 'The club name is too long' }
  if (region && region.length > 120) return { ok: false, error: 'The region is too long' }
  if (!eventName) return { ok: false, error: 'Enter the event name' }
  if (eventName.length > 160) return { ok: false, error: 'The event name is too long' }
  if (!EXTERNAL_EVENT_TYPES.includes(input.eventType)) {
    return { ok: false, error: 'Choose an event type' }
  }
  if (!Number.isInteger(input.distanceKm) || input.distanceKm < 1 || input.distanceKm > 5000) {
    return { ok: false, error: 'Enter the distance in whole km, 1 to 5000' }
  }
  if (homologation && homologation.length > 40) {
    return { ok: false, error: 'The certificate number is too long' }
  }

  let finishTime: string | null = null
  if (time) {
    const match = time.match(/^(\d{1,3}):([0-5]\d)$/)
    if (!match) return { ok: false, error: 'Enter the finish time as H:MM' }
    const hours = parseInt(match[1], 10)
    if (hours === 0 && match[2] === '00') return { ok: false, error: 'Enter the finish time' }
    if (hours >= 720) return { ok: false, error: 'The finish time is too long' }
    // Postgres reads `79:39:00` as an interval of 79 hours 39 minutes.
    finishTime = `${hours}:${match[2]}:00`
  }

  return {
    ok: true,
    value: {
      ride_date: input.rideDate,
      organizer,
      region,
      event_name: eventName,
      event_type: input.eventType,
      distance_km: input.distanceKm,
      finish_time: finishTime,
      homologation_number: homologation,
    },
  }
}

/** "Randonneurs USA · FL: Southern", or just the club when there is no region. */
export function clubLabel(organizer: string, region: string | null | undefined): string {
  return region ? `${organizer} · ${region}` : organizer
}
