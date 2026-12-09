import { describe, it, expect } from 'vitest'
import {
  classOf,
  seasonTotals,
  longestRide,
  formatOverviewTime,
  formatListTime,
  formatPostcardHours,
  awardLines,
  formatRideDate,
  formatKm,
  rideDisplayName,
  rideSubtitle,
} from '@/lib/year-in-review/summary'

describe('classOf', () => {
  it('puts a flèche in its own class whatever the distance', () => {
    expect(classOf(426, 'fleche')).toBe('fleche')
    expect(classOf(80, 'fleche')).toBe('fleche')
    expect(classOf(1000, 'fleche')).toBe('fleche')
  })

  it('treats anything under 200 as a populaire class, whatever the event type', () => {
    expect(classOf(0, 'populaire')).toBe('pop')
    expect(classOf(80, 'populaire')).toBe('pop')
    expect(classOf(199, 'brevet')).toBe('pop')
    expect(classOf(150, 'permanent')).toBe('pop')
  })

  it('uses the 100 km bands for 200 to 600', () => {
    expect(classOf(200, 'brevet')).toBe('200')
    expect(classOf(299, 'brevet')).toBe('200')
    expect(classOf(300, 'brevet')).toBe('300')
    expect(classOf(399, 'brevet')).toBe('300')
    expect(classOf(400, 'brevet')).toBe('400')
    expect(classOf(499, 'brevet')).toBe('400')
    expect(classOf(600, 'brevet')).toBe('600')
    expect(classOf(699, 'permanent')).toBe('600')
  })

  it('treats 1000 and up as the 1000 class', () => {
    expect(classOf(1000, 'brevet')).toBe('1000')
    expect(classOf(1200, 'brevet')).toBe('1000')
  })

  it('falls back to 400 or 600 in the gaps between bands', () => {
    expect(classOf(500, 'brevet')).toBe('400')
    expect(classOf(599, 'brevet')).toBe('400')
    expect(classOf(700, 'brevet')).toBe('600')
    expect(classOf(999, 'brevet')).toBe('600')
  })
})

describe('seasonTotals', () => {
  it('sums distance, rides and minutes', () => {
    expect(
      seasonTotals([
        { distanceKm: 200, minutes: 540 },
        { distanceKm: 300, minutes: 900 },
      ])
    ).toEqual({ totalKm: 500, rideCount: 2, totalMinutes: 1440 })
  })

  it('adds 0 minutes for a ride with no time but still counts it', () => {
    expect(
      seasonTotals([
        { distanceKm: 200, minutes: null },
        { distanceKm: 100, minutes: 60 },
      ])
    ).toEqual({ totalKm: 300, rideCount: 2, totalMinutes: 60 })
  })

  it('is all zero for no rides', () => {
    expect(seasonTotals([])).toEqual({ totalKm: 0, rideCount: 0, totalMinutes: 0 })
  })
})

describe('longestRide', () => {
  it('returns null for no rides', () => {
    expect(longestRide([])).toBeNull()
  })

  it('returns the greatest distance', () => {
    const a = { distanceKm: 200, minutes: 900 }
    const b = { distanceKm: 600, minutes: 100 }
    expect(longestRide([a, b])).toBe(b)
  })

  it('breaks a distance tie with the longer elapsed time', () => {
    const quick = { distanceKm: 200, minutes: 500 }
    const slow = { distanceKm: 200, minutes: 700 }
    expect(longestRide([quick, slow])).toBe(slow)
    expect(longestRide([slow, quick])).toBe(slow)
  })

  it('treats a missing time as 0 in a tie', () => {
    const none = { distanceKm: 200, minutes: null }
    const some = { distanceKm: 200, minutes: 1 }
    expect(longestRide([some, none])).toBe(some)
    expect(longestRide([none, some])).toBe(some)
  })
})

describe('time formats', () => {
  it('overview: hours then zero-padded minutes', () => {
    expect(formatOverviewTime(20502)).toBe('341h 42m')
    expect(formatOverviewTime(65)).toBe('1h 05m')
    expect(formatOverviewTime(0)).toBe('0h 00m')
  })

  it('list: H:MM with hours not capped at 24', () => {
    expect(formatListTime(270)).toBe('4:30')
    expect(formatListTime(65 * 60 + 25)).toBe('65:25')
    expect(formatListTime(5)).toBe('0:05')
  })

  it('list: empty string when there is no time', () => {
    expect(formatListTime(null)).toBe('')
  })

  it('postcard: hours rounded to the nearest hour', () => {
    expect(formatPostcardHours(20502)).toBe('342h')
    expect(formatPostcardHours(20429)).toBe('340h')
    expect(formatPostcardHours(29)).toBe('0h')
    expect(formatPostcardHours(30)).toBe('1h')
  })
})

