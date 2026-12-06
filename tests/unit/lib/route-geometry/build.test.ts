import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildRouteGeometry, sourceRefFor } from '@/lib/route-geometry/build'
import { decodePolyline, encodePolyline } from '@/lib/route-geometry/polyline'
import type { LatLng } from '@/lib/route-geometry/types'

describe('buildRouteGeometry', () => {
  const a: LatLng[] = [
    { lat: 44, lng: -79 },
    { lat: 44.2, lng: -79.1 },
    { lat: 44.4, lng: -79 },
  ]
  const b: LatLng[] = [
    { lat: 43.5, lng: -80 },
    { lat: 43.9, lng: -78.5 },
  ]

  it('builds one segment for a single track', () => {
    const g = buildRouteGeometry([a])!
    expect(g.segments).toHaveLength(1)
    expect(decodePolyline(g.segments[0])).toEqual(a.map((p) => ({ lat: p.lat, lng: p.lng })))
    expect(g).toMatchObject({
      minLat: 44,
      maxLat: 44.4,
      minLng: -79.1,
      maxLng: -79,
      startLat: 44,
      startLng: -79,
    })
  })

  it('yields one segment per track, in order, with combined bounds', () => {
    const g = buildRouteGeometry([a, b])!
    expect(g.segments).toHaveLength(2)
    expect(decodePolyline(g.segments[1])[0]).toEqual({ lat: 43.5, lng: -80 })
    expect(g.minLat).toBe(43.5)
    expect(g.maxLat).toBe(44.4)
    expect(g.minLng).toBe(-80)
    expect(g.maxLng).toBe(-78.5)
    expect(g.startLat).toBe(44)
    expect(g.startLng).toBe(-79)
  })

  it('skips tracks with fewer than two usable points', () => {
    const g = buildRouteGeometry([[{ lat: 1, lng: 1 }], [{ lat: NaN, lng: 1 }, b[0]], b])!
    expect(g.segments).toHaveLength(1)
    expect(g.startLat).toBe(43.5)
    expect(g.minLat).toBe(43.5)
  })

  it('takes the start from the first surviving segment', () => {
    const g = buildRouteGeometry([[{ lat: 9, lng: 9 }], a])!
    expect(g.startLat).toBe(44)
    expect(g.startLng).toBe(-79)
  })

  it('rounds bounds and start to 5 decimals', () => {
    const g = buildRouteGeometry([
      [
        { lat: 44.1234567, lng: -79.7654321 },
        { lat: 44.2234567, lng: -79.6654321 },
      ],
    ])!
    expect(g.startLat).toBe(44.12346)
    expect(g.startLng).toBe(-79.76543)
    expect(g.maxLat).toBe(44.22346)
    expect(g.maxLng).toBe(-79.66543)
  })

  it('simplifies with the given tolerance', () => {
    const mid: LatLng[] = [
      { lat: 44, lng: -79 },
      { lat: 44.05, lng: -79 + 0.00125 },
      { lat: 44.1, lng: -79 },
    ]
    expect(decodePolyline(buildRouteGeometry([mid])!.segments[0])).toHaveLength(2)
    expect(decodePolyline(buildRouteGeometry([mid], 50)!.segments[0])).toHaveLength(3)
  })

  it('returns null for empty input', () => {
    expect(buildRouteGeometry([])).toBeNull()
    expect(buildRouteGeometry([[]])).toBeNull()
  })

  it('returns null when every track is degenerate', () => {
    expect(
      buildRouteGeometry([
        [{ lat: 1, lng: 1 }],
        [
          { lat: NaN, lng: 1 },
          { lat: 2, lng: 2 },
        ],
      ])
    ).toBeNull()
  })
})

describe('reference season data', () => {
  type Ref = { riders: { rides: { segments: string[] }[] }[] }
  const data: Ref = JSON.parse(
    readFileSync('docs/plans/year-in-review-reference/season-data.json', 'utf8')
  )
  // Segments are space-separated "lng,lat" pairs (longitude first).
  const tracks: LatLng[][] = data.riders.flatMap((r) =>
    r.rides.flatMap((ride) =>
      ride.segments.map((s) =>
        s.split(' ').map((pair) => {
          const [lng, lat] = pair.split(',').map(Number)
          return { lat, lng }
        })
      )
    )
  )

  it('has fixture tracks to test against', () => {
    expect(tracks.length).toBeGreaterThan(5)
  })

  it('round-trips every segment to 1e-5', () => {
    for (const t of tracks) {
      const out = decodePolyline(encodePolyline(t))
      expect(out).toHaveLength(t.length)
      out.forEach((p, i) => {
        expect(Math.abs(p.lat - t[i].lat)).toBeLessThanOrEqual(1e-5)
        expect(Math.abs(p.lng - t[i].lng)).toBeLessThanOrEqual(1e-5)
      })
    }
  })

  it('keeps every encoded segment under 2 KB', () => {
    for (const t of tracks) {
      expect(encodePolyline(t).length).toBeLessThan(2048)
      const g = buildRouteGeometry([t])
      if (g) expect(g.segments[0].length).toBeLessThan(2048)
    }
  })
})

describe('sourceRefFor', () => {
  it('uses the route id', () => {
    expect(sourceRefFor({ rwgps_id: '123', rwgps_collection_id: null })).toBe('route:123')
  })
  it('uses the collection id', () => {
    expect(sourceRefFor({ rwgps_id: null, rwgps_collection_id: '9' })).toBe('collection:9')
  })
  it('returns null when neither is set', () => {
    expect(sourceRefFor({ rwgps_id: null, rwgps_collection_id: null })).toBeNull()
  })
  it('prefers rwgps_id when both are set', () => {
    expect(sourceRefFor({ rwgps_id: '1', rwgps_collection_id: '2' })).toBe('route:1')
  })
})
