import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  fetchRwgpsRouteLine: vi.fn(),
  fetchRwgpsCollection: vi.fn(),
}))
vi.mock('@/lib/rwgps', () => mocks)

import { refreshRouteGeometry } from '@/lib/route-geometry/refresh'
import { decodePolyline } from '@/lib/route-geometry/polyline'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/supabase'

// A wiggly line of n points, long enough to need more than 2 after simplifying
function line(n: number, lat0 = 43.0) {
  return Array.from({ length: n }, (_, i) => ({
    lat: lat0 + i * 0.001,
    lng: -81 + (i % 2 === 0 ? 0 : 0.01) + i * 0.001,
  }))
}

interface FakeOptions {
  stored?: { source_ref: string } | null
  readError?: string
  upsertError?: string
  deleteError?: string
}

function fakeClient(opts: FakeOptions = {}) {
  const upsert = vi
    .fn()
    .mockResolvedValue({ error: opts.upsertError ? { message: opts.upsertError } : null })
  const deleteEq = vi
    .fn()
    .mockResolvedValue({ error: opts.deleteError ? { message: opts.deleteError } : null })
  const maybeSingle = vi.fn().mockResolvedValue({
    data: opts.stored ?? null,
    error: opts.readError ? { message: opts.readError } : null,
  })
  const selectEq = vi.fn(() => ({ maybeSingle }))
  const from = vi.fn(() => ({
    select: vi.fn(() => ({ eq: selectEq })),
    upsert,
    delete: vi.fn(() => ({ eq: deleteEq })),
  }))
  return {
    client: { from } as unknown as SupabaseClient<Database>,
    upsert,
    deleteEq,
    maybeSingle,
  }
}

const plain = { id: 'r1', rwgps_id: '111', rwgps_collection_id: null }
const collection = { id: 'r2', rwgps_id: null, rwgps_collection_id: '999' }

beforeEach(() => {
  vi.clearAllMocks()
})

