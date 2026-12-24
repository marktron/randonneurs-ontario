import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'

const mockGetLatestResultsYear = vi.fn()

vi.mock('@/lib/data/latest-results-year', () => ({
  getLatestResultsYear: (...args: unknown[]) => mockGetLatestResultsYear(...args),
}))

vi.mock('@/lib/data/results', () => ({
  getChapterMeta: (slug: string) => (slug === 'pbp' || slug === 'toronto' ? { slug } : null),
}))

import { GET } from '@/app/results/latest/[chapter]/route'

function get(chapter: string) {
  const request = new Request(`http://localhost/results/latest/${chapter}`) as NextRequest
  return GET(request, { params: Promise.resolve({ chapter }) })
}

describe('GET /results/latest/[chapter]', () => {
  beforeEach(() => {
    mockGetLatestResultsYear.mockReset()
  })

  it('redirects to the newest year that has results', async () => {
    mockGetLatestResultsYear.mockResolvedValue(2023)

    const response = await get('pbp')

    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost/results/2023/pbp')
    expect(mockGetLatestResultsYear).toHaveBeenCalledWith('pbp')
  })

  it('falls back to the results index when the chapter has no results', async () => {
    mockGetLatestResultsYear.mockResolvedValue(null)

    const response = await get('toronto')

    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost/results')
  })

  it('returns 404 for an unknown chapter without querying', async () => {
    const response = await get('not-a-chapter')

    expect(response.status).toBe(404)
    expect(mockGetLatestResultsYear).not.toHaveBeenCalled()
  })
})
