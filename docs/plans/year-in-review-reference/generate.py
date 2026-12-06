"""Reference generator for the year-in-review page and postcard (see ../2026-12-05-year-in-review-design.md).

Not part of the app. It produced the Tiago page and both postcards in boards/, and holds working versions of the
per-rider rules: map frame, town and lake label placement, timeline scale and bar width, tiebreaker, annotations.

Usage: pip install shapely, then  python3 generate.py [output-dir]
"""
import json, math, datetime, html, os, sys
from shapely.geometry import shape, box, Point, LineString  # box is used for the map frame
from shapely.ops import polylabel

HERE = os.path.dirname(os.path.abspath(__file__))
E = html.escape
LOGO = '/_blob/48ed2b4c64d17464ae29b72d379401ae'
SERIF = "'Noto Serif', Georgia, serif"; SANS = "'Noto Sans', system-ui, sans-serif"
FG = '#404040'; MF = '#6a7282'; RULE = '#eceef1'; HAIR = '#e5e7eb'
LAND = '#f7f4ec'; WATER = '#e1e8ec'; SHORE = '#b4c0c8'; LAKE_INK = '#566978'
COL = {'pop': '#3f6f94', '200': '#a88410', '300': '#5c7a36', '400': '#7a5596', '600': '#a3352b', '1000': '#262626', 'fleche': MF}
LEG = [('pop', 'Populaire'), ('200', '200 km'), ('300', '300 km'), ('400', '400 km'), ('600', '600 km'), ('1000', '1000 km')]
AWARD_INK = {'Super Randonneur': '#973c00', 'O-5000': '#005f78', 'Ontario Rover': '#3c6300', 'Completed Devil Week': '#9f0712'}
NUM = 'font-variant-numeric: tabular-nums'
MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
KX = math.cos(math.radians(43.3))
LAKE_NAMES = {'Lake Saint Clair': 'L. St. Clair'}

LAKES = [(f['properties'].get('name'), shape(f['geometry']))
         for f in json.load(open(os.path.join(HERE, 'lakes.geojson')))['features']]

def cls_of(km, kind):
    if kind == 'Flèche': return 'fleche'
    if km < 200: return 'pop'
    for c in (200, 300, 400, 600):
        if km < c + 100 and km >= c: return str(c)
    if km >= 1000: return '1000'
    return '600' if km >= 600 else '400'

def mins(t): h, m = t.split(':'); return int(h) * 60 + int(m)
def fmt_km(v): return f'{v:,}'
def pdate(d, year): m, dd = d.split(); return datetime.date(year, MON.index(m) + 1, int(dd))
def path_d(points, fx, fy): return 'M' + ' L'.join(f'{fx(x):.1f},{fy(y):.1f}' for x, y in points)

def glyph(r, w, h, lw=1.4):
    if not r['pts']:
        y = h / 2
        return (f'<svg aria-hidden="true" viewBox="0 0 {w} {h}" width="{w}" height="{h}" style="display: block">'
                f'<path d="M{w*0.22:.1f},{y+h*0.14:.1f} L{w*0.78:.1f},{y-h*0.14:.1f}" fill="none" stroke="{MF}" stroke-width="{lw}" stroke-dasharray="4 4" stroke-linecap="round"></path>'
                f'<path d="M{w*0.78-7:.1f},{y-h*0.14-2:.1f} L{w*0.78:.1f},{y-h*0.14:.1f} L{w*0.78-4:.1f},{y-h*0.14+6:.1f}" fill="none" stroke="{MF}" stroke-width="{lw}" stroke-linecap="round" stroke-linejoin="round"></path></svg>')
    allp = [p for seg in r['pts'] for p in seg]
    x0, x1 = min(p[0] for p in allp), max(p[0] for p in allp); y0, y1 = min(p[1] for p in allp), max(p[1] for p in allp)
    gw, gh = (x1 - x0) * KX, (y1 - y0)
    S = min((w - 6) / gw, (h - 6) / gh)
    ox, oy = (w - gw * S) / 2, (h - gh * S) / 2
    fx = lambda x: ox + (x - x0) * KX * S; fy = lambda y: oy + (y1 - y) * S
    o = [f'<svg aria-hidden="true" viewBox="0 0 {w} {h}" width="{w}" height="{h}" style="display: block">']
    for seg in r['pts']:
        o.append(f'<path d="{path_d(seg, fx, fy)}" fill="none" stroke="{COL[r["cls"]]}" stroke-width="{lw}" stroke-linejoin="round" stroke-linecap="round"></path>')
    sx, sy = r['pts'][0][0]
    o.append(f'<circle cx="{fx(sx):.1f}" cy="{fy(sy):.1f}" r="2.25" fill="#ffffff" stroke="{FG}" stroke-width="1.25"></circle></svg>')
    return ''.join(o)

