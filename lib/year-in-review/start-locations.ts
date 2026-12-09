/**
 * The town to print for a ride's start.
 *
 * RideWithGPS's locality is a municipality, which is often not what the club
 * calls a start ("Vaughan" for Maple, "Middlesex Centre" for Ilderton) and is
 * sometimes blank. START_LOCATIONS lists the starts where it is wrong or
 * missing; everything else falls back to the stored locality.
 *
 * To fix a label, add an entry here: the coordinate of the start and the name
 * to print. It takes effect on the next page load. See docs/year-in-review.md.
 */
import type { LatLng } from '@/lib/route-geometry'

export interface StartLocation {
  name: string
  lat: number
  lng: number
  /** How far from the point a start still counts. Defaults to 2 km. */
  radiusKm?: number
}

const DEFAULT_RADIUS_KM = 2

export const START_LOCATIONS: StartLocation[] = [
  // Ottawa chapter
  { name: 'Stittsville', lat: 45.2779, lng: -75.9522 },
  { name: 'Stittsville', lat: 45.2936, lng: -75.9714 },
  { name: 'Ashton', lat: 45.1582, lng: -76.0298 },
  { name: 'Kanata', lat: 45.3113, lng: -75.9046 },
  { name: 'Almonte', lat: 45.2218, lng: -76.1963 },
  { name: 'Clayton', lat: 45.19, lng: -76.3239 },
  { name: 'Osgoode', lat: 45.1479, lng: -75.6013 },
  { name: 'Kinburn', lat: 45.4155, lng: -76.1475 },
  { name: 'Middleville', lat: 45.0975, lng: -76.396 },
  { name: "Barry's Bay", lat: 45.4761, lng: -77.671 },
  { name: 'Hardwood Lake', lat: 45.2131, lng: -77.4435 },
  // Toronto chapter
  { name: 'Maple', lat: 43.861, lng: -79.5138 },
  { name: 'Concord', lat: 43.8365, lng: -79.5081 },
  { name: 'Concord', lat: 43.7955, lng: -79.5276 },
  { name: 'Kleinburg', lat: 43.8441, lng: -79.6293 },
  { name: 'Thornhill', lat: 43.8128, lng: -79.3614 },
  { name: 'Erin Mills', lat: 43.5556, lng: -79.7105 },
  { name: 'Dundas', lat: 43.263, lng: -79.9526 },
  { name: 'Alliston', lat: 44.1466, lng: -79.8852 },
  { name: 'Alliston', lat: 44.1661, lng: -79.8006 },
  { name: 'Haliburton', lat: 45.0427, lng: -78.521 },
  { name: 'Picton', lat: 44.0057, lng: -77.1449 },
  { name: 'Napanee', lat: 44.238, lng: -76.9673 },
  { name: 'Toronto', lat: 43.7192, lng: -79.3677 },
  { name: 'Toronto', lat: 43.6856, lng: -79.3245 },
  // Huron chapter
  { name: 'Waterloo', lat: 43.5018, lng: -80.5479, radiusKm: 3 },
  { name: 'Port Elgin', lat: 44.4356, lng: -81.3885 },
  { name: 'Owen Sound', lat: 44.5625, lng: -80.9647 },
  { name: 'Goderich', lat: 43.7349, lng: -81.6983 },
  { name: 'Wiarton', lat: 44.7393, lng: -81.1402 },
  { name: 'Ilderton', lat: 43.0809, lng: -81.3759 },
  { name: 'Komoka', lat: 42.9444, lng: -81.4322 },
  { name: 'London', lat: 42.945, lng: -81.3415 },
  { name: 'Glencoe', lat: 42.7466, lng: -81.7093 },
  { name: 'Chatham', lat: 42.3796, lng: -82.2175 },
  { name: 'Chatham', lat: 42.4042, lng: -82.1817 },
  { name: 'Brantford', lat: 43.1309, lng: -80.2888 },
  { name: 'South Baymouth', lat: 45.5586, lng: -82.0105 },
  { name: 'Sault Ste. Marie', lat: 46.5134, lng: -84.2926 },
]

/** Localities that are right but spelled differently from how the club writes them. */
const LOCALITY_SPELLING: Record<string, string> = {
  Lasalle: 'LaSalle',
  'Saint Thomas': 'St. Thomas',
}

const MAX_LOCALITY_LENGTH = 24

export function distanceKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

/**
 * A RideWithGPS locality fit to print, or null. "Ont." is a province, and a
 * comma or a long value is a township's full legal name ("Brudenell, Lyndoch
 * and Raglan"), which nobody would recognise as where the ride started.
 */
export function usableLocality(locality: string | null): string | null {
  const value = locality?.trim()
  if (!value || value === 'Ont.') return null
  if (value.includes(',') || value.length > MAX_LOCALITY_LENGTH) return null
  return LOCALITY_SPELLING[value] ?? value
}

/**
 * The town for a start point: the nearest listed start within its radius, else
 * the locality if it is usable, else null (no label). Pass a null locality
 * when the stored one describes a different point, such as an alternate start.
 */
export function startTownFor(
  start: LatLng,
  locality: string | null,
  locations: StartLocation[] = START_LOCATIONS
): string | null {
  let best: { name: string; km: number } | null = null
  for (const location of locations) {
    const km = distanceKm(start, location)
    if (km <= (location.radiusKm ?? DEFAULT_RADIUS_KM) && (!best || km < best.km)) {
      best = { name: location.name, km }
    }
  }
  return best ? best.name : usableLocality(locality)
}
