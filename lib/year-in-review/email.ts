/**
 * The year in review email: who gets one, what it says, and the query that
 * finds the riders. The sending script (scripts/send-year-in-review-emails.ts)
 * is a thin wrapper around these.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/supabase'
import { logError } from '@/lib/errors'
import { yearInReviewPath } from './link'
import { formatKm, seasonTotals } from './summary'

export interface SeasonRider {
  slug: string
  firstName: string
  /** Full name, as printed on the page. */
  name: string
  email: string | null
  rideCount: number
  totalKm: number
}

export interface Recipient {
  /** Lowercased and trimmed; the address the email goes to. */
  email: string
  riders: SeasonRider[]
}

export interface SkippedRider {
  rider: SeasonRider
  reason: string
}

const EMAIL_PATTERN = /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]+$/

/**
 * One recipient per distinct address. Riders who share an address are grouped
 * so the address gets one email. Riders with no usable address are skipped.
 * Recipients are ordered by address, and riders within one by slug.
 */
export function selectRecipients(rows: SeasonRider[]): {
  recipients: Recipient[]
  skipped: SkippedRider[]
} {
  const byEmail = new Map<string, SeasonRider[]>()
  const skipped: SkippedRider[] = []
  for (const rider of rows) {
    const email = rider.email?.trim().toLowerCase() ?? ''
    if (!email) {
      skipped.push({ rider, reason: rider.email === null ? 'no email on file' : 'blank email' })
      continue
    }
    if (!EMAIL_PATTERN.test(email)) {
      skipped.push({ rider, reason: `invalid email "${rider.email}"` })
      continue
    }
    byEmail.set(email, [...(byEmail.get(email) ?? []), rider])
  }
  const recipients = [...byEmail.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([email, riders]) => ({
      email,
      riders: [...riders].sort((a, b) => a.slug.localeCompare(b.slug)),
    }))
  skipped.sort((a, b) => a.rider.slug.localeCompare(b.rider.slug))
  return { recipients, skipped }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

/** `18 rides, 6,006 km`; `1 ride, 200 km`. */
export function formatTotals(rideCount: number, totalKm: number): string {
  return `${rideCount} ${rideCount === 1 ? 'ride' : 'rides'}, ${formatKm(totalKm)} km`
}

export function buildYearInReviewEmail(params: {
  year: number
  baseUrl: string
  riders: SeasonRider[]
}): { subject: string; text: string; html: string } {
  const { year, riders } = params
  const base = params.baseUrl.replace(/\/+$/, '')
  const entries = riders.map((r) => ({
    rider: r,
    totals: formatTotals(r.rideCount, r.totalKm),
    url: `${base}${yearInReviewPath(r.slug, year)}`,
  }))
  const subject = `Your ${year} season in review`
  const shared = entries.length > 1
  const share = shared
    ? 'Anyone with a link can see that page, so share a link only with people you want to see it.'
    : 'Anyone with this link can see the page, so share it only with people you want to see it.'

  const textBody = shared
    ? [
        `This address is on file for more than one rider. Here is each rider's ${year} season.`,
        ...entries.map((e) => `${e.rider.name}: ${e.totals}\n${e.url}`),
      ].join('\n\n')
    : `Your ${year} season: ${entries[0].totals}.\n\nYour page:\n${entries[0].url}`
  const greeting = shared ? 'Hello,' : `Hi ${entries[0].rider.firstName},`
  const text = `${greeting}\n\n${textBody}\n\n${share}\n\nRandonneurs Ontario\nhttps://www.randonneursontario.ca`

  const link = (url: string) =>
    `<a href="${escapeHtml(url)}" style="color: #0066cc;">${escapeHtml(url)}</a>`
  const htmlBody = shared
    ? `<p>This address is on file for more than one rider. Here is each rider's ${year} season.</p>\n` +
      entries
        .map(
          (e) =>
            `  <p><strong>${escapeHtml(e.rider.name)}</strong>: ${e.totals}<br>${link(e.url)}</p>`
        )
        .join('\n')
    : `<p>Your ${year} season: ${entries[0].totals}.</p>\n  <p>Your page:<br>${link(entries[0].url)}</p>`
  const htmlGreeting = shared ? 'Hello,' : `Hi ${escapeHtml(entries[0].rider.firstName)},`
  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <p>${htmlGreeting}</p>

  ${htmlBody}

  <p>${share}</p>

  <p>
    <strong>Randonneurs Ontario</strong><br>
    <a href="https://www.randonneursontario.ca" style="color: #0066cc;">randonneursontario.ca</a>
  </p>
</body>
</html>
  `.trim()

  return { subject, text, html }
}

const PAGE_SIZE = 1000

/**
 * Every rider with at least one finished result in the season, with the ride
 * count and total km the page shows. Hidden riders are included and membership
 * is not required: this feeds a private link, not a public list. Service role.
 */
export async function loadSeasonRiders(
  supabase: SupabaseClient<Database>,
  year: number
): Promise<SeasonRider[]> {
  const riders = new Map<
    string,
    {
      slug: string
      firstName: string
      name: string
      email: string | null
      rides: { distanceKm: number; minutes: null }[]
    }
  >()

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('results')
      .select(
        'id, rider_id, distance_km, events!inner ( event_type, distance_km ), riders!inner ( slug, first_name, last_name, email )'
      )
      .eq('season', year)
      .eq('status', 'finished')
      .order('id')
      .range(from, from + PAGE_SIZE - 1)
    if (error) {
      logError(error, { operation: 'loadSeasonRiders', context: { year } })
      throw new Error(`loadSeasonRiders failed: ${error.message}`)
    }
    for (const row of data ?? []) {
      const rider = row.riders
      const event = row.events
      if (!rider || !event) continue
      // Same rule as loadSeasonReview: a fleche uses the result's own distance.
      const distanceKm =
        event.event_type === 'fleche' && row.distance_km ? row.distance_km : event.distance_km
      let entry = riders.get(row.rider_id)
      if (!entry) {
        entry = {
          slug: rider.slug,
          firstName: rider.first_name,
          name: `${rider.first_name} ${rider.last_name}`.trim(),
          email: rider.email,
          rides: [],
        }
        riders.set(row.rider_id, entry)
      }
      entry.rides.push({ distanceKm, minutes: null })
    }
    if ((data?.length ?? 0) < PAGE_SIZE) break
  }

  return [...riders.values()]
    .map((r) => {
      const totals = seasonTotals(r.rides)
      return {
        slug: r.slug,
        firstName: r.firstName,
        name: r.name,
        email: r.email,
        rideCount: totals.rideCount,
        totalKm: totals.totalKm,
      }
    })
    .sort((a, b) => a.slug.localeCompare(b.slug))
}
