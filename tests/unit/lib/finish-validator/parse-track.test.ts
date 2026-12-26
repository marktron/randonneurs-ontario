import { describe, it, expect } from 'vitest'
import { mergeTracks, parseTrackFile, sniffTrackFormat } from '@/lib/finish-validator/parse-track'
import type { ParsedTrack } from '@/lib/finish-validator/types'
import { FitBuilder, RECORD_FIELDS, fitTimestamp, semicircles } from '@/tests/utils/fit-encoder'

const ms = (iso: string) => Date.parse(iso)
const utf8 = (s: string) => new TextEncoder().encode(s)

const GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Wahoo ELEMNT" xmlns="http://www.topografix.com/GPX/1/1">
<trk><name>Côte-à-côte 200 – été</name><trkseg>
<trkpt lat="43.65" lon="-79.38"><time>2025-06-14T10:00:00Z</time></trkpt>
</trkseg></trk></gpx>`

const TCX = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
<Activities><Activity Sport="Biking"><Lap><Track>
<Trackpoint><Time>2025-06-14T10:00:00Z</Time><Position><LatitudeDegrees>43.65</LatitudeDegrees><LongitudeDegrees>-79.38</LongitudeDegrees></Position></Trackpoint>
</Track></Lap></Activity></Activities></TrainingCenterDatabase>`

function fitFile(): Uint8Array {
  return new FitBuilder()
    .define(0, 20, RECORD_FIELDS)
    .message(0, [
      fitTimestamp('2025-06-14T10:00:00Z'),
      semicircles(43.65),
      semicircles(-79.38),
      null,
    ])
    .build()
}

function utf16(text: string, bigEndian: boolean): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2)
  out.set(bigEndian ? [0xfe, 0xff] : [0xff, 0xfe])
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    out[2 + i * 2 + (bigEndian ? 0 : 1)] = c >> 8
    out[2 + i * 2 + (bigEndian ? 1 : 0)] = c & 0xff
  }
  return out
}

describe('parseTrackFile', () => {
  it('tells the three formats apart from their content, whatever the file is called', () => {
    expect(parseTrackFile(utf8(GPX)).format).toBe('gpx')
    expect(parseTrackFile(utf8(TCX)).format).toBe('tcx')
    expect(parseTrackFile(fitFile()).format).toBe('fit')
    // A wrong or missing extension does not matter.
    expect(parseTrackFile(utf8(GPX), 'ride.fit').format).toBe('gpx')
    expect(parseTrackFile(fitFile(), 'ride.gpx').format).toBe('fit')
    expect(parseTrackFile(utf8(TCX), 'download').format).toBe('tcx')
  })

  it('returns the parsed points of each format', () => {
    const expected = ms('2025-06-14T10:00:00Z')
    for (const bytes of [utf8(GPX), utf8(TCX), fitFile()]) {
      const r = parseTrackFile(bytes)
      expect(r.kind).toBe('track')
      expect(r.points).toHaveLength(1)
      expect(r.points[0].t).toBe(expected)
      expect(r.points[0].lat).toBeCloseTo(43.65, 6)
      expect(r.points[0].lng).toBeCloseTo(-79.38, 6)
    }
  })

  it('decodes UTF-8 (with or without BOM) and UTF-16 text', () => {
    const name = 'Côte-à-côte 200 – été'
    expect(parseTrackFile(utf8(GPX)).name).toBe(name)
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8(GPX)])
    expect(parseTrackFile(withBom).name).toBe(name)
    expect(parseTrackFile(utf16(GPX, false)).name).toBe(name)
    expect(parseTrackFile(utf16(GPX, true)).name).toBe(name)
  })

  it('falls back to the extension when the root element is beyond the sniffed start', () => {
    const comment = `<!-- ${'x'.repeat(10_000)} -->`
    const late = GPX.replace('<gpx ', `${comment}<gpx `)
    expect(sniffTrackFormat(utf8(late))).toBeNull()
    expect(sniffTrackFormat(utf8(late), 'Ride.GPX')).toBe('gpx')
    expect(parseTrackFile(utf8(late), 'Ride.GPX').points).toHaveLength(1)
  })

  it('does not trust the extension for content that is not XML', () => {
    expect(sniffTrackFormat(utf8('lat,lon,time\n43,-79,now'), 'ride.gpx')).toBeNull()
    expect(() => parseTrackFile(utf8('lat,lon,time\n43,-79,now'), 'ride.gpx')).toThrow(
      /GPX, TCX or FIT/
    )
  })

  it('asks for the uncompressed file when given gzip or zip', () => {
    const gz = new Uint8Array([0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0, 0, 3, 1, 2, 3])
    expect(() => parseTrackFile(gz, 'ride.gpx.gz')).toThrow(/compressed \(gzip\).*unzip/)
    // Even when the name claims otherwise.
    expect(() => parseTrackFile(gz, 'ride.fit')).toThrow(/compressed \(gzip\)/)
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 20, 0, 0, 0])
    expect(() => parseTrackFile(zip, 'export.zip')).toThrow(/zip archive.*unzip/)
  })

  it('refuses other content in plain words that name the accepted formats', () => {
    expect(() => parseTrackFile(new Uint8Array(0), 'ride.gpx')).toThrow(/empty.*GPX, TCX or FIT/)
    expect(() => parseTrackFile(utf8('<kml xmlns="http://www.opengis.net/kml/2.2"/>'))).toThrow(
      /KML file.*GPX, TCX or FIT/
    )
    expect(() =>
      parseTrackFile(utf8('<!DOCTYPE html><html><body>Log in to Strava</body></html>'), 'ride.gpx')
    ).toThrow(/web page.*GPX, TCX or FIT/)
    expect(() =>
      parseTrackFile(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), 'a.jpg')
    ).toThrow(/not a ride recording we can read.*GPX, TCX or FIT/)
    expect(() => parseTrackFile(utf8('{"type":"FeatureCollection"}'), 'a.geojson')).toThrow(
      /GPX, TCX or FIT/
    )
  })
})