describe('awardLines', () => {
  it('counts repeats with a times suffix, most frequent first then alphabetical', () => {
    expect(
      awardLines([
        'Ontario Rover',
        'Super Randonneur',
        'O-5000',
        'Super Randonneur',
        'Completed Devil Week',
      ])
    ).toEqual(['Super Randonneur × 2', 'Completed Devil Week', 'O-5000', 'Ontario Rover'])
  })

  it('drops First Brevet', () => {
    expect(awardLines(['First Brevet', 'O-5000'])).toEqual(['O-5000'])
    expect(awardLines(['First Brevet'])).toEqual([])
  })

  it('counts Devil Week once however many results carry it', () => {
    expect(awardLines(['Completed Devil Week', 'Completed Devil Week'])).toEqual([
      'Completed Devil Week',
    ])
  })

  it('is empty for no awards', () => {
    expect(awardLines([])).toEqual([])
  })
})

describe('formatRideDate', () => {
  it('gives the short month and the day without a leading zero', () => {
    expect(formatRideDate('2026-04-01')).toBe('Apr 1')
    expect(formatRideDate('2026-12-31')).toBe('Dec 31')
  })
})

describe('formatKm', () => {
  it('groups thousands and keeps one decimal only when there is one', () => {
    expect(formatKm(6006)).toBe('6,006')
    expect(formatKm(200)).toBe('200')
    expect(formatKm(426.5)).toBe('426.5')
  })
})

describe('rideDisplayName', () => {
  it('drops a leading "DW: " from a Devil Week ride', () => {
    expect(rideDisplayName({ name: 'DW: Great Grimsby Gambit', devilWeek: true })).toBe(
      'Great Grimsby Gambit'
    )
  })

  it('matches the prefix in any case and with or without the space', () => {
    expect(rideDisplayName({ name: 'dw:Niagara Ramble', devilWeek: true })).toBe('Niagara Ramble')
    expect(rideDisplayName({ name: 'Dw: Lakes and Vines', devilWeek: true })).toBe(
      'Lakes and Vines'
    )
  })

  it('drops every spelling of the Devil Week label', () => {
    const show = (name: string) => rideDisplayName({ name, devilWeek: true })
    expect(show("Devil's Week: The Great Grimsby Gambit 600")).toBe('The Great Grimsby Gambit')
    expect(show('Devil Week: Niagara Peninsula 400')).toBe('Niagara Peninsula')
    expect(show('Devils Week - Lakes and Vines')).toBe('Lakes and Vines')
    expect(show('DW Niagara Ramble')).toBe('Niagara Ramble')
  })

  it('only strips the label at the start of the name, as a whole word', () => {
    expect(rideDisplayName({ name: 'Grimsby DW: Gambit', devilWeek: true })).toBe(
      'Grimsby DW: Gambit'
    )
    expect(rideDisplayName({ name: 'Dwight Loop', devilWeek: true })).toBe('Dwight Loop')
  })

  it('drops a distance from the name, since the row shows it on its own', () => {
    const show = (name: string, distanceKm: number) =>
      rideDisplayName({ name, devilWeek: false, distanceKm })
    expect(show('Four Ports 200', 200)).toBe('Four Ports')
    expect(show('Waffle 1200 km', 1200)).toBe('Waffle')
    expect(show('Griddlecake 1000', 1000)).toBe('Griddlecake')
    expect(show('Little Falls 80', 80)).toBe('Little Falls')
    // The name's distance need not match the ride's (a 2000 on a 1900 km route).
    expect(show('Cottage Country Explorer 1900', 2000)).toBe('Cottage Country Explorer')
    expect(show("Linda's Loop 300 (Weekend)", 300)).toBe("Linda's Loop (Weekend)")
  })

  it('keeps a number that is not a distance, and never empties the name', () => {
    const show = (name: string, distanceKm: number) =>
      rideDisplayName({ name, devilWeek: false, distanceKm })
    expect(show('Route 66', 200)).toBe('Route 66')
    expect(show('Highway 7 Ramble', 200)).toBe('Highway 7 Ramble')
    expect(show('200', 200)).toBe('200')
    expect(show('Autumnal Equinox Audax (UAF)', 200)).toBe('Autumnal Equinox Audax (UAF)')
  })

  it('leaves the name alone when the ride is not part of Devil Week', () => {
    expect(rideDisplayName({ name: 'DW: Not Really', devilWeek: false })).toBe('DW: Not Really')
  })
})

describe('rideSubtitle', () => {
  const base = {
    eventType: 'brevet' as const,
    startTown: 'London',
    teamName: null,
    devilWeek: false,
  }

  it('gives the ride type and start town', () => {
    expect(rideSubtitle(base)).toBe('Brevet · London')
  })

  it('gives the type alone when the start town is unknown', () => {
    expect(rideSubtitle({ ...base, eventType: 'permanent', startTown: null })).toBe('Permanent')
  })

  it('says Devil Week instead of the ride type for a Devil Week ride', () => {
    expect(rideSubtitle({ ...base, startTown: 'Grimsby', devilWeek: true })).toBe(
      'Devil Week · Grimsby'
    )
    expect(rideSubtitle({ ...base, startTown: null, devilWeek: true })).toBe('Devil Week')
  })

  it('gives the team for a flèche, falling back to "Flèche" with no team name', () => {
    const fleche = { ...base, eventType: 'fleche' as const, startTown: null }
    expect(rideSubtitle({ ...fleche, teamName: 'Chamois & Shenanigans' })).toBe(
      'Chamois & Shenanigans'
    )
    expect(rideSubtitle(fleche)).toBe('Flèche')
  })
})
