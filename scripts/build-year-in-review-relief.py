#!/usr/bin/env python3
"""
Builds the shaded-relief images the year in review map draws as its land.

    python3 scripts/build-year-in-review-relief.py <tile-cache-dir>

Needs numpy and Pillow. Elevation comes from the Terrain Tiles open dataset
(https://registry.opendata.aws/terrain-tiles/, "terrarium" PNGs), fetched into
<tile-cache-dir> on first run: zoom 8 for the overview, zoom 9 for the detail
cells. Output goes to public/year-in-review/relief/. The bounds, cell size,
margin and resolutions below must match lib/year-in-review/relief.ts.

Each image is the map's land colour, darkened on slopes facing away from a
north-west light. Flat and sunlit land keeps the land colour exactly, and the
deepest shade is 0.89 of it, against which every route colour still has more
than the 3:1 that WCAG asks of lines (tests/unit/lib/year-in-review/colours.test.ts).

The images are in the map's projection: linear in latitude and longitude,
with longitude scaled by cos(43.3 degrees).
"""
import math
import os
import subprocess
import sys

import numpy as np
from PIL import Image

LAND = (0xF7, 0xF4, 0xEC)
KX = math.cos(math.radians(43.3))

OVERVIEW = dict(lng0=-92.0, lng1=-70.0, lat0=39.5, lat1=50.0, ppd=200, zoom=8)
DETAIL = dict(lng0=-86.0, lng1=-72.0, lat0=40.0, lat1=48.0, ppd=480, zoom=9, cell=2, margin=0.02)

EXAGGERATION = 8.0   # the land is low; without this the relief barely shows
GAIN = 0.8           # how fast a shaded slope darkens
DARKEST = 0.89       # the deepest shade, as a multiple of the land colour (RELIEF_DARKEST in relief.ts)
LIGHT_AZIMUTH = 315  # from the north-west
LIGHT_ALTITUDE = 45
URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'


def tile_xy(lat, lng, z):
    n = 2 ** z
    return (lng + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n


def mosaic(cache, z, lng0, lng1, lat0, lat1):
    """Elevation in metres for the tiles covering the box, with the tile origin."""
    x0, y0 = (int(v) for v in tile_xy(lat1, lng0, z))
    x1, y1 = (int(v) for v in tile_xy(lat0, lng1, z))
    x0, y0, x1, y1 = x0 - 1, y0 - 1, x1 + 1, y1 + 1
    wanted = []
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            path = os.path.join(cache, f'{z}-{x}-{y}.png')
            if not os.path.exists(path):
                wanted.append((URL.format(z=z, x=x, y=y), path))
    for i in range(0, len(wanted), 16):
        procs = [subprocess.Popen(['curl', '-s', '-f', '--retry', '3', '-o', p, u]) for u, p in wanted[i:i + 16]]
        for proc in procs:
            if proc.wait() != 0:
                sys.exit('Could not fetch an elevation tile')
    out = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), dtype=np.float32)
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            a = np.asarray(Image.open(os.path.join(cache, f'{z}-{x}-{y}.png')).convert('RGB')).astype(np.float32)
            out[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = (
                a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
            )
    # The tiles carry a few wild values and lake-bed depths; neither is terrain.
    return np.clip(out, 0, 2500), x0, y0


def resample(elev, x0, y0, z, lng0, lng1, lat0, lat1, ppd):
    """The mosaic on a grid linear in latitude and longitude, `ppd` pixels a degree of latitude."""
    w = round((lng1 - lng0) * KX * ppd)
    h = round((lat1 - lat0) * ppd)
    lng = lng0 + (np.arange(w) + 0.5) / w * (lng1 - lng0)
    lat = lat1 - (np.arange(h) + 0.5) / h * (lat1 - lat0)
    n = 2 ** z
    xi = np.clip(((lng + 180) / 360 * n - x0) * 256 - 0.5, 0, elev.shape[1] - 1.001)
    yi = np.clip(((1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * n - y0) * 256 - 0.5, 0, elev.shape[0] - 1.001)
    xa, ya = np.floor(xi).astype(int), np.floor(yi).astype(int)
    fx, fy = (xi - xa)[None, :], (yi - ya)[:, None]
    return (elev[np.ix_(ya, xa)] * (1 - fx) * (1 - fy) + elev[np.ix_(ya, xa + 1)] * fx * (1 - fy)
            + elev[np.ix_(ya + 1, xa)] * (1 - fx) * fy + elev[np.ix_(ya + 1, xa + 1)] * fx * fy)


def smooth(a, passes):
    for _ in range(passes):
        a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 5
    return a


def shade(grid, ppd, floor, passes):
    """The land colour times a factor in [floor, 1]: 1 on flat and sunlit ground."""
    metres = 111_000 / ppd
    dy, dx = np.gradient(grid * EXAGGERATION, metres)
    slope = np.arctan(np.hypot(dx, dy))
    aspect = np.arctan2(dy, -dx)
    az = math.radians(360 - LIGHT_AZIMUTH + 90)
    alt = math.radians(LIGHT_ALTITUDE)
    lit = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect) - math.sin(alt)
    # Shadows only, easing into the floor so the steepest slopes do not flatten into one tone.
    depth = 1 - floor
    factor = 1 - depth * np.tanh(np.clip(-smooth(lit, passes) * GAIN, 0, None) / depth)
    rgb = np.clip(np.round(factor[..., None] * np.array(LAND, dtype=np.float32)), 0, 255).astype(np.uint8)
    return Image.fromarray(rgb, 'RGB')


def save(img, path):
    img.save(path, 'JPEG', quality=84, optimize=True, progressive=True, subsampling=0)
    return os.path.getsize(path)


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    cache = sys.argv[1]
    os.makedirs(cache, exist_ok=True)
    out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'year-in-review', 'relief')
    os.makedirs(out, exist_ok=True)
    floor = DARKEST
    total = 0

    o = OVERVIEW
    elev, x0, y0 = mosaic(cache, o['zoom'], o['lng0'], o['lng1'], o['lat0'], o['lat1'])
    grid = resample(elev, x0, y0, o['zoom'], o['lng0'], o['lng1'], o['lat0'], o['lat1'], o['ppd'])
    total += save(shade(grid, o['ppd'], floor, 1), os.path.join(out, 'overview.jpg'))

    d = DETAIL
    elev, x0, y0 = mosaic(cache, d['zoom'], d['lng0'] - 0.5, d['lng1'] + 0.5, d['lat0'] - 0.5, d['lat1'] + 0.5)
    m = d['margin']
    count = 0
    for lng in range(int(d['lng0']), int(d['lng1']), d['cell']):
        for lat in range(int(d['lat0']), int(d['lat1']), d['cell']):
            # Shade a wider box than is kept, so slopes at the cell's edge match its neighbour's.
            pad = 0.1
            grid = resample(elev, x0, y0, d['zoom'], lng - m - pad, lng + d['cell'] + m + pad,
                            lat - m - pad, lat + d['cell'] + m + pad, d['ppd'])
            img = shade(grid, d['ppd'], floor, 2)
            px, py = round(pad * KX * d['ppd']), round(pad * d['ppd'])
            img = img.crop((px, py, img.width - px, img.height - py))
            total += save(img, os.path.join(out, f'{lng}_{lat}.jpg'))
            count += 1
    print(f'darkest factor {floor:.4f}; overview and {count} cells, {total / 1e6:.1f} MB in {out}')


if __name__ == '__main__':
    main()
