import { describe, it, expect } from 'vitest'
import { encodePolyline, decodePolyline } from '@/lib/route-geometry/polyline'

describe('encodePolyline', () => {
  it('matches the canonical Google example', () => {
    const pts = [
      { lat: 38.5, lng: -120.2 },
      { lat: 40.7, lng: -120.95 },
      { lat: 43.252, lng: -126.453 },
    ]
    expect(encodePolyline(pts)).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@')
  })

  it('encodes no points as an empty string', () => {
    expect(encodePolyline([])).toBe('')
  })
})

describe('decodePolyline', () => {
  it('decodes the canonical Google example', () => {
    const out = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')
    expect(out).toHaveLength(3)
    expect(out[0].lat).toBeCloseTo(38.5, 5)
    expect(out[0].lng).toBeCloseTo(-120.2, 5)
    expect(out[2].lat).toBeCloseTo(43.252, 5)
    expect(out[2].lng).toBeCloseTo(-126.453, 5)
  })

  it('decodes an empty string to no points', () => {
    expect(decodePolyline('')).toEqual([])
  })

  it('round-trips negative Ontario-like coordinates to 1e-5', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({
      lat: 43.6 + Math.sin(i / 5) * 0.37 + i * 0.000123,
      lng: -79.4 - Math.cos(i / 7) * 0.41 - i * 0.000211,
    }))
    const out = decodePolyline(encodePolyline(pts))
    expect(out).toHaveLength(pts.length)
    out.forEach((p, i) => {
      expect(Math.abs(p.lat - pts[i].lat)).toBeLessThanOrEqual(1e-5)
      expect(Math.abs(p.lng - pts[i].lng)).toBeLessThanOrEqual(1e-5)
    })
  })
})
