import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseRusaResults, rusaResultsUrl } from '@/lib/external-results/rusa'

const html = readFileSync(join(__dirname, '../../../fixtures/rusa-results-page.html'), 'utf8')

describe('rusaResultsUrl', () => {
  it('rebuilds the canonical URL from the member id', () => {
    expect(
      rusaResultsUrl(' https://rusa.org/cgi-bin/resultsearch_PF.pl?mid=4242&sortby=date ')
    ).toBe('https://rusa.org/cgi-bin/resultsearch_PF.pl?mid=4242&sortby=date')
    expect(rusaResultsUrl('http://www.rusa.org/cgi-bin/resultsearch_PF.pl?mid=7')).toBe(
      'https://rusa.org/cgi-bin/resultsearch_PF.pl?mid=7&sortby=date'
    )
  })

  it.each([
    'not a url',
    'https://example.com/cgi-bin/resultsearch_PF.pl?mid=4242',
    'https://rusa.org.example.com/cgi-bin/resultsearch_PF.pl?mid=4242',
    'https://rusa.org/cgi-bin/other.pl?mid=4242',
    'https://rusa.org/cgi-bin/resultsearch_PF.pl',
    'https://rusa.org/cgi-bin/resultsearch_PF.pl?mid=12a',
    'file:///cgi-bin/resultsearch_PF.pl?mid=1',
    'https://user@127.0.0.1/cgi-bin/resultsearch_PF.pl?mid=1',
  ])('rejects %s', (input) => {
    expect(rusaResultsUrl(input)).toBeNull()
  })
})

describe('parseRusaResults', () => {
  const page = parseRusaResults(html)
  const byName = (name: string) => page.rides.filter((r) => r.eventName === name)

  it('reads the member name from the page header', () => {
    expect(page.memberName).toBe('DOE, Jane Q')
  })

  it('reads every ride row and skips year and total rows', () => {
    expect(page.rides).toHaveLength(20)
    expect(page.rides.every((r) => r.date && r.distanceKm && r.finishTime)).toBe(true)
  })

  it('reads an ACP brevet', () => {
    expect(byName('Okeechobee 600K')).toEqual([
      {
        homologationNumber: '454671',
        rusaType: 'ACPB',
        eventType: 'brevet',
        distanceKm: 600,
        date: '2026-03-14',
        region: 'FL: Southern',
        eventName: 'Okeechobee 600K',
        finishTime: '38:06',
      },
    ])
  })

  it('ignores the unpaved note inside the Km cell', () => {
    expect(byName('Garden State 1000')[0].distanceKm).toBe(1000)
  })

  it('reads the type from a cell that also holds an image', () => {
    const [ride] = byName('The Golden Falcon: The Prince awakens')
    expect(ride).toMatchObject({
      rusaType: 'RM',
      eventType: 'brevet',
      distanceKm: 1200,
      finishTime: '79:39',
    })
  })

  it('treats a permanent as a permanent with no region', () => {
    const [ride] = byName('FL: Hail Mary 203K')
    expect(ride).toMatchObject({
      rusaType: 'RUSAT',
      eventType: 'permanent',
      region: null,
      distanceKm: 203,
    })
  })

  it('treats RUSAP as a populaire, not a permanent', () => {
    const [ride] = byName('Northeast Populaire')
    expect(ride).toMatchObject({
      rusaType: 'RUSAP',
      eventType: 'populaire',
      distanceKm: 116,
      region: 'MI: Detroit',
    })
  })

  it('reads a flèche: actual distance, and no name when RUSA prints "?"', () => {
    const fleches = page.rides.filter((r) => r.eventType === 'fleche')
    expect(fleches).toEqual([
      {
        homologationNumber: 'US-8102-4441',
        rusaType: 'ACPF',
        eventType: 'fleche',
        distanceKm: 376,
        date: '2018-05-04',
        region: 'OH: Columbus',
        eventName: '',
        finishTime: '24:00',
      },
    ])
  })

  it('returns no rides for a page without a results table', () => {
    expect(parseRusaResults('<html><body>No results</body></html>')).toEqual({
      memberName: null,
      rides: [],
    })
  })

  it('leaves a bad date or time null instead of guessing', () => {
    const row = `<TR class='individual-ride-result'><TD>1</TD><TD>ACPB</TD><TD>200</TD><TD>&nbsp;</TD><TD>2026/02/31</TD><TD>X</TD><TD>R &amp; R</TD><TD>DNF</TD></TR>`
    expect(parseRusaResults(row).rides).toEqual([
      expect.objectContaining({ date: null, finishTime: null, eventName: 'R & R' }),
    ])
  })
})
