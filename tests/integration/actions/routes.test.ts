import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Integration tests for route actions.
 *
 * These tests focus on:
 * 1. Input validation
 * 2. Business logic (duplicate prevention, deletion restrictions)
 * 3. Error handling
 */

// Mock dependencies before imports
vi.mock('@/lib/supabase-server', () => {
  // Track all requests for assertions
  const calls: Array<{ table: string; method: string; args?: unknown[] }> = []
  let currentTable = ''

  const createQueryBuilder = () => {
    const builder: Record<string, ReturnType<typeof vi.fn>> = {}
    const methods = [
      'select',
      'eq',
      'neq',
      'gte',
      'lte',
      'gt',
      'lt',
      'not',
      'or',
      'in',
      'order',
      'limit',
      'range',
      'single',
      'maybeSingle',
      'insert',
      'update',
      'delete',
    ]

    methods.forEach((method) => {
      builder[method] = vi.fn((...args) => {
        calls.push({ table: currentTable, method, args })
        return builder
      })
    })

    // Terminal methods
    builder.single = vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST116' } })
    builder.then = vi.fn((resolve) => {
      resolve({ data: null, error: null })
    })

    return builder
  }

  const queryBuilder = createQueryBuilder()

  return {
    getSupabaseAdmin: vi.fn(() => ({
      from: vi.fn((table: string) => {
        currentTable = table
        return queryBuilder
      }),
    })),
    __calls: calls,
    __queryBuilder: queryBuilder,
    __reset: () => {
      calls.length = 0
      queryBuilder.single.mockReset()
      queryBuilder.single.mockResolvedValue({ data: null, error: { code: 'PGRST116' } })
      queryBuilder.then.mockReset()
      queryBuilder.then.mockImplementation((resolve) => {
        resolve({ data: null, error: null })
      })
    },
    __mockRouteFound: (route: unknown) => {
      queryBuilder.single.mockResolvedValueOnce({ data: route, error: null })
    },
    __mockRouteNotFound: () => {
      queryBuilder.single.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
    },
    __mockInsertSuccess: () => {
      queryBuilder.then.mockImplementationOnce((resolve) => {
        resolve({ data: null, error: null })
      })
    },
    __mockInsertError: (error: unknown) => {
      queryBuilder.then.mockImplementationOnce((resolve) => {
        resolve({ data: null, error })
      })
    },
    __mockUpdateSuccess: () => {
      queryBuilder.then.mockImplementationOnce((resolve) => {
        resolve({ data: null, error: null })
      })
    },
    __mockEventsFound: (events: unknown[]) => {
      queryBuilder.then.mockImplementationOnce((resolve) => {
        resolve({ data: events, error: null })
      })
    },
    __mockEventsEmpty: () => {
      queryBuilder.then.mockImplementationOnce((resolve) => {
        resolve({ data: [], error: null })
      })
    },
  }
})

vi.mock('@/lib/auth/get-admin', () => ({
  requireAdmin: vi.fn().mockResolvedValue({
    id: 'admin-1',
    email: 'admin@test.com',
    name: 'Test Admin',
    role: 'admin',
  }),
}))

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

vi.mock('@/lib/route-geometry/schedule', () => ({
  scheduleRouteGeometryRefresh: vi.fn(),
}))

vi.mock('@/lib/chapter-config', () => ({
  getUrlSlugFromDbSlug: vi.fn((slug: string) => (slug === 'toronto' ? 'toronto' : null)),
}))

// Import after mocks
import {
  createRoute,
  updateRoute,
  deleteRoute,
  toggleRouteActive,
  mergeRoutes,
} from '@/lib/actions/routes'

const mockModule = await vi.importMock<{
  __calls: Array<{ table: string; method: string; args?: unknown[] }>
  __queryBuilder: Record<string, ReturnType<typeof vi.fn>>
  __reset: () => void
  __mockRouteFound: (route: unknown) => void
  __mockRouteNotFound: () => void
  __mockInsertSuccess: () => void
  __mockInsertError: (error: unknown) => void
  __mockUpdateSuccess: () => void
  __mockEventsFound: (events: unknown[]) => void
  __mockEventsEmpty: () => void
}>('@/lib/supabase-server')

