import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { EventResult } from '@/lib/data/results'

const mockGetAvailableYears = vi.fn()
const mockGetChapterResults = vi.fn()

vi.mock('@/lib/data/results', () => ({
  getAvailableYears: (...args: unknown[]) => mockGetAvailableYears(...args),
  getChapterResults: (...args: unknown[]) => mockGetChapterResults(...args),
}))

import { getLatestResultsYear } from '@/lib/data/latest-results-year'

function event(times: string[]): EventResult {
  return {
    date: '2027-08-22',
    name: 'Paris-Brest-Paris',
    distance: '1200',
    routeSlug: null,
    riders: times.map((time, i) => ({
      name: `Rider ${i}`,
      slug: `rider-${i}`,
      time,
      isFirstBrevet: false,
      isCompletedDevilWeek: false,
    })),
  }
}

describe('getLatestResultsYear', () => {
  beforeEach(() => {
    mockGetAvailableYears.mockReset()
    mockGetChapterResults.mockReset()
  })

  it('returns the newest year when it has finishers', async () => {
    mockGetAvailableYears.mockResolvedValue([2027, 2023, 2019])
    mockGetChapterResults.mockResolvedValue([event(['84:10', 'DNF'])])

    expect(await getLatestResultsYear('pbp')).toBe(2027)
    expect(mockGetChapterResults).toHaveBeenCalledTimes(1)
    expect(mockGetChapterResults).toHaveBeenCalledWith('pbp', 2027)
  })

  // The 2027 event exists on the calendar from January, months before anyone
  // has ridden it. The link must stay on 2023 until 2027 has a finish.
  it('skips a year whose event exists but has no results yet', async () => {
    mockGetAvailableYears.mockResolvedValue([2027, 2023, 2019])
    mockGetChapterResults.mockImplementation(async (_slug: string, year: number) =>
      year === 2027 ? [] : [event(['80:00'])]
    )

    expect(await getLatestResultsYear('pbp')).toBe(2023)
  })

  it('skips a year that has only pending or non-finishing results', async () => {
    mockGetAvailableYears.mockResolvedValue([2027, 2023])
    mockGetChapterResults.mockImplementation(async (_slug: string, year: number) =>
      year === 2027 ? [event(['PENDING', 'PENDING', 'DNF'])] : [event(['80:00'])]
    )

    expect(await getLatestResultsYear('pbp')).toBe(2023)
  })

  it('counts a flèche year by its teams', async () => {
    mockGetAvailableYears.mockResolvedValue([2026])
    mockGetChapterResults.mockResolvedValue([
      {
        ...event([]),
        teams: [{ teamName: 'A', distance: '360', riders: event(['24:00']).riders }],
      },
    ])

    expect(await getLatestResultsYear('fleche')).toBe(2026)
  })

  it('returns null when no year has a finish', async () => {
    mockGetAvailableYears.mockResolvedValue([2027])
    mockGetChapterResults.mockResolvedValue([event(['PENDING'])])

    expect(await getLatestResultsYear('pbp')).toBeNull()
  })

  it('returns null for a chapter with no years', async () => {
    mockGetAvailableYears.mockResolvedValue([])

    expect(await getLatestResultsYear('nope')).toBeNull()
    expect(mockGetChapterResults).not.toHaveBeenCalled()
  })
})