def season_map(rides, W=476, H=288, pad=16, route_scale=1.0, label_size=11, shore_w=1, halo_w=3, max_labels=None, max_hits=None):
    allp = [p for r in rides for seg in r['pts'] for p in seg]
    x0, x1 = min(p[0] for p in allp), max(p[0] for p in allp); y0, y1 = min(p[1] for p in allp), max(p[1] for p in allp)
    S = min((W - 2 * pad) / ((x1 - x0) * KX), (H - 2 * pad) / (y1 - y0))      # px per degree of latitude
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    fx = lambda x: W / 2 + (x - cx) * KX * S; fy = lambda y: H / 2 - (y - cy) * S
    ix = lambda px: cx + (px - W / 2) / (KX * S); iy = lambda py: cy - (py - H / 2) / S
    frame = box(ix(0), iy(H), ix(W), iy(0))
    o = [f'<svg role="img" aria-label="Map with every route of the season drawn" viewBox="0 0 {W} {H}" width="{W}" height="{H}" style="display: block">',
         f'<rect x="0" y="0" width="{W}" height="{H}" fill="{LAND}"></rect>']
    route_px = [(fx(x), fy(y)) for x, y in allp]
    lines = [LineString([(fx(x), fy(y)) for x, y in seg]) for r in rides for seg in r['pts']]
    def hits(bx0, by0, bx1, by1):
        b = box(bx0, by0, bx1, by1)
        return sum(l.intersection(b).length for l in lines)
    placed = []
    def clash(b):
        return any(not (b[2] < q[0] or b[0] > q[2] or b[3] < q[1] or b[1] > q[3]) for q in placed)
    lake_labels = []
    for name, g in LAKES:
        vis = g.intersection(frame)
        if vis.is_empty: continue
        polys = [g] if g.geom_type == 'Polygon' else [p for p in getattr(g, 'geoms', []) if p.geom_type == 'Polygon']
        d = ''
        for p in polys:
            d += path_d(list(p.exterior.coords), fx, fy) + 'Z '
            for i in p.interiors: d += path_d(list(i.coords), fx, fy) + 'Z '
        o.append(f'<path d="{d}" fill="{WATER}" stroke="{SHORE}" stroke-width="{shore_w}" fill-rule="evenodd"></path>')
        vp = [vis] if vis.geom_type == 'Polygon' else [p for p in getattr(vis, 'geoms', []) if p.geom_type == 'Polygon']
        if not vp: continue
        big = max(vp, key=lambda p: p.area)
        text = LAKE_NAMES.get(name, name)
        tw = len(text) * 7.6
        try: c = polylabel(big, tolerance=0.01)
        except Exception: c = big.representative_point()
        px, py = fx(c.x), fy(c.y)
        # the name must sit on visible water with room to spare, clear of routes
        room = big.buffer(-(tw / 2) / (KX * S) * 0.55)
        if room.is_empty: continue
        px = min(max(px, tw / 2 + 6), W - tw / 2 - 6); py = min(max(py, 16), H - 8)
        bb = (px - tw / 2, py - 11, px + tw / 2, py + 4)
        if hits(*bb) > 6 or clash(bb): continue
        placed.append(bb); lake_labels.append((text, px, py))
    for text, px, py in lake_labels:
        o.append(f'<text x="{px:.0f}" y="{py:.0f}" text-anchor="middle" font-family="{SERIF}" font-style="italic" font-size="13" fill="{LAKE_INK}" letter-spacing="0.08em">{E(text)}</text>')
    seen = set()
    for r in sorted(rides, key=lambda r: -r['km']):                       # longest underneath
        for seg in r['pts']:
            k = (r['route'], len(seg), seg[0])
            if k in seen: continue
            seen.add(k)
            w = round((1.85 if r['cls'] == '1000' else 1.25) * route_scale, 2)
            o.append(f'<path d="{path_d(seg, fx, fy)}" fill="none" stroke="{COL[r["cls"]]}" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="round" opacity="0.92"></path>')
    # start towns: one dot per distinct start, one label per town name, placed where it crosses the least route
    starts = []
    for r in rides:
        if not r['pts']: continue
        x, y = r['pts'][0][0]
        if any(abs(x - sx) * KX * 111 < 6 and abs(y - sy) * 111 < 6 for sx, sy, _ in starts): continue
        starts.append((x, y, r['start']))
    water = lambda x, y: any(g.contains(Point(x, y)) for _, g in LAKES)
    named = set(); dots = []; labels = []
    uses = {}
    for r in rides:
        if r['start']: uses[r['start']] = uses.get(r['start'], 0) + 1
    for x, y, name in starts: dots.append((fx(x), fy(y)))
    for x, y, name in sorted(starts, key=lambda t: -uses.get(t[2], 0)):      # most-used starts get first pick of space
        px, py = fx(x), fy(y)
        if not name or name in named: continue
        if max_labels is not None and len(labels) >= max_labels: break
        tw = len(name) * 6.0 * label_size / 11
        k = label_size / 11
        cands = [(px + 7, py + 4 * k, 'start', (px + 5, py - 6 * k, px + 9 + tw, py + 6 * k)), (px - 7, py + 4 * k, 'end', (px - 9 - tw, py - 6 * k, px - 5, py + 6 * k)),
                 (px, py - 8, 'middle', (px - tw / 2, py - 8 - 11 * k, px + tw / 2, py - 6)), (px, py + 6 + 10 * k, 'middle', (px - tw / 2, py + 6, px + tw / 2, py + 8 + 11 * k))]
        best = None
        for tx, ty, anc, bb in cands:
            if bb[0] < 3 or bb[2] > W - 3 or bb[1] < 3 or bb[3] > H - 3: continue
            score = hits(*bb) + (1000 if clash(bb) else 0)
            if best is None or score < best[0]: best = (score, tx, ty, anc, bb)
        if best is None or best[0] >= 1000: continue
        if max_hits is not None and best[0] > max_hits and len(labels) >= 2: continue   # the two most-used starts are always named; others need a clean spot
        named.add(name); placed.append(best[4])
        mx, my = (best[4][0] + best[4][2]) / 2, (best[4][1] + best[4][3]) / 2
        labels.append((name, best[1], best[2], best[3], WATER if water(ix(mx), iy(my)) else LAND))
    for px, py in dots:
        o.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="2.5" fill="{LAND}" stroke="{FG}" stroke-width="1"></circle>')
    for name, tx, ty, anc, halo in labels:
        o.append(f'<text x="{tx:.1f}" y="{ty:.1f}" text-anchor="{anc}" font-family="{SANS}" font-size="{label_size}" font-weight="{500 if label_size > 11 else 400}" fill="{FG}" stroke="{halo}" stroke-width="{halo_w}" paint-order="stroke" stroke-linejoin="round">{E(name)}</text>')
    o.append('</svg>')
    return '\n'.join(o)

