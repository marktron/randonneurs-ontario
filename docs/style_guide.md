## Style guide brief: Randonneurs Ontario club site redesign (Rouleur / Rapha-inspired)

### 1) Design intent

- **Tone:** premium editorial + calm utility. Feels like a magazine that also happens to run a club.
- **Keywords:** understated, precise, durable, typographic, photo-led, quietly technical.
- **North star:** long-form reading is first-class; forms/tables feel equally considered, not “admin UI”.

### 2) Layout system

- **Grid:** 12-col at lg+, 6-col at md, 4-col at sm. Strong baseline rhythm.
- **Page widths (Tailwind):**
  - Reading pages: `max-w-3xl` to `max-w-4xl` for body.
  - Article w/ media: body `max-w-3xl` + media breakout to `max-w-6xl`.
  - Data-heavy pages: `max-w-6xl` to `max-w-7xl`.
- **Spacing rhythm:** 4/8/12/16/24/32px steps (Tailwind: `space-y-4/6/8`, `py-12/16`, `gap-6/8`).
- **Breakouts:** allow images, pull quotes, and route maps to “break the column” on desktop; keep body line-length stable.
  - Markdown tables on content pages (`content/pages/*.md`) break out automatically at `lg`+ via `MarkdownContent`'s `wideTables` prop, up to `max-w-6xl`. Below `lg` the same prop stacks each row as a card of label/value pairs (§7).

### 3) Color + surfaces

- **Palette:** mostly neutral with one restrained accent.
  - Base: near-black ink, warm off-white background, a single muted midtone for borders.
  - Accent (1): deep “club” color (red) used sparingly for links, focus, badges.
- **Surface hierarchy (3 levels):**
  1.  Primary background (paper)
  2.  Elevated cards/panels (subtle tint)
  3.  Interactive/selected states (slightly stronger tint)
- **Borders over shadows:** prefer hairline borders (`border`, `ring-1`) and soft elevation only when necessary.

### 4) Typography

- **Pairing:** classic editorial serif for headlines + modern grotesk for UI/body.
  - Headings: Noto Serif, high contrast, tight tracking.
  - UI/body: Noto Sans, high legibility, slightly generous leading.
- **Scale (guideline):**
  - Article H1: 42–56 / tight leading
  - H2: 28–36
  - Body: 16–18 with `leading-7` / `leading-8`
  - Small/meta: 12–14 with increased tracking
- **Text conventions:**
  - Dates/distances/elevations are “data”—render in tabular numerals.
  - Overlines for taxonomy (Region / Series / Year) in small caps or tracked uppercase.

### 5) Photography + imagery

- **Photography rules:** large, confident, minimal framing chrome. Let photos do the branding.
- **Treatment:** natural color, slightly muted; avoid heavy filters.
- **Captions:** present, but quiet (small sans; subtle color).
- **Image composition templates:**
  - Full-bleed hero (desktop) + constrained body.
  - Split layout: text column + vertical image.
  - Gallery: 2–3 column masonry-like with consistent gutters (no chaotic grids).

### 6) Components (Tailwind + shadcn/ui)

Use shadcn primitives, but style them to feel “print” rather than “SaaS”.

**Editorial components**

- Article header (kicker, title, dek, meta, hero)
- Pull quote
- Callout box (route notes, “hard-won lessons”)
- Inline figure with caption
- Related stories module (3-up)

**Club/utility components**

- Event card (brevets/populaires): date, distance, start, registration status
- Registration form: step-by-step sections, calm validation, strong summary panel
- Results table: sticky header, zebra subtle, responsive row “cardification” on mobile
- Schedule view: list and grid views with toggle; preference saved to localStorage
- Badge system: status (open/closed/waitlist), series, distance

**Interaction principles**

- Default states are quiet; **focus/hover are crisp** (underline links, ring focus).
- Avoid loud animations. Use subtle transitions only (`transition-colors`, 150–200ms).

### 7) Tables, data, and dense content

- **Tables must be beautiful.** They’re a core artifact for randonneuring.
- Rules:
  - Tabular numerals for time/power-like data (`font-variant-numeric: tabular-nums`).
  - Right-align numeric columns; left-align labels.
  - Sticky header on desktop; on mobile convert rows to stacked cards with label/value pairs.
  - Provide “copyable” snippets for key fields (route link, start location, time limits).
- **Filters:** always present above dense lists (distance, date range, region, status).

