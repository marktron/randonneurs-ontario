import { describe, it, expect } from 'vitest'
import { parseGpx, parseTcx, parseXmlTime } from '@/lib/finish-validator/parse-gpx'

const ms = (iso: string) => Date.parse(iso)

function gpx(body: string, rootAttrs = 'version="1.1" creator="Test Device"'): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx ${rootAttrs} xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`
}

describe('parseXmlTime', () => {
  it('reads UTC times with and without fractional seconds', () => {
    expect(parseXmlTime('2025-06-14T10:00:07Z')).toEqual({
      t: ms('2025-06-14T10:00:07Z'),
      zoned: true,
    })
    expect(parseXmlTime('2025-06-14T10:00:07.250Z')).toEqual({
      t: ms('2025-06-14T10:00:07Z') + 250,
      zoned: true,
    })
    // More digits than milliseconds are cut, never rounded into the next second.
    expect(parseXmlTime('2025-06-14T10:00:07.9999999Z')?.t).toBe(ms('2025-06-14T10:00:07Z') + 999)
  })

  it('applies +hh:mm, -hh:mm and +hhmm offsets', () => {
    expect(parseXmlTime('2025-06-14T06:00:07-04:00')?.t).toBe(ms('2025-06-14T10:00:07Z'))
    expect(parseXmlTime('2025-06-14T15:30:07+05:30')?.t).toBe(ms('2025-06-14T10:00:07Z'))
    expect(parseXmlTime('2025-06-14T12:00:07+0200')?.t).toBe(ms('2025-06-14T10:00:07Z'))
    // An offset can move the instant onto another day.
    expect(parseXmlTime('2025-06-14T22:00:00-04:00')?.t).toBe(ms('2025-06-15T02:00:00Z'))
  })

  it('reads a time with no zone as UTC and says so', () => {
    expect(parseXmlTime('2025-06-14T10:00:07')).toEqual({
      t: ms('2025-06-14T10:00:07Z'),
      zoned: false,
    })
  })

  it('refuses anything that is not an exact, real date and time', () => {
    for (const bad of [
      '',
      'yesterday',
      '2025-06-14',
      '2025-06-14T10:00Z',
      '2025-02-30T10:00:00Z',
      '2025-13-01T10:00:00Z',
      '2025-06-14T24:00:00Z',
      '2025-06-14T10:60:00Z',
      '2025-06-14T10:00:60Z',
      '2025-06-14T10:00:00+25:00',
      '14/06/2025 10:00:00',
      '1749895200',
    ]) {
      expect(parseXmlTime(bad), bad).toBeNull()
    }
  })
})

describe('parseGpx', () => {
  it('reads every track and segment in file order with time and elevation', () => {
    const r = parseGpx(
      gpx(`
      <metadata><name>Morning 200</name><time>2025-06-14T09:00:00Z</time></metadata>
      <trk><name>Track one</name>
        <trkseg>
          <trkpt lat="43.6500" lon="-79.3800"><ele>76.5</ele><time>2025-06-14T10:00:00Z</time></trkpt>
          <trkpt lat="43.6510" lon="-79.3810"><ele>77</ele><time>2025-06-14T10:00:05Z</time></trkpt>
        </trkseg>
        <trkseg>
          <trkpt lat="43.6520" lon="-79.3820"><time>2025-06-14T10:05:00Z</time></trkpt>
        </trkseg>
      </trk>
      <trk><trkseg>
        <trkpt lat="43.6530" lon="-79.3830"><ele>-3.25</ele><time>2025-06-14T11:00:00Z</time></trkpt>
      </trkseg></trk>`)
    )
    expect(r.format).toBe('gpx')
    expect(r.kind).toBe('track')
    expect(r.name).toBe('Morning 200')
    expect(r.creator).toBe('Test Device')
    expect(r.warnings).toEqual([])
    expect(r.points).toEqual([
      { lat: 43.65, lng: -79.38, t: ms('2025-06-14T10:00:00Z'), ele: 76.5 },
      { lat: 43.651, lng: -79.381, t: ms('2025-06-14T10:00:05Z'), ele: 77 },
      { lat: 43.652, lng: -79.382, t: ms('2025-06-14T10:05:00Z') },
      { lat: 43.653, lng: -79.383, t: ms('2025-06-14T11:00:00Z'), ele: -3.25 },
    ])
  })

  it('copes with prefixes, quotes, attribute order, self-closing points, CDATA, comments, BOM and CRLF', () => {
    const text =
      '\uFEFF<?xml version="1.0"?>\r\n' +
      "<gpx:gpx xmlns:gpx='http://www.topografix.com/GPX/1/1' version='1.1' creator='Garmin &amp; Co \"Edge\"'>\r\n" +
      '<!-- <trkpt lat="1" lon="1"><time>2000-01-01T00:00:00Z</time></trkpt> -->\r\n' +
      '<gpx:trk>\r\n<gpx:name><![CDATA[Bruce <Peninsula> 300]]></gpx:name>\r\n<gpx:trkseg>\r\n' +
      "<gpx:trkpt\r\n   lon='-81.25'\r\n   lat='44.75'>\r\n<gpx:time>2025-06-14T10:00:00.5Z</gpx:time>\r\n<gpx:ele>201.0</gpx:ele>\r\n</gpx:trkpt>\r\n" +
      '<gpx:trkpt lat = "44.76" lon = "-81.26" />\r\n' +
      '<gpx:trkpt lat="44.77" lon="-81.27"><gpx:time><![CDATA[2025-06-14T10:02:00Z]]></gpx:time></gpx:trkpt>\r\n' +
      '</gpx:trkseg>\r\n</gpx:trk>\r\n</gpx:gpx>\r\n'
    const r = parseGpx(text)
    expect(r.creator).toBe('Garmin & Co "Edge"')
    expect(r.name).toBe('Bruce <Peninsula> 300')
    expect(r.kind).toBe('track')
    expect(r.points).toEqual([
      { lat: 44.75, lng: -81.25, t: ms('2025-06-14T10:00:00Z') + 500, ele: 201 },
      { lat: 44.76, lng: -81.26, t: null },
      { lat: 44.77, lng: -81.27, t: ms('2025-06-14T10:02:00Z') },
    ])
    expect(r.warnings).toEqual(['1 point has no time.'])
  })

  it('takes time and elevation only from the point itself, not from its extensions', () => {
    const r = parseGpx(
      gpx(`<trk><trkseg>
        <trkpt lat="43.1" lon="-79.1">
          <extensions><x:time>1999-01-01T00:00:00Z</x:time><ele>9999</ele><lat>50</lat></extensions>
          <time>2025-06-14T10:00:00Z</time>
          <ele>12</ele>
        </trkpt>
        <trkpt lat="43.2" lon="-79.2">
          <extensions><time>1999-01-01T00:00:00Z</time><ele>9999</ele></extensions>
        </trkpt>
      </trkseg></trk>`)
    )
    expect(r.points).toEqual([
      { lat: 43.1, lng: -79.1, t: ms('2025-06-14T10:00:00Z'), ele: 12 },
      { lat: 43.2, lng: -79.2, t: null },
    ])
  })

  it('handles a ">" inside a quoted attribute value', () => {
    const r = parseGpx(
      gpx(
        `<trk><trkseg><trkpt note="a > b" lat="43.1" lon="-79.1"><time>2025-06-14T10:00:00Z</time></trkpt></trkseg></trk>`
      )
    )
    expect(r.points).toEqual([{ lat: 43.1, lng: -79.1, t: ms('2025-06-14T10:00:00Z') }])
  })

  it('reads zone offsets exactly and warns about times with no zone', () => {
    const r = parseGpx(
      gpx(`<trk><trkseg>
        <trkpt lat="43.1" lon="-79.1"><time>2025-06-14T06:00:00-04:00</time></trkpt>
        <trkpt lat="43.2" lon="-79.2"><time>2025-06-14T10:00:01</time></trkpt>
        <trkpt lat="43.3" lon="-79.3"><time> 2025-06-14T10:00:02 </time></trkpt>
      </trkseg></trk>`)
    )
    expect(r.points.map((p) => p.t)).toEqual([
      ms('2025-06-14T10:00:00Z'),
      ms('2025-06-14T10:00:01Z'),
      ms('2025-06-14T10:00:02Z'),
    ])
    expect(r.warnings).toEqual(['2 times have no time zone and were read as UTC.'])
  })

  it('drops points with impossible or unreadable positions and counts them', () => {
    const r = parseGpx(
      gpx(`<trk><trkseg>
        <trkpt lat="43.1" lon="-79.1"><time>2025-06-14T10:00:00Z</time></trkpt>
        <trkpt lat="0" lon="0"><time>2025-06-14T10:00:01Z</time></trkpt>
        <trkpt lat="0.0" lon="-0.0"><time>2025-06-14T10:00:01Z</time></trkpt>
        <trkpt lat="91" lon="-79.1"><time>2025-06-14T10:00:02Z</time></trkpt>
        <trkpt lat="43.1" lon="-180.5"><time>2025-06-14T10:00:03Z</time></trkpt>
        <trkpt lat="NaN" lon="-79.1"><time>2025-06-14T10:00:04Z</time></trkpt>
        <trkpt lat="43,1" lon="-79,1"><time>2025-06-14T10:00:05Z</time></trkpt>
        <trkpt lat="Infinity" lon="-79.1"><time>2025-06-14T10:00:06Z</time></trkpt>
        <trkpt lon="-79.1"><time>2025-06-14T10:00:07Z</time></trkpt>
        <trkpt lat="" lon=""><time>2025-06-14T10:00:08Z</time></trkpt>
        <trkpt lat="0" lon="-79.4"><time>2025-06-14T10:00:09Z</time></trkpt>
      </trkseg></trk>`)
    )
    // The equator point (0, -79.4) is real and stays; only exactly 0,0 goes.
    expect(r.points).toEqual([
      { lat: 43.1, lng: -79.1, t: ms('2025-06-14T10:00:00Z') },
      { lat: 0, lng: -79.4, t: ms('2025-06-14T10:00:09Z') },
    ])
    expect(r.warnings).toEqual([
      '9 points were left out because the position was missing, unreadable or impossible.',
    ])
  })

  it('drops a point whose time cannot be read instead of guessing', () => {
    const r = parseGpx(
      gpx(`<trk><trkseg>
        <trkpt lat="43.1" lon="-79.1"><time>2025-06-14T10:00:00Z</time></trkpt>
        <trkpt lat="43.2" lon="-79.2"><time>2025-02-30T10:00:00Z</time></trkpt>
        <trkpt lat="43.3" lon="-79.3"><time>10:00:02</time></trkpt>
        <trkpt lat="43.4" lon="-79.4"><time>2025-06-14T10:00:03Z</time></trkpt>
      </trkseg></trk>`)
    )
    expect(r.points.map((p) => p.lat)).toEqual([43.1, 43.4])
    expect(r.warnings).toEqual(['2 points were left out because the time could not be read.'])
  })

  it('ignores an unreadable elevation but keeps the point', () => {
    const r = parseGpx(
      gpx(
        `<trk><trkseg><trkpt lat="43.1" lon="-79.1"><ele>high</ele><time>2025-06-14T10:00:00Z</time></trkpt></trkseg></trk>`
      )
    )
    expect(r.points).toEqual([{ lat: 43.1, lng: -79.1, t: ms('2025-06-14T10:00:00Z') }])
    expect(r.warnings).toEqual([])
  })

  it('keeps file order and duplicates: it does not sort by time', () => {
    const r = parseGpx(
      gpx(`<trk><trkseg>
        <trkpt lat="43.3" lon="-79.3"><time>2025-06-14T10:00:10Z</time></trkpt>
        <trkpt lat="43.1" lon="-79.1"><time>2025-06-14T10:00:00Z</time></trkpt>
        <trkpt lat="43.1" lon="-79.1"><time>2025-06-14T10:00:00Z</time></trkpt>
      </trkseg></trk>`)
    )
    expect(r.points.map((p) => p.t)).toEqual([
      ms('2025-06-14T10:00:10Z'),
      ms('2025-06-14T10:00:00Z'),
      ms('2025-06-14T10:00:00Z'),
    ])
  })

  it('calls a track with no times at all a route, with a warning', () => {
    const r = parseGpx(
      gpx(`<trk><name>Planned 200</name><trkseg>
        <trkpt lat="43.1" lon="-79.1"><ele>80</ele></trkpt>
        <trkpt lat="43.2" lon="-79.2"><ele>81</ele></trkpt>
      </trkseg></trk>`)
    )
    expect(r.kind).toBe('route')
    expect(r.name).toBe('Planned 200')
    expect(r.points).toEqual([
      { lat: 43.1, lng: -79.1, t: null, ele: 80 },
      { lat: 43.2, lng: -79.2, t: null, ele: 81 },
    ])
    expect(r.warnings).toEqual([
      'None of the points in this file has a time, so it is a planned route line and not a recording of a ride.',
    ])
  })

  it('returns route points as a route when there is no track', () => {
    const r = parseGpx(
      gpx(`<wpt lat="44.0" lon="-80.0"><name>Control 1</name></wpt>
      <rte><name>Route name</name>
        <rtept lat="43.1" lon="-79.1"><time>2025-06-14T10:00:00Z</time></rtept>
        <rtept lat="43.2" lon="-79.2"/>
      </rte>`)
    )
    expect(r.kind).toBe('route')
    expect(r.name).toBe('Route name')
    expect(r.points.map((p) => [p.lat, p.lng])).toEqual([
      [43.1, -79.1],
      [43.2, -79.2],
    ])
    expect(r.warnings).toEqual(['This file holds a planned route and no recorded track.'])
  })

  it('returns waypoints as a route when there is nothing else', () => {
    const r = parseGpx(
      gpx(`<wpt lat="44.0" lon="-80.0"><name>Control 1</name></wpt><wpt lat="44.1" lon="-80.1"/>`)
    )
    expect(r.kind).toBe('route')
    expect(r.name).toBeNull()
    expect(r.points.map((p) => [p.lat, p.lng])).toEqual([
      [44, -80],
      [44.1, -80.1],
    ])
    expect(r.warnings).toEqual(['This file holds only waypoints and no recorded track.'])
  })

  it('uses the track, not waypoints or routes, when the file has all three', () => {
    const r = parseGpx(
      gpx(`<wpt lat="44.0" lon="-80.0"><time>2025-06-14T09:00:00Z</time></wpt>
      <rte><rtept lat="45.0" lon="-81.0"/></rte>
      <trk><trkseg><trkpt lat="43.1" lon="-79.1"><time>2025-06-14T10:00:00Z</time></trkpt></trkseg></trk>`)
    )
    expect(r.kind).toBe('track')
    expect(r.points).toEqual([{ lat: 43.1, lng: -79.1, t: ms('2025-06-14T10:00:00Z') }])
  })

  it('keeps the complete points of a cut-off file and drops the unfinished one', () => {
    const whole = gpx(`<trk><trkseg>
        <trkpt lat="43.1" lon="-79.1"><time>2025-06-14T10:00:00Z</time></trkpt>
        <trkpt lat="43.2" lon="-79.2"><time>2025-06-14T10:00:05Z</time></trkpt>
        <trkpt lat="43.3" lon="-79.3"><time>2025-06-14T10:00:10Z</time></trkpt>
      </trkseg></trk>`)
    // Cut inside the third point's <time>, and separately inside its opening tag.
    for (const cutAt of [whole.indexOf('10:00:10') + 3, whole.indexOf('lat="43.3"') + 6]) {
      const r = parseGpx(whole.slice(0, cutAt))
      expect(r.points).toEqual([
        { lat: 43.1, lng: -79.1, t: ms('2025-06-14T10:00:00Z') },
        { lat: 43.2, lng: -79.2, t: ms('2025-06-14T10:00:05Z') },
      ])
      expect(r.warnings).toContain(
        'The file ends in the middle of its data, so it may be incomplete.'
      )
    }
  })

  it('drops a point that another point opens inside (damaged file)', () => {
    const r = parseGpx(
      gpx(`<trk><trkseg>
        <trkpt lat="43.1" lon="-79.1"><time>2025-06-14T10:00:00Z</time>
        <trkpt lat="43.2" lon="-79.2"><time>2025-06-14T10:00:05Z</time></trkpt>
      </trkseg></trk>`)
    )
    expect(r.points).toEqual([{ lat: 43.2, lng: -79.2, t: ms('2025-06-14T10:00:05Z') }])
    expect(r.warnings).toEqual(['1 point was left out because the file is damaged around it.'])
  })

  it('reads a GPX 1.0 file (name directly under the root)', () => {
    const r = parseGpx(
      `<gpx version="1.0" creator="Old GPS"><name>Old ride</name><trk><trkseg><trkpt lat="43.1" lon="-79.1"><time>2009-06-14T10:00:00Z</time></trkpt></trkseg></trk></gpx>`
    )
    expect(r.name).toBe('Old ride')
    expect(r.creator).toBe('Old GPS')
    expect(r.points).toHaveLength(1)
  })

  it('reports an empty GPX file without throwing', () => {
    const r = parseGpx(gpx(''))
    expect(r.points).toEqual([])
    expect(r.kind).toBe('route')
    expect(r.warnings).toEqual(['This file has no points.'])
  })

  it('throws on text that is not GPX', () => {
    expect(() => parseGpx('<html><body>Sign in</body></html>')).toThrow(/not a GPX file/)
    expect(() => parseGpx('hello')).toThrow(/not a GPX file/)
  })

  it('reads a large file in one pass', () => {
    const n = 50_000
    const t0 = ms('2025-06-14T10:00:00Z')
    const parts: string[] = []
    for (let i = 0; i < n; i++) {
      parts.push(
        `<trkpt lat="${(43 + i * 1e-5).toFixed(6)}" lon="${(-79 - i * 1e-5).toFixed(6)}"><ele>100</ele><time>${new Date(t0 + i * 1000).toISOString()}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>140</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>\n`
      )
    }
    const r = parseGpx(gpx(`<trk><trkseg>${parts.join('')}</trkseg></trk>`))
    expect(r.points).toHaveLength(n)
    expect(r.points[n - 1]).toEqual({
      lat: Number((43 + (n - 1) * 1e-5).toFixed(6)),
      lng: Number((-79 - (n - 1) * 1e-5).toFixed(6)),
      t: t0 + (n - 1) * 1000,
      ele: 100,
    })
    expect(r.warnings).toEqual([])
  })
})

describe('parseTcx', () => {
  const tcx = (body: string) =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">${body}</TrainingCenterDatabase>`

  it('reads activity trackpoints and skips the ones with no position', () => {
    const r = parseTcx(
      tcx(`<Activities><Activity Sport="Biking"><Id>2025-06-14T10:00:00Z</Id>
        <Lap StartTime="2025-06-14T10:00:00Z"><Track>
          <Trackpoint><Time>2025-06-14T10:00:00.000Z</Time>
            <Position><LatitudeDegrees>43.65</LatitudeDegrees><LongitudeDegrees>-79.38</LongitudeDegrees></Position>
            <AltitudeMeters>76.4</AltitudeMeters><DistanceMeters>0</DistanceMeters>
            <Extensions><ns3:TPX><ns3:Speed>5</ns3:Speed></ns3:TPX></Extensions></Trackpoint>
          <Trackpoint><Time>2025-06-14T10:00:01Z</Time><HeartRateBpm><Value>120</Value></HeartRateBpm></Trackpoint>
          <Trackpoint><Time>2025-06-14T06:00:02-04:00</Time>
            <Position><LongitudeDegrees>-79.39</LongitudeDegrees><LatitudeDegrees>43.66</LatitudeDegrees></Position></Trackpoint>
        </Track></Lap>
        <Lap StartTime="2025-06-14T11:00:00Z"><Track>
          <Trackpoint><Time>2025-06-14T11:00:00Z</Time>
            <Position><LatitudeDegrees>43.67</LatitudeDegrees><LongitudeDegrees>-79.40</LongitudeDegrees></Position></Trackpoint>
        </Track></Lap>
        <Creator xsi:type="Device_t"><Name>Edge 1040</Name><UnitId>1</UnitId></Creator>
      </Activity></Activities>
      <Author xsi:type="Application_t"><Name>Garmin Connect API</Name></Author>`)
    )
    expect(r.format).toBe('tcx')
    expect(r.kind).toBe('track')
    expect(r.creator).toBe('Edge 1040')
    expect(r.name).toBeNull()
    expect(r.warnings).toEqual([])
    expect(r.points).toEqual([
      { lat: 43.65, lng: -79.38, t: ms('2025-06-14T10:00:00Z'), ele: 76.4 },
      { lat: 43.66, lng: -79.39, t: ms('2025-06-14T10:00:02Z') },
      { lat: 43.67, lng: -79.4, t: ms('2025-06-14T11:00:00Z') },
    ])
  })

  it('drops impossible positions and unreadable times', () => {
    const point = (lat: string, lng: string, time: string) =>
      `<Trackpoint><Time>${time}</Time><Position><LatitudeDegrees>${lat}</LatitudeDegrees><LongitudeDegrees>${lng}</LongitudeDegrees></Position></Trackpoint>`
    const r = parseTcx(
      tcx(`<Activities><Activity><Lap><Track>
        ${point('43.65', '-79.38', '2025-06-14T10:00:00Z')}
        ${point('0', '0', '2025-06-14T10:00:01Z')}
        ${point('95', '-79.38', '2025-06-14T10:00:02Z')}
        ${point('43.66', '-79.39', 'noon')}
        ${point('43.67', '-79.40', '2025-06-14T10:00:04')}
      </Track></Lap></Activity></Activities>`)
    )
    expect(r.points).toEqual([
      { lat: 43.65, lng: -79.38, t: ms('2025-06-14T10:00:00Z') },
      { lat: 43.67, lng: -79.4, t: ms('2025-06-14T10:00:04Z') },
    ])
    expect(r.warnings).toEqual([
      '2 points were left out because the position was missing, unreadable or impossible.',
      '1 point was left out because the time could not be read.',
      '1 time has no time zone and was read as UTC.',
    ])
  })

  it('treats a course as a route and does not pass on its made-up times', () => {
    const r = parseTcx(
      tcx(`<Courses><Course><Name>Planned 300</Name><Track>
        <Trackpoint><Time>2025-06-14T10:00:00Z</Time><Position><LatitudeDegrees>43.65</LatitudeDegrees><LongitudeDegrees>-79.38</LongitudeDegrees></Position><AltitudeMeters>80</AltitudeMeters></Trackpoint>
        <Trackpoint><Time>2025-06-14T10:00:30Z</Time><Position><LatitudeDegrees>43.66</LatitudeDegrees><LongitudeDegrees>-79.39</LongitudeDegrees></Position></Trackpoint>
      </Track></Course></Courses>`)
    )
    expect(r.kind).toBe('route')
    expect(r.name).toBe('Planned 300')
    expect(r.points).toEqual([
      { lat: 43.65, lng: -79.38, t: null, ele: 80 },
      { lat: 43.66, lng: -79.39, t: null },
    ])
    expect(r.warnings).toEqual([
      'This file holds a planned course and no recorded activity. Its times come from the planner, so they were not used.',
    ])
  })

  it('uses the activity and leaves the course out when a file has both', () => {
    const r = parseTcx(
      tcx(`<Courses><Course><Name>Plan</Name><Track>
        <Trackpoint><Time>2025-06-14T10:00:00Z</Time><Position><LatitudeDegrees>50</LatitudeDegrees><LongitudeDegrees>-90</LongitudeDegrees></Position></Trackpoint>
      </Track></Course></Courses>
      <Activities><Activity><Lap><Track>
        <Trackpoint><Time>2025-06-14T10:00:00Z</Time><Position><LatitudeDegrees>43.65</LatitudeDegrees><LongitudeDegrees>-79.38</LongitudeDegrees></Position></Trackpoint>
      </Track></Lap></Activity></Activities>`)
    )
    expect(r.kind).toBe('track')
    expect(r.points).toEqual([{ lat: 43.65, lng: -79.38, t: ms('2025-06-14T10:00:00Z') }])
  })

  it('falls back to the author as creator', () => {
    const r = parseTcx(
      tcx(`<Activities><Activity><Lap><Track>
        <Trackpoint><Time>2025-06-14T10:00:00Z</Time><Position><LatitudeDegrees>43.65</LatitudeDegrees><LongitudeDegrees>-79.38</LongitudeDegrees></Position></Trackpoint>
      </Track></Lap></Activity></Activities><Author><Name>RideWithGPS</Name></Author>`)
    )
    expect(r.creator).toBe('RideWithGPS')
  })

  it('throws on text that is not TCX', () => {
    expect(() => parseTcx('<gpx><trk/></gpx>')).toThrow(/not a TCX file/)
  })
})
