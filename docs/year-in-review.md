# Year in review

The design is in `docs/plans/2026-12-05-year-in-review-design.md`. This file
covers the code behind the page and its postcard: the route, access, the
loader, the layout rules and how to view and print it locally. The season map has its own notes
in [`docs/year-in-review-map.md`](year-in-review-map.md).

## Route

`/year-in-review/<year>/<rider-slug>?k=<key>`, in
`app/year-in-review/[year]/[slug]/page.tsx`.

- `force-dynamic`, `robots: noindex, nofollow`, `referrer: no-referrer` (the
  URL carries the key), disallowed in `app/robots.ts` and never in the
  sitemap.
- The request is checked in this order, and the database is only touched
  after the key passes:
  1. The year must be four digits from 1980 to the current year.
  2. `k` must be a single value that `verifyYearInReview(slug, year, k)`
     accepts. A key for another rider or season fails, as does every key
     when `YEAR_IN_REVIEW_SECRET` is missing.
  3. `loadSeasonReview` must find the rider.
- Any failure is the same `notFound()`, and the metadata title is the generic
  "Page not found", so a response never says which check failed or whether a
  rider exists.
- The title is `<Rider name>: <year> season in review`.
- A rider with no completed rides that season gets the header and one plain
  sentence instead of the map, timeline and list.

`generateMetadata` and the page share one load per request through React
`cache`. The checks live in `reviewForKey` in `lib/year-in-review/access.ts`,
which the postcard route uses too.

## Page

Components are in `components/year-in-review/`:

| File                       | What it draws                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------- |
| `year-in-review-sheet.tsx` | The sheet: header, map and statistics, timeline, ride record.                         |
| `review-header.tsx`        | Eyebrow (`2026 Season in review • Rider No 833`), name, awards line; logo top right.  |
| `season-map.tsx`           | The map and its legend (see `docs/year-in-review-map.md`).                            |
| `season-overview.tsx`      | Statistics panel: total distance, rides, elapsed time, the longest ride.              |
| `season-timeline.tsx`      | The timeline SVG from `buildTimeline`, under the heading "The season".                |
| `ride-record.tsx`          | The ride list: date, outline, name, type and town (or flèche team), km, time.         |
| `route-glyph.tsx`          | The small route outline, the flèche arrow, or a dashed loop when the line is missing. |
| `typography.ts`            | The six type styles, the spacing scale and the sheet grid classes.                    |
| `print-button.tsx`         | The Print button above the sheet (client component, hidden in print).                 |

Pure parts in `lib/year-in-review/`: `timeline.ts` (port of `timeline` in
`generate.py`), `glyph.ts` (port of `glyph`), `layout.ts` (the grid and the
rules below), and `formatRideDate`, `formatKm`, `rideDisplayName` and
`rideSubtitle` in `summary.ts`.

Colours: primary text is `text-neutral-800` (`#262626`), secondary text
`text-muted-foreground` (`#6a7282`, 4.8:1 on white), rules `border-border`
(`#e5e7eb`). The awards line is the blue of the club logo, `#105e9e` (6.7:1 on
white). The layout and type were reset on 2026-12-08 to the grid below, and
the type made larger and stronger on 2026-12-09.

### Page typography and grid

The screen sheet at 880 px and wider and the printed Letter page are the same
layout, so the screen is a preview of the print.

- **Page and grid** (`lib/year-in-review/layout.ts`). 816 x 1056 px with 0.55 in
  margins on every side, so the content is 710.4 px (7.4 in) wide. Six
  columns with 18 pt (24 px) gutters, defined once as `SHEET_GRID` in
  `typography.ts`. The map spans four columns, the statistics panel two, and
  the header and timeline all six. The ride record is two equal columns with
  a wider 30 pt gutter, the one break from the grid, so one column's times
  stand clear of the next column's dates. Every block
  starts on the same left edge; nothing has its own inset.