describe('refreshRouteGeometry', () => {
  it('upserts a plain route with one segment and reports sizes', async () => {
    mocks.fetchRwgpsRouteLine.mockResolvedValue({ points: line(50), locality: 'Paris' })
    const { client, upsert } = fakeClient()

    const result = await refreshRouteGeometry(client, plain)

    expect(mocks.fetchRwgpsRouteLine).toHaveBeenCalledTimes(1)
    expect(mocks.fetchRwgpsRouteLine).toHaveBeenCalledWith('111')
    expect(upsert).toHaveBeenCalledTimes(1)
    const [row, opts] = upsert.mock.calls[0]
    expect(opts).toEqual({ onConflict: 'route_id' })
    expect(row.route_id).toBe('r1')
    expect(row.source_ref).toBe('route:111')
    expect(row.segments).toHaveLength(1)
    expect(row.start_locality).toBe('Paris')
    expect(typeof row.fetched_at).toBe('string')
    expect(result.status).toBe('updated')
    if (result.status === 'updated') {
      expect(result.sourceRef).toBe('route:111')
      expect(result.locality).toBe('Paris')
      expect(result.pointsIn).toBe(50)
      expect(result.pointsOut).toBe(decodePolyline(row.segments[0]).length)
      expect(result.bytes).toBe(row.segments[0].length)
    }
  })

  it('returns unchanged without fetching when the stored ref matches', async () => {
    const { client, upsert } = fakeClient({ stored: { source_ref: 'route:111' } })
    const result = await refreshRouteGeometry(client, plain)
    expect(result).toEqual({ status: 'unchanged' })
    expect(mocks.fetchRwgpsRouteLine).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
  })

  it('refetches when the stored ref differs', async () => {
    mocks.fetchRwgpsRouteLine.mockResolvedValue({ points: line(10), locality: null })
    const { client, upsert } = fakeClient({ stored: { source_ref: 'route:OLD' } })
    const result = await refreshRouteGeometry(client, plain)
    expect(result.status).toBe('updated')
    expect(upsert).toHaveBeenCalled()
  })

  it('refetches a matching ref when forced, and skips the read', async () => {
    mocks.fetchRwgpsRouteLine.mockResolvedValue({ points: line(10), locality: null })
    const { client, maybeSingle } = fakeClient({ stored: { source_ref: 'route:111' } })
    const result = await refreshRouteGeometry(client, plain, { force: true })
    expect(result.status).toBe('updated')
    expect(maybeSingle).not.toHaveBeenCalled()
  })

  it('deletes the row when the route has no reference', async () => {
    const { client, deleteEq } = fakeClient()
    const result = await refreshRouteGeometry(client, {
      id: 'r3',
      rwgps_id: null,
      rwgps_collection_id: null,
    })
    expect(result).toEqual({ status: 'removed' })
    expect(deleteEq).toHaveBeenCalledWith('route_id', 'r3')
    expect(mocks.fetchRwgpsRouteLine).not.toHaveBeenCalled()
  })

  it('fetches each collection member in order and uses the first locality', async () => {
    mocks.fetchRwgpsCollection.mockResolvedValue({
      name: 'C',
      htmlUrl: 'x',
      routes: [{ id: 1 }, { id: 2 }, { id: 3 }],
    })
    mocks.fetchRwgpsRouteLine
      .mockResolvedValueOnce({ points: line(20, 43), locality: 'First' })
      .mockResolvedValueOnce({ points: line(20, 44), locality: 'Second' })
      .mockResolvedValueOnce({ points: line(20, 45), locality: 'Third' })
    const { client, upsert } = fakeClient()

    const result = await refreshRouteGeometry(client, collection)

    expect(mocks.fetchRwgpsCollection).toHaveBeenCalledWith('999')
    expect(mocks.fetchRwgpsRouteLine.mock.calls.map((c) => c[0])).toEqual(['1', '2', '3'])
    const [row] = upsert.mock.calls[0]
    expect(row.source_ref).toBe('collection:999')
    expect(row.segments).toHaveLength(3)
    expect(row.start_locality).toBe('First')
    expect(result.status).toBe('updated')
  })

  it('fails and stores nothing when the collection cannot be fetched', async () => {
    mocks.fetchRwgpsCollection.mockResolvedValue(null)
    const { client, upsert } = fakeClient()
    const result = await refreshRouteGeometry(client, collection)
    expect(result.status).toBe('failed')
    expect(upsert).not.toHaveBeenCalled()
  })

  it('fails and stores nothing when one collection member fails', async () => {
    mocks.fetchRwgpsCollection.mockResolvedValue({
      name: 'C',
      htmlUrl: 'x',
      routes: [{ id: 1 }, { id: 2 }],
    })
    mocks.fetchRwgpsRouteLine
      .mockResolvedValueOnce({ points: line(20), locality: null })
      .mockRejectedValueOnce(new Error('boom'))
    const { client, upsert } = fakeClient()
    const result = await refreshRouteGeometry(client, collection)
    expect(result).toEqual({ status: 'failed', error: 'boom' })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('fails when a collection member has no usable track', async () => {
    mocks.fetchRwgpsCollection.mockResolvedValue({
      name: 'C',
      htmlUrl: 'x',
      routes: [{ id: 1 }, { id: 2 }],
    })
    mocks.fetchRwgpsRouteLine
      .mockResolvedValueOnce({ points: line(20), locality: null })
      .mockResolvedValueOnce({ points: [], locality: null })
    const { client, upsert } = fakeClient()
    const result = await refreshRouteGeometry(client, collection)
    expect(result.status).toBe('failed')
    expect(upsert).not.toHaveBeenCalled()
  })

  it('fails when a plain route has no usable track', async () => {
    mocks.fetchRwgpsRouteLine.mockResolvedValue({ points: [], locality: null })
    const { client, upsert } = fakeClient()
    const result = await refreshRouteGeometry(client, plain)
    expect(result.status).toBe('failed')
    expect(upsert).not.toHaveBeenCalled()
  })

  it('turns a fetch error into failed without throwing', async () => {
    mocks.fetchRwgpsRouteLine.mockRejectedValue(new Error('Failed to fetch route: 500'))
    const { client } = fakeClient()
    await expect(refreshRouteGeometry(client, plain)).resolves.toEqual({
      status: 'failed',
      error: 'Failed to fetch route: 500',
    })
  })

  it('turns a database write error into failed', async () => {
    mocks.fetchRwgpsRouteLine.mockResolvedValue({ points: line(10), locality: null })
    const { client } = fakeClient({ upsertError: 'db down' })
    expect(await refreshRouteGeometry(client, plain)).toEqual({
      status: 'failed',
      error: 'db down',
    })
  })

  it('turns a database read or delete error into failed', async () => {
    expect(await refreshRouteGeometry(fakeClient({ readError: 'nope' }).client, plain)).toEqual({
      status: 'failed',
      error: 'nope',
    })
    expect(
      await refreshRouteGeometry(fakeClient({ deleteError: 'nodel' }).client, {
        id: 'r',
        rwgps_id: null,
        rwgps_collection_id: null,
      })
    ).toEqual({ status: 'failed', error: 'nodel' })
  })
})