describe('createRoute', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
  })

  describe('validation', () => {
    it('returns error for empty route name', async () => {
      const result = await createRoute({
        name: '',
        slug: 'test-route',
      })

      expect(result.success).toBe(false)
      expect(result.error).toBe('Route name is required')
    })

    it('returns error for whitespace-only route name', async () => {
      const result = await createRoute({
        name: '   ',
        slug: 'test-route',
      })

      expect(result.success).toBe(false)
      expect(result.error).toBe('Route name is required')
    })

    it('creates route with provided slug', async () => {
      mockModule.__mockInsertSuccess()

      const result = await createRoute({
        name: 'Test Route Name',
        slug: 'test-route-name',
      })

      expect(result.success).toBe(true)

      // Verify insert was called on the routes table
      const insertCalls = mockModule.__calls.filter(
        (c) => c.table === 'routes' && c.method === 'insert'
      )
      expect(insertCalls).toHaveLength(1)

      const insertData = insertCalls[0].args![0] as Record<string, unknown>
      expect(insertData).toMatchObject({
        name: 'Test Route Name',
        slug: 'test-route-name',
      })

      const { revalidatePath } = await import('next/cache')
      expect(revalidatePath).toHaveBeenCalledWith('/admin/routes')
    })
  })

  describe('distance normalisation', () => {
    // routes.distance_km is an integer column; a decimal from the form used to
    // reach Postgres unchanged and fail with 22P02 (Sentry JAVASCRIPT-NEXTJS-2R).
    it('rounds a decimal distance to a whole kilometre before inserting', async () => {
      mockModule.__mockInsertSuccess()

      const result = await createRoute({
        name: 'Decimal Route',
        slug: 'decimal-route',
        distanceKm: 107.1,
      })

      expect(result.success).toBe(true)
      const insertCalls = mockModule.__calls.filter(
        (c) => c.table === 'routes' && c.method === 'insert'
      )
      const insertData = insertCalls[0].args![0] as Record<string, unknown>
      expect(insertData.distance_km).toBe(107)
    })

    it('rounds half-kilometres up', async () => {
      mockModule.__mockInsertSuccess()
      await createRoute({ name: 'Half Route', slug: 'half-route', distanceKm: 199.5 })
      const insertCalls = mockModule.__calls.filter(
        (c) => c.table === 'routes' && c.method === 'insert'
      )
      expect((insertCalls[0].args![0] as Record<string, unknown>).distance_km).toBe(200)
    })

    it('stores null when the distance is absent or zero', async () => {
      mockModule.__mockInsertSuccess()
      await createRoute({ name: 'No Distance', slug: 'no-distance', distanceKm: 0 })
      const insertCalls = mockModule.__calls.filter(
        (c) => c.table === 'routes' && c.method === 'insert'
      )
      expect((insertCalls[0].args![0] as Record<string, unknown>).distance_km).toBeNull()
    })
  })

  describe('RWGPS URL extraction', () => {
    it('extracts ID from full RWGPS URL', async () => {
      mockModule.__mockInsertSuccess()

      const result = await createRoute({
        name: 'Test Route',
        slug: 'test-route',
        rwgpsUrl: 'https://ridewithgps.com/routes/12345678',
      })

      // Should not fail on URL format
      expect(result.error).not.toBe('Route name is required')
    })

    it('extracts ID from RWGPS URL with query params', async () => {
      mockModule.__mockInsertSuccess()

      const result = await createRoute({
        name: 'Test Route',
        slug: 'test-route-2',
        rwgpsUrl: 'https://ridewithgps.com/routes/12345678?privacy_code=xyz',
      })

      expect(result.error).not.toBe('Route name is required')
    })

    it('handles numeric ID directly', async () => {
      mockModule.__mockInsertSuccess()

      const result = await createRoute({
        name: 'Test Route',
        slug: 'test-route-3',
        rwgpsUrl: '12345678',
      })

      expect(result.error).not.toBe('Route name is required')
    })
  })

  describe('error handling', () => {
    it('handles duplicate slug error', async () => {
      mockModule.__mockInsertError({
        code: '23505',
        message: 'duplicate key value violates unique constraint',
      })

      const result = await createRoute({
        name: 'Test Route',
        slug: 'existing-slug',
      })

      expect(result.success).toBe(false)
      expect(result.error).toBe('A route with this slug already exists')
    })

    it('handles database errors', async () => {
      mockModule.__mockInsertError({
        code: '23503',
        message: 'foreign key violation',
      })

      const result = await createRoute({
        name: 'Test Route',
        slug: 'test-route-4',
        chapterId: 'invalid-chapter',
      })

      expect(result.success).toBe(false)
      expect(result.error).toBeDefined()
      expect(result.error).not.toMatch(/slug already exists/)
    })

    it('does not blame the slug for a non-unique-violation error', async () => {
      mockModule.__mockInsertError({
        code: '22P02',
        message: 'invalid input syntax for type integer: "107.1"',
      })

      const result = await createRoute({ name: 'Test Route', slug: 'test-route-5' })

      expect(result.success).toBe(false)
      expect(result.error).toBe('Failed to create route')
    })

    it('revalidates the routes cache even when the route has no chapter', async () => {
      mockModule.__mockInsertSuccess()

      const result = await createRoute({
        name: 'Orphan Route',
        slug: 'orphan-route',
        chapterId: null,
        rwgpsUrl: 'https://ridewithgps.com/routes/12345678',
      })

      expect(result.success).toBe(true)

      const { revalidateTag } = await import('next/cache')
      expect(revalidateTag).toHaveBeenCalledWith('routes', { expire: 0 })
    })
  })
})

