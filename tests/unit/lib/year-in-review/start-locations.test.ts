import { describe, expect, it } from 'vitest'
import { START_LOCATIONS, startTownFor, usableLocality } from '@/lib/year-in-review/start-locations'

const list = [
  { name: 'Near', lat: 43.0, lng: -80.0 },
  { name: 'Wide', lat: 43.0, lng: -80.05, radiusKm: 6 },
]

describe('usableLocality', () => {
  it('passes an ordinary town through, trimmed', () => {
    expect(usableLocality(' Barrie ')).toBe('Barrie')
  })

  it('rejects blanks, the province and full township names', () => {
    expect(usableLocality(null)).toBeNull()
    expect(usableLocality('  ')).toBeNull()
    expect(usableLocality('Ont.')).toBeNull()
    expect(usableLocality('Brudenell, Lyndoch and Raglan')).toBeNull()
    expect(usableLocality('Unorganized Centre Parry Sound')).toBeNull()
  })

  it('fixes known spellings', () => {
    expect(usableLocality('Lasalle')).toBe('LaSalle')
    expect(usableLocality('Saint Thomas')).toBe('St. Thomas')
  })
})

describe('startTownFor', () => {
  it('prefers a listed start within 2 km over the locality', () => {
    // About 1.1 km north of Near.
    expect(startTownFor({ lat: 43.01, lng: -80.0 }, 'Township', list)).toBe('Near')
  })

  it('falls back to the locality outside every radius', () => {
    expect(startTownFor({ lat: 43.2, lng: -80.0 }, 'Township', list)).toBe('Township')
  })

  it('gives no label with no match and no usable locality', () => {
    expect(startTownFor({ lat: 43.2, lng: -80.0 }, 'Ont.', list)).toBeNull()
    expect(startTownFor({ lat: 43.2, lng: -80.0 }, null, list)).toBeNull()
  })

  it('honours a wider radius and picks the nearest of several matches', () => {
    // 3.3 km north of Wide: outside 2 km, inside its 6 km.
    expect(startTownFor({ lat: 43.03, lng: -80.05 }, null, list)).toBe('Wide')
    // Inside both; Near is closer.
    expect(startTownFor({ lat: 43.0, lng: -80.005 }, null, list)).toBe('Near')
  })

  it('names the club starts the locality gets wrong', () => {
    expect(startTownFor({ lat: 43.0809, lng: -81.3759 }, 'Middlesex Centre')).toBe('Ilderton')
    expect(startTownFor({ lat: 43.861, lng: -79.5138 }, 'Vaughan')).toBe('Maple')
    expect(startTownFor({ lat: 43.8365, lng: -79.5081 }, 'Vaughan')).toBe('Concord')
    expect(startTownFor({ lat: 43.492, lng: -80.53 }, 'Woolwich')).toBe('Waterloo')
  })
})

describe('START_LOCATIONS', () => {
  it('resolves every listed point to its own name', () => {
    for (const location of START_LOCATIONS) {
      expect(startTownFor(location, null), location.name).toBe(location.name)
    }
  })
})
