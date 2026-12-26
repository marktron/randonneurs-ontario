import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ParsedTrack, RideSpec, ValidationResult } from '@/lib/finish-validator/types'

// ============================================================================
// Supabase mock: thenable builder that records every call, plus storage.
// ============================================================================

interface Call {
  table: string
  ops: string[]
  payload?: unknown
  options?: unknown
}
const calls: Call[] = []
let resultRow: { data: unknown; error: unknown }
let upsertError: unknown = null

const mockFrom = vi.fn((table: string) => {
  const call: Call = { table, ops: [] }
  calls.push(call)
  const builder: Record<string, unknown> = {}
  for (const op of ['select', 'eq', 'single', 'delete']) {
    builder[op] = vi.fn(() => {
      call.ops.push(op)
      return builder
    })
  }
  for (const op of ['upsert', 'update', 'insert']) {
    builder[op] = vi.fn((payload: unknown, options?: unknown) => {
      call.ops.push(op)
      call.payload = payload
      call.options = options
      return builder
    })
  }
  builder.then = (resolve: (value: unknown) => unknown) => {
    let response: unknown = { data: null, error: null }
    if (table === 'results' && call.ops.includes('single')) response = resultRow
    if (table === 'result_track_checks' && call.ops.includes('upsert')) {
      // The database hands back what was written.
      response = upsertError
        ? { data: null, error: upsertError }
        : { data: call.payload, error: null }
    }
    return Promise.resolve(response).then(resolve)
  }
  return builder
})

const mockDownload = vi.fn()
const mockStorageFrom = vi.fn((_bucket: string) => ({ download: mockDownload }))

vi.mock('@/lib/supabase-server', () => ({
  getSupabaseAdmin: vi.fn(() => ({ from: mockFrom, storage: { from: mockStorageFrom } })),
}))

const mockParseTrackFile = vi.fn()
vi.mock('@/lib/finish-validator/parse-track', () => ({
  parseTrackFile: (...args: unknown[]) => mockParseTrackFile(...args),
}))

const mockFetchTrackFromLink = vi.fn()
vi.mock('@/lib/finish-validator/track-link', () => ({
  fetchTrackFromLink: (...args: unknown[]) => mockFetchTrackFromLink(...args),
}))

const mockLoadRideSpec = vi.fn()
vi.mock('@/lib/finish-validator/ride-spec', () => ({
  loadRideSpecForEvent: (...args: unknown[]) => mockLoadRideSpec(...args),
}))

const mockValidateRide = vi.fn()
vi.mock('@/lib/finish-validator/validate', () => ({
  VALIDATOR_VERSION: 'test-version',
  validateRide: (...args: unknown[]) => mockValidateRide(...args),
}))

const mockLogError = vi.fn()
vi.mock('@/lib/errors', () => ({ logError: (...args: unknown[]) => mockLogError(...args) }))

import {
  AUTO_FINALIZE_VALIDATED_RESULTS,
  checkResultTrack,
} from '@/lib/finish-validator/check-result'

// ============================================================================
// Fixtures
// ============================================================================

const FILE_PATH = 'event-1/rider-1/gpx-1.fit'

const track: ParsedTrack = {
  format: 'fit',
  kind: 'track',
  points: [{ lat: 43.7, lng: -79.4, t: 1 }],
  name: 'Morning ride',
  creator: 'Garmin Edge',
  warnings: ['The file has two sessions.'],
}

const spec = { startAt: 0, nominalKm: 200, controls: [] } as unknown as RideSpec

function validation(overrides: Partial<ValidationResult> = {}): ValidationResult {
  return {
    verdict: 'validated',
    summary: 'Validated: 204.5 km in 10:26, 5 of 5 controls in their windows',
    elapsedMin: 626,
    finishAt: 123,
    limitMin: 810,
    passages: [],
    exceptions: [],
    stats: {
      points: 1,
      timedPoints: 1,
      trackKm: 204,
      coveredKm: 204,
      routeKm: 204.5,
      maxOffRouteM: 20,
      longestSilenceMin: 1,
      firstPointAt: 1,
      lastPointAt: 2,
    },
    validatorVersion: 'test-version',
    ...overrides,
  }
}

