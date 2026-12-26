import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createTorontoDate } from '@/lib/brmTimes'
import {
  assignSplits,
  parseElapsedMin,
  readDataset,
  readTrackBytes,
  rideIdFor,
  splitFraction,
  stripGpxMetadata,
  stripTcxMetadata,
  writeDataset,
  type DatasetRide,
  type DatasetTrackFile,
} from '@/lib/finish-validator/dataset'
import { parseTrackFile } from '@/lib/finish-validator/parse-track'
import { controlsAlong, makeLoopRoute, simulateRide, toGpx } from '@/lib/finish-validator/simulate'
import type { RideSpec } from '@/lib/finish-validator/types'

const startAt = createTorontoDate(2026, 5, 13, 7, 0).getTime()
const loop = makeLoopRoute(44.1, -79.6, 203, 3)
const spec: RideSpec = {
  startAt,
  nominalKm: 200,
  routeKm: 203,
  route: loop,
  controls: controlsAlong(loop, 5),
  routePrecisionM: 0,
  submittedElapsedMin: 590,
}

function ride(rideId: string, over: Partial<DatasetRide> = {}): DatasetRide {
  return {
    rideId,
    split: 'dev',
    event: {
      type: 'brevet',
      nominalKm: 200,
      routeKm: 203,
      startAt,
      direction: 'as_posted',
      startOffsetKm: null,
    },
    spec,
    routeSource: 'synthetic',
    track: { file: `tracks/${rideId}.gpx`, link: null },
    submittedElapsedMin: 590,
    ruling: {
      status: 'finished',
      finishTime: '09:50',
      organizerEdited: false,
      eventSubmitted: true,
      riderSubmitted: true,
      basis: 'event_submitted',
    },
    ...over,
  }
}

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'fv-dataset-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('dataset round trip', () => {
  it('reads back the rides, the route and the track bytes it wrote', () => {
    const dir = tempDir()
    const gpx = new TextEncoder().encode(toGpx(simulateRide(loop, { startAt, intervalS: 60 })))
    const rides = [
      ride('aaaa000000000001', {
        checkins: [{ controlIndex: 1, at: startAt + 3_600_000, method: 'gps' }],
      }),
      ride('aaaa000000000002', {
        ruling: {
          ...ride('x').ruling,
          status: 'dq',
          finishTime: null,
          organizerEdited: true,
          basis: 'organizer_stamp',
          note: 'Cut the course.',
        },
      }),
      ride('aaaa000000000003', {
        spec: null,
        specError: 'This event has no route.',
        routeSource: null,
        track: {
          file: null,
          link: 'strava_activity',
          unavailableReason: 'The link needs a login.',
        },
      }),
    ]
    const tracks = new Map<string, DatasetTrackFile>([
      ['aaaa000000000001', { name: 'aaaa000000000001.gpx', bytes: gpx }],
      ['aaaa000000000002', { name: 'aaaa000000000002.gpx', bytes: gpx }],
    ])
    const meta = writeDataset(
      dir,
      { kind: 'synthetic', split: 'dev', season: 2026, createdAt: 'now' },
      rides,
      tracks
    )
    expect(meta).toMatchObject({ formatVersion: 1, kind: 'synthetic', split: 'dev', rides: 3 })

    const back = readDataset(dir)
    expect(back.meta).toEqual(meta)
    expect(back.rides).toEqual(rides)
    expect(back.rides[0].spec?.route).toEqual(loop)

    // The route line is stored once however many rides use it, and not inside rides.jsonl.
    expect(readdirSync(join(dir, 'routes'))).toHaveLength(1)
    const jsonl = readFileSync(join(dir, 'rides.jsonl'), 'utf8')
    expect(jsonl.trim().split('\n')).toHaveLength(3)
    expect(jsonl.length).toBeLessThan(10_000)

    const bytes = readTrackBytes(dir, back.rides[0])
    expect(bytes).toEqual(gpx)
    expect(parseTrackFile(bytes!, back.rides[0].track.file!).points.length).toBeGreaterThan(100)
    expect(readTrackBytes(dir, back.rides[2])).toBeNull()
  })

  it('refuses a ride that belongs to the other split', () => {
    const dir = tempDir()
    expect(() =>
      writeDataset(
        dir,
        { kind: 'real', split: 'dev', season: 2026, createdAt: 'now' },
        [ride('bbbb000000000001', { split: 'heldout', track: { file: null, link: null } })],
        new Map()
      )
    ).toThrow(/heldout/)
  })

  it('refuses a track path that leaves the dataset directory', () => {
    const dir = tempDir()
    writeDataset(dir, { kind: 'real', split: 'dev', season: 2026, createdAt: 'now' }, [], new Map())
    const escaping = ride('cccc000000000001', { track: { file: '../../etc/passwd', link: null } })
    expect(() => readTrackBytes(dir, escaping)).toThrow(/tracks\//)
    expect(() =>
      writeDataset(
        dir,
        { kind: 'real', split: 'dev', season: 2026, createdAt: 'now' },
        [escaping],
        new Map([['cccc000000000001', { name: '../x.gpx', bytes: new Uint8Array([1]) }]])
      )
    ).toThrow(/tracks\//)
  })

  it('says so when the directory is not a dataset or is another format', () => {
    const dir = tempDir()
    expect(() => readDataset(dir)).toThrow(/not a dataset/)
    writeDataset(dir, { kind: 'real', split: 'dev', season: 2026, createdAt: 'now' }, [], new Map())
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ formatVersion: 99 }))
    expect(() => readDataset(dir)).toThrow(/format 99/)
  })
})