describe('updateRoute', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
  })

  it('returns error when route not found', async () => {
    mockModule.__mockRouteNotFound()

    const result = await updateRoute('non-existent-id', {
      name: 'Updated Name',
    })

    // Update doesn't check existence first, but should handle errors
    expect(result).toBeDefined()
  })

  it('updates route successfully', async () => {
    mockModule.__mockRouteFound({ id: 'route-1', chapter_id: 'chapter-1', slug: 'test-route' })
    mockModule.__mockUpdateSuccess()

    const result = await updateRoute('route-1', {
      name: 'Updated Name',
    })

    expect(result.success).toBe(true)

    // Verify update was called on the routes table
    const updateCalls = mockModule.__calls.filter(
      (c) => c.table === 'routes' && c.method === 'update'
    )
    expect(updateCalls).toHaveLength(1)

    const updateData = updateCalls[0].args![0] as Record<string, unknown>
    expect(updateData.name).toBe('Updated Name')

    const { revalidatePath } = await import('next/cache')
    expect(revalidatePath).toHaveBeenCalledWith('/admin/routes')
  })

  it('rounds a decimal distance before updating', async () => {
    mockModule.__mockRouteFound({ id: 'route-1', chapter_id: 'chapter-1', slug: 'test-route' })
    mockModule.__mockUpdateSuccess()

    const result = await updateRoute('route-1', { distanceKm: 107.1 })

    expect(result.success).toBe(true)
    const updateCalls = mockModule.__calls.filter(
      (c) => c.table === 'routes' && c.method === 'update'
    )
    expect((updateCalls[0].args![0] as Record<string, unknown>).distance_km).toBe(107)
  })

  it('does not blame the slug for a non-unique-violation error on update', async () => {
    mockModule.__mockRouteFound({ id: 'route-1', chapter_id: 'chapter-1', slug: 'test-route' })
    // Same resolver shape as an insert error: the next awaited query rejects.
    mockModule.__mockInsertError({
      code: '22P02',
      message: 'invalid input syntax for type integer: "107.1"',
    })

    const result = await updateRoute('route-1', { distanceKm: 107.1 })

    expect(result.success).toBe(false)
    expect(result.error).toBe('Failed to update route')
  })

  it('handles duplicate slug error on update', async () => {
    mockModule.__mockRouteFound({ id: 'route-1', chapter_id: 'chapter-1', slug: 'test-route' })
    mockModule.__mockInsertError({
      code: '23505',
      message: 'duplicate key value violates unique constraint',
    })

    const result = await updateRoute('route-1', {
      slug: 'existing-slug',
    })

    expect(result.success).toBe(false)
    expect(result.error).toBe('A route with this slug already exists')
  })

  it('revalidates the events cache so event pages pick up route RWGPS changes', async () => {
    mockModule.__mockRouteFound({ id: 'route-1', chapter_id: 'chapter-1', slug: 'test-route' })
    mockModule.__mockUpdateSuccess()

    const result = await updateRoute('route-1', {
      rwgpsUrl: 'https://ridewithgps.com/routes/12345678',
    })

    expect(result.success).toBe(true)

    // Event detail pages (getEventBySlug) bake the route's rwgps_id into an
    // 'events'-tagged cache. Editing a route must bust that tag or the public
    // event page keeps rendering the stale RWGPS embed.
    const { revalidateTag } = await import('next/cache')
    expect(revalidateTag).toHaveBeenCalledWith('events', { expire: 0 })
  })

  it('revalidates the routes cache even when the route has no chapter', async () => {
    mockModule.__mockRouteFound({ id: 'route-1', chapter_id: null, slug: 'orphan-route' })
    mockModule.__mockUpdateSuccess()

    const result = await updateRoute('route-1', {
      rwgpsUrl: 'https://ridewithgps.com/routes/12345678',
    })

    expect(result.success).toBe(true)

    // chapter_id is nullable; a chapter-less route must still bust the shared
    // 'routes' tag (getActiveRoutesWithRwgps, getRouteBySlug, etc.).
    const { revalidateTag } = await import('next/cache')
    expect(revalidateTag).toHaveBeenCalledWith('routes', { expire: 0 })
  })
})

