/**
 * Google's encoded polyline format at precision 5 (about 1 m), latitude then
 * longitude, each as a delta from the previous point. Pure: no I/O.
 */
import type { LatLng } from './types'

const FACTOR = 1e5

function encodeValue(delta: number, out: string[]): void {
  let v = delta < 0 ? ~(delta << 1) : delta << 1
  while (v >= 0x20) {
    out.push(String.fromCharCode((0x20 | (v & 0x1f)) + 63))
    v >>= 5
  }
  out.push(String.fromCharCode(v + 63))
}

export function encodePolyline(points: LatLng[]): string {
  const out: string[] = []
  let prevLat = 0
  let prevLng = 0
  for (const p of points) {
    const lat = Math.round(p.lat * FACTOR)
    const lng = Math.round(p.lng * FACTOR)
    encodeValue(lat - prevLat, out)
    encodeValue(lng - prevLng, out)
    prevLat = lat
    prevLng = lng
  }
  return out.join('')
}

export function decodePolyline(encoded: string): LatLng[] {
  const points: LatLng[] = []
  let index = 0
  let lat = 0
  let lng = 0

  const readValue = (): number => {
    let result = 0
    let shift = 0
    let byte: number
    do {
      byte = encoded.charCodeAt(index++) - 63
      result |= (byte & 0x1f) << shift
      shift += 5
    } while (byte >= 0x20 && index < encoded.length)
    return result & 1 ? ~(result >> 1) : result >> 1
  }

  while (index < encoded.length) {
    lat += readValue()
    lng += readValue()
    points.push({ lat: lat / FACTOR, lng: lng / FACTOR })
  }
  return points
}