def timeline(rides, year, top, W=720, H=116):
    X0, X1, YT, YB = 60, 716, 26, 92
    d0 = datetime.date(year, 1, 1); span = (datetime.date(year + 1, 1, 1) - d0).days
    fx = lambda d: X0 + ((d - d0).days + 0.5) / span * (X1 - X0)
    longest = max(r['km'] for r in rides)
    step = next(st for st in (50, 100, 200, 250, 500, 1000) if longest / st <= 3)   # two or three gridlines
    TOP = math.ceil(longest / step) * step
    fy = lambda km: YB - km / TOP * (YB - YT)
    GRID = '#e6e9ed'
    o = [f'<svg role="img" aria-label="Every {year} ride by date, January to December. Bar height and colour show distance." viewBox="0 0 {W} {H}" width="{W}" height="{H}" style="display: block">']
    for v, lab in [(TOP, f'{TOP} km')] + [(v, str(v)) for v in range(TOP - step, 0, -step)] + [(0, '')]:
        y = fy(v)
        o.append(f'<line x1="{X0}" y1="{y:.1f}" x2="{X1}" y2="{y:.1f}" stroke="{GRID}" stroke-width="1"></line>')
        if lab: o.append(f'<text x="{X0-8}" y="{y+4:.1f}" text-anchor="end" font-family="{SANS}" font-size="12" fill="{MF}">{lab}</text>')
    for i, name in enumerate(MON):
        x = X0 + (datetime.date(year, i + 1, 1) - d0).days / span * (X1 - X0)
        o.append(f'<line x1="{x:.1f}" y1="{YB}" x2="{x:.1f}" y2="{YB+4}" stroke="{GRID}" stroke-width="1"></line>')
        o.append(f'<text x="{x+4:.1f}" y="{YB+17}" font-family="{SANS}" font-size="12" letter-spacing="0.025em" fill="{MF}">{name}</text>')
    days = sorted((pdate(r['date'], year) - d0).days for r in rides)
    gap = min([b - a for a, b in zip(days, days[1:]) if b > a] or [99]) / span * (X1 - X0)
    BW = round(min(5.0, max(3.5, gap - 0.75)), 1)        # up to 5px, narrower only when rides fall on neighbouring days
    for r in rides:
        x = fx(pdate(r['date'], year)); y = fy(r['km'])
        o.append(f'<rect x="{x-BW/2:.1f}" y="{y:.1f}" width="{BW}" height="{YB-y:.1f}" rx="1" fill="{COL[r["cls"]]}" stroke="#ffffff" stroke-width="0.75"><title>{E(r["name"])}, {r["date"]}, {r["km"]} km</title></rect>')
    halo = 'stroke="#ffffff" stroke-width="4" paint-order="stroke" stroke-linejoin="round"'
    tx = fx(pdate(top['date'], year)); ty = fy(top['km'])
    tw = len(top['name']) * 6.6
    tx = min(max(tx, X0 + tw / 2), X1 - tw / 2)
    o.append(f'<text x="{tx:.1f}" y="{ty-8:.1f}" text-anchor="middle" font-family="{SANS}" font-size="12" font-weight="500" fill="{FG}" {halo}>{E(top["name"])}</text>')
    dw = [r for r in rides if r.get('devil_week')]
    if dw:
        xa, xb = fx(pdate(dw[0]['date'], year)) - BW / 2, fx(pdate(dw[-1]['date'], year)) + BW / 2; yb = min(fy(r['km']) for r in dw) - 6
        o.append(f'<path d="M{xa:.1f},{yb+3:.1f} L{xa:.1f},{yb:.1f} L{xb:.1f},{yb:.1f} L{xb:.1f},{yb+3:.1f}" fill="none" stroke="{FG}" stroke-width="1"></path>')
        o.append(f'<text x="{(xa+xb)/2:.1f}" y="{yb-6:.1f}" text-anchor="middle" font-family="{SANS}" font-size="12" font-weight="500" fill="{FG}" {halo}>Devil Week</text>')
    o.append('</svg>')
    return '\n'.join(o)