describe('ride ids and the split', () => {
  it('gives an opaque id that is stable for one salt and different for another', () => {
    const id = rideIdFor('3f0c1a9e-0000-4000-8000-000000000001', 'salt-a')
    expect(id).toMatch(/^[0-9a-f]{16}$/)
    expect(id).toBe(rideIdFor('3f0c1a9e-0000-4000-8000-000000000001', 'salt-a'))
    expect(id).not.toBe(rideIdFor('3f0c1a9e-0000-4000-8000-000000000001', 'salt-b'))
    expect(id).not.toContain('3f0c1a9e')
  })

  it('keeps every ride in the same split when more rides are exported later', () => {
    const keys = Array.from({ length: 400 }, (_, i) => `result-${i}`)
    const first = assignSplits(
      keys.slice(0, 300).map((key) => ({ key, stratum: 'approved' })),
      's',
      0.15
    )
    const later = assignSplits(
      keys.map((key) => ({ key, stratum: 'approved' })),
      's',
      0.15
    )
    for (const key of keys.slice(0, 300)) expect(later.get(key)).toBe(first.get(key))
    const dev = [...later.values()].filter((s) => s === 'dev').length
    expect(dev).toBeGreaterThan(400 * 0.08)
    expect(dev).toBeLessThan(400 * 0.24)
    for (const key of keys)
      expect(later.get(key)).toBe(splitFraction(key, 's') < 0.15 ? 'dev' : 'heldout')
  })

  it('puts a refused ride in dev when the hash alone would leave dev with none', () => {
    // Pick refused keys that the hash sends to held-out, so the test names the top-up and nothing else.
    const refused = Array.from({ length: 200 }, (_, i) => `refused-${i}`)
      .filter((key) => splitFraction(key, 's') >= 0.15)
      .slice(0, 3)
    expect(refused).toHaveLength(3)
    const rides = [
      ...Array.from({ length: 50 }, (_, i) => ({ key: `ok-${i}`, stratum: 'approved' })),
      ...refused.map((key) => ({ key, stratum: 'refused' })),
    ]
    const splits = assignSplits(rides, 's', 0.15)
    const inDev = refused.filter((key) => splits.get(key) === 'dev')
    expect(inDev).toHaveLength(1)
    const lowest = [...refused].sort((a, b) => splitFraction(a, 's') - splitFraction(b, 's'))[0]
    expect(inDev[0]).toBe(lowest)
  })

  it('leaves a lone refused ride held out, and moves nothing when the dev share is 0', () => {
    const lone = Array.from({ length: 200 }, (_, i) => `refused-${i}`).find(
      (key) => splitFraction(key, 's') >= 0.15
    )!
    expect(assignSplits([{ key: lone, stratum: 'refused' }], 's', 0.15).get(lone)).toBe('heldout')
    const none = assignSplits(
      [
        { key: 'a', stratum: 'x' },
        { key: 'b', stratum: 'x' },
      ],
      's',
      0
    )
    expect([...none.values()]).toEqual(['heldout', 'heldout'])
  })
})

describe('stripping metadata', () => {
  const gpx = `<?xml version="1.0"?>
<gpx version="1.1" creator="Garmin Edge 840" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>Jane's ride</name><author><name>Jane Rider</name><email id="jane" domain="example.org"/></author><link href="https://example.org/u/1"><text>me</text></link><time>2026-05-13T11:00:00Z</time></metadata>
<trk><name>Morning Ride with Jane</name><desc>Felt great</desc><link href="https://example.org/a/2"/><type>cycling</type><trkseg>
<trkpt lat="44.100000" lon="-79.600000"><ele>221.4</ele><time>2026-05-13T11:00:00Z</time></trkpt>
<trkpt lat="44.100500" lon="-79.600000"><ele>222.0</ele><time>2026-05-13T11:00:10Z</time></trkpt>
</trkseg></trk>
</gpx>`

  it('removes names, authors, descriptions and links from a GPX and keeps every point', () => {
    const stripped = stripGpxMetadata(gpx)
    for (const gone of [
      'Jane',
      'Felt great',
      'example.org',
      '<metadata',
      '<name',
      '<author',
      '<desc',
      '<link',
    ]) {
      expect(stripped).not.toContain(gone)
    }
    expect(stripped).toContain('creator="Garmin Edge 840"')
    const before = parseTrackFile(new TextEncoder().encode(gpx), 'a.gpx')
    const after = parseTrackFile(new TextEncoder().encode(stripped), 'a.gpx')
    expect(after.points).toEqual(before.points)
    expect(after.points).toHaveLength(2)
    expect(after.kind).toBe('track')
  })

  it('removes the author, notes and device serial from a TCX', () => {
    const tcx = `<TrainingCenterDatabase><Activities><Activity Sport="Biking"><Id>2026-05-13T11:00:00Z</Id><Notes>with Jane</Notes><Creator><Name>Edge 840</Name><UnitId>3999123456</UnitId></Creator></Activity></Activities><Author><Name>Jane's app</Name></Author></TrainingCenterDatabase>`
    const stripped = stripTcxMetadata(tcx)
    expect(stripped).not.toContain('Jane')
    expect(stripped).not.toContain('3999123456')
    expect(stripped).toContain('<Name>Edge 840</Name>')
  })
})

describe('parseElapsedMin', () => {
  it('reads elapsed times and refuses anything else', () => {
    expect(parseElapsedMin('9:50')).toBe(590)
    expect(parseElapsedMin('13:30')).toBe(810)
    expect(parseElapsedMin('105:45')).toBe(6345)
    expect(parseElapsedMin('09:50:30')).toBe(590.5)
    expect(parseElapsedMin('9:75')).toBeNull()
    expect(parseElapsedMin('about ten hours')).toBeNull()
    expect(parseElapsedMin(null)).toBeNull()
  })
})
