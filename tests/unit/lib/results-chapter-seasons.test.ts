import { describe, it, expect, vi } from 'vitest'

// bucketChapterSeasons is pure, but its module also builds Supabase queries.
vi.mock('@/lib/supabase', () => ({ getSupabase: vi.fn() }))
vi.mock('next/cache', () => ({ unstable_cache: vi.fn((fn) => fn) }))

import { bucketChapterSeasons, type ChapterSeasonsRow } from '@/lib/data/results'
import { getAllResultsChapterSlugs } from '@/lib/chapter-config'

// Uses the real chapter config, so these pin the pseudo-chapter rules
// (permanent, fleche, pbp, granite-anvil) against the slugs the site serves.

function row(overrides: Partial<ChapterSeasonsRow> & { seasons: number[] }): ChapterSeasonsRow {
  return {
    chapter_slug: 'toronto',
    event_type: 'brevet',
    collection: null,
    is_pbp: false,
    ...overrides,
  }
}

describe('bucketChapterSeasons', () => {
  it('returns an entry for every results chapter, empty when it has no seasons', () => {
    const result = bucketChapterSeasons([])

    expect(Object.keys(result).sort()).toEqual(getAllResultsChapterSlugs().sort())
    expect(result.toronto).toEqual([])
  })

  it('merges brevet and populaire seasons for a chapter, newest first', () => {
    const result = bucketChapterSeasons([
      row({ seasons: [2023, 2021] }),
      row({ event_type: 'populaire', seasons: [2024, 2023] }),
    ])

    expect(result.toronto).toEqual([2024, 2023, 2021])
  })

  it('files a db slug under its url slug', () => {
    const result = bucketChapterSeasons([row({ chapter_slug: 'simcoe', seasons: [2025] })])

    expect(result['simcoe-muskoka']).toEqual([2025])
  })

  it('gathers permanents and fleches from every chapter onto their own pages', () => {
    const result = bucketChapterSeasons([
      row({ chapter_slug: 'permanent', event_type: 'permanent', seasons: [2024] }),
      row({ chapter_slug: 'huron', event_type: 'permanent', seasons: [2022] }),
      row({ chapter_slug: 'other', event_type: 'fleche', seasons: [2023] }),
      row({ chapter_slug: 'toronto', event_type: 'fleche', seasons: [2019] }),
    ])

    expect(result.permanent).toEqual([2024, 2022])
    expect(result.fleche).toEqual([2023, 2019])
    expect(result.huron).toEqual([])
    expect(result.toronto).toEqual([])
    expect(result.other).toEqual([])
  })

  it('limits pbp to Paris-Brest-Paris rows in the other chapter', () => {
    const result = bucketChapterSeasons([
      row({
        chapter_slug: 'other',
        collection: 'paris-brest-paris',
        is_pbp: true,
        seasons: [2023, 2019],
      }),
      row({ chapter_slug: 'other', seasons: [2018] }),
      row({ chapter_slug: 'toronto', is_pbp: true, seasons: [2011] }),
    ])

    expect(result.pbp).toEqual([2023, 2019])
    expect(result.other).toEqual([2023, 2019, 2018])
  })

  it('matches collection chapters on collection, across owning chapters', () => {
    const result = bucketChapterSeasons([
      row({ chapter_slug: 'ottawa', collection: 'granite-anvil', seasons: [2022] }),
      row({ chapter_slug: 'simcoe', collection: 'granite-anvil', seasons: [2017] }),
      row({ collection: 'devil-week', seasons: [2025] }),
      row({ collection: 'granite-anvil', event_type: 'permanent', seasons: [2001] }),
    ])

    expect(result['granite-anvil']).toEqual([2022, 2017])
    expect(result.ottawa).toEqual([2022])
  })

  it('tolerates a row with null seasons', () => {
    expect(bucketChapterSeasons([row({ seasons: null as unknown as number[] })]).toronto).toEqual(
      []
    )
  })
})
