import { describe, expect, it } from 'vitest'
import {
  listColumns,
  MAP_MAX_HEIGHT,
  MAP_MIN_HEIGHT,
  sheetLayout,
  SHORT_SEASON_MAX_RIDES,
} from '@/lib/year-in-review/layout'

describe('sheetLayout', () => {
  it('uses two list columns and the 288px map for more than eight rides', () => {
    expect(sheetLayout({ rideCount: 9, hasAwards: false })).toEqual({
      listColumns: 2,
      mapHeight: MAP_MIN_HEIGHT,
    })
    expect(sheetLayout({ rideCount: 18, hasAwards: true })).toEqual({
      listColumns: 2,
      mapHeight: 288,
    })
  })

  it('uses one full-width list column for eight rides or fewer', () => {
    expect(SHORT_SEASON_MAX_RIDES).toBe(8)
    for (const rideCount of [1, 5, 8]) {
      expect(sheetLayout({ rideCount, hasAwards: true }).listColumns).toBe(1)
    }
  })

  it('grows the map with the room left over, up to 400px', () => {
    const five = sheetLayout({ rideCount: 5, hasAwards: false }).mapHeight
    const three = sheetLayout({ rideCount: 3, hasAwards: false }).mapHeight
    expect(five).toBeGreaterThan(MAP_MIN_HEIGHT)
    expect(three).toBeGreaterThanOrEqual(five)
    expect(sheetLayout({ rideCount: 1, hasAwards: false }).mapHeight).toBe(MAP_MAX_HEIGHT)
  })

  it('gives each ride row of height (41px) back to the map once the gaps are full', () => {
    const five = sheetLayout({ rideCount: 5, hasAwards: true }).mapHeight
    const six = sheetLayout({ rideCount: 6, hasAwards: true }).mapHeight
    expect(five - six).toBe(41)
  })

  it('leaves less room for the map when the header has an awards line', () => {
    const without = sheetLayout({ rideCount: 6, hasAwards: false }).mapHeight
    const withAwards = sheetLayout({ rideCount: 6, hasAwards: true }).mapHeight
    expect(without - withAwards).toBe(30)
  })

  it('never shrinks the map below 288px when a short season has no spare room', () => {
    expect(sheetLayout({ rideCount: 8, hasAwards: true }).mapHeight).toBe(MAP_MIN_HEIGHT)
  })
})

describe('listColumns', () => {
  const rides = ['a', 'b', 'c', 'd', 'e']

  it('fills the first column first, in order', () => {
    expect(listColumns(rides, 2)).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e'],
    ])
  })

  it('keeps every ride in one column for a short season', () => {
    expect(listColumns(rides, 1)).toEqual([rides])
  })
})
