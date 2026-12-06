import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getTestSupabase, checked } from './helpers/supabase'
import { TORONTO_CHAPTER_ID } from './registration/helpers'

// refreshRouteGeometry against the real local database, with the two RWGPS
// fetchers mocked so no network call is made.

const mocks = vi.hoisted(() => ({
  fetchRwgpsRouteLine: vi.fn(),
  fetchRwgpsCollection: vi.fn(),
}))
vi.mock('@/lib/rwgps', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/rwgps')>()),
  fetchRwgpsRouteLine: mocks.fetchRwgpsRouteLine,
  fetchRwgpsCollection: mocks.fetchRwgpsCollection,
}))

import { refreshRouteGeometry } from '@/lib/route-geometry/refresh'
import type { Database } from '@/types/supabase'

const admin = getTestSupabase()
const db = admin as unknown as SupabaseClient<Database>

const ROUTE_ID = '00000000-3333-4000-a000-00000000f002'
const ROUTE_SLUG = 'inttest-route-geometry-refresh'

function line(n: number, lat0 = 43.0) {
  return Array.from({ length: n }, (_, i) => ({
    lat: lat0 + i * 0.001,
    lng: -81 + (i % 2 === 0 ? 0 : 0.01) + i * 0.001,
  }))
}

type Ref = { rwgps_id: string | null; rwgps_collection_id: string | null }
const route = (ref: Ref) => ({ id: ROUTE_ID, ...ref })

async function setRef(ref: Ref) {
  await checked(admin.from('routes').update(ref).eq('id', ROUTE_ID), 'set ref')
}

async function rows() {
  const data = await checked(
    admin.from('route_geometries').select('*').eq('route_id', ROUTE_ID),
    'read geometry'
  )
  return data ?? []
}

async function cleanup() {
  const { data } = await admin.from('routes').select('id').eq('slug', ROUTE_SLUG)
  const ids = [ROUTE_ID, ...(data ?? []).map((r) => r.id as string)]
  await admin.from('route_geometries').delete().in('route_id', ids)
  await admin.from('routes').delete().eq('slug', ROUTE_SLUG)
  await admin.from('routes').delete().eq('id', ROUTE_ID)
}

beforeEach(async () => {
  vi.clearAllMocks()
  mocks.fetchRwgpsRouteLine.mockResolvedValue({ points: line(40), locality: 'Test Town' })
  await cleanup()
  await checked(
    admin.from('routes').insert({
      id: ROUTE_ID,
      slug: ROUTE_SLUG,
      name: 'IntTest Route Geometry Refresh',
      chapter_id: TORONTO_CHAPTER_ID,
      distance_km: 200,
      is_active: true,
      rwgps_id: '111',
    }),
    'seed route'
  )
})

afterEach(async () => {
  await cleanup()
})

describe('refreshRouteGeometry (real DB)', () => {
  it('inserts a row on first refresh', async () => {
    const result = await refreshRouteGeometry(
      db,
      route({ rwgps_id: '111', rwgps_collection_id: null })
    )
    expect(result.status).toBe('updated')
    const data = await rows()
    expect(data).toHaveLength(1)
    expect(data[0].source_ref).toBe('route:111')
    expect(data[0].start_locality).toBe('Test Town')
    expect(data[0].segments).toHaveLength(1)
  })

  it('is unchanged on a second refresh with the same ref and calls no fetcher', async () => {
    const r = route({ rwgps_id: '111', rwgps_collection_id: null })
    await refreshRouteGeometry(db, r)
    vi.clearAllMocks()
    expect(await refreshRouteGeometry(db, r)).toEqual({ status: 'unchanged' })
    expect(mocks.fetchRwgpsRouteLine).not.toHaveBeenCalled()
    expect(mocks.fetchRwgpsCollection).not.toHaveBeenCalled()
  })

  it('replaces the row when the rwgps_id changes, keeping exactly one row', async () => {
    await refreshRouteGeometry(db, route({ rwgps_id: '111', rwgps_collection_id: null }))
    await setRef({ rwgps_id: '222', rwgps_collection_id: null })
    mocks.fetchRwgpsRouteLine.mockResolvedValue({ points: line(40, 44), locality: 'Elsewhere' })
    const result = await refreshRouteGeometry(
      db,
      route({ rwgps_id: '222', rwgps_collection_id: null })
    )
    expect(result.status).toBe('updated')
    const data = await rows()
    expect(data).toHaveLength(1)
    expect(data[0].source_ref).toBe('route:222')
    expect(data[0].start_locality).toBe('Elsewhere')
  })

  it('refetches with force even when the ref matches', async () => {
    const r = route({ rwgps_id: '111', rwgps_collection_id: null })
    await refreshRouteGeometry(db, r)
    vi.clearAllMocks()
    mocks.fetchRwgpsRouteLine.mockResolvedValue({ points: line(40), locality: 'Test Town' })
    const result = await refreshRouteGeometry(db, r, { force: true })
    expect(result.status).toBe('updated')
    expect(mocks.fetchRwgpsRouteLine).toHaveBeenCalledTimes(1)
    expect(await rows()).toHaveLength(1)
  })

  it('removes the row when the reference is cleared', async () => {
    await refreshRouteGeometry(db, route({ rwgps_id: '111', rwgps_collection_id: null }))
    await setRef({ rwgps_id: null, rwgps_collection_id: null })
    const result = await refreshRouteGeometry(
      db,
      route({ rwgps_id: null, rwgps_collection_id: null })
    )
    expect(result).toEqual({ status: 'removed' })
    expect(await rows()).toHaveLength(0)
  })

  it('leaves the old row intact when the fetch fails', async () => {
    await refreshRouteGeometry(db, route({ rwgps_id: '111', rwgps_collection_id: null }))
    const before = (await rows())[0]
    mocks.fetchRwgpsRouteLine.mockRejectedValue(new Error('RWGPS down'))
    const result = await refreshRouteGeometry(
      db,
      route({ rwgps_id: '111', rwgps_collection_id: null }),
      { force: true }
    )
    expect(result).toEqual({ status: 'failed', error: 'RWGPS down' })
    const after = await rows()
    expect(after).toHaveLength(1)
    expect(after[0]).toEqual(before)
  })

  it('stores one segment per member of a 3-member collection', async () => {
    await setRef({ rwgps_id: null, rwgps_collection_id: '999' })
    mocks.fetchRwgpsCollection.mockResolvedValue({
      name: 'C',
      htmlUrl: 'x',
      routes: [{ id: 1 }, { id: 2 }, { id: 3 }],
    })
    mocks.fetchRwgpsRouteLine
      .mockResolvedValueOnce({ points: line(30, 43), locality: 'First' })
      .mockResolvedValueOnce({ points: line(30, 44), locality: 'Second' })
      .mockResolvedValueOnce({ points: line(30, 45), locality: 'Third' })
    const result = await refreshRouteGeometry(
      db,
      route({ rwgps_id: null, rwgps_collection_id: '999' })
    )
    expect(result.status).toBe('updated')
    const data = await rows()
    expect(data).toHaveLength(1)
    expect(data[0].source_ref).toBe('collection:999')
    expect(data[0].segments).toHaveLength(3)
    expect(data[0].start_locality).toBe('First')
  })
})
