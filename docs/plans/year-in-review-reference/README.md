# Year in review: reference files

Reference material for the design brief in
[`../2026-12-05-year-in-review-design.md`](../2026-12-05-year-in-review-design.md).
Nothing here is part of the app or imported by it.

## Contents

| Path                                 | What it is                                                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `boards/page-fred-chagnon.html`      | The chosen page layout, hand-tuned, with Mark's edits. The source of truth for markup, sizes and colours.                 |
| `boards/page-tiago-varella-cid.html` | The same layout produced by `generate.py` with no hand placement.                                                         |
| `boards/postcard-*.html`             | The 1080 x 1350 social card for both riders.                                                                              |
| `generate.py`                        | Python script that builds a page and a postcard per rider from `season-data.json`.                                        |
| `season-data.json`                   | Both riders' completed 2026 rides with simplified route lines. Usable as test fixtures.                                   |
| `lakes.geojson`                      | Great Lakes region outlines, clipped and simplified from Natural Earth 1:10m lakes (public domain, naturalearthdata.com). |

## Reading the boards

The board files are exports from a design canvas. Each wraps its content in
`<x-dc>` and loads `./support.js`, which is not included, so they do not render
by opening them in a browser. Read them as markup: everything between
`<x-dc>` and `</x-dc>` is plain HTML with inline styles and inline SVG. The
logo is referenced as `/_blob/...`; use `public/logo.svg` in the app.

## Running the generator

```bash
pip install shapely
python3 generate.py /tmp/year-in-review
```

It writes `page-<slug>.html` and `postcard-<slug>.html` for each rider.

Fred's generated page will not match `boards/page-fred-chagnon.html` exactly.
His board had its map labels placed by hand before the placement rules were
written, and it carries later hand edits. Tiago's generated page and both
postcards do match their boards, apart from small hand edits.

## Where the rules live in `generate.py`

- `season_map`: map frame, lake names, route layering, start dots, town label
  placement, and the postcard options (`route_scale`, `label_size`, `shore_w`,
  `halo_w`, `max_labels`, `max_hits`).
- `timeline`: January to December axis, adaptive vertical scale, bar width,
  the longest-brevet label and the Devil Week bracket.
- `render`: the page. `postcard`: the social card.
- `cls_of`: distance class from kilometres and ride type.
- Longest brevet: `max(rides, key=(km, minutes))` in `render` and `postcard`.

## Known gaps between this reference and the brief

- Awards are drawn as a plain text line here. The brief's decision is the
  outlined style.
- No rule yet for short seasons or long names; the brief proposes both.
- Town names in the data came from RideWithGPS's public route JSON
  (`locality`), which names municipalities such as "Middlesex Centre".