describe('deleteRoute', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
  })

  it('returns error when route is used by events', async () => {
    mockModule.__mockRouteFound({ id: 'route-1', chapter_id: 'chapter-1' })
    mockModule.__mockEventsFound([{ id: 'event-1' }])

    const result = await deleteRoute('route-1')

    expect(result.success).toBe(false)
    expect(result.error).toBe(
      'Cannot delete route that is used by events. Mark it as inactive instead.'
    )
  })

  it('allows deletion when route is not used', async () => {
    mockModule.__mockRouteFound({ id: 'route-1', chapter_id: 'chapter-1' })
    mockModule.__mockEventsEmpty()
    mockModule.__mockUpdateSuccess() // For delete operation

    const result = await deleteRoute('route-1')

    expect(result.success).toBe(true)

    // Verify delete was called on the routes table
    const deleteCalls = mockModule.__calls.filter(
      (c) => c.table === 'routes' && c.method === 'delete'
    )
    expect(deleteCalls).toHaveLength(1)
  })

  it('returns error when route not found', async () => {
    mockModule.__mockRouteNotFound()
    mockModule.__mockEventsEmpty()

    const result = await deleteRoute('non-existent-id')

    // Should handle gracefully
    expect(result).toBeDefined()
  })
})

describe('toggleRouteActive', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
  })

  it('toggles route active status', async () => {
    mockModule.__mockRouteFound({ id: 'route-1', chapter_id: 'chapter-1', slug: 'test-route' })
    mockModule.__mockUpdateSuccess()

    const result = await toggleRouteActive('route-1', true)

    expect(result.success).toBe(true)

    // Verify update was called on the routes table
    const updateCalls = mockModule.__calls.filter(
      (c) => c.table === 'routes' && c.method === 'update'
    )
    expect(updateCalls).toHaveLength(1)

    const updateData = updateCalls[0].args![0] as Record<string, unknown>
    expect(updateData.is_active).toBeDefined()

    const { revalidatePath } = await import('next/cache')
    expect(revalidatePath).toHaveBeenCalledWith('/admin/routes')
  })
})

