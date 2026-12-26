/**
 * Which service a pasted track link belongs to. Pure and safe in the
 * browser: the result form uses it for its hint, the server to decide what
 * can be fetched. See docs/finish-validator.md, "Track links".
 */

export type TrackLinkProvider =
  | 'ridewithgps_trip'
  | 'ridewithgps_route'
  | 'strava_activity'
  | 'strava_short'
  | 'garmin'
  | 'komoot'
  | 'other'

export interface TrackLink {
  provider: TrackLinkProvider
  id?: string
}

export function parseTrackUrl(input: string): URL | null {
  const trimmed = (input ?? '').trim()
  if (!trimmed) return null
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

const hostIs = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`)

/** Which service a pasted link belongs to. Anything unrecognised is `other`. */
export function classifyTrackLink(input: string): TrackLink {
  const url = parseTrackUrl(input)
  if (!url) return { provider: 'other' }
  const host = url.hostname.toLowerCase()
  const path = url.pathname

  if (hostIs(host, 'ridewithgps.com')) {
    const trip = /^\/trips\/(\d+)/.exec(path)
    if (trip) return { provider: 'ridewithgps_trip', id: trip[1] }
    const route = /^\/(?:routes|ambassador_routes)\/(\d+)/.exec(path)
    if (route) return { provider: 'ridewithgps_route', id: route[1] }
    return { provider: 'other' }
  }
  if (host === 'strava.app.link') return { provider: 'strava_short' }
  if (hostIs(host, 'strava.com')) {
    const activity = /^\/activities\/(\d+)/.exec(path)
    return activity ? { provider: 'strava_activity', id: activity[1] } : { provider: 'other' }
  }
  if (hostIs(host, 'garmin.com')) {
    const activity = /\/activity\/(\d+)/.exec(path)
    return activity ? { provider: 'garmin', id: activity[1] } : { provider: 'garmin' }
  }
  if (/(^|\.)komoot\.[a-z.]+$/.test(host)) {
    const tour = /\/tour\/(\d+)/.exec(path)
    return tour ? { provider: 'komoot', id: tour[1] } : { provider: 'komoot' }
  }
  return { provider: 'other' }
}

/** Services whose points sit behind the rider's login, by the name an organizer knows them by. */
export const BEHIND_LOGIN: Partial<Record<TrackLinkProvider, string>> = {
  strava_activity: 'Strava',
  strava_short: 'Strava',
  garmin: 'Garmin Connect',
  komoot: 'Komoot',
}

/** True when a link's points cannot be read without the rider's own login. */
export function isLoginOnlyTrackLink(input: string): boolean {
  return classifyTrackLink(input).provider in BEHIND_LOGIN
}
