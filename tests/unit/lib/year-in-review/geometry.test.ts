import { describe, it, expect } from 'vitest'
import { encodePolyline } from '@/lib/route-geometry'
import { resolveRideGeometry, type RideGeometryInput } from '@/lib/year-in-review/geometry'

const seg1 = [
  { lat: 43.0, lng: -81.0 },
  { lat: 43.1, lng: -81.1 },
]
const seg2 = [
  { lat: 43.2, lng: -81.2 },
  { lat: 43.3, lng: -81.3 },
]

function input(over: Partial<RideGeometryInput> = {}): RideGeometryInput {
  return {
    eventType: 'brevet',
    route: { rwgps_id: '111', rwgps_collection_id: null },
    geometry: {
      source_ref: 'route:111',
      segments: [encodePolyline(seg1)],
      start_lat: 43.0,
      start_lng: -81.0,
      start_locality: 'Test Town',
    },
    event: { direction: 'as_posted', start_lat: null, start_lng: null },
    ...over,
  }
}

describe('resolveRideGeometry', () => {
  it('decodes the stored segments and starts at the geometry start', () => {
    const r = resolveRideGeometry(input())
    expect(r.line).toHaveLength(1)
    expect(r.line![0][0].lat).toBeCloseTo(43.0, 4)
    expect(r.start).toEqual({ lat: 43.0, lng: -81.0 })
    expect(r.startTown).toBe('Test Town')
  })

  it('gives one segment per leg of a collection', () => {
    const r = resolveRideGeometry(
      input({
        route: { rwgps_id: null, rwgps_collection_id: '9' },
        geometry: {
          source_ref: 'collection:9',
          segments: [encodePolyline(seg1), encodePolyline(seg2)],
          start_lat: 43.0,
          start_lng: -81.0,
          start_locality: null,
        },
      })
    )
    expect(r.line).toHaveLength(2)
  })

  it('has no line when the source_ref is stale', () => {
    const r = resolveRideGeometry(input({ route: { rwgps_id: '222', rwgps_collection_id: null } }))
    expect(r).toEqual({ line: null, start: null, startTown: null })
  })

  it('has no line when there is no geometry, no route, or the route has no reference', () => {
    const none = { line: null, start: null, startTown: null }
    expect(resolveRideGeometry(input({ geometry: null }))).toEqual(none)
    expect(resolveRideGeometry(input({ route: null }))).toEqual(none)
    expect(
      resolveRideGeometry(input({ route: { rwgps_id: null, rwgps_collection_id: null } }))
    ).toEqual(none)
  })

  it('has no line for a flèche even with a matching geometry', () => {
    expect(resolveRideGeometry(input({ eventType: 'fleche' })).line).toBeNull()
  })

  it('has no line for malformed stored segments', () => {
    const g = input().geometry!
    expect(resolveRideGeometry(input({ geometry: { ...g, segments: [] } })).line).toBeNull()
    expect(resolveRideGeometry(input({ geometry: { ...g, segments: {} } })).line).toBeNull()
    expect(resolveRideGeometry(input({ geometry: { ...g, segments: [5] } })).line).toBeNull()
  })

  it('uses the event start coordinates and drops the posted locality', () => {
    const r = resolveRideGeometry(
      input({ event: { direction: 'as_posted', start_lat: 43.05, start_lng: -81.05 } })
    )
    expect(r.start).toEqual({ lat: 43.05, lng: -81.05 })
    expect(r.startTown).toBeNull()
  })

  it('starts a reversed ride at the end of the last segment', () => {
    const r = resolveRideGeometry(
      input({
        route: { rwgps_id: null, rwgps_collection_id: '9' },
        geometry: {
          source_ref: 'collection:9',
          segments: [encodePolyline(seg1), encodePolyline(seg2)],
          start_lat: 43.0,
          start_lng: -81.0,
          start_locality: 'Test Town',
        },
        event: { direction: 'reversed', start_lat: null, start_lng: null },
      })
    )
    expect(r.start!.lat).toBeCloseTo(43.3, 4)
    expect(r.start!.lng).toBeCloseTo(-81.3, 4)
    // The far end is not where the locality describes.
    expect(r.startTown).toBeNull()
  })

  it('lets alternate start coordinates win over a reversed direction', () => {
    const r = resolveRideGeometry(
      input({ event: { direction: 'reversed', start_lat: 43.05, start_lng: -81.05 } })
    )
    expect(r.start).toEqual({ lat: 43.05, lng: -81.05 })
  })

  it('names an alternate start from the start list', () => {
    const r = resolveRideGeometry(
      input({ event: { direction: 'as_posted', start_lat: 43.0812, start_lng: -81.3755 } })
    )
    expect(r.startTown).toBe('Ilderton')
  })

  it('keeps the locality for a reversed loop', () => {
    const loop = [...seg1, seg1[0]]
    const r = resolveRideGeometry(
      input({
        geometry: {
          source_ref: 'route:111',
          segments: [encodePolyline(loop)],
          start_lat: seg1[0].lat,
          start_lng: seg1[0].lng,
          start_locality: 'Test Town',
        },
        event: { direction: 'reversed', start_lat: null, start_lng: null },
      })
    )
    expect(r.startTown).toBe('Test Town')
  })
})