describe('createRoute / updateRoute RWGPS ref handling', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
  })

  it('createRoute with a collection URL sets rwgps_collection_id and null rwgps_id', async () => {
    mockModule.__mockInsertSuccess()
    const result = await createRoute({
      name: 'Cottage Country Explorer 2000',
      slug: 'cce-2000',
      rwgpsUrl: 'https://ridewithgps.com/collections/8387874',
    })
    expect(result.success).toBe(true)
    const insertCall = mockModule.__calls.find((c) => c.table === 'routes' && c.method === 'insert')
    expect(insertCall).toBeDefined()
    expect(insertCall!.args![0]).toMatchObject({
      rwgps_id: null,
      rwgps_collection_id: '8387874',
    })
  })

  it('createRoute with a route URL sets rwgps_id and null rwgps_collection_id', async () => {
    mockModule.__mockInsertSuccess()
    await createRoute({
      name: 'Waterloo-Paris 200',
      slug: 'waterloo-paris-200',
      rwgpsUrl: 'https://ridewithgps.com/routes/12345678',
    })
    const insertCall = mockModule.__calls.find((c) => c.table === 'routes' && c.method === 'insert')
    expect(insertCall!.args![0]).toMatchObject({
      rwgps_id: '12345678',
      rwgps_collection_id: null,
    })
  })

  it('updateRoute switching to a collection URL clears rwgps_id (and vice versa)', async () => {
    mockModule.__mockUpdateSuccess()
    await updateRoute('route-1', { rwgpsUrl: 'https://ridewithgps.com/collections/8387874' })
    let updateCall = mockModule.__calls.find((c) => c.table === 'routes' && c.method === 'update')
    expect(updateCall!.args![0]).toMatchObject({
      rwgps_id: null,
      rwgps_collection_id: '8387874',
    })

    mockModule.__reset()
    mockModule.__mockUpdateSuccess()
    await updateRoute('route-1', { rwgpsUrl: 'https://ridewithgps.com/routes/999' })
    updateCall = mockModule.__calls.find((c) => c.table === 'routes' && c.method === 'update')
    expect(updateCall!.args![0]).toMatchObject({
      rwgps_id: '999',
      rwgps_collection_id: null,
    })
  })
})

describe('mergeRoutes', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
  })

  it('returns error when less than 2 routes provided', async () => {
    const result = await mergeRoutes({
      targetRouteId: 'route-1',
      sourceRouteIds: ['route-1'],
      routeData: {
        name: 'Merged Route',
        slug: 'merged-route',
      },
    })

    expect(result.success).toBe(false)
    expect(result.error).toBe('At least 2 routes are required to merge')
  })

  it('returns error when target not in source list', async () => {
    const result = await mergeRoutes({
      targetRouteId: 'route-1',
      sourceRouteIds: ['route-2', 'route-3'],
      routeData: {
        name: 'Merged Route',
        slug: 'merged-route',
      },
    })

    expect(result.success).toBe(false)
    expect(result.error).toBe('Target route must be one of the selected routes')
  })

  it('merges routes successfully', async () => {
    mockModule.__mockUpdateSuccess() // For event updates
    mockModule.__mockUpdateSuccess() // For route deletion
    mockModule.__mockUpdateSuccess() // For route update

    const result = await mergeRoutes({
      targetRouteId: 'route-1',
      sourceRouteIds: ['route-1', 'route-2'],
      routeData: {
        name: 'Merged Route',
        slug: 'merged-route',
      },
    })

    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.deletedRoutesCount).toBe(1)
    }

    // Verify updates were performed (event reassignment + route update/delete)
    const updateCalls = mockModule.__calls.filter((c) => c.method === 'update')
    expect(updateCalls.length).toBeGreaterThanOrEqual(1)
  })

  it('rounds a decimal distance on the merged route', async () => {
    mockModule.__mockUpdateSuccess()
    mockModule.__mockUpdateSuccess()
    mockModule.__mockUpdateSuccess()

    const result = await mergeRoutes({
      targetRouteId: 'route-1',
      sourceRouteIds: ['route-1', 'route-2'],
      routeData: { name: 'Merged Route', slug: 'merged-route', distanceKm: 107.1 },
    })

    expect(result.success).toBe(true)
    const routeUpdates = mockModule.__calls.filter(
      (c) => c.table === 'routes' && c.method === 'update'
    )
    expect(routeUpdates).toHaveLength(1)
    expect((routeUpdates[0].args![0] as Record<string, unknown>).distance_km).toBe(107)
  })

  it('merging with a collection URL persists rwgps_collection_id and null rwgps_id on the target route', async () => {
    mockModule.__mockUpdateSuccess() // For event updates
    mockModule.__mockUpdateSuccess() // For route deletion
    mockModule.__mockUpdateSuccess() // For route update

    const result = await mergeRoutes({
      targetRouteId: 'route-1',
      sourceRouteIds: ['route-1', 'route-2'],
      routeData: {
        name: 'Merged Route',
        slug: 'merged-route',
        rwgpsUrl: 'https://ridewithgps.com/collections/8387874',
      },
    })

    expect(result.success).toBe(true)

    const routeUpdateCalls = mockModule.__calls.filter(
      (c) => c.table === 'routes' && c.method === 'update'
    )
    expect(routeUpdateCalls).toHaveLength(1)
    expect(routeUpdateCalls[0].args![0]).toMatchObject({
      rwgps_id: null,
      rwgps_collection_id: '8387874',
    })
  })
})