- **Type** (`TYPE` in `components/year-in-review/typography.ts`). Six styles
  and nothing else:

  | Style     | Set in                                        | Used for                                                               |
  | --------- | --------------------------------------------- | ---------------------------------------------------------------------- |
  | `display` | Serif 40 pt, leading 1 (26 pt on phones), ink | The rider's name.                                                      |
  | `hero`    | Serif 40 pt, the same as the name, ink        | Total distance.                                                        |
  | `stat`    | Serif 18 pt, ink                              | Rides, elapsed time, the longest ride's km, the unit after the total.  |
  | `heading` | Sans 9 pt semibold, uppercase, 0.08em, ink    | Eyebrow, "Total distance", "Longest brevet", section headings.         |
  | `body`    | Sans 10 pt semibold, ink                      | Ride names and distances, the longest ride's name, the awards line.    |
  | `meta`    | Sans 9 pt regular, muted grey                 | Dates, ride type and town, times, figure labels, chart labels, legend. |

  Primary and secondary text differ in weight and colour: ink and semibold
  against grey and regular. The awards line is `body` with each award in
  its badge's text colour (`awardTextClass` in `components/award-badge.tsx`,
  the colours listed in `docs/awards.md`), with grey separators; it is not a
  seventh style. Every
  distance and time uses tabular numerals. The timeline sets its text in SVG
  units that print at the `meta` size when the drawing is the content width
  (`META_SIZE_PT`). Map lettering (italic serif lake names, town labels)
  belongs to the map and is outside these six.

- **Three parts.** The sheet reads as a summary (header, map, statistics),
  the season ("The season" timeline) and the record ("Ride record"). The
  last two open with `PART_BREAK`: the 24 pt `part` gap above the heading,
  with no rule. Nothing inside a part is spaced as far apart.
- **Spacing** (`SPACE_PT`, set on the sheet as `--yir-*` custom properties and
  used as `mt-(--yir-section)` and so on). `tight` 4 pt for closely related
  text (a figure and its label), `row` 6 pt
  between ride record rows, `related` 8 pt between related parts (map and
  legend, a heading and its content), `inside` 12 pt between groups inside a
  part, `section` 16 pt from the header to the map and statistics, `part`
  24 pt between the three parts. There are no flexible gaps.
- **Rules.** One above each of the two part headings, and one in the
  statistics panel above the longest ride. The ride record has no rules
  between rows.

### Layout rules

- **Map and timeline height** (`sheetLayout` in `lib/year-in-review/layout.ts`).
  The timeline's plot is a compact 40 px (`TIMELINE_PLOT`; `buildTimeline`
  takes a negative `extraHeight` to draw it shorter than generate.py's). The
  map grows from 226 px towards 340 px with whatever height the ride record
  leaves free. Height still free after that makes the timeline's plot
  taller, by up to 40 px (bars and grid stretch, text does not). The heights
  it adds up are measured from the rendered sheet; change them when the type
  or spacing changes, and `sheetContentHeight` plus its tests check that an
  18 ride season with awards still fits. A name longer than 24 characters is
  counted as wrapping to a second line. The statistics
  panel is top-aligned with the map and keeps its natural height. The map cap
  keeps the map from standing much taller than the panel, which left a hole
  beside it on short seasons.
- **Ride record** is always two columns on the sheet, the first filled first,
  so a short season keeps the same row width as a long one.
- **Longest ride label** always reads "Longest brevet", whatever kind of ride
  it was (`LONGEST_LABEL` in `lib/year-in-review/summary.ts`).
- **Names** wrap to a second line rather than being cut.
- **Devil Week rides** show without their leading label wherever the sheet
  shows the name, and their second line reads "Devil Week · Grimsby" instead
  of "Brevet · Grimsby" (`rideDisplayName`, `rideSubtitle`). The database
  spells the label "DW", "Devil Week" and "Devil's Week"; all three are
  dropped, with or without a colon. "Devil Week" is the canonical name. The
  stored name is unchanged.