### 8) Voice + microcopy (UI)

- **Style:** concise, factual, encouraging. No hype.
- **Patterns:**
  - Replace “Submit” with specific actions (“Register”, “Save details”, “Confirm entry”).
  - Validation: state what happened and what to do next (“Email is required to send confirmation.”).
  - Status language: “Registration open”, “Waitlist”, “Registration closed”.

### 8b) Search-and-select fields (admin)

Admin rider pickers (`AddRiderDialog`, `AwardAssignForm`) search a list and commit to one record. Once something is picked, the picker must **look different**, not just hold different text:

- Replace the search input and result list with `SelectedRiderCard` (`components/admin/selected-rider-card.tsx`) — tinted surface, `UserCheck` icon, "Selected" badge, and a "Change" button back to search.
- Never signal selection with colour alone; the icon and badge carry it for non-colour users.
- Guard the debounced search on the selection (`if (selectedRider) return`). Picking sets the query to the record's name, which otherwise re-runs the search and redraws a one-row list styled identically to the unselected results — indistinguishable from having picked nothing.

### 9) Accessibility + quality bar

- Contrast passes WCAG AA minimum for all text.
- Text on the club red (`--primary-foreground`, `--accent-foreground`, sidebar equivalents) is pure white in the light theme: 4.8:1 on `--primary`. The earlier pale-pink shadcn default was 4.4:1. Dark theme is still 3.5:1 and needs its own fix.
- Visible focus rings everywhere.
- Hit targets >= 44px for primary actions.
- Motion reduced when `prefers-reduced-motion`.
- Typography: line length ~60–80 chars for articles.

### 10) Mobile form patterns

Registration forms follow these mobile-first conventions:

- **Bottom sheet (Drawer) on mobile:** The event registration form uses a Vaul Drawer on mobile instead of a centered Dialog. Drawers are swipe-dismissible and provide more vertical space for forms.
- **Autocomplete attributes:** All personal fields use standard `autoComplete` values (`given-name`, `family-name`, `email`) to enable browser/OS autofill. Emergency contact fields use `autoComplete="off"` to prevent filling with the registrant's own info.
- **Input modes:** Fields use `inputMode` to show the right mobile keyboard: `email` for email fields, `tel` for phone fields.
- **Responsive field grids:** Paired fields (first/last name, emergency name/phone) use `grid-cols-1 min-[400px]:grid-cols-2` so they stack on very narrow screens but sit side-by-side when there's room.
- **Touch targets:** Submit buttons and popover triggers use `h-12` (48px) on mobile for comfortable tapping. Radio group items in selection dialogs use generous vertical padding.
- **Scroll-to-error:** When a validation error appears, the error message scrolls into view automatically via `scrollIntoView({ behavior: 'smooth', block: 'nearest' })`.

### 10b) Collapsible sections on tall admin screens (mobile)

Admin screens that stack several data tables get unusable on a phone: row
"cardification" (§7) turns one table into thousands of pixels, burying every
section below it. Wrap each `h2`-level section in `CollapsibleSection`
(`components/admin/collapsible-section.tsx`) so the next heading is one swipe
away. The digital brevet card admin
(`app/admin/events/[id]/brevet-card`) is the reference use.

- **Mobile only.** The body is unconditionally visible from `sm` up and the
  toggle is `sm:hidden` — a desktop layout must not change.
- **Fold with CSS, not conditional rendering.** `hidden sm:block` on each
  folded region: the collapsed markup is identical on server and client (no
  hydration flash), and inputs stay mounted so unsaved edits survive a fold.
- **Fold the description and the header actions too**, not just the body —
  on a phone those are most of what's in the way.
- **A folded heading keeps a summary** ("12 controls", "24 riders") so it
  still says what it's hiding.
- **Default folded only for sections the admin isn't there for.** Reference
  data and set-once panels start folded; the section being browsed starts
  open.
- Toggle is `min-h-11` (44px) per §9.

### 11) Implementation notes (Tailwind + shadcn/ui)

- Define tokens in CSS variables (shadcn theme): `background/foreground`, `muted`, `border`, `ring`, `accent`.
- Add utility classes for editorial typography (Prose layer):
  - Use `@tailwindcss/typography` but **override** for tighter headings, nicer blockquotes, caption style, link underline behavior.
- Create two "modes":
  - **Editorial**: uses `prose` + bespoke article components.
  - **Utility**: uses shadcn forms/tables with club styling and calmer density.
