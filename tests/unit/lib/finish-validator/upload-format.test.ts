import { describe, it, expect } from 'vitest'
import {
  detectTrackUpload,
  isAllowedTrackUpload,
  TRACK_UPLOAD_ACCEPT,
  TRACK_UPLOAD_EXTENSIONS,
} from '@/lib/finish-validator/upload-format'

const text = (s: string) => new TextEncoder().encode(s)
/** The 14-byte header every FIT file starts with: its size, then ".FIT" at bytes 8 to 11. */
const fitHeader = () => new Uint8Array([14, 0x20, 0, 0, 0, 0, 0, 0, 0x2e, 0x46, 0x49, 0x54, 0, 0])

describe('detectTrackUpload', () => {
  it('recognises a FIT file by its content', () => {
    expect(detectTrackUpload(fitHeader(), 'ride.fit')).toEqual({
      ok: true,
      format: 'fit',
      contentType: 'application/vnd.ant.fit',
    })
    expect(detectTrackUpload(fitHeader(), 'RIDE.FIT')).toMatchObject({ ok: true, format: 'fit' })
  })

  it('recognises GPX and TCX by their content, whatever XML name they carry', () => {
    const gpx = text('<?xml version="1.0"?>\n<gpx version="1.1" creator="x">')
    const tcx = text('<?xml version="1.0"?>\n<TrainingCenterDatabase xmlns="x">')

    expect(detectTrackUpload(gpx, 'ride.gpx')).toEqual({
      ok: true,
      format: 'gpx',
      contentType: 'application/gpx+xml',
    })
    expect(detectTrackUpload(gpx, 'export.xml')).toMatchObject({ ok: true, format: 'gpx' })
    expect(detectTrackUpload(tcx, 'ride.tcx')).toEqual({
      ok: true,
      format: 'tcx',
      contentType: 'application/vnd.garmin.tcx+xml',
    })
    expect(detectTrackUpload(tcx, 'export.xml')).toMatchObject({ ok: true, format: 'tcx' })
  })

  it('turns away a web page, a photo and a zip saved under a ride file name', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1])
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])

    for (const [bytes, name] of [
      [text('<!DOCTYPE html><html><body>Strava</body></html>'), 'ride.xml'],
      [jpeg, 'ride.fit'],
      [zip, 'ride.fit'],
      [text('just some notes about my ride'), 'ride.gpx'],
      [new Uint8Array(0), 'ride.gpx'],
    ] as const) {
      const detected = detectTrackUpload(bytes, name)
      expect(detected.ok).toBe(false)
      if (!detected.ok) expect(detected.error).toMatch(/not a ride recording we can read/)
    }
  })

  it('asks for a rename when the name contradicts the content', () => {
    const fitNamedGpx = detectTrackUpload(fitHeader(), 'ride.gpx')
    expect(fitNamedGpx).toEqual({
      ok: false,
      error: expect.stringMatching(/looks like a FIT file.*Rename it to end in \.fit/),
    })

    const gpxNamedFit = detectTrackUpload(text('<gpx version="1.1">'), 'ride.fit')
    expect(gpxNamedFit).toEqual({
      ok: false,
      error: expect.stringMatching(/looks like a GPX file.*Rename it to end in \.gpx/),
    })

    expect(detectTrackUpload(fitHeader(), 'ride').ok).toBe(false)
  })
})

describe('isAllowedTrackUpload', () => {
  it('accepts each ride format under its own type', () => {
    expect(isAllowedTrackUpload('a.gpx', 'application/gpx+xml')).toBe(true)
    expect(isAllowedTrackUpload('a.xml', 'application/xml')).toBe(true)
    expect(isAllowedTrackUpload('a.tcx', 'application/vnd.garmin.tcx+xml')).toBe(true)
    expect(isAllowedTrackUpload('a.fit', 'application/vnd.ant.fit')).toBe(true)
  })

  it('refuses a type or extension outside the list, and a FIT name with a non-FIT type', () => {
    expect(isAllowedTrackUpload('a.fit', 'application/octet-stream')).toBe(false)
    expect(isAllowedTrackUpload('a.fit', 'application/gpx+xml')).toBe(false)
    expect(isAllowedTrackUpload('a.gpx', 'application/vnd.ant.fit')).toBe(false)
    expect(isAllowedTrackUpload('a.kml', 'application/xml')).toBe(false)
    expect(isAllowedTrackUpload('a.gpx.exe', 'application/gpx+xml')).toBe(false)
    expect(isAllowedTrackUpload('', 'application/gpx+xml')).toBe(false)
  })

  it('offers in the file picker exactly the extensions the server accepts', () => {
    expect(TRACK_UPLOAD_ACCEPT.split(',').sort()).toEqual(
      TRACK_UPLOAD_EXTENSIONS.map((e) => `.${e}`).sort()
    )
  })
})
