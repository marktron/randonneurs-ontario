import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { getTestSupabase, checked } from './helpers/supabase'
import { TORONTO_CHAPTER_ID } from './registration/helpers'

// route_geometries stores simplified polylines per route for maps that draw
// many routes at once. Public read-only; only the service role writes.

const admin = getTestSupabase() // service role: bypasses RLS

function getAnonClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) {
    throw new Error('[integration-real] Missing SUPABASE anon env vars.')
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}
const anon = getAnonClient()

const ROUTE_ID = '00000000-3333-4000-a000-00000000f001'
const ROUTE_SLUG = 'inttest-route-geometries-route'

function geometryRow(overrides: Record<string, unknown> = {}) {
  return {
    route_id: ROUTE_ID,
    source_ref: 'route:47170397',
    segments: ['_p~iF~ps|U_ulLnnqC_mqNvxq`@'],
    min_lat: 43.1,
    min_lng: -79.9,
    max_lat: 43.9,
    max_lng: -79.1,
    start_lat: 43.65,
    start_lng: -79.38,
    start_locality: 'Toronto',
    ...overrides,
  }
}

async function cleanup(): Promise<void> {
  const { data } = await admin.from('routes').select('id').eq('slug', ROUTE_SLUG)
  const ids = [ROUTE_ID, ...(data ?? []).map((r) => r.id as string)]
  await admin.from('route_geometries').delete().in('route_id', ids)
  await admin.from('routes').delete().eq('slug', ROUTE_SLUG)
  await admin.from('routes').delete().eq('id', ROUTE_ID)
}

beforeEach(async () => {
  await cleanup()
  await checked(
    admin.from('routes').insert({
      id: ROUTE_ID,
      slug: ROUTE_SLUG,
      name: 'IntTest Route Geometries',
      chapter_id: TORONTO_CHAPTER_ID,
      distance_km: 200,
      is_active: true,
    }),
    'seed route'
  )
})

afterEach(async () => {
  await cleanup()
})

describe('route_geometries table', () => {
  it('inserts a valid row with a one-element segments array', async () => {
    const { error } = await admin.from('route_geometries').insert(geometryRow())
    expect(error).toBeNull()
    const { data } = await admin
      .from('route_geometries')
      .select('segments, fetched_at')
      .eq('route_id', ROUTE_ID)
      .single()
    expect(data?.segments).toEqual(['_p~iF~ps|U_ulLnnqC_mqNvxq`@'])
    expect(data?.fetched_at).toBeTruthy()
  })

  it('inserts a multi-element segments array (collection case)', async () => {
    const segments = ['aaa', 'bbb', 'ccc']
    const { error } = await admin
      .from('route_geometries')
      .insert(geometryRow({ source_ref: 'collection:10827827', segments }))
    expect(error).toBeNull()
    const { data } = await admin
      .from('route_geometries')
      .select('segments')
      .eq('route_id', ROUTE_ID)
      .single()
    expect(data?.segments).toEqual(segments)
  })

  it('rejects an empty segments array', async () => {
    const { error } = await admin.from('route_geometries').insert(geometryRow({ segments: [] }))
    expect(error?.code).toBe('23514')
    expect(error?.message).toContain('route_geometries_segments_is_array')
  })

  it('rejects a segments object', async () => {
    const { error } = await admin
      .from('route_geometries')
      .insert(geometryRow({ segments: { a: 'b' } }))
    expect(error?.code).toBe('23514')
    expect(error?.message).toContain('route_geometries_segments_is_array')
  })

  it('rejects a segments string', async () => {
    const { error } = await admin
      .from('route_geometries')
      .insert(geometryRow({ segments: 'not-an-array' }))
    expect(error?.code).toBe('23514')
    expect(error?.message).toContain('route_geometries_segments_is_array')
  })

  it('accepts a null start_locality', async () => {
    const { error } = await admin
      .from('route_geometries')
      .insert(geometryRow({ start_locality: null }))
    expect(error).toBeNull()
    const { data } = await admin
      .from('route_geometries')
      .select('start_locality')
      .eq('route_id', ROUTE_ID)
      .single()
    expect(data?.start_locality).toBeNull()
  })

  it('deleting the parent route cascades to the geometry row', async () => {
    await checked(admin.from('route_geometries').insert(geometryRow()), 'seed geometry')
    await checked(admin.from('routes').delete().eq('id', ROUTE_ID), 'delete route')
    const { data, error } = await admin
      .from('route_geometries')
      .select('route_id')
      .eq('route_id', ROUTE_ID)
    expect(error).toBeNull()
    expect(data).toEqual([])
  })

  it('anon can select the row', async () => {
    await checked(admin.from('route_geometries').insert(geometryRow()), 'seed geometry')
    const { data, error } = await anon
      .from('route_geometries')
      .select('route_id, source_ref, start_locality')
      .eq('route_id', ROUTE_ID)
      .single()
    expect(error).toBeNull()
    expect(data).toEqual({
      route_id: ROUTE_ID,
      source_ref: 'route:47170397',
      start_locality: 'Toronto',
    })
  })

  it('anon cannot insert', async () => {
    const { error } = await anon.from('route_geometries').insert(geometryRow())
    expect(error).not.toBeNull()
    expect(error?.code).toBe('42501')
    const { data } = await admin
      .from('route_geometries')
      .select('route_id')
      .eq('route_id', ROUTE_ID)
    expect(data).toEqual([])
  })

  it('anon cannot update', async () => {
    await checked(admin.from('route_geometries').insert(geometryRow()), 'seed geometry')
    await anon
      .from('route_geometries')
      .update({ source_ref: 'route:hacked' })
      .eq('route_id', ROUTE_ID)
    const { data } = await admin
      .from('route_geometries')
      .select('source_ref')
      .eq('route_id', ROUTE_ID)
      .single()
    expect(data?.source_ref).toBe('route:47170397')
  })

  it('anon cannot delete', async () => {
    await checked(admin.from('route_geometries').insert(geometryRow()), 'seed geometry')
    await anon.from('route_geometries').delete().eq('route_id', ROUTE_ID)
    const { data } = await admin
      .from('route_geometries')
      .select('route_id')
      .eq('route_id', ROUTE_ID)
    expect(data).toEqual([{ route_id: ROUTE_ID }])
  })
})
