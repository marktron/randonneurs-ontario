# Year in review

The design is in `docs/plans/2026-12-05-year-in-review-design.md`. This file
covers the code behind the page: the route, access, the loader, the layout
rules and how to view and print it locally. The season map has its own notes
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
`cache`.

## Page

Components are in `components/year-in-review/`:

| File                       | What it draws                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------- |
| `year-in-review-sheet.tsx` | The sheet: header, map row, timeline, ride record, and the gaps between them.         |
| `review-header.tsx`        | Logo, eyebrow (`2026 Season in review • Rider No 833`), name, awards line.            |
| `season-map.tsx`           | The map and its legend (see `docs/year-in-review-map.md`).                            |
| `season-overview.tsx`      | Total distance, rides, elapsed time, the longest ride with its outline.               |
| `season-timeline.tsx`      | The timeline SVG from `buildTimeline`.                                                |
| `ride-record.tsx`          | The ride list: date, outline, name, type and town (or flèche team), km, time.         |
| `route-glyph.tsx`          | The small route outline, the flèche arrow, or a dashed loop when the line is missing. |
| `print-button.tsx`         | The Print button above the sheet (client component, hidden in print).                 |

Pure parts in `lib/year-in-review/`: `timeline.ts` (port of `timeline` in
`generate.py`), `glyph.ts` (port of `glyph`), `layout.ts` (the rules below),
and `formatRideDate` and `formatKm` in `summary.ts`.

Sizes, spacing, colours and type follow
`docs/plans/year-in-review-reference/boards/page-fred-chagnon.html`, in
Tailwind where a utility or token matches (`text-foreground` is the board's
`#404040`, `text-muted-foreground` its `#6a7282`, `border-border` its
`#e5e7eb`, `.eyebrow` its overline) and as explicit values where none does.

### Layout rules

- **Gaps.** The three gaps between sections grow with spare room up to 28,
  28 and 20 px, as on the boards. Fred's 18 rides with an awards line leave
  almost none.
- **Short seasons** (`sheetLayout` in `lib/year-in-review/layout.ts`). With
  eight rides or fewer the ride record is one full-width column, and the map
  grows from 288 px towards 400 px using whatever height is left once the gaps
  are at their caps. The overview column always matches the map's height.
- **Total distance** steps down from 70 px to 58 px at 10,000 km.
- **Longest ride label** reads "Longest brevet" when that ride is a brevet and
  "Longest ride" otherwise.
- **Names on the sheet** are cut with an ellipsis rather than wrapping, so a
  row stays 41 px and the page stays one sheet.
- **Long seasons.** Two columns of 41 px rows fit 18 rides with an awards
  line (Fred's season fills the page). The sheet has a minimum height, not a
  fixed one, so a longer season makes the sheet taller on screen and prints on
  two pages instead of losing rows. There is no design yet for more rides.

### Screen, phone and print

- The `sheet:` variant (`app/globals.css`) applies at 880 px and wider and
  always in print. There the page is the 816 x 1056 sheet, centred on a grey
  background with the Print button above it.
- Narrower screens get a reflow, not a scaled-down sheet: smaller logo and
  name, map above the overview, one list column, fixed gaps. The map scales to
  the width. The timeline keeps a readable size (600 px minimum) and scrolls
  sideways inside a focusable region.
- Print: `app/year-in-review/year-in-review-print.css`, loaded only by
  `app/year-in-review/layout.tsx`, sets `@page { margin: 0 }`. The sheet keeps
  its own half-inch padding, and with no page margin the browser has no room
  to print its header and footer, which would otherwise print the URL with the
  key. There is no `@page size` rule (see `docs/calendar-views.md`,
  "Printing"). Colours print because the sheet sets `print-color-adjust:
exact`. In landscape the sheet is zoomed to 0.77 so it still fits one page.
  The root layout adds no visible chrome, so only the toolbar needs hiding.

## Loader

`loadSeasonReview(slug, year)` in `lib/year-in-review/load.ts` returns a
`SeasonReview` (`lib/year-in-review/types.ts`) or null for an unknown slug.

- Service role, not cached. `riders.hidden` is ignored on purpose: the page is
  private to the rider, so a hidden rider still gets their own page. Do not use
  it from a public page.
- Rides are the rider's `finished` results with `results.season = year`, the
  same grouping the rider page uses, so totals match `/riders/[slug]`. A flèche
  uses `results.distance_km`; every other ride uses the event's distance.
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

## Sending the links

`scripts/send-year-in-review-emails.ts <year>` emails each rider with a
finished ride that season one signed link. The logic is in
`lib/year-in-review/email.ts` (recipient selection, the email text, and
`loadSeasonRiders`). Hidden riders are included and membership is not required.
Riders who share an address get one email listing each rider. Riders with no
usable address are listed as skipped. The From address is the SES default, and
there is no Reply-To because the club has no general address.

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

The seeded rides include Fred's four 2026 Devil Week events. While they are in
the database, `tests/integration-real/devil-week-trigger.test.ts` fails: the
award needs every Devil Week event of the season finished, and its test rider
finishes only its own four. Run `npx tsx scripts/seed-year-in-review-local.ts
--remove` before `npm run test:integration-real`, and seed again afterwards.

## Viewing and printing locally

1. Seed the riders (above) and set `YEAR_IN_REVIEW_SECRET` in `.env.local`.
2. Print a link: `npx tsx scripts/year-in-review-link.ts fred-chagnon 2026`
   (or `tiago-varella-cid` for a short season).
3. Open it in the running dev server. To check print, use the browser's print
   preview, or a throwaway Playwright script run from the repo root that calls
   `page.emulateMedia({ media: 'print' })` and `page.pdf({ format: 'Letter' })`
   and counts `/Type /Page` entries in the PDF. Both riders print on one page,
   portrait and landscape.

## Tests

- `tests/unit/lib/year-in-review/timeline.test.ts`, `layout.test.ts`,
  `glyph.test.ts`: one test per rule.
- `tests/unit/lib/year-in-review/timeline-golden.test.ts`: the timeline and
  the list outlines for both reference riders against fresh `generate.py`
  output saved in `tests/fixtures/year-in-review-generated/`. To refresh those
  files, run `python3 docs/plans/year-in-review-reference/generate.py <dir>`
  (needs shapely) and copy out of each `page-<slug>.html` the timeline `<svg>`
  (the one whose label starts "Every") into `<slug>.timeline.svg`, and every
  44 px wide outline `<svg>`, one per line in page order (overview first, then
  the list), into `<slug>.glyphs.html`.
- `tests/unit/components/year-in-review/year-in-review-sheet.test.tsx`: the
  parts and the assembled sheet, from `fixtureSeasonReview`.
- `tests/unit/app/year-in-review-page.test.tsx`: access (every failure is
  `notFound()` and none loads the season), metadata, and a good key rendering
  the page.
