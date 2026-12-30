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

  // RUSA prints the Climbing column only for members who have climbing data,
  // so the same ride is seven cells on one member's page and eight on another's.
  it('reads a page that has no Climbing column', () => {
    const noClimbing = `<B>ROE, Sam</B> | Some Club | 000001
      <TABLE><thead><TR>
      <TH>Cert No.</TH><TH><A HREF="/eventtypes.html">Type</A></TH><TH>Km</TH>
      <TH>Date</TH><TH>Region</TH><TH>Route</TH><TH>Time</TH>
      </TR></thead>
      <TR class="removable"><TD><B>2024</B></TD><TD colspan=6>Annual Total: 1200 km</TD></TR>
      <TR class='individual-ride-result' style='background-color:#E4E4E4'>
      <TD>20626</TD><td align="left">RM<img src='/Images/x.png' title='Icon' /></td><TD>1200</TD>
      <TD>2024/09/11</TD><TD>NY: Central/Western</TD>
      <TD><A HREF="/cgi-bin/routeview_PF.pl?rtid=2783">Western NY Waterfalls</A></TD><TD>87:42</TD>
      </TR>
      <TR class='individual-ride-result'>
      <TD>RUSA-T1</TD><TD>RUSAT</TD><TD>203</TD><TD>2024/01/21</TD><TD></TD>
      <TD><A HREF="/cgi-bin/permview_GF.pl?permid=1">FL: Hail Mary 203K</A></TD><TD>08:56</TD>
      </TR></TABLE>`
    expect(parseRusaResults(noClimbing)).toEqual({
      memberName: 'ROE, Sam',
      rides: [
        {
          homologationNumber: '20626',
          rusaType: 'RM',
          eventType: 'brevet',
          distanceKm: 1200,
          date: '2024-09-11',
          region: 'NY: Central/Western',
          eventName: 'Western NY Waterfalls',
          finishTime: '87:42',
        },
        {
          homologationNumber: 'RUSA-T1',
          rusaType: 'RUSAT',
          eventType: 'permanent',
          distanceKm: 203,
          date: '2024-01-21',
          region: null,
          eventName: 'FL: Hail Mary 203K',
          finishTime: '08:56',
        },
      ],
    })
  })

  it('reads nothing, not the wrong cells, when a column it needs is missing', () => {
    const noDate = `<TABLE><thead><TR><TH>Cert No.</TH><TH>Type</TH><TH>Km</TH><TH>Region</TH>
      <TH>Route</TH><TH>Time</TH></TR></thead>
      <TR class='individual-ride-result'><TD>1</TD><TD>ACPB</TD><TD>200</TD><TD>X</TD><TD>R</TD>
      <TD>09:00</TD></TR></TABLE>`
    expect(parseRusaResults(noDate).rides).toEqual([])
  })

  it('returns no rides for a page without a results table', () => {
    expect(parseRusaResults('<html><body>No results</body></html>')).toEqual({
      memberName: null,
      rides: [],
    })
  })

  it('leaves a bad date or time null instead of guessing', () => {
    const row = `<thead><TR><TH>Cert No.</TH><TH>Type</TH><TH>Km</TH><TH>Climbing</TH><TH>Date</TH><TH>Region</TH><TH>Route</TH><TH>Time</TH></TR></thead><TR class='individual-ride-result'><TD>1</TD><TD>ACPB</TD><TD>200</TD><TD>&nbsp;</TD><TD>2026/02/31</TD><TD>X</TD><TD>R &amp; R</TD><TD>DNF</TD></TR>`
    expect(parseRusaResults(row).rides).toEqual([
      expect.objectContaining({ date: null, finishTime: null, eventName: 'R & R' }),
    ])
  })
})