- **Distances in names** are dropped ("Four Ports 200" shows as "Four
  Ports", "Linda's Loop 300 (Weekend)" as "Linda's Loop (Weekend)"), because
  the row shows the distance on its own.
- **The timeline's axis** stops at 1200 km (`AXIS_CAP_KM`). A longer ride's
  bar is drawn at that height and the top gridline reads "1200+ km", so one
  very long ride does not flatten the rest of the season.
- **A long rider name.** The name is 40 pt and wraps at a space or after a
  hyphen when it is wider than the 616 px beside the logo ("Brenda
  Wiechers-Maxwell"). Each further line makes the header 40 pt taller.
  `headerNameLines` counts the lines from the serif's advance widths and the
  layout takes the height out of the map, or moves to the compact row sooner.
  Before this the sheet came out 53 px taller than a page, and because a
  one-page sheet prints as one unbreakable box, Safari printed a second,
  blank page.
- **Long seasons.** The full row fits 20 rides with an awards line and 22
  without, with the map shrunk to its 226 px minimum and the timeline at
  40 px. The map gives up height first so the outlines, ride type and start
  town survive two more rides before the row changes. A season that does not fit with the full row uses the
  compact row (`sheetLayout` returns `compact`, `RideRecord` takes it): one
  line per ride with date, name, distance and time, 4 pt apart. The route
  outline, ride type and start town are left out; an outline small enough
  for a one-line row is unreadable. A name longer than 24 characters is
  counted as wrapping. The compact row fits about 36 rides; 30 is the club record
  for a season (Karl Caris, 2026). Past that the sheet has a minimum height,
  not a fixed one, so the season makes the sheet taller on screen and prints
  on two pages instead of losing rows.

### Screen, phone and print

- The `sheet:` variant (`app/globals.css`) applies at 880 px and wider and
  always in print. There the page is the 816 x 1056 sheet, centred on a grey
  background with the Print button above it.
- Narrower screens get a reflow, not a scaled-down sheet: smaller logo and
  name, map above the statistics, one list. The map scales to the width. The
  timeline keeps a readable size (656 px minimum) and scrolls sideways inside
  a focusable region. The awards line breaks only after a separator.

### Printing

`app/year-in-review/year-in-review-print.css`, loaded only by
`app/year-in-review/layout.tsx`, holds the print rules.

- `@page { margin: 0 }`. The sheet keeps its own 0.55 in padding, and with no
  page margin the browser has no room to print its header and footer, which
  would otherwise print the URL with the key. There is no `@page size` rule
  (see `docs/calendar-views.md`, "Printing"). Colours print because the sheet
  sets `print-color-adjust: exact`.
- Portrait has no scaling rule. The sheet is 816 px wide, Letter at 96 px an
  inch, and with no page margin both engines print it at true size: 0.55 in
  margins and type at its stated point size. Chromium lays the page out at
  816 px. WebKit (Safari) starts at 1.25 times the page width in points
  (765 px for Letter) and widens the layout to fit content that overflows, so
  the sheet sets the layout width itself.
- In WebKit print, `100vw`, `100vh` and media queries such as `orientation`
  and `min-width` describe the browser window, not the paper. Two earlier
  rules broke on this: a landscape `zoom: 0.77` fired on portrait pages
  printed from a wide Safari window (the sheet printed at 82% with 1.2 in
  margins), and a `zoom` computed from `100vw` and `100vh` changed with the
  window's size. Do not size the printed sheet with either.
- A season that fits one page (`fitsOnePage` in `lib/year-in-review/layout.ts`,
  set on the sheet as `data-one-page`) prints as `display: inline-flex`, one
  unbreakable box. WebKit places page breaks for its first 765 px layout, a
  page 990 px tall, and keeps them after widening, so a line of text crossing
  990 px moved down about 8 px. On a full page that pushed the last ride
  record row onto a second sheet. A longer season stays breakable and flows
  onto a second page between rows.
- Landscape: Chromium and Firefox shrink the sheet to the page height
  (`zoom: 0.77`) so it stays on one page. The rule sits inside
  `@supports not (font: -apple-system-body)`, a value only WebKit supports,
  to keep it away from Safari. Safari prints landscape on two pages.
- To check Safari's output, use `scripts/webkit-print.swift`. It prints a URL
  to PDF through WKWebView's print operation, the path Safari uses, at a
  window size you give it. Print at more than one window size. Chromium is
  checked with Playwright's `page.pdf()`.
- The page wrapper's side padding is forced off in print (`print:p-0!`), so
  nothing is wider than the page. The root layout adds no visible chrome, so
  only the toolbar needs hiding.

## Screen layout around the sheet

On screen the page reads top to bottom as below. Everything outside the sheet
is hidden in print, so the printed page is the sheet alone.

1. **Page title**: "Randonneurs Ontario" over "<year> Season in Review" (the
   page's `h1`). The club name links to the homepage, since the page has no
   site navigation.
2. **The club** (`h2`), then the club panel.
3. **Your season** (`h2`) with the "Download shareable image" and "Print" buttons on
   the same row, then the sheet.

The sheet keeps its own `h1` (the rider's name) because it is the whole
document when printed. The heading styles are `SCREEN_TITLE` and
`SCREEN_SECTION_HEADING` in `components/year-in-review/typography.ts`.

## Club panel

Above the sheet, on screen only, the page shows a white panel the sheet's
width under the heading "The club". It holds a short written note and the
club's season in five figures. It is hidden in print and is not on the
postcard. On the sheet's width the note sits left and the figures right; on a
phone the note comes first.

### The note

- One Markdown file per season: `content/year-in-review/<year>.md`. The same
  text shows for every rider. `getClubNote` in
  `lib/year-in-review/club-note.ts` reads it on each request.
- Keep it to about 80 words. Nothing enforces this; a longer note pushes the
  rider's own sheet down the screen.
- Paragraphs, bold, italics and links are rendered. Headings, lists, images
  and HTML are not: their words are kept as plain text.
- `draft: true` in the frontmatter shows the note in development and hides it
  in production. Use it while a season's note is unfinished.
- No file, or an empty one, means the panel shows figures only.
- `outputFileTracingIncludes` in `next.config.ts` ships the files with the
  page's function.

### The figures

| Figure             | Definition                                                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Ridden by the club | Sum of `results.distance_km` over finished results of the season. Set large, as the rider's own total is.                                |
| Riders             | Distinct riders with a finished result. Hidden riders are counted.                                                                       |
| Rides              | Finished results.                                                                                                                        |
| Events             | Events with at least one finished result, without permanents and without the "other" chapter (events the club did not run, such as PBP). |
| Super Randonneurs  | Distinct recipients of the Super Randonneur award for the season in `rider_awards`. A rider who earned it twice counts once.             |

- The numbers come from the database function `get_season_club_totals(p_season)`
  (migrations `20261217120000_season_club_totals.sql` and `20261219120000_season_club_totals_count_people.sql`), read by
  `getClubSeasonTotals` in `lib/year-in-review/club-totals.ts`. The panel is
  `components/year-in-review/club-season-panel.tsx`.
- The totals are the same for every rider, so they are cached for an hour
  under the tag `year-in-review-club`.
- If the query fails, or the season has no finished ride, the figures are left
  out. The note still shows, and with neither there is no panel.
- Nothing is loaded until the link key has been checked.

## Share image (postcard)

Riders see this as the "share image". The code, the file names and the URL
still call it the postcard.

A 1080 x 1350 PNG of the season for social media, at
`/year-in-review/<year>/<rider-slug>/postcard?k=<key>`, in
`app/year-in-review/[year]/[slug]/postcard/route.tsx`. The "Your season" row
has a "Download shareable image" link to it next to Print, with the same key. On
hover and keyboard focus a tooltip says it is sized for sharing on social
media; touch screens show no tooltip.

### What it shows

Club name and logo, the rider's name, the season, the total distance as the
headline at 196 px, the map at 936 x 500 (`POSTCARD_MAP_OPTIONS`, drawn at
twice its 468 x 250 model size), then rides, elapsed time to the nearest hour
and the longest ride. The awards follow as one line when there are any, each
in its badge's text colour with grey middle dots between, as on the page. No
legend, timeline or ride list. Sizes and colours follow
`docs/plans/year-in-review-reference/boards/postcard-*.html`.

The club's address, `randonneursontario.ca` (`POSTCARD_SITE_URL`), is centred
at the foot of the card in small grey type, 36 px above the bottom edge. It
is positioned absolutely, so it stays put whatever the awards rows do; two
full rows of awards still clear it. The reference boards have no address.

The header, headline and map are in the same place on every card; only the
bottom changes. The rules, all in `lib/year-in-review/postcard.ts`:

- **Name.** One line at 88 px when it fits beside the logo (748 px). If not,
  the largest size down to 76 px that fits. If it still does not fit, two lines
  at 76 px, broken at the space or after the hyphen that gives the most even
  lines; the first line must fit beside the logo and the second may use the
  full width. A wrapped name is the one case that moves the headline and map:
  the gaps above the headline, map and figures shrink to take back part of the
  extra height. A name with no usable break shrinks until it fits on one line.
  Widths come from the fonts' advance widths in
  `lib/year-in-review/postcard-metrics.ts`, without kerning, so they err a
  little wide.
- **Longest ride** is labelled "Longest brevet", as on the page, whatever
  kind of ride it was, so a permanent or flèche can be it.
- **Totals of 10,000 km and more** fit at the headline size (a five-digit
  total with its unit is about 660 of the 936 px), so the headline never shrinks.
- **Awards** sit under an "Awards" label in the figure labels' style; a
  rider with no awards has neither. Awards that do not fit one row wrap
  between awards, never inside one. Colours are the hex values of the badges'
  Tailwind text classes (`awardColour`).
- **Gaps.** The card's height is fixed, so the awards label, a second row of
  awards and a second line of the name each take their height from the gaps
  above the headline, map, figures and awards (`postcardSpacing`). The values
  were set on rendered cards so the last awards row stays 16 px or more above
  the address. If the content is taller than the card the renderer squeezes
  the gap above the headline without saying so, so re-measure after changing
  anything in the card's column.
- **No finished ride.** There is no postcard: the route answers 404 and the
  page has no download link.

### Access and caching

The route runs the page's checks (`reviewForKey`) before touching the
database. A bad year or key, two `k` values, an unknown rider and a season
with no finished ride all get the same plain-text 404. Responses carry
`Cache-Control: private, no-store` and `X-Robots-Tag: noindex, nofollow`. The
toolbar link sets `referrerpolicy="no-referrer"`, as the page's metadata does
for the page. The PNG is rendered in full before the
response starts, so a failure is a logged 500 rather than a broken image. It
is served `inline` with the file name `<slug>-<year>-season.png`; the
toolbar link's `download` attribute saves it under that name.

### How it is drawn

`next/og` `ImageResponse` (Satori, then Resvg), with no new dependency. The
tree is in `components/year-in-review/postcard-card.tsx`. Satori hands an
inline `<svg>` to Resvg as an image, and Resvg has no fonts loaded there, so
any `<text>` inside the map SVG would be dropped. The map is therefore four
stacked layers, which keeps the page's drawing order:

1. Land and lakes, as an SVG.
2. Lake names, as Satori text in Noto Serif italic.
3. Routes, leader lines and start dots, as a second SVG.
4. Town labels, as Satori text: a halo in the land colour, then a halo in
   the water colour clipped to the lakes with CSS `clip-path: path(evenodd,
...)`, then the ink. This is the page's two-tone halo.

Each label is placed like an SVG `<text>`: anchored at x and with its
baseline at y (Noto Sans and Noto Serif share ascent and descent, so one
baseline offset serves both).

The functions in the card are called directly by Satori and use no hooks,
which is why the card does not reuse `SeasonMapSvg`.

Fonts are the static TTFs from Google Fonts that `loadPostcardFonts` in
`lib/og/fonts.ts` fetches once per server instance: Noto Serif 400, Noto
Serif 400 italic and Noto Sans 500. Satori reads TTF, OTF and WOFF but not
the site's WOFF2 files from `next/font`. If Google retires those URLs the
postcard returns 500 until they are updated, as do the existing Open Graph
images. The logo is `public/logo.svg` as a data URI.

### Viewing locally

Take a signed page URL (see "Signed links") and add `/postcard` before `?k=`:

```bash
curl -o /tmp/fred.png "http://localhost:3000/year-in-review/2026/fred-chagnon/postcard?k=..."
```

## Loader

`loadSeasonReview(slug, year)` in `lib/year-in-review/load.ts` returns a
`SeasonReview` (`lib/year-in-review/types.ts`) or null for an unknown slug.

- Service role, not cached. `riders.hidden` is ignored on purpose: the page is
  private to the rider, so a hidden rider still gets their own page. Do not use
  it from a public page.
- Rides are the rider's `finished` results with `results.season = year`, the
  same grouping the rider page uses, so totals match `/riders/[slug]`. A flèche
  uses `results.distance_km`; every other ride uses the event's distance.
- Approved rides with other clubs (`external_results`, see
  [external-results.md](external-results.md)) dated in the year are added to
  the same list, so they count in every total, the longest ride, the timeline
  and the share image. They have `club` set to the club's name, which the ride
  record shows as the second line in place of the type and town. They have no
  route: `line` is null, the map skips them and the row shows the placeholder
  glyph. `loadSeasonRiders` (the email list) counts them too, but only for
  riders who also have a club ride that season.
- `line` comes from `route_geometries` only when its `source_ref` equals
  `sourceRefFor(route)`. A missing or stale row gives `line: null`. RideWithGPS
  is never called. A flèche never has a line.
- `start` is the event's `start_lat`/`start_lng` if set, else the end of the
  last segment when `direction = 'reversed'`, else the geometry's start.
  `startTown` comes from `startTownFor` (see "Start labels" below).
- `awards` are the season's result awards plus `rider_awards` for the year,
  counted (`Super Randonneur × 2`), with First Brevet dropped and Devil Week
  counted once.
- A query error throws. No partial page is returned.

### Start labels

`lib/year-in-review/start-locations.ts` decides the town printed for a start,
when the page is built:

1. The nearest entry in `START_LOCATIONS` within its radius (2 km unless the
   entry says otherwise) gives the name.
2. Otherwise the stored RideWithGPS locality is used, unless it is blank,
   "Ont.", contains a comma or is longer than 24 characters. Two spellings are
   corrected (LaSalle, St. Thomas).
3. Otherwise the ride has no start label.

The locality is only trusted when the ride's start is within 2 km of the
route's posted start. An alternate start, or the far end of a reversed
point-to-point route, is named from the list alone.

The list holds only the starts where the locality is wrong or blank (Maple and
Concord are both "Vaughan" to RideWithGPS, Ilderton is "Middlesex Centre"). It
was drafted from the production start points on 2026-12-08. To fix a label, add
an entry with the start's coordinate and the name to print. Nothing is stored,
so the change shows on the next page load.

Pure helpers (distance class, totals, longest ride, time formats, award lines)
are in `lib/year-in-review/summary.ts`; geometry resolution is in
`lib/year-in-review/geometry.ts`.

## Signed links

`lib/year-in-review/link.ts` signs `v1:<year>:<slug>` with HMAC-SHA256 under
`YEAR_IN_REVIEW_SECRET` (32+ characters) and keeps 128 bits, base64url. The link
is `/year-in-review/<year>/<slug>?k=<key>`. With no usable secret, signing
throws and verifying returns false.

```bash
npx tsx scripts/year-in-review-link.ts fred-chagnon 2026
npx tsx scripts/year-in-review-link.ts fred-chagnon 2026 --base=https://www.randonneursontario.ca --env-file=.env.production.local
```

Changing the secret invalidates every link already shared.

### Deploying

Before the page is used in production, set `YEAR_IN_REVIEW_SECRET` in Vercel
(Production, and Preview if previews should work) to a random value of at
least 32 characters, for example
`node -e "console.log(require('crypto').randomBytes(36).toString('base64url'))"`,
and put the same value in `.env.production.local` so the link script can sign
production links. Without it every page is a 404. Keep the value out of the
repository.

For local work, put a separate random value in `.env.local`; `next dev` picks
it up without a restart.

Also before the email goes out:

- The push runs one migration, `20261217120000_season_club_totals.sql`, which
  adds the function behind the club figures. Until it has run the club panel
  shows the note without figures.
- Check `content/year-in-review/<year>.md` holds the season's note and does not
  say `draft: true`.
- Open one real rider's page in production with a link from
  `scripts/year-in-review-link.ts`: check the club figures, download the share
  image, and print the page.

## Sending the links

`scripts/send-year-in-review-emails.ts <year>` emails each rider with a
finished ride that season one signed link. The logic is in
`lib/year-in-review/email.ts` (recipient selection, the email text, and
`loadSeasonRiders`). Hidden riders are included and membership is not required.
Riders who share an address get one email listing each rider. Riders with no
usable address are listed as skipped. The From address is the SES default and
Reply-To is `vp-toronto@randonneursontario.ca`.

Run order:

1. Set `YEAR_IN_REVIEW_SECRET` in Vercel (Production) and deploy. The same
   value must be in `.env.production.local`. Without it every page is a 404.
2. Dry run. It prints the database, base URL, From address, counts, skipped
   riders and a sample email, and sends nothing:
   `npx tsx scripts/send-year-in-review-emails.ts 2026 --env-file=.env.production.local --base=https://www.randonneursontario.ca`
3. Test send to yourself, as one rider, to your own address:
   `... --only=<your-slug> --to=<your address> --send`. The subject is
   unchanged and the send is not logged. Open the link and check the page.
4. Real send: the same command with `--send` and no `--only` or `--to`. It
   fetches the first recipient's link and stops unless the page returns 200,
   then sends about four a second.
5. After failures, run the same command again. Each successful send is
   appended to `year-in-review-sent-<year>.log` (git-ignored, one JSON line
   per address), and a rerun skips those addresses. `--resend` ignores the
   log, `--log=<path>` changes it, `--limit=N` sends to the first N.

`--send` refuses a localhost base unless `--allow-local` is given. A local
`.env.local` sets `SES_OVERRIDE_RECIPIENT`, which sends everything to one
address; `--env-file` loads only the file named, and the dry run prints the
override when one is in effect. A real `--send` refuses to run while the
override is set, and `--to` needs `--only` or `--limit`. Do not edit rider emails between runs of the
same send: the log is keyed by address.

## Local test data

`scripts/seed-year-in-review-local.ts` loads the two riders in
`docs/plans/year-in-review-reference/season-data.json` (2026) into the local
database. It refuses to run against anything but 127.0.0.1 or localhost, makes
no RideWithGPS call, and `--remove` deletes what it made. See the file header
for the details (collection rides, Audax mapping, awards).

The seeded rides include Fred's four 2026 Devil Week events. The real-database
suite runs with them in place: `devil-week-trigger.test.ts` has its test rider
finish any tagged events already in the season, and skips its
fewer-than-four case while they exist.

## Viewing and printing locally

1. Seed the riders (above) and set `YEAR_IN_REVIEW_SECRET` in `.env.local`.
2. Print a link: `npx tsx scripts/year-in-review-link.ts fred-chagnon 2026`
   (or `tiago-varella-cid` for a short season).
3. Open it in the running dev server. To check print, use the browser's print
   preview, or a throwaway Playwright script run from the repo root that calls
   `page.emulateMedia({ media: 'print' })` and `page.pdf({ format: 'Letter' })`
   and counts `/Type /Page` entries in the PDF. Both riders print on one page,
   portrait and landscape. To imitate Safari's wider print layout in
   Chromium, print to `{ width: '10.625in', height: '13.75in' }`: the sheet
   should fill that page edge to edge at 1.25 times the size.

## Tests

- `tests/unit/lib/year-in-review/timeline.test.ts`, `layout.test.ts`,
  `glyph.test.ts`: one test per rule.
- `tests/unit/lib/year-in-review/timeline-golden.test.ts`: the timeline and
  the list outlines for both reference riders against fresh `generate.py`
  output saved in `tests/fixtures/year-in-review-generated/`. The sheet's
  restyle departs from the reference on purpose, so bar widths, the ends of
  the Devil Week bracket, gridline label positions and the "DW: " in bar
  titles are no longer compared; the file header lists what is. To refresh those
  files, run `python3 docs/plans/year-in-review-reference/generate.py <dir>`
  (needs shapely) and copy out of each `page-<slug>.html` the timeline `<svg>`
  (the one whose label starts "Every") into `<slug>.timeline.svg`, and every
  44 px wide outline `<svg>`, one per line in page order (overview first, then
  the list), into `<slug>.glyphs.html`.
- `tests/unit/components/year-in-review/year-in-review-sheet.test.tsx`: the
  parts and the assembled sheet, from `fixtureSeasonReview`.
- `tests/unit/app/year-in-review-page.test.tsx`: access (every failure is
  `notFound()` and none loads the season), metadata, and a good key rendering
  the page with its postcard link.
- `tests/unit/app/year-in-review-postcard-route.test.ts`: the postcard's
  access checks, headers, the 404 for an empty season and the 500 on failure,
  with `ImageResponse` stubbed.
- `tests/unit/lib/year-in-review/postcard.test.ts`: name fitting, figures,
  award colours and rows, spacing.
- `tests/unit/components/year-in-review/postcard-card.test.tsx`: the card's
  content, award colours and that no text sits inside the map SVGs.
