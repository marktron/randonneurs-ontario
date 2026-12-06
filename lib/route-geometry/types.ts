export interface LatLng {
  lat: number
  lng: number
}

/**
 * A route reduced to a small stored line for maps that draw many routes at
 * once. Each segment is an encoded polyline (precision 5); a plain route has
 * one, a multi-leg collection has one per leg in order. Bounds and start are
 * rounded to 5 decimals so they agree with the encoded lines.
 */
export interface RouteGeometry {
  segments: string[]
  minLat: number
  minLng: number
  maxLat: number
  maxLng: number
  startLat: number
  startLng: number
}