def render(rider):
    year = rider['year']; rides = rider['rides']
    for r in rides: r['cls'] = cls_of(r['km'], r['kind'])
    total = sum(r['km'] for r in rides); tmin = sum(mins(r['time']) for r in rides)
    top = max(rides, key=lambda r: (r['km'], mins(r['time'])))            # distance, then the longer time
    eyebrow = f"margin: 0; font-family: {SANS}; font-size: 12px; line-height: 16px; font-weight: 500; letter-spacing: 0.2em; text-transform: uppercase; color: {MF}"
    dot = f'<span aria-hidden="true" style="color: {MF}; margin: 0 8px">·</span>'
    honours = dot.join(E(n) + (f' × {c}' if c > 1 else '') for n, c in rider['awards'])
    badge_row = f'\n<p style="margin: 12px 0 0; font-size: 13px; line-height: 18px; font-weight: 500">{honours}</p>' if honours else ''
    present = [c for c, _ in LEG if any(r['cls'] == c for r in rides)]
    leg = ''.join(f'<div style="display: flex; align-items: center; gap: 5px"><span style="flex-shrink: 0; width: 12px; height: 0; border-top: 2px solid {COL[c]}"></span><span>{t}</span></div>' for c, t in LEG if c in present)
    just = 'space-between; gap: 8px' if len(present) >= 5 else 'flex-start; gap: 18px'
    val = f"margin: 0; font-family: {SERIF}; font-size: 24px; line-height: 26px; font-weight: 400; letter-spacing: -0.02em; {NUM}; white-space: nowrap"
    lab = f"margin: 2px 0 0; font-size: 12px; line-height: 16px; color: {MF}; white-space: nowrap"
    big = 70 if total < 10000 else 58
    def item(r):
        sub = r.get('sub') or (r['kind'] + (f" · {r['start']}" if r['start'] else ''))
        return f'''<li style="display: flex; align-items: center; gap: 10px; padding: 4px 0; border-bottom: 1px solid {RULE}; min-width: 0">
<span style="flex-shrink: 0; width: 46px; font-size: 13px; line-height: 18px; color: {MF}; font-weight: 500; white-space: nowrap; {NUM}">{r['date']}</span>
<span style="flex-shrink: 0">{glyph(r, 44, 34)}</span>
<span style="flex-grow: 1; min-width: 0"><span style="display: block; font-size: 13px; line-height: 18px; font-weight: 500">{E(r['name'])}</span><span style="display: block; font-size: 12px; line-height: 16px; color: {MF}">{E(sub)}</span></span>
<span style="flex-shrink: 0; text-align: right; white-space: nowrap; {NUM}"><span style="display: block; font-size: 13px; line-height: 18px; font-weight: 500">{fmt_km(r['km'])} km</span><span style="display: block; font-size: 12px; line-height: 16px; color: {MF}">{r['time']}</span></span>
</li>'''
    half = (len(rides) + 1) // 2
    col = lambda rows: f'<ol style="list-style: none; margin: 0; padding: 0; flex: 1 1 0; min-width: 0; border-top: 1px solid {RULE}">{"".join(item(r) for r in rows)}</ol>'
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Year in review: {E(rider['name'])}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans:wdth,wght@62.5..100,400..700&amp;family=Noto+Serif:ital,wght@0,400;0,500;1,400&amp;display=swap">
<style>
body{{margin:0}}
a{{color:#e7000b}}a:hover{{color:#c10007}}
</style>
</helmet>
<div style="width: 816px; height: 1056px; box-sizing: border-box; padding: 48px; display: flex; flex-direction: column; background: #ffffff; color: {FG}; font-family: {SANS}; font-size: 14px; line-height: 20px; overflow: hidden">
<header style="display: flex; align-items: flex-start; gap: 20px">
<img src="{LOGO}" alt="Randonneurs Ontario" style="width: 60px; height: auto; flex-shrink: 0">
<div style="flex-grow: 1; min-width: 0">
<p style="{eyebrow}">{year} Season in review • Rider No {rider['no']}</p>
<h1 style="margin: 6px 0 0; font-family: {SERIF}; font-size: 44px; line-height: 1; font-weight: 400; letter-spacing: -0.025em">{E(rider['name'])}</h1>{badge_row}
</div>
</header>
<div aria-hidden="true" style="flex: 1 1 0; max-height: 28px"></div>
<section style="display: flex; gap: 20px; margin-top: 16px">
<div style="flex-shrink: 0; width: 476px">
<figure style="position: relative; margin: 0; width: 476px; height: 288px; border-radius: 2px; overflow: hidden">{season_map(rides)}</figure>
<div role="group" aria-label="Route colours by distance" style="display: flex; justify-content: {just}; margin-top: 8px; font-size: 12px; line-height: 16px; font-weight: 500; color: {MF}; {NUM}; white-space: nowrap">{leg}</div>
</div>
<dl style="flex-grow: 1; min-width: 0; align-self: flex-start; height: 288px; box-sizing: border-box; margin: 0; display: flex; flex-direction: column; justify-content: space-between">
<div>
<dd style="margin: -6px 0 0; font-family: {SERIF}; font-size: {big}px; line-height: 1; letter-spacing: -0.03em; {NUM}; white-space: nowrap">{fmt_km(total)}<span style="font-size: 26px; letter-spacing: 0; margin-left: 5px">km</span></dd>
<dt style="{eyebrow}; margin-top: 8px">Total distance</dt>
</div>
<div style="display: flex; justify-content: space-between; gap: 16px; border-top: 1px solid {HAIR}; border-bottom: 1px solid {HAIR}; padding: 13px 0">
<div style="display: flex; flex-direction: column"><dd style="{val}">{len(rides)}</dd><dt style="{lab}">Completed rides</dt></div>
<div style="display: flex; flex-direction: column"><dd style="{val}">{tmin//60}h {tmin%60:02d}m</dd><dt style="{lab}">Elapsed time</dt></div>
</div>
<div>
<dt style="{eyebrow}">Longest brevet</dt>
<dd style="{val}; margin-top: 4px">{fmt_km(top['km'])} km</dd>
<dd style="margin: 8px 0 0; display: flex; align-items: center; gap: 10px">
<span style="flex-shrink: 0">{glyph(top, 44, 36)}</span>
<span style="min-width: 0"><span style="display: block; font-size: 13px; line-height: 18px; font-weight: 500">{E(top['name'])}</span><span style="display: block; font-size: 12px; line-height: 16px; color: {MF}; {NUM}">{top['date']} · {top['time']}</span></span>
</dd>
</div>
</dl>
</section>
<div aria-hidden="true" style="flex: 1 1 0; max-height: 28px"></div>
<figure style="margin: 18px 0 0">
{timeline(rides, year, top)}
</figure>
<div aria-hidden="true" style="flex: 1 1 0; max-height: 20px"></div>
<h2 style="{eyebrow}; margin-top: 12px">Ride record</h2>
<section style="display: flex; gap: 40px; margin-top: 6px">
{col(rides[:half])}
{col(rides[half:])}
</section>
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":816,"height":1056}}}}'>
class Component extends DCLogic {{
renderVals() {{
return {{}};
}}
}}
</script>
</body>
</html>
'''

def P(s): return [tuple(map(float, p.split(','))) for p in s.split()]


def postcard(rider):
    """1080 x 1350 portrait card for a social feed: name, total distance, map, three figures, honours."""
    year = rider['year']; rides = rider['rides']
    for r in rides: r['cls'] = cls_of(r['km'], r['kind'])
    total = sum(r['km'] for r in rides); tmin = sum(mins(r['time']) for r in rides)
    top = max(rides, key=lambda r: (r['km'], mins(r['time'])))
    m = season_map(rides, 468, 250, pad=18, route_scale=1.35, label_size=13, shore_w=0.6, halo_w=4.5, max_labels=5, max_hits=40).replace('viewBox="0 0 468 250" width="468" height="250"', 'viewBox="0 0 468 250" width="936" height="500"', 1)
    eb = f"margin: 0; font-size: 22px; line-height: 28px; font-weight: 500; letter-spacing: 0.22em; text-transform: uppercase; color: {MF}"
    fig = f"margin: 0; font-family: {SERIF}; font-size: 68px; line-height: 1; letter-spacing: -0.02em; {NUM}; white-space: nowrap"
    dot = f'<span aria-hidden="true" style="color: {MF}; margin: 0 14px">·</span>'
    honours = dot.join(E(n) + (f' × {c}' if c > 1 else '') for n, c in rider['awards'])
    hon = f'<p style="margin: 40px 0 0; font-size: 24px; line-height: 32px; font-weight: 500">{honours}</p>' if honours else ''
    def unit(u, gap): return f'<span style="font-size: 32px; letter-spacing: 0; margin-left: {gap}px">{u}</span>'
    def stat(v, l): return f'<div style="display: flex; flex-direction: column"><dd style="{fig}">{v}</dd><dt style="{eb}; margin-top: 12px">{l}</dt></div>'
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Season postcard: {E(rider['name'])}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans:wdth,wght@62.5..100,400..700&amp;family=Noto+Serif:ital,wght@0,400;0,500;1,400&amp;display=swap">
<style>
body{{margin:0}}
a{{color:#e7000b}}a:hover{{color:#c10007}}
</style>
</helmet>
<div style="width: 1080px; height: 1350px; box-sizing: border-box; padding: 72px; display: flex; flex-direction: column; background: #ffffff; color: {FG}; font-family: {SANS}; overflow: hidden">
<header>
<div style="position: relative; min-height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 24px">
<p style="{eb}">Randonneurs Ontario</p>
<img src="{LOGO}" alt="" style="position: absolute; top: 0; right: 0; height: 112px; width: auto">
</div>
<h1 style="margin: 4px 0 0; font-family: {SERIF}; font-size: 88px; line-height: 1.05; font-weight: 400; letter-spacing: -0.025em">{E(rider['name'])}</h1>
<p style="{eb}; margin-top: 10px">{year} season</p>
<p style="margin: 36px 0 0; font-family: {SERIF}; font-size: 196px; line-height: 0.9; letter-spacing: -0.035em; {NUM}; white-space: nowrap">{fmt_km(total)}<span style="font-size: 64px; letter-spacing: 0; margin-left: 16px">km</span></p>
</header>
<figure style="margin: 36px 0 0; width: 936px; height: 500px; flex-shrink: 0; border-radius: 4px; overflow: hidden">{m}</figure>
<footer style="margin-top: 56px">
<dl style="margin: 0; display: flex; justify-content: space-between; gap: 32px">
{stat(len(rides), 'Rides')}
{stat(f'{round(tmin/60)}{unit("h", 2)}', 'Elapsed time')}
{stat(f'{fmt_km(top["km"])}{unit("km", 8)}', 'Longest ride')}
</dl>{hon}
</footer>
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":1080,"height":1350}}}}'>
class Component extends DCLogic {{
renderVals() {{
return {{}};
}}
}}
</script>
</body>
</html>
'''


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'out')
    os.makedirs(out, exist_ok=True)
    data = json.load(open(os.path.join(HERE, 'season-data.json')))
    for rd in data['riders']:
        rider = dict(name=rd['name'], no=rd['no'], year=rd['year'], awards=[tuple(a) for a in rd['awards']], rides=[])
        for r in rd['rides']:
            rider['rides'].append(dict(date=r['date'], name=r['name'], km=r['km'], time=r['time'], kind=r['kind'], start=r['start'],
                                       devil_week=r['devil_week'], sub=r.get('team'), route=(r['rwgps_route_ids'] or ['none'])[0],
                                       pts=[P(seg) for seg in r['segments']]))
        open(os.path.join(out, f"page-{rd['slug']}.html"), 'w').write(render(rider))
        open(os.path.join(out, f"postcard-{rd['slug']}.html"), 'w').write(postcard(rider))
        print('wrote', rd['slug'])
