/**
 * Tests of the FIT decoder.
 *
 * Most files here are built by the test encoder in tests/utils/fit-encoder.ts.
 * So that the decoder is not only checked against our own reading of the
 * protocol, it was also cross-checked outside the repo against three
 * independent implementations: Garmin's official JavaScript SDK
 * (@garmin/fitsdk 21.223.0), fit-file-parser (npm) and fitdecode (Python).
 * All of them agreed point for point (position, time, altitude) on real device
 * files from the python-fitparse test set (Edge 820, Fenix 2 and 5, a
 * developer-data file), on a file written by the Garmin SDK's Encoder, and on
 * files from our own encoder covering big-endian definitions, developer
 * fields, compressed timestamps and chained files. (The Garmin JS SDK does not
 * decode compressed-timestamp headers; those were checked against the other two.)
 *
 * tests/fixtures/finish-validator/sdk-encoded-activity.fit is the file written
 * by the Garmin SDK Encoder from synthetic data, and
 * sdk-encoded-activity.expected.json is what the Garmin SDK Decoder reads back
 * from it, so the fixture test below compares against Garmin's code, not ours.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import { fitCrc, looksLikeFit, parseFit } from '@/lib/finish-validator/parse-fit'
import {
  FILE_ID_FIELDS,
  FitBuilder,
  RECORD_FIELDS,
  chainFit,
  fitAltitude,
  fitTimestamp,
  semicircles,
} from '@/tests/utils/fit-encoder'

const ms = (iso: string) => Date.parse(iso)
const T0 = fitTimestamp('2025-06-14T10:00:00Z')
const FIXTURES = path.join(process.cwd(), 'tests/fixtures/finish-validator')

/** Degrees as the decoder will see them after the round trip through semicircles. */
const deg = (d: number) => (semicircles(d) * 180) / 2 ** 31

function simpleActivity(opts: { bigEndian?: boolean } = {}): FitBuilder {
  return new FitBuilder()
    .define(0, 0, FILE_ID_FIELDS, opts)
    .message(0, [4, 1, 3122])
    .define(1, 20, RECORD_FIELDS, opts)
    .message(1, [T0, semicircles(43.65), semicircles(-79.38), fitAltitude(76.4)])
    .message(1, [T0 + 1, semicircles(43.6501), semicircles(-79.3802), fitAltitude(-12.2)])
    .message(1, [T0 + 7, semicircles(43.6502), semicircles(-79.3804), null])
}

const SIMPLE_POINTS = [
  { lat: deg(43.65), lng: deg(-79.38), t: ms('2025-06-14T10:00:00Z'), ele: 76.4 },
  { lat: deg(43.6501), lng: deg(-79.3802), t: ms('2025-06-14T10:00:01Z'), ele: -12.2 },
  { lat: deg(43.6502), lng: deg(-79.3804), t: ms('2025-06-14T10:00:07Z') },
]

function expectPoints(
  actual: { lat: number; lng: number; t: number | null; ele?: number | null }[],
  expected: { lat: number; lng: number; t: number | null; ele?: number }[]
) {
  expect(actual).toHaveLength(expected.length)
  expected.forEach((e, i) => {
    const a = actual[i]
    expect(a.lat, `lat of point ${i}`).toBe(e.lat)
    expect(a.lng, `lng of point ${i}`).toBe(e.lng)
    expect(a.t, `time of point ${i}`).toBe(e.t)
    if (e.ele === undefined) expect(a.ele ?? null, `ele of point ${i}`).toBeNull()
    else expect(a.ele, `ele of point ${i}`).toBeCloseTo(e.ele, 6)
  })
}

