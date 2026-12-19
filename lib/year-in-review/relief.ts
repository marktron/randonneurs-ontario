/**
 * Shaded relief for the season map: which of the images in
 * public/year-in-review/relief/ a map frame draws as its land.
 *
 * The images are built by scripts/build-year-in-review-relief.py, and the
 * numbers here must match that script. Each is the land colour, darkened on
 * slopes facing away from a north-west light, in the map's own projection
 * (linear in latitude and longitude), so one image fits any frame by position
 * and size alone.
 *
 * There is one overview of the whole region and a grid of finer cells. A
 * frame small enough to need few cells uses those; a wide frame uses the
 * overview, which has enough detail at that scale.
 */

/** Where the images are served from, and where they sit under public/. */
export const RELIEF_PATH = '/year-in-review/relief'

/** The deepest shade, as a multiple of the land colour. */
export const RELIEF_DARKEST = 0.89

/** Credit the sources ask for, shown under the map on screen. */
export const RELIEF_CREDIT =
  'Terrain: contains information licensed under the Open Government Licence – Canada; 3DEP, SRTM and GMTED2010 data courtesy of the U.S. Geological Survey.'

export interface GeoBox {
  lng0: number
  lng1: number
  lat0: number
  lat1: number
}

export interface ReliefImage extends GeoBox {
  /** File name within RELIEF_PATH. */
  file: string
}

const OVERVIEW: ReliefImage = { file: 'overview.jpg', lng0: -92, lng1: -70, lat0: 39.5, lat1: 50 }

/** The finer cells: CELL degrees square, named for their south-west corner. */
const DETAIL: GeoBox = { lng0: -86, lng1: -72, lat0: 40, lat1: 48 }
const CELL = 2
/** Each cell's image runs this far past its edges, so neighbours overlap and no seam shows. */
const CELL_MARGIN = 0.02
/** More cells than this and the frame is wide enough for the overview. */
const MAX_CELLS = 6

const meets = (a: GeoBox, b: GeoBox) =>
  a.lng0 < b.lng1 && a.lng1 > b.lng0 && a.lat0 < b.lat1 && a.lat1 > b.lat0

const within = (a: GeoBox, b: GeoBox) =>
  a.lng0 >= b.lng0 && a.lng1 <= b.lng1 && a.lat0 >= b.lat0 && a.lat1 <= b.lat1

/** The relief images that cover a frame, in drawing order. Empty when the frame is off the relief. */
export function reliefImages(frame: GeoBox): ReliefImage[] {
  if (within(frame, DETAIL)) {
    const cells: ReliefImage[] = []
    const west = DETAIL.lng0 + Math.floor((frame.lng0 - DETAIL.lng0) / CELL) * CELL
    const south = DETAIL.lat0 + Math.floor((frame.lat0 - DETAIL.lat0) / CELL) * CELL
    for (let lng = west; lng < frame.lng1; lng += CELL)
      for (let lat = south; lat < frame.lat1; lat += CELL)
        cells.push({
          file: `${lng}_${lat}.jpg`,
          lng0: lng - CELL_MARGIN,
          lng1: lng + CELL + CELL_MARGIN,
          lat0: lat - CELL_MARGIN,
          lat1: lat + CELL + CELL_MARGIN,
        })
    if (cells.length <= MAX_CELLS) return cells
  }
  return meets(frame, OVERVIEW) ? [OVERVIEW] : []
}