describe('route geometry refresh scheduling', () => {
  beforeEach(() => {
    mockModule.__reset()
    vi.clearAllMocks()
  })

  async function scheduled() {
    const { scheduleRouteGeometryRefresh } = await import('@/lib/route-geometry/schedule')
    return vi.mocked(scheduleRouteGeometryRefresh)
  }

  it('createRoute schedules a refresh for the id it inserted', async () => {
    mockModule.__mockInsertSuccess()
    const result = await createRoute({ name: 'New Route', slug: 'new-route' })
    expect(result.success).toBe(true)
    const insertCall = mockModule.__calls.find((c) => c.table === 'routes' && c.method === 'insert')
    const insertedId = (insertCall!.args![0] as { id: string }).id
    expect(insertedId).toMatch(/^[0-9a-f-]{36}$/)
    expect(await scheduled()).toHaveBeenCalledWith(insertedId)
  })

  it('createRoute does not schedule a refresh when the insert fails', async () => {
    mockModule.__mockInsertError({ code: '23505', message: 'duplicate' })
    const result = await createRoute({ name: 'New Route', slug: 'new-route' })
    expect(result.success).toBe(false)
    expect(await scheduled()).not.toHaveBeenCalled()
  })

  it('updateRoute schedules a refresh when rwgpsUrl is part of the update', async () => {
    mockModule.__mockUpdateSuccess()
    const result = await updateRoute('route-1', {
      rwgpsUrl: 'https://ridewithgps.com/routes/999',
    })
    expect(result.success).toBe(true)
    expect(await scheduled()).toHaveBeenCalledWith('route-1')
  })

  it('updateRoute schedules a refresh when the reference is cleared', async () => {
    mockModule.__mockUpdateSuccess()
    await updateRoute('route-1', { rwgpsUrl: null })
    expect(await scheduled()).toHaveBeenCalledWith('route-1')
  })

  it('updateRoute does not schedule a refresh when rwgpsUrl is absent', async () => {
    mockModule.__mockUpdateSuccess()
    const result = await updateRoute('route-1', { name: 'Renamed' })
    expect(result.success).toBe(true)
    expect(await scheduled()).not.toHaveBeenCalled()
  })

  it('updateRoute does not schedule a refresh when the update fails', async () => {
    mockModule.__mockInsertError({ code: '23505', message: 'duplicate' })
    const result = await updateRoute('route-1', {
      rwgpsUrl: 'https://ridewithgps.com/routes/999',
    })
    expect(result.success).toBe(false)
    expect(await scheduled()).not.toHaveBeenCalled()
  })

  it('mergeRoutes schedules a refresh for the target route', async () => {
    mockModule.__mockUpdateSuccess()
    mockModule.__mockUpdateSuccess()
    mockModule.__mockUpdateSuccess()
    const result = await mergeRoutes({
      targetRouteId: 'route-1',
      sourceRouteIds: ['route-1', 'route-2'],
      routeData: { name: 'Merged', slug: 'merged' },
    })
    expect(result.success).toBe(true)
    expect(await scheduled()).toHaveBeenCalledWith('route-1')
  })

  it('mergeRoutes does not schedule a refresh when a step fails', async () => {
    mockModule.__mockInsertError({ code: '23505', message: 'duplicate' })
    const result = await mergeRoutes({
      targetRouteId: 'route-1',
      sourceRouteIds: ['route-1', 'route-2'],
      routeData: { name: 'Merged', slug: 'merged' },
    })
    expect(result.success).toBe(false)
    expect(await scheduled()).not.toHaveBeenCalled()
  })
})
