import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  refreshRouteGeometry: vi.fn(),
  logError: vi.fn(),
  single: vi.fn(),
  eq: vi.fn(),
  select: vi.fn(),
}))

vi.mock('next/server', () => ({ after: mocks.after }))
vi.mock('@/lib/route-geometry/refresh', () => ({
  refreshRouteGeometry: mocks.refreshRouteGeometry,
}))
vi.mock('@/lib/errors', () => ({ logError: mocks.logError }))
vi.mock('@/lib/supabase-server', () => ({
  getSupabaseAdmin: () => ({ from: () => ({ select: mocks.select }) }),
}))

import { scheduleRouteGeometryRefresh } from '@/lib/route-geometry/schedule'

const route = { id: 'r1', rwgps_id: '111', rwgps_collection_id: null }

async function runScheduled() {
  const cb = mocks.after.mock.calls[0][0] as () => Promise<void>
  await cb()
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.select.mockReturnValue({ eq: mocks.eq })
  mocks.eq.mockReturnValue({ single: mocks.single })
  mocks.single.mockResolvedValue({ data: route, error: null })
  mocks.refreshRouteGeometry.mockResolvedValue({ status: 'unchanged' })
})

describe('scheduleRouteGeometryRefresh', () => {
  it('defers the work with after() instead of running it inline', () => {
    scheduleRouteGeometryRefresh('r1')
    expect(mocks.after).toHaveBeenCalledTimes(1)
    expect(mocks.refreshRouteGeometry).not.toHaveBeenCalled()
  })

  it('loads the route and refreshes without force', async () => {
    scheduleRouteGeometryRefresh('r1')
    await runScheduled()
    expect(mocks.select).toHaveBeenCalledWith('id, rwgps_id, rwgps_collection_id')
    expect(mocks.eq).toHaveBeenCalledWith('id', 'r1')
    expect(mocks.refreshRouteGeometry).toHaveBeenCalledTimes(1)
    const args = mocks.refreshRouteGeometry.mock.calls[0]
    expect(args[1]).toEqual(route)
    expect(args[2]?.force).toBeFalsy()
    expect(mocks.logError).not.toHaveBeenCalled()
  })

  it('logs a warning when the refresh fails', async () => {
    mocks.refreshRouteGeometry.mockResolvedValue({ status: 'failed', error: 'RWGPS 500' })
    scheduleRouteGeometryRefresh('r1')
    await runScheduled()
    expect(mocks.logError).toHaveBeenCalledTimes(1)
    expect(mocks.logError.mock.calls[0][1]).toMatchObject({ skipSentry: true })
  })

  it('swallows and logs a rejected refresh', async () => {
    mocks.refreshRouteGeometry.mockRejectedValue(new Error('boom'))
    scheduleRouteGeometryRefresh('r1')
    await expect(runScheduled()).resolves.toBeUndefined()
    expect(mocks.logError).toHaveBeenCalled()
  })

  it('does nothing when the route cannot be loaded', async () => {
    mocks.single.mockResolvedValue({ data: null, error: { message: 'gone' } })
    scheduleRouteGeometryRefresh('r1')
    await expect(runScheduled()).resolves.toBeUndefined()
    expect(mocks.refreshRouteGeometry).not.toHaveBeenCalled()
  })

  it('does not throw when after() itself throws (no request scope)', () => {
    mocks.after.mockImplementation(() => {
      throw new Error('outside a request scope')
    })
    expect(() => scheduleRouteGeometryRefresh('r1')).not.toThrow()
    expect(mocks.logError).toHaveBeenCalled()
  })
})