describe('parseFit', () => {
  it('reads positions, exact times and altitude from record messages', () => {
    const r = parseFit(simpleActivity().build())
    expect(r.format).toBe('fit')
    expect(r.kind).toBe('track')
    expect(r.name).toBeNull()
    expect(r.creator).toBe('Garmin (product 3122)')
    expect(r.warnings).toEqual([])
    expectPoints(r.points, SIMPLE_POINTS)
    // Semicircles to degrees is exact enough to sit within a centimetre.
    expect(r.points[0].lat).toBeCloseTo(43.65, 7)
    expect(r.points[0].lng).toBeCloseTo(-79.38, 7)
  })

  it('reads the legacy 12-byte header the same as the 14-byte one', () => {
    const r12 = parseFit(simpleActivity().build({ headerSize: 12 }))
    expect(r12.warnings).toEqual([])
    expectPoints(r12.points, SIMPLE_POINTS)
  })

  it('reads big-endian definitions', () => {
    const r = parseFit(simpleActivity({ bigEndian: true }).build())
    expect(r.creator).toBe('Garmin (product 3122)')
    expect(r.warnings).toEqual([])
    expectPoints(r.points, SIMPLE_POINTS)
  })

  it('switches byte order when a local type is redefined', () => {
    const b = new FitBuilder()
      .define(0, 20, RECORD_FIELDS)
      .message(0, [T0, semicircles(43.65), semicircles(-79.38), fitAltitude(76.4)])
      .define(0, 20, RECORD_FIELDS, { bigEndian: true })
      .message(0, [T0 + 1, semicircles(43.6501), semicircles(-79.3802), fitAltitude(-12.2)])
      // Redefined again with the fields in another order.
      .define(0, 20, [
        { num: 1, type: 'sint32' },
        { num: 3, type: 'uint8' },
        { num: 0, type: 'sint32' },
        { num: 253, type: 'uint32' },
      ])
      .message(0, [semicircles(-79.3804), 140, semicircles(43.6502), T0 + 7])
    const r = parseFit(b.build())
    expect(r.warnings).toEqual([])
    expectPoints(r.points, SIMPLE_POINTS)
  })

  it('skips developer fields by their size', () => {
    const b = new FitBuilder()
      .define(3, 20, RECORD_FIELDS, {
        devFields: [
          { num: 0, size: 1 },
          { num: 1, size: 4 },
          { num: 2, size: 7, devIndex: 1 },
        ],
      })
      .message(3, [T0, semicircles(43.65), semicircles(-79.38), fitAltitude(76.4)], 0x40)
      .message(3, [T0 + 1, semicircles(43.6501), semicircles(-79.3802), fitAltitude(-12.2)], 0xff)
      // A following definition proves the developer part of the definition was sized right.
      .define(4, 20, RECORD_FIELDS, { bigEndian: true, devFields: [{ num: 0, size: 2 }] })
      .message(4, [T0 + 7, semicircles(43.6502), semicircles(-79.3804), null], 0x00)
    const r = parseFit(b.build())
    expect(r.warnings).toEqual([])
    expectPoints(r.points, SIMPLE_POINTS)
  })

  it('skips unknown messages and unknown fields by size', () => {
    const b = new FitBuilder()
      .define(7, 0xff42, [
        { num: 9, type: 'byte', size: 11 },
        { num: 253, type: 'uint32' },
      ])
      .define(1, 20, [
        { num: 200, type: 'string', size: 5 },
        { num: 253, type: 'uint32' },
        { num: 5, type: 'uint32' },
        { num: 0, type: 'sint32' },
        { num: 6, type: 'uint16', size: 6 },
        { num: 1, type: 'sint32' },
        { num: 2, type: 'uint16' },
      ])
      .message(7, [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], T0 - 500])
      .message(1, [
        'abcd',
        T0,
        123456,
        semicircles(43.65),
        [1, 2, 3],
        semicircles(-79.38),
        fitAltitude(76.4),
      ])
      .message(7, [[0x40, 0x80, 0xff, 0, 0, 0, 0, 0, 0, 0, 0], T0 - 400])
      .message(1, [
        '',
        T0 + 1,
        null,
        semicircles(43.6501),
        null,
        semicircles(-79.3802),
        fitAltitude(-12.2),
      ])
    const r = parseFit(b.build())
    expect(r.warnings).toEqual([])
    expectPoints(r.points, SIMPLE_POINTS.slice(0, 2))
  })

  it('prefers enhanced_altitude and falls back to altitude', () => {
    const b = new FitBuilder()
      .define(0, 20, [...RECORD_FIELDS, { num: 78, type: 'uint32' }])
      .message(0, [
        T0,
        semicircles(43.65),
        semicircles(-79.38),
        fitAltitude(10),
        fitAltitude(3500.6),
      ])
      .message(0, [T0 + 1, semicircles(43.65), semicircles(-79.38), fitAltitude(11), null])
      .message(0, [T0 + 2, semicircles(43.65), semicircles(-79.38), null, null])
    const r = parseFit(b.build())
    expect(r.points[0].ele).toBeCloseTo(3500.6, 6)
    expect(r.points[1].ele).toBeCloseTo(11, 6)
    expect(r.points[2].ele ?? null).toBeNull()
  })

  it('skips records with no position or an invalid one', () => {
    const b = new FitBuilder()
      .define(0, 20, RECORD_FIELDS)
      .message(0, [T0, null, null, fitAltitude(76.4)])
      .message(0, [T0 + 1, semicircles(43.65), null, fitAltitude(76.4)])
      .message(0, [T0 + 2, null, semicircles(-79.38), fitAltitude(76.4)])
      .message(0, [T0 + 3, semicircles(43.65), semicircles(-79.38), fitAltitude(76.4)])
      // A record type with no position fields at all (indoor trainer).
      .define(1, 20, [
        { num: 253, type: 'uint32' },
        { num: 3, type: 'uint8' },
      ])
      .message(1, [T0 + 4, 150])
    const r = parseFit(b.build())
    expect(r.warnings).toEqual([])
    expectPoints(r.points, [
      { lat: deg(43.65), lng: deg(-79.38), t: ms('2025-06-14T10:00:03Z'), ele: 76.4 },
    ])
  })

  it('drops 0,0 and latitudes beyond the poles, with a count', () => {
    const b = new FitBuilder()
      .define(0, 20, RECORD_FIELDS)
      .message(0, [T0, 0, 0, null])
      .message(0, [T0 + 1, semicircles(120), semicircles(-79.38), null])
      .message(0, [T0 + 2, -2147483648, semicircles(-79.38), null])
      .message(0, [T0 + 3, semicircles(-33.9), semicircles(151.2), null])
    const r = parseFit(b.build())
    expectPoints(r.points, [{ lat: deg(-33.9), lng: deg(151.2), t: ms('2025-06-14T10:00:03Z') }])
    expect(r.warnings).toEqual(['3 points were left out because the position was impossible.'])
  })

  it('rebuilds compressed timestamps, including the 5-bit rollover', () => {
    const pos = [semicircles(43.65), semicircles(-79.38)]
    // T0 has low 5 bits = T0 & 31; pick offsets relative to that.
    const low = T0 & 31
    const b = new FitBuilder()
      .define(0, 20, RECORD_FIELDS)
      .define(1, 20, [
        { num: 0, type: 'sint32' },
        { num: 1, type: 'sint32' },
      ])
      .message(0, [T0, ...pos, null])
      .compressed(1, (low + 3) & 31, pos) // T0 + 3
      .compressed(1, (low + 3) & 31, pos) // same second: no rollover
      .compressed(1, (low + 31) & 31, pos) // T0 + 31
      .compressed(1, (low + 34) & 31, pos) // T0 + 34
      .compressed(1, (low + 34 + 31) & 31, pos) // T0 + 65
      // A full timestamp resets the reference.
      .message(0, [T0 + 1000, ...pos, null])
      .compressed(1, (T0 + 1005) & 31, pos) // T0 + 1005
    const r = parseFit(b.build())
    expect(r.warnings).toEqual([])
    expect(r.points.map((p) => (p.t as number) / 1000 - ms('2025-06-14T10:00:00Z') / 1000)).toEqual(
      [0, 3, 3, 31, 34, 65, 1000, 1005]
    )
  })

  it('takes the reference for compressed timestamps from any message with a timestamp', () => {
    const pos = [semicircles(43.65), semicircles(-79.38)]
    const b = new FitBuilder()
      // An event message (global 21) carries the only full timestamp.
      .define(0, 21, [
        { num: 253, type: 'uint32' },
        { num: 0, type: 'enum' },
      ])
      .define(2, 20, [
        { num: 0, type: 'sint32' },
        { num: 1, type: 'sint32' },
      ])
      .message(0, [T0 + 100, 0])
      .compressed(2, (T0 + 104) & 31, pos)
    const r = parseFit(b.build())
    expect(r.points.map((p) => p.t)).toEqual([ms('2025-06-14T10:00:00Z') + 104_000])
  })

  it('gives no time to a compressed-timestamp record that has no full timestamp before it', () => {
    const pos = [semicircles(43.65), semicircles(-79.38)]
    const b = new FitBuilder()
      .define(0, 20, RECORD_FIELDS)
      .define(1, 20, [
        { num: 0, type: 'sint32' },
        { num: 1, type: 'sint32' },
      ])
      .compressed(1, 5, pos)
      .message(0, [T0, ...pos, null])
    const r = parseFit(b.build())
    expect(r.points.map((p) => p.t)).toEqual([null, ms('2025-06-14T10:00:00Z')])
    expect(r.warnings).toEqual([
      '1 point has no time because the file gives no full time before it.',
    ])
  })

  it('does not turn a seconds-since-power-on timestamp into a date', () => {
    const pos = [semicircles(43.65), semicircles(-79.38)]
    const b = new FitBuilder()
      .define(0, 20, RECORD_FIELDS)
      .message(0, [1234, ...pos, null])
      .message(0, [null, ...pos, null])
      .message(0, [T0, ...pos, null])
    const r = parseFit(b.build())
    expect(r.points.map((p) => p.t)).toEqual([null, null, ms('2025-06-14T10:00:00Z')])
    expect(r.warnings).toEqual([
      '1 point has no time because the device had not set its clock yet.',
    ])
  })

  it('reads chained files one after another, each with its own definitions', () => {
    const first = simpleActivity().build()
    const second = new FitBuilder()
      // Local type 1 means something else in this file, and it is big-endian.
      .define(
        1,
        20,
        [
          { num: 1, type: 'sint32' },
          { num: 0, type: 'sint32' },
          { num: 253, type: 'uint32' },
        ],
        { bigEndian: true }
      )
      .message(1, [semicircles(-79.5), semicircles(43.7), T0 + 3600])
      .build({ headerSize: 12 })
    const r = parseFit(chainFit(first, second, first))
    expect(r.warnings).toEqual([])
    expectPoints(r.points, [
      ...SIMPLE_POINTS,
      { lat: deg(43.7), lng: deg(-79.5), t: ms('2025-06-14T11:00:00Z') },
      ...SIMPLE_POINTS,
    ])
  })

  it('does not carry a compressed-timestamp reference from one chained file into the next', () => {
    const pos = [semicircles(43.65), semicircles(-79.38)]
    const first = simpleActivity().build()
    const second = new FitBuilder()
      .define(1, 20, [
        { num: 0, type: 'sint32' },
        { num: 1, type: 'sint32' },
      ])
      .compressed(1, 9, pos)
      .build()
    const r = parseFit(chainFit(first, second))
    expect(r.points).toHaveLength(4)
    expect(r.points[3].t).toBeNull()
  })

  it('returns what it read from a truncated file, with a warning', () => {
    const whole = simpleActivity().build()
    // Cut in the middle of the third record.
    const cut = whole.slice(0, whole.length - 2 - 6)
    const r = parseFit(cut)
    expectPoints(r.points, SIMPLE_POINTS.slice(0, 2))
    expect(r.warnings).toEqual([
      'The file is cut off before its end. The points read before the cut were kept.',
    ])
    // Cut right after the header: no points, still no throw.
    const headerOnly = parseFit(whole.slice(0, 14))
    expect(headerOnly.points).toEqual([])
    expect(headerOnly.kind).toBe('route')
    expect(headerOnly.warnings).toContain(
      'The file is cut off before its end. The points read before the cut were kept.'
    )
  })

  it('never throws and never invents a point, wherever a file is cut', () => {
    const b = simpleActivity({ bigEndian: true })
    b.define(2, 20, RECORD_FIELDS, { devFields: [{ num: 0, size: 3 }] })
    for (let i = 0; i < 5; i++) {
      b.message(2, [T0 + 10 + i, semicircles(43.66 + i * 0.001), semicircles(-79.39), null])
    }
    const whole = b.build()
    const all = parseFit(whole).points
    expect(all).toHaveLength(8)
    for (let n = 12; n < whole.length; n++) {
      const r = parseFit(whole.slice(0, n))
      // Whatever comes back is a prefix of the true list of points.
      expect(r.points, `cut at ${n}`).toEqual(all.slice(0, r.points.length))
      expect(r.warnings.length, `cut at ${n}`).toBeGreaterThan(0)
    }
  })

  it('reads a file whose header never got its data size (device lost power)', () => {
    const whole = simpleActivity().build({ dataSizeOverride: 0 })
    const r = parseFit(whole)
    expectPoints(r.points, SIMPLE_POINTS)
    expect(r.warnings).toHaveLength(1)
    expect(r.warnings[0]).toMatch(/does not say how long it is/)
  })

  it('stops at a data message of an undefined local type and keeps what came before', () => {
    const b = simpleActivity().raw([0x09, 1, 2, 3, 4])
    b.message(1, [T0 + 9, semicircles(50), semicircles(-90), null])
    const r = parseFit(b.build())
    expectPoints(r.points, SIMPLE_POINTS)
    expect(r.warnings).toEqual([
      'The file is damaged part way through. The points read before the damage were kept and the rest was left out.',
    ])
  })

  it('warns when the checksum does not match', () => {
    const r = parseFit(simpleActivity().build({ corruptCrc: true }))
    expectPoints(r.points, SIMPLE_POINTS)
    expect(r.warnings).toHaveLength(1)
    expect(r.warnings[0]).toMatch(/checksum of the file does not match/)
  })

  it('treats a course file as a route and does not pass on its made-up times', () => {
    const b = new FitBuilder()
      .define(0, 0, FILE_ID_FIELDS)
      .message(0, [6, 1, 3122])
      .define(1, 20, RECORD_FIELDS)
      .message(1, [T0, semicircles(43.65), semicircles(-79.38), fitAltitude(76.4)])
      .message(1, [T0 + 30, semicircles(43.66), semicircles(-79.39), null])
    const r = parseFit(b.build())
    expect(r.kind).toBe('route')
    expectPoints(r.points, [
      { lat: deg(43.65), lng: deg(-79.38), t: null, ele: 76.4 },
      { lat: deg(43.66), lng: deg(-79.39), t: null },
    ])
    expect(r.warnings).toEqual([
      'This file holds a planned course and no recorded activity. Its times come from the planner, so they were not used.',
    ])
  })

  it('leaves a chained course out of a recording', () => {
    const course = new FitBuilder()
      .define(0, 0, FILE_ID_FIELDS)
      .message(0, [6, 1, 3122])
      .define(1, 20, RECORD_FIELDS)
      .message(1, [T0, semicircles(50), semicircles(-90), null])
      .build()
    const r = parseFit(chainFit(course, simpleActivity().build()))
    expect(r.kind).toBe('track')
    expectPoints(r.points, SIMPLE_POINTS)
    expect(r.warnings).toEqual(['The file also holds a planned course, which was left out.'])
  })

  it('names the maker when it knows it, and gives the number when it does not', () => {
    const withMaker = (manufacturer: number | null, product: number | null) =>
      parseFit(
        new FitBuilder().define(0, 0, FILE_ID_FIELDS).message(0, [4, manufacturer, product]).build()
      ).creator
    expect(withMaker(32, 31)).toBe('Wahoo (product 31)')
    expect(withMaker(289, null)).toBe('Hammerhead')
    expect(withMaker(9999, 5)).toBe('FIT manufacturer 9999 (product 5)')
    expect(withMaker(null, null)).toBeNull()
    expect(parseFit(new FitBuilder().build()).creator).toBeNull()
  })

  it('throws a clear error when the bytes are not FIT', () => {
    expect(() => parseFit(new TextEncoder().encode('<?xml version="1.0"?><gpx></gpx>'))).toThrow(
      /Not a FIT file/
    )
    expect(() => parseFit(new Uint8Array(0))).toThrow(/Not a FIT file/)
    expect(() => parseFit(new Uint8Array(5))).toThrow(/Not a FIT file/)
  })

  it('reads a Uint8Array that is a view into a larger buffer', () => {
    const file = simpleActivity().build()
    const padded = new Uint8Array(file.length + 40)
    padded.fill(0x99)
    padded.set(file, 17)
    const r = parseFit(padded.subarray(17, 17 + file.length))
    expect(r.warnings).toEqual([])
    expectPoints(r.points, SIMPLE_POINTS)
  })

  it('agrees with the Garmin SDK decoder on a file written by the Garmin SDK encoder', () => {
    const bytes = new Uint8Array(readFileSync(path.join(FIXTURES, 'sdk-encoded-activity.fit')))
    const expected = JSON.parse(
      readFileSync(path.join(FIXTURES, 'sdk-encoded-activity.expected.json'), 'utf8')
    ) as { recordMessages: number; points: [number, number, number, number | null][] }
    const r = parseFit(bytes)
    expect(r.kind).toBe('track')
    expect(r.warnings).toEqual([])
    expect(expected.recordMessages).toBe(600)
    expect(expected.points).toHaveLength(588)
    expectPoints(
      r.points,
      expected.points.map(([lat, lng, unix, ele]) => ({
        lat: (lat * 180) / 2 ** 31,
        lng: (lng * 180) / 2 ** 31,
        t: unix * 1000,
        ...(ele === null ? {} : { ele }),
      }))
    )
    expect(r.points[0].t).toBe(ms('2025-06-14T10:00:00Z'))
  })
})

describe('fitCrc / looksLikeFit', () => {
  it('computes the FIT CRC-16 (known vector) and validates whole files', () => {
    // CRC-16/ARC of "123456789" is 0xBB3D; FIT uses the same polynomial.
    expect(fitCrc(new TextEncoder().encode('123456789'), 0, 9)).toBe(0xbb3d)
    const file = simpleActivity().build()
    // A file followed by its own CRC checks to zero.
    expect(fitCrc(file, 0, file.length)).toBe(0)
  })

  it('recognises the signature only where it belongs', () => {
    expect(looksLikeFit(simpleActivity().build())).toBe(true)
    expect(looksLikeFit(new TextEncoder().encode('junk....FIT but not a header'))).toBe(false)
    expect(looksLikeFit(new Uint8Array([14, 0x20, 0, 0, 0, 0, 0, 0, 0x2e, 0x46, 0x49]))).toBe(false)
  })
})
