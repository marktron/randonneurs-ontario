import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  classifyTrackLink,
  fetchTrackFromLink,
  isLoginOnlyTrackLink,
  parseRwgpsTrip,
} from '@/lib/finish-validator/track-link'

const fetchMock = vi.fn()

function json(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

const tripBody = {
  name: 'Saturday 200',
  track_points: [
    { x: -79.4, y: 43.7, t: 1781348400, e: 120 },
    { x: -79.41, y: 43.71, t: 1781348460, e: 121.5 },
    { x: -79.42, y: 43.72, t: 1781348520 },
  ],
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('RWGPS_API_KEY', 'key-1')
  vi.stubEnv('RWGPS_AUTH_TOKEN', 'token-1')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('classifyTrackLink', () => {
  it.each([
    ['https://ridewithgps.com/trips/123456789', { provider: 'ridewithgps_trip', id: '123456789' }],
    ['ridewithgps.com/trips/42', { provider: 'ridewithgps_trip', id: '42' }],
    [
      'https://www.ridewithgps.com/trips/42?privacy_code=abc',
      { provider: 'ridewithgps_trip', id: '42' },
    ],
    ['https://ridewithgps.com/routes/47170397', { provider: 'ridewithgps_route', id: '47170397' }],
    ['https://ridewithgps.com/users/99', { provider: 'other' }],
    ['https://www.strava.com/activities/11223344', { provider: 'strava_activity', id: '11223344' }],
    [
      'https://strava.com/activities/11223344/overview',
      { provider: 'strava_activity', id: '11223344' },
    ],
    ['https://www.strava.com/routes/55', { provider: 'other' }],
    ['https://strava.app.link/AbCdEf', { provider: 'strava_short' }],
    ['https://connect.garmin.com/modern/activity/998877', { provider: 'garmin', id: '998877' }],
    ['https://connect.garmin.com/modern/course/5', { provider: 'garmin' }],
    ['https://www.komoot.com/tour/1234', { provider: 'komoot', id: '1234' }],
    ['https://www.komoot.de/tour/1234', { provider: 'komoot', id: '1234' }],
    ['https://example.com/my-ride.gpx', { provider: 'other' }],
    // A look-alike host is not the service.
    ['https://strava.com.evil.example/activities/1', { provider: 'other' }],
    ['https://notridewithgps.com/trips/1', { provider: 'other' }],
    ['not a link', { provider: 'other' }],
    ['', { provider: 'other' }],
    ['javascript:alert(1)', { provider: 'other' }],
  ])('%s', (url, expected) => {
    expect(classifyTrackLink(url)).toEqual(expected)
  })

  it('knows which links only a logged-in person can open', () => {
    expect(isLoginOnlyTrackLink('https://www.strava.com/activities/1')).toBe(true)
    expect(isLoginOnlyTrackLink('https://strava.app.link/x')).toBe(true)
    expect(isLoginOnlyTrackLink('https://connect.garmin.com/modern/activity/1')).toBe(true)
    expect(isLoginOnlyTrackLink('https://www.komoot.com/tour/1')).toBe(true)
    expect(isLoginOnlyTrackLink('https://ridewithgps.com/trips/1')).toBe(false)
    expect(isLoginOnlyTrackLink('https://example.com/ride.gpx')).toBe(false)
    expect(isLoginOnlyTrackLink('')).toBe(false)
  })
})

describe('parseRwgpsTrip', () => {
  it('reads points at the top level: x is longitude, y latitude, t seconds, e elevation', () => {
    const track = parseRwgpsTrip(tripBody)

    expect(track).toMatchObject({
      kind: 'track',
      name: 'Saturday 200',
      creator: 'RideWithGPS trip',
    })
    expect(track?.points).toEqual([
      { lat: 43.7, lng: -79.4, t: 1781348400000, ele: 120 },
      { lat: 43.71, lng: -79.41, t: 1781348460000, ele: 121.5 },
      { lat: 43.72, lng: -79.42, t: 1781348520000, ele: null },
    ])
  })

  it('reads the same points nested under `trip`', () => {
    const track = parseRwgpsTrip({ trip: tripBody })

    expect(track?.points).toHaveLength(3)
    expect(track?.name).toBe('Saturday 200')
  })

  it('drops points without usable coordinates', () => {
    const track = parseRwgpsTrip({
      track_points: [{ t: 1 }, { x: -79, y: 95, t: 2 }, { x: -79, y: 43, t: 3 }, null],
    })

    expect(track?.points).toEqual([{ lat: 43, lng: -79, t: 3000, ele: null }])
  })

  it('calls a trip with no times a planned line, not a recording', () => {
    const track = parseRwgpsTrip({ track_points: [{ x: -79, y: 43 }] })

    expect(track?.kind).toBe('route')
    expect(track?.points[0].t).toBeNull()
  })

  it('returns null for a body with no point list', () => {
    expect(parseRwgpsTrip({ trip: { name: 'x' } })).toBeNull()
    expect(parseRwgpsTrip(null)).toBeNull()
    expect(parseRwgpsTrip('nope')).toBeNull()
  })
})

describe('fetchTrackFromLink', () => {
  it('fetches a RideWithGPS trip through the API with the site credentials', async () => {
    fetchMock.mockResolvedValue(json({ trip: tripBody }))

    const result = await fetchTrackFromLink('https://ridewithgps.com/trips/123')

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.track.points).toHaveLength(3)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://ridewithgps.com/api/v1/trips/123.json')
    expect(init.headers).toMatchObject({
      'x-rwgps-api-key': 'key-1',
      'x-rwgps-auth-token': 'token-1',
    })
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('passes a privacy code from the link on to RideWithGPS', async () => {
    fetchMock.mockResolvedValue(json(tripBody))

    await fetchTrackFromLink('https://ridewithgps.com/trips/123?privacy_code=s3 cret')

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://ridewithgps.com/api/v1/trips/123.json?privacy_code=s3%20cret'
    )
  })

  it('falls back to the public address when the API refuses, and sends no credentials there', async () => {
    fetchMock.mockResolvedValueOnce(json(null, 403)).mockResolvedValueOnce(json(tripBody))

    const result = await fetchTrackFromLink('https://ridewithgps.com/trips/123')

    expect(result.ok).toBe(true)
    expect(fetchMock.mock.calls[1][0]).toBe('https://ridewithgps.com/trips/123.json')
    expect(fetchMock.mock.calls[1][1].headers).not.toHaveProperty('x-rwgps-api-key')
  })

  it('never follows a redirect with the site credentials attached', async () => {
    fetchMock.mockResolvedValueOnce(json(null, 403)).mockResolvedValueOnce(json(tripBody))

    await fetchTrackFromLink('https://ridewithgps.com/trips/123')

    expect(fetchMock.mock.calls[0][1].redirect).toBe('error')
    expect(fetchMock.mock.calls[1][1].redirect).toBe('follow')
  })

  it('does not read an answer too large to be a ride', async () => {
    const huge = {
      ...json({ trip: tripBody }),
      headers: new Headers({ 'content-length': String(200 * 1024 * 1024) }),
    }
    const read = vi.spyOn(huge, 'json')
    fetchMock.mockResolvedValue(huge)

    const result = await fetchTrackFromLink('https://ridewithgps.com/trips/123')

    expect(result.ok).toBe(false)
    expect(read).not.toHaveBeenCalled()
  })

  it('uses only the public address when the site has no credentials', async () => {
    vi.stubEnv('RWGPS_API_KEY', '')
    vi.stubEnv('RWGPS_AUTH_TOKEN', '')
    fetchMock.mockResolvedValue(json(tripBody))

    const result = await fetchTrackFromLink('https://ridewithgps.com/trips/123')

    expect(result.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('https://ridewithgps.com/trips/123.json')
  })

  it('gives a plain reason for a private trip', async () => {
    fetchMock.mockResolvedValue(json(null, 404))

    const result = await fetchTrackFromLink('https://ridewithgps.com/trips/123')

    expect(result).toEqual({
      ok: false,
      reason: expect.stringMatching(
        /private or has been deleted.*make the trip public.*GPX or FIT/
      ),
    })
  })

  it('gives a plain reason when RideWithGPS cannot be reached, and does not throw', async () => {
    fetchMock.mockRejectedValue(new Error('getaddrinfo ENOTFOUND'))

    const result = await fetchTrackFromLink('https://ridewithgps.com/trips/123')

    expect(result).toEqual({
      ok: false,
      reason: expect.stringMatching(/could not be reached.*check again later/i),
    })
  })

  it('gives a plain reason when the answer has no points in it', async () => {
    fetchMock.mockResolvedValue(json({ trip: { name: 'no points here' } }))

    const result = await fetchTrackFromLink('https://ridewithgps.com/trips/123')

    expect(result).toEqual({
      ok: false,
      reason: expect.stringMatching(/did not return the points/i),
    })
  })

  it('refuses a trip with an empty point list', async () => {
    fetchMock.mockResolvedValue(json({ track_points: [] }))

    const result = await fetchTrackFromLink('https://ridewithgps.com/trips/123')

    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/no recorded points/i) })
  })

  it('refuses a RideWithGPS route link: a plan is not a recording', async () => {
    const result = await fetchTrackFromLink('https://ridewithgps.com/routes/47170397')

    expect(result).toEqual({
      ok: false,
      reason: expect.stringMatching(/route is a plan, not a recording.*GPX or FIT/),
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['https://www.strava.com/activities/11223344', 'Strava'],
    ['https://strava.app.link/AbCdEf', 'Strava'],
    ['https://connect.garmin.com/modern/activity/998877', 'Garmin Connect'],
    ['https://www.komoot.com/tour/1234', 'Komoot'],
  ])('never fetches %s: its points are behind a login', async (url, service) => {
    const result = await fetchTrackFromLink(url)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toContain(`The rider pasted a ${service} link.`)
      expect(result.reason).toMatch(/behind the rider's login/)
      expect(result.reason).toMatch(/upload the GPX or FIT file/)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('never fetches an address it does not know', async () => {
    const result = await fetchTrackFromLink('http://169.254.169.254/latest/meta-data')

    expect(result).toEqual({
      ok: false,
      reason: expect.stringMatching(/not from a service the ride can be read from/),
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('gives a reason for something that is not a link at all', async () => {
    const result = await fetchTrackFromLink('   ')

    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/not a web address/) })
  })
})