describe('mergeTracks', () => {
  const track = (
    over: Partial<ParsedTrack>,
    times: (string | null)[],
    latBase = 43
  ): ParsedTrack => ({
    format: 'gpx',
    kind: times.some((t) => t !== null) ? 'track' : 'route',
    points: times.map((t, i) => ({
      lat: latBase + i * 0.001,
      lng: -79,
      t: t === null ? null : ms(t),
    })),
    name: null,
    creator: null,
    warnings: [],
    ...over,
  })

  it('joins files in order of their first time, keeping each file intact', () => {
    const afternoon = track(
      { format: 'fit', name: 'Part 2', warnings: ['w-common', 'w-afternoon'] },
      ['2025-06-14T15:00:00Z', '2025-06-14T15:00:05Z'],
      45
    )
    const morning = track(
      { format: 'gpx', creator: 'Edge', warnings: ['w-common'] },
      [null, '2025-06-14T10:00:00Z', '2025-06-14T10:00:05Z'],
      44
    )
    const r = mergeTracks([afternoon, morning])
    expect(r.points.map((p) => p.lat)).toEqual([44, 44.001, 44.002, 45, 45.001])
    expect(r.points.map((p) => p.t)).toEqual([
      null,
      ms('2025-06-14T10:00:00Z'),
      ms('2025-06-14T10:00:05Z'),
      ms('2025-06-14T15:00:00Z'),
      ms('2025-06-14T15:00:05Z'),
    ])
    expect(r.format).toBe('gpx') // the format of the first file in ride order
    expect(r.kind).toBe('track')
    expect(r.name).toBe('Part 2')
    expect(r.creator).toBe('Edge')
    expect(r.warnings).toEqual([
      'w-common',
      'w-afternoon',
      '2 files were joined into one ride, in order of their start times.',
    ])
    // The inputs are not modified.
    expect(afternoon.points).toHaveLength(2)
    expect(morning.points).toHaveLength(3)
  })

  it('warns when the files overlap in time and does not reorder their points', () => {
    const a = track({}, ['2025-06-14T10:00:00Z', '2025-06-14T12:00:00Z'], 44)
    const b = track({}, ['2025-06-14T11:00:00Z', '2025-06-14T13:00:00Z'], 45)
    const r = mergeTracks([a, b])
    expect(r.points.map((p) => p.lat)).toEqual([44, 44.001, 45, 45.001])
    expect(r.warnings).toContain(
      'The files overlap in time, so the same stretch may be recorded twice.'
    )
    const apart = mergeTracks([a, track({}, ['2025-06-14T12:00:00Z', '2025-06-14T13:00:00Z'], 45)])
    expect(apart.warnings).toEqual([
      '2 files were joined into one ride, in order of their start times.',
    ])
  })

  it('never mixes a planned route into a recording', () => {
    const route = track({ warnings: ['route-warning'] }, [null, null], 50)
    const ride = track({}, ['2025-06-14T10:00:00Z'], 44)
    const ride2 = track({}, ['2025-06-14T09:00:00Z'], 43)
    const r = mergeTracks([route, ride, ride2])
    expect(r.kind).toBe('track')
    expect(r.points.map((p) => p.lat)).toEqual([43, 44])
    expect(r.warnings).toEqual([
      'route-warning',
      '2 files were joined into one ride, in order of their start times.',
      '1 file was left out because it holds a planned route, not a recording.',
    ])
  })

  it('joins routes in the order given when no file is a recording', () => {
    const r = mergeTracks([track({}, [null], 50), track({}, [null], 40)])
    expect(r.kind).toBe('route')
    expect(r.points.map((p) => p.lat)).toEqual([50, 40])
  })

  it('returns a copy of a single file and refuses an empty list', () => {
    const only = track({ warnings: ['w'] }, ['2025-06-14T10:00:00Z'])
    const r = mergeTracks([only])
    expect(r).toEqual(only)
    expect(r.points).not.toBe(only.points)
    expect(r.warnings).not.toBe(only.warnings)
    expect(() => mergeTracks([])).toThrow(/no file/)
  })
})