function result(overrides: Record<string, unknown> = {}) {
  resultRow = {
    data: {
      id: 'result-1',
      event_id: 'event-1',
      rider_id: 'rider-1',
      finish_time: '10:30:00',
      gpx_file_path: FILE_PATH,
      gpx_url: null,
      ...overrides,
    },
    error: null,
  }
}

const upserted = () =>
  calls.find((c) => c.table === 'result_track_checks' && c.ops.includes('upsert'))
const stored = () => upserted()?.payload as Record<string, unknown>

beforeEach(() => {
  vi.clearAllMocks()
  calls.length = 0
  upsertError = null
  result()
  mockDownload.mockResolvedValue({
    data: { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer },
    error: null,
  })
  mockParseTrackFile.mockReturnValue(track)
  mockFetchTrackFromLink.mockResolvedValue({ ok: true, track })
  mockLoadRideSpec.mockResolvedValue({
    ok: true,
    spec,
    routeSource: 'rwgps',
    eventType: 'brevet',
    controlsSource: 'event_controls',
  })
  mockValidateRide.mockReturnValue(validation())
})

// ============================================================================
// Tests
// ============================================================================

describe('checkResultTrack', () => {
  it('checks the uploaded file and stores the whole verdict', async () => {
    const outcome = await checkResultTrack('result-1')

    expect(mockStorageFrom).toHaveBeenCalledWith('rider-submissions')
    expect(mockDownload).toHaveBeenCalledWith(FILE_PATH)
    const [bytes, name] = mockParseTrackFile.mock.calls[0]
    expect(Array.from(bytes as Uint8Array)).toEqual([1, 2, 3])
    expect(name).toBe(FILE_PATH)
    expect(mockFetchTrackFromLink).not.toHaveBeenCalled()
    expect(mockValidateRide).toHaveBeenCalledWith(track, spec)

    expect(upserted()?.options).toEqual({ onConflict: 'result_id' })
    expect(stored()).toMatchObject({
      result_id: 'result-1',
      verdict: 'validated',
      summary: 'Validated: 204.5 km in 10:26, 5 of 5 controls in their windows',
      elapsed_minutes: 626,
      source: 'file',
      track_ref: FILE_PATH,
      route_source: 'rwgps',
      validator_version: 'test-version',
    })
    expect(stored().report).toMatchObject({
      verdict: 'validated',
      elapsedMin: 626,
      limitMin: 810,
      track: {
        format: 'fit',
        name: 'Morning ride',
        creator: 'Garmin Edge',
        warnings: ['The file has two sessions.'],
      },
    })
    expect(typeof stored().checked_at).toBe('string')

    expect(outcome).toMatchObject({
      ok: true,
      check: {
        resultId: 'result-1',
        verdict: 'validated',
        elapsedMinutes: 626,
        source: 'file',
        trackRef: FILE_PATH,
      },
    })
  })

  it('stores what the ride was judged against, so a later change to the event shows', async () => {
    const judged = { ...spec, startAt: 1_781_348_400_000, controls: [{}, {}, {}] }
    mockLoadRideSpec.mockResolvedValue({
      ok: true,
      spec: judged,
      routeSource: 'rwgps',
      eventType: 'brevet',
      controlsSource: 'event_controls',
      routeRef: 'route:4711',
    })

    await checkResultTrack('result-1')

    expect((stored().report as { basis: unknown }).basis).toEqual({
      startAt: 1_781_348_400_000,
      savedControls: 3,
      routeRef: 'route:4711',
    })
  })

  it("passes the rider's typed time, in minutes, and the rider for a pre-ride start", async () => {
    await checkResultTrack('result-1')

    expect(mockLoadRideSpec).toHaveBeenCalledWith('event-1', {
      submittedElapsedMin: 630,
      riderId: 'rider-1',
    })
  })

  it('reads a finish time stored as an interval of more than a day', async () => {
    result({ finish_time: '1 day 02:15:00' })

    await checkResultTrack('result-1')

    expect(mockLoadRideSpec.mock.calls[0][1]).toMatchObject({ submittedElapsedMin: 1575 })
  })

  it('passes no typed time when the result has none', async () => {
    result({ finish_time: null })

    await checkResultTrack('result-1')

    expect(mockLoadRideSpec.mock.calls[0][1]).toMatchObject({ submittedElapsedMin: null })
  })

  it('prefers the uploaded file when the result also has a link', async () => {
    result({ gpx_url: 'https://www.strava.com/activities/1' })

    await checkResultTrack('result-1')

    expect(mockFetchTrackFromLink).not.toHaveBeenCalled()
    expect(stored()).toMatchObject({ source: 'file', track_ref: FILE_PATH })
  })

  it('fetches the link when there is no file', async () => {
    result({ gpx_file_path: null, gpx_url: 'https://ridewithgps.com/trips/123' })

    await checkResultTrack('result-1')

    expect(mockDownload).not.toHaveBeenCalled()
    expect(mockFetchTrackFromLink).toHaveBeenCalledWith('https://ridewithgps.com/trips/123')
    expect(stored()).toMatchObject({
      verdict: 'validated',
      source: 'link',
      track_ref: 'https://ridewithgps.com/trips/123',
    })
  })

  it('stores a review verdict with its exceptions', async () => {
    mockValidateRide.mockReturnValue(
      validation({
        verdict: 'review',
        summary: 'Needs review: 1 exception',
        exceptions: [
          {
            code: 'control_missed',
            severity: 'blocker',
            message: 'The track never reaches Midway.',
          },
        ],
      })
    )

    await checkResultTrack('result-1')

    expect(stored()).toMatchObject({ verdict: 'review', summary: 'Needs review: 1 exception' })
    expect((stored().report as ValidationResult).exceptions).toEqual([
      { code: 'control_missed', severity: 'blocker', message: 'The track never reaches Midway.' },
    ])
  })

  it('stores no elapsed time when the track shows no finish', async () => {
    mockValidateRide.mockReturnValue(validation({ verdict: 'review', elapsedMin: null }))

    await checkResultTrack('result-1')

    expect(stored().elapsed_minutes).toBeNull()
  })

  it("stores 'unavailable' with the reason when the link's points are behind a login", async () => {
    const reason =
      "The rider pasted a Strava link. Strava keeps the points of a ride behind the rider's login, so the ride cannot be checked from the link. Ask the rider to upload the GPX or FIT file of the ride instead."
    result({ gpx_file_path: null, gpx_url: 'https://www.strava.com/activities/1' })
    mockFetchTrackFromLink.mockResolvedValue({ ok: false, reason })

    const outcome = await checkResultTrack('result-1')

    expect(stored()).toMatchObject({
      verdict: 'unavailable',
      summary: reason,
      report: { reason },
      elapsed_minutes: null,
      source: 'link',
      track_ref: 'https://www.strava.com/activities/1',
      route_source: null,
      validator_version: 'test-version',
    })
    expect(outcome).toMatchObject({ ok: true, check: { verdict: 'unavailable' } })
    expect(mockValidateRide).not.toHaveBeenCalled()
    expect(mockLoadRideSpec).not.toHaveBeenCalled()
  })

  it("stores 'unreadable' with the parser's own sentence when the file cannot be read", async () => {
    mockParseTrackFile.mockImplementation(() => {
      throw new Error('This is a KML file, which cannot be checked.')
    })

    await checkResultTrack('result-1')

    expect(stored()).toMatchObject({
      verdict: 'unreadable',
      summary: 'This is a KML file, which cannot be checked.',
      report: { reason: 'This is a KML file, which cannot be checked.' },
      source: 'file',
      track_ref: FILE_PATH,
    })
    expect(mockValidateRide).not.toHaveBeenCalled()
  })

  it("stores the engine's own 'unreadable' verdict for a file with no times", async () => {
    mockValidateRide.mockReturnValue(
      validation({ verdict: 'unreadable', summary: 'The file has no times.', elapsedMin: null })
    )

    await checkResultTrack('result-1')

    expect(stored()).toMatchObject({ verdict: 'unreadable', summary: 'The file has no times.' })
  })

  it("stores 'unavailable' when the file cannot be opened from storage", async () => {
    mockDownload.mockResolvedValue({ data: null, error: { message: 'Object not found' } })

    await checkResultTrack('result-1')

    expect(stored()).toMatchObject({ verdict: 'unavailable', source: 'file' })
    expect(stored().summary).toMatch(/could not be opened from storage/)
    expect(mockParseTrackFile).not.toHaveBeenCalled()
  })

  it("stores 'unavailable' with the reason when the ride cannot be prepared", async () => {
    const reason = 'This event has no start time, so the control windows cannot be worked out.'
    mockLoadRideSpec.mockResolvedValue({ ok: false, reason })

    await checkResultTrack('result-1')

    expect(stored()).toMatchObject({ verdict: 'unavailable', summary: reason, report: { reason } })
    expect(mockValidateRide).not.toHaveBeenCalled()
  })

  it("stores 'unavailable', never a pass, when the engine throws", async () => {
    mockValidateRide.mockImplementation(() => {
      throw new Error('boom')
    })

    const outcome = await checkResultTrack('result-1')

    expect(stored()).toMatchObject({ verdict: 'unavailable', elapsed_minutes: null })
    expect(stored().summary).toMatch(/unexpected error, so this ride needs a person/)
    expect(outcome).toMatchObject({ ok: true, check: { verdict: 'unavailable' } })
    expect(mockLogError).toHaveBeenCalled()
  })

  it('removes an old check and stores nothing when the result has no track', async () => {
    result({ gpx_file_path: null, gpx_url: null })

    const outcome = await checkResultTrack('result-1')

    expect(outcome).toMatchObject({ ok: false, reason: 'no_track' })
    const removal = calls.find((c) => c.table === 'result_track_checks')
    expect(removal?.ops).toEqual(['delete', 'eq'])
    expect(upserted()).toBeUndefined()
  })

  it('reports a result that does not exist without storing anything', async () => {
    resultRow = { data: null, error: { code: 'PGRST116' } }

    const outcome = await checkResultTrack('missing')

    expect(outcome).toMatchObject({ ok: false, reason: 'result_not_found' })
    expect(calls.filter((c) => c.table === 'result_track_checks')).toEqual([])
  })

  it('reports a check that could not be saved, without throwing', async () => {
    upsertError = { code: '42501', message: 'permission denied' }

    const outcome = await checkResultTrack('result-1')

    expect(outcome).toMatchObject({ ok: false, reason: 'store_failed' })
    expect(mockLogError).toHaveBeenCalled()
  })

  it('never throws, even when the database client does', async () => {
    mockFrom.mockImplementationOnce(() => {
      throw new Error('connection refused')
    })

    await expect(checkResultTrack('result-1')).resolves.toMatchObject({
      ok: false,
      reason: 'store_failed',
    })
  })

  it.each([
    ['a clean ride', () => {}],
    [
      'a ride with exceptions',
      () => mockValidateRide.mockReturnValue(validation({ verdict: 'review' })),
    ],
    [
      'an unreadable file',
      () =>
        mockParseTrackFile.mockImplementation(() => {
          throw new Error('x')
        }),
    ],
  ])('never writes to the result itself: %s', async (_name, arrange) => {
    arrange()

    await checkResultTrack('result-1')

    // `results` is only ever read. Status and finish time stay the organizer's.
    const onResults = calls.filter((c) => c.table === 'results')
    expect(onResults).toHaveLength(1)
    expect(onResults[0].ops).toEqual(['select', 'eq', 'single'])
    const writes = calls.filter((c) =>
      c.ops.some((op) => ['update', 'insert', 'upsert', 'delete'].includes(op))
    )
    expect(writes.map((c) => c.table)).toEqual(['result_track_checks'])
  })

  it('keeps automatic finalising switched off', () => {
    expect(AUTO_FINALIZE_VALIDATED_RESULTS).toBe(false)
  })
})
