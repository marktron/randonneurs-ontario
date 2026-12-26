# Architecture Overview

This document provides a high-level overview of the Randonneurs Ontario codebase architecture for new developers joining the project.

## What is Randonneurs Ontario?

Randonneurs Ontario is a volunteer-run organization dedicated to **randonneuring** - non-competitive, long-distance cycling. This website serves as the central hub for:

- **Event calendars** for 4 regional chapters (Toronto, Ottawa, Simcoe-Muskoka, Huron)
- **Route information** with RideWithGPS integration
- **Event registration** for scheduled and permanent rides
- **Historical results** tracking and rider profiles
- **Admin dashboard** for event organizers

## Tech Stack

| Layer             | Technology              | Purpose                                         |
| ----------------- | ----------------------- | ----------------------------------------------- |
| **Framework**     | Next.js 16 (App Router) | React meta-framework with server-side rendering |
| **Language**      | TypeScript              | Type-safe JavaScript                            |
| **Database**      | Supabase (PostgreSQL)   | Hosted database with authentication             |
| **Styling**       | Tailwind CSS 4          | Utility-first CSS framework                     |
| **UI Components** | shadcn/ui + Radix UI    | Accessible component library                    |
| **Email**         | Amazon SES              | Transactional emails for registration           |
| **Maps**          | RideWithGPS             | Route maps and cue sheets                       |

## Directory Structure

```
randonneurs-ontario/
├── app/                      # Next.js App Router (pages & API routes)
│   ├── admin/                # Protected admin dashboard
│   │   ├── settings/         # Admin profile & password management
│   │   └── users/            # Admin user management (super admin only)
│   ├── api/                  # API routes
│   │   └── calendar/         # iCal feeds for calendar subscriptions
│   ├── calendar/[chapter]/   # Chapter event calendars
│   ├── routes/                # Route library index, linking each chapter
│   │   └── [chapter]/         # Route listings
│   ├── results/[year]/       # Historical results
│   ├── register/             # Event registration
│   ├── riders/[slug]/        # Rider profiles
│   └── page.tsx              # Homepage
│
├── components/               # React components
│   ├── admin/                # Admin-specific components
│   ├── registration/         # Shared registration form building blocks (docs/registration-forms.md)
│   ├── ui/                   # shadcn/ui primitive components
│   └── *.tsx                 # Page-level components
│
├── lib/                      # Core logic & utilities
│   ├── actions/              # Server actions (write operations)
│   ├── data/                 # Data fetching (read operations)
│   ├── email/                # Email templates and sending
│   ├── auth/                 # Authentication utilities
│   ├── supabase*.ts          # Database client configurations
│   ├── registration-storage.ts # Shared `ro-registration` localStorage record (docs/registration-forms.md)
│   └── *.ts                  # Utility functions
│
├── types/                    # TypeScript type definitions
│   └── supabase.ts           # Generated database types
│
├── supabase/                 # Database configuration
│   ├── migrations/           # SQL schema migrations
│   └── seed.sql              # Development seed data
│
├── content/                  # Static content
│   ├── pages/                # Markdown content for CMS pages
│   └── navigation.json       # Site navigation structure
│
├── hooks/                    # React custom hooks
│   └── use-registration-form.ts  # Shared registration form state (docs/registration-forms.md)
├── public/                   # Static assets (images)
└── docs/                     # Project documentation
```

## Key Architectural Concepts

### 1. Server Components vs Client Components

Next.js 16 uses React Server Components by default. This means:

- **Server Components** (default): Render on the server, can directly access the database
- **Client Components** (marked with `'use client'`): Run in the browser, needed for interactivity

```tsx
// Server Component (default) - can fetch data directly
export default async function CalendarPage() {
  const events = await getEventsByChapter('toronto') // Direct DB access
  return <EventList events={events} />
}

// Client Component - for interactive features
;('use client')
export function RegistrationForm() {
  const [name, setName] = useState('') // Browser-only state
  // ...
}
```

### 2. Server Actions

Server Actions are async functions that run on the server but can be called from the client. They're used for all data mutations (creates, updates, deletes).

Located in: `lib/actions/`

```tsx
// lib/actions/register.ts
'use server'

export async function registerForEvent(data: RegistrationData) {
  // This runs on the server
  // Can access database, send emails, etc.
}
```

### 3. Data Layer Pattern

The codebase separates **reads** from **writes**:

| Folder         | Purpose                      | Example                |
| -------------- | ---------------------------- | ---------------------- |
| `lib/data/`    | Read operations (queries)    | `getEventsByChapter()` |
| `lib/actions/` | Write operations (mutations) | `registerForEvent()`   |

This separation makes it easy to understand data flow and apply caching.

### 4. Supabase Clients

There are multiple Supabase clients for different use cases:

| Client                         | File                            | Use Case                      |
| ------------------------------ | ------------------------------- | ----------------------------- |
| `getSupabase()`                | `lib/supabase.ts`               | Public reads (respects RLS)   |
| `createSupabaseServerClient()` | `lib/supabase-server-client.ts` | Server components with auth   |
| `getSupabaseAdmin()`           | `lib/supabase-server.ts`        | Server actions (bypasses RLS) |

**Rule of thumb:** Use `getSupabase()` for reading public data, `getSupabaseAdmin()` for writes.

### 5. Chapter-Based Organization

The site is organized around 4 regional chapters:

- **Toronto** - GTA and Niagara
- **Ottawa** - Eastern Ontario
- **Simcoe-Muskoka** - Georgian Bay and Kawarthas
- **Huron** - Southwestern Ontario

The `lib/chapter-config.ts` file is the single source of truth for chapter metadata.

### 6. Event Lifecycle

`events.status` moves through `draft`, `scheduled`, `completed`, `cancelled` and `submitted`. The allowed moves are `EVENT_STATUS_TRANSITIONS` in `lib/events/status.ts` (re-exported from `lib/actions/event-mutability.ts`), the single source of truth for the lifecycle:

| From        | To                                    |
| ----------- | ------------------------------------- |
| `draft`     | `scheduled`                           |
| `scheduled` | `completed`, `cancelled`              |
| `completed` | `submitted`, `cancelled`, `scheduled` |
| `cancelled` | `scheduled`                           |
| `submitted` | none                                  |

`updateEventStatus` refuses `submitted` as a target ("Use Submit Results to submit an event"), so `completed -> submitted` only happens through `submitEventResults`.

- `updateEventStatus` checks `canTransitionEvent(from, to)` before any side effect (results delete on cancel, ERW calls, completion emails). A same-state request is a no-op success. The admin status select builds its options from the same table and never offers `submitted`, which only `submitEventResults` sets.
- The cron (`/api/cron/complete-events`) and `publishSeasonDrafts` each update with a filter on the from-state (`scheduled` and `draft`), so they stay inside the table.
- A `submitted` event is frozen. `assertEventMutable` refuses `updateEvent`, `deleteEvent`, the admin results CRUD in `lib/actions/results.ts`, check-ins and controls.
- The trigger `enforce_event_status_transition()` (migration `20261107130000_guard_event_status_transitions.sql`) enforces two of the rules for every writer, including the service role: nothing leaves `submitted` except back to `completed`, and a published event cannot move back to `draft`. Violations raise `23514`. The `submitted -> completed` exit exists only for `submitEventResults`, which rolls its claim back that way when the ACP email fails; the TypeScript table still forbids it.

The admin UI mirrors the freeze: on a `submitted` event the detail page drops Edit and Delete, and `EventResultsManager` hides Add Rider and disables the inline result editors (also right after a successful submit, before the refresh lands). Correcting a submitted event has no in-app path; the webmaster reopens it with a direct `submitted -> completed` update and the VP re-runs Submit Results (see `docs/guide.md`, "Correcting a submitted event").

Changing the lifecycle means editing the table, its pinned unit test (`tests/unit/lib/event-mutability.test.ts`), and the trigger if one of the two DB rules is affected.

## Data Flow Diagrams

### Event Registration Flow

```
User fills form → Client Component
       ↓
Form submitted → Server Action (registerForEvent)
       ↓
   ┌───┴───┐
   ↓       ↓
Find/Create   Check event
  Rider        status
   ↓           ↓
   └───┬───────┘
       ↓
Create Registration
       ↓
Send Confirmation Email (async)
       ↓
Revalidate Cache → Updated UI
```

### Result Submission Flow

After an event's closing time passes, riders can self-submit their results:

```
Event closes (cron or manual status change)
       ↓
Create pending results for registered riders
       ↓
Send email with unique submission link
       ↓
Rider visits /results/submit/[token]
       ↓
Rider submits: status, finish clock time + day, Strava link, GPX, control card photos
       ↓
Form computes elapsed time from event start, warns if past the ACP cutoff
       ↓
Server Action (submitRiderResult) validates & saves elapsed time as INTERVAL
       ↓
Admin reviews in /admin/events/[id]
       ↓
Admin submits final results to ACP
```

**Key components:**

- `lib/events/complete-event.ts` - Creates pending results and sends emails. Also sends the submission email to registered riders who already hold a `pending`, un-submitted results row (e.g. a card pre-fill reverted by an undo before the event closed) — not just riders it creates a fresh row for — reusing or backfilling that row's `submission_token` (backfill filtered to a row still `pending` with no `submitted_at`, so a concurrently-finalized row can't be stamped). Every send, from either loop, is gated by an atomic claim on `results.submission_email_sent_at` (update-where-null; distinct from `finish_email_sent_at`) so re-running this function never double-emails a rider; `send-result-reminders.ts` intentionally ignores this column since re-sending is its job
- `lib/events/send-result-reminders.ts` - Re-sends the submission email (reminder variant) to registered riders whose result is still pending; triggered by the "Send Reminders" button on `/admin/events/[id]` for completed events (cancelled registrations excluded). Also sends a track-only reminder to digital-card riders whose result is `finished` (pre-filled from their final check-in) but still missing a Strava link/GPX file, provided their registration has at least one `control_checkins` row. Any rider whose result already has `submitted_at` set is skipped for both reminder kinds. The run is all-or-nothing: a `control_checkins` fetch error is retried once, and if the retry also fails the whole run sends nothing and records the error, rather than partially sending pending-submission reminders — this flow has no per-rider send-marker, so a partial send would let an admin retry double-email pending riders — see `docs/digital-brevet-card.md`
- `lib/events/finish-result.ts` - Pre-fills a rider's result (`status`, `finish_time`, `prefilled_at`) from their final-control check-in and sends the one-time "add your ride track" email (`results.finish_email_sent_at` guard), linking the claimed row's own `submission_token`. `prefilled_at` is the provenance marker distinguishing card writes from admin/rider ones: admin `updateResult` and rider `submitRiderResult` both clear it, and only a row with `prefilled_at` still set can be reverted by a check-in undo — an admin-entered or admin/rider-corrected row is never touched. A retried check-in (a crash between the pre-fill insert and the email claim) re-enters the card's own prior pre-fill — a `finished` row with `prefilled_at` still set — instead of being rejected as already-finished, then always proceeds to the email claim; `finish_email_sent_at` keeps that retry safe even if the email already sent. Neither function queries `event_controls` itself; the caller (`lib/actions/brevet-card.ts`) decides `isFinalControl` and passes it in, folded into a query it already makes rather than an extra sequential round trip
- `lib/email/send-result-submission-email.ts` / `lib/email/send-ride-complete-email.ts` - Builders/senders for the submission email and the finish-flow "add your ride track" email (and their reminder variants); both delegate their shared scaffolding (VP reply-to, `isEmailConfigured` guard, send + error mapping) to `lib/email/send-result-flow-email.ts`
- `lib/actions/rider-results.ts` - Handles rider submissions and file uploads. A rider cannot overwrite a result the organizer has ruled on (`results.organizer_edited_at`); see "Who owns a result row" in `docs/DATA_LAYER.md`
- `components/result-submission-form.tsx` - Rider-facing submission form. Shows the "Previously Submitted" banner (not the "Almost done — add your track" nudge) whenever `submittedAt` is set, even if the result is `finished` with no track yet — the submitted confirmation always wins. The form is `noValidate` and does its own validation: desktop browsers let riders type the hour and minute into the native time input while the AM/PM segment stays a filled-looking placeholder (value stays `""`, `validity.badInput` true), and the browser's native "Invalid value" bubble doesn't explain that — so the form shows a live amber hint on a partial entry and a submit-time inline error that names AM/PM as the missing piece. Since `noValidate` also disables the native `type="url"` check, the Strava-link URL format (`validity.typeMismatch`) and the elapsed-time fallback fields are validated in `handleSubmit` as well
- `components/admin/event-results-manager.tsx` - Admin view with evidence column and "Email Participants" mailto link (BCC'd to all registered riders, subject pre-populated with event name and date)

**Security:** Each result has a unique `submission_token` (UUID). No authentication required - the token acts as a capability URL.

### Page Rendering Flow

```
User visits /calendar/toronto
       ↓
Next.js App Router matches route
       ↓
Server Component renders
       ↓
getEventsByChapter('toronto') called
       ↓
Supabase query executed
       ↓
HTML streamed to browser
       ↓
Client components hydrate
```

### Content Pages (Markdown CMS)

Static editorial pages (About, Rules, Origins, Your First Brevet, etc.) are markdown files in `content/pages/*.md`, rendered through the catch-all `app/[slug]/page.tsx` route (some, like About, are instead served by a dedicated static route that reads the same file — see below). Each file has YAML frontmatter plus a markdown body:

```markdown
---
title: Page Title
description: One-line summary used for <meta> and card previews.
lastUpdated: 2026-01-10
headerImage: /some-image.jpg # optional
draft: true # optional — see below
---

Markdown body content.
```

**Key files:**

- `lib/content.ts` — `getPage(slug)` (single page) and `getAllPages()` (metadata for every page, sorted by title), both reading from disk via `fs`
- `lib/actions/pages.ts` — `savePage()` server action (writes locally in development; commits via the GitHub API in production, then relies on Vercel's GitHub integration to rebuild — see `docs/2026-04-29-audit.md` for the tradeoffs of this "GitHub-as-CMS" approach)
- `app/[slug]/page.tsx` — public rendering route; calls `notFound()` when `getPage()`/`getAllPages()` don't have the slug
- `app/admin/pages/` — admin list/edit UI, built on the same `getPage()`/`getAllPages()` functions

**`draft` frontmatter flag:** set `draft: true` to keep a page out of production entirely without deleting the file. `getAllPages()` always excludes draft pages (so they never appear in listings, the admin nav-link picker, or the sitemap), and `getPage(slug)` treats a draft page as not-found whenever `NODE_ENV === 'production'` — but still renders it in development, so an author can preview work-in-progress content locally before flipping the flag off. Use this for any page that isn't ready for real users to land on; a lorem-ipsum placeholder (`content/pages/test-page.md`) shipped live at `/test-page` and in the sitemap before this flag existed, which is why it exists now.

**Responsive tables:** `app/[slug]/page.tsx` renders the body with `<MarkdownContent wideTables />`, which changes how markdown tables lay out on content pages. Nothing is needed in the frontmatter.

- At `lg` and up a table grows to fit its content, centred on the reading column, up to `max-w-6xl` or the viewport, while body text keeps its line length. A table narrower than the column still fills the column.
- Below `lg` each row becomes a stacked card of label/value pairs. `lib/rehype-table-labels.ts` copies each column's header text onto its body cells as `data-label`, and the `.table-cards` rules in `app/globals.css` show it beside the value. The header row is visually hidden. The first cell is the card's title, shown without a label, and the rest sit two to a line. When that leaves the last cell alone on a line (an even number of columns), it joins the title line instead, right-aligned and also unlabelled. So put the row's identifying column first and, with an even number of columns, a self-explanatory one last.

Everywhere else `MarkdownContent` is used (news, registration pages, the admin guide) the prop is off and tables keep the plain horizontal-scroll wrapper, because those layouts have no free space beside the column. `content/pages/homologation-numbers.md` is the page this was built for; with 613 rows it is very long on a phone.

**`lastModified` for the sitemap:** `getAllPages()` also computes `lastModifiedDate` per page — the frontmatter `lastUpdated` date when present, otherwise the markdown file's mtime — consumed by `app/sitemap.ts` for the page's `lastModified` field.

### Site Navigation

The site navigation is data-driven, stored as `content/navigation.json` and managed via the admin tool at `/admin/navigation`.

```
Admin edits nav in /admin/navigation
       ↓
saveNavigation() server action
       ↓
   ┌───┴───────────┐
   ↓               ↓
Development:    Production:
Save locally    GitHub API commit
                   ↓
              Vercel rebuild
       ↓
getResolvedNavigation() resolves templates (client-safe, JSON import)
       ↓
PageShell passes resolved items to Navbar
       ↓
Navbar renders desktop + mobile nav from data
```

**Key files:**

- `content/navigation.json` — raw nav structure with template placeholders
- `lib/navigation.ts` — `getResolvedNavigation()` (client-safe, imports JSON module), plus shared template resolution helpers (`expandItem`, `resolveHref`, `getTemplateVariables`)
- `lib/content.ts` — `getNavigation()` (server-side, reads from disk via `fs`) and `getNavigationRaw()` (for admin editing)
- `lib/actions/navigation.ts` — `saveNavigation()` server action
- `components/navbar.tsx` — data-driven navbar renderer
- `components/footer.tsx` — footer, including the crawlable site-section links
- `components/admin/navigation-editor.tsx` — admin drag-and-drop editor

**Item kinds:** A top-level item with `children` renders as a dropdown (desktop) or collapsible section (mobile). A top-level item with an `href` and no children renders as a direct link in both views, matching what the admin editor promises. `"style": "cta"` renders the red pill button. Child items may be links, `"type": "heading"` labels, or `"separator": true` rules.

**Template system:** Items with `"template": "chapters"` expand into one link per chapter at read time. Variables like `{{season}}` and `{{graniteAnvilYear}}` are resolved from environment config and computed values. The Paris-Brest-Paris link carries no year: it points at `/results/latest/pbp`, a route (`app/results/latest/[chapter]/route.ts`) that redirects to the newest year with at least one finished result (`getLatestResultsYear`). A year computed from the date would point at an empty page between January of a PBP year and the event, and the nav cannot look the year up itself because `PageShell` renders inside client components. The route works for any results chapter. `{{slackInvite}}` comes from `NEXT_PUBLIC_SLACK_INVITE_URL` and is an empty string when that is unset. Any link whose href resolves to an empty string is dropped from the resolved nav, so the Community menu's Slack item disappears when no invite URL is configured. Links whose resolved href starts with `http(s)://` are marked external (new tab) regardless of the stored flag, because the admin editor recomputes `external` from the raw href on save and would otherwise drop it from templated links.

**Crawlability:** `PageShell` renders `Navbar` as a normal server-rendered import — it must not be wrapped in `dynamic(..., { ssr: false })`, or the primary navigation disappears from the server HTML on every page. Even so, the navbar's _dropdown_ links are not in the initial HTML: the desktop links live inside Radix `NavigationMenuContent` and the mobile links inside a `Sheet`, neither of which mounts its children until the user opens it. Force-mounting them would make every dropdown link permanently focusable (a keyboard/screen-reader regression) for no SEO gain, so instead `components/footer.tsx` renders a plain-`<Link>` list of every main site section on every page. That footer list is the crawl path — keep it in sync when routes are added or removed. `tests/unit/components/page-shell.test.tsx` asserts both properties against `renderToString`.

### News & Notices

The `news` table stores homepage announcements managed through `/admin/news`. Each item has a title, markdown body, publish toggle, and sort order. Published items display as a compact list on the homepage: at the top of the sidebar on large screens, and above the intro copy on small screens so notices are visible without scrolling past the intro (the block is omitted entirely when there are no published items). The full list lives at `/news`, linked from the Community menu and the footer. All admins (both `admin` and `chapter_admin` roles) can manage news items. News is org-wide (not chapter-scoped).

- **Data queries:** `lib/data/news.ts` — `getPublishedNews()`, `getAllNews()`, `getNewsItem(id)`
- **Server actions:** `lib/actions/news.ts` — `createNewsItem()`, `updateNewsItem()`, `deleteNewsItem()`
- **Admin UI:** `app/admin/news/` — list, create, edit pages
- **Homepage component:** `components/news-section.tsx`

## Authentication Model

This site has a **split authentication model**:

- **Riders**: No accounts needed - they register with name/email
- **Admins**: Use Supabase Auth (email/password) for the admin dashboard

Admin roles (three-tier hierarchy):

- `super_admin` - Full access including admin user management at `/admin/users`
- `admin` - Full data management (events, routes, results, news, pages, riders, audit log) but no admin user management
- `chapter_admin` - Scoped to their chapter only

Creating a brevet dated in the current season requires `super_admin` — enforced
server-side in `createEvent` (`lib/actions/events.ts`); the admin event form
shows a confirmation dialog for super_admins and a hard-block modal for
everyone else. Editing an existing brevet's date, and creating other event
types (populaire, flèche, permanent) in the current season, is unrestricted.

Admin features:

- Login at `/admin/login`
- Settings page at `/admin/settings` for profile editing (name, phone, default chapter) and password changes. `updateProfile` writes the caller's own `admins` row with the service role, because the table's only UPDATE policy requires `super_admin` and a session-client update is silently filtered for every other role. A chapter admin's chapter is their access scope, so the form shows it read-only and the action keeps the stored value; only a super admin changes it, on `/admin/users`
- Super admins can manage other admin users at `/admin/users`

## Scheduled Tasks

The site runs scheduled tasks (cron jobs) from **pg_cron** inside Supabase, which calls the `/api/cron/*` endpoints through pg_net. This avoids Vercel's paid cron feature. GitHub Actions scheduled workflows were the original scheduler, but GitHub treats them as best-effort: from 2026-09-15 to 2026-11-10 the hourly card-reminders workflow ran 265 times instead of about 1,340, and reminders went out hours late.

The jobs, the Vault secrets they need, and how to check them are in [Database Setup: Cron triggers](database-setup.md#cron-triggers). The migration is `supabase/migrations/20261110120000_app_cron_triggers.sql`.

The `complete-events` and `card-reminders` workflows keep their GitHub schedule as a backstop and as a red-job signal when the endpoint returns non-200. That is safe because every side effect is claimed atomically before it happens. The `announce-awards` workflow is manual-only: it stamps rows after posting with no claim, so two schedulers could double-post.

### Event Auto-Completion

Events are automatically marked as "completed" once their closing time passes:

```
pg_cron (hourly) → /api/cron/complete-events → Update event status → Send result emails
```

**Workflow:** `.github/workflows/complete-events.yml`

**How it works:**

1. pg_cron triggers every hour at minute 0 (job `app-cron-complete-events`); the GitHub workflow also runs on its own schedule as a backstop
2. Calls the `/api/cron/complete-events` endpoint with `CRON_SECRET` for auth
3. The endpoint checks each scheduled event's closing time: start + the event's time limit (`completionLimitMinutes` in the route). That is `getAcpTimeLimitMinutes` for 200 km and up (13h30, 20h, 27h, 40h, 75h, 90h, 108h20, then 12 km/h past 1300 km) and 24h for a flèche. It is deliberately not `closeHours(distance)`, the speed at which intermediate controls close, which ends a 200 at 13h20 and a 400 at 26h40. Events under 200 km still use `closeHours` until the club settles a populaire limit (issue #186)
4. Events past their closing time are marked "completed". When any are, the endpoint busts the `events` and `permanents` cache tags so the ride drops off the public calendars
5. Registered riders receive emails with links to submit their results

**Required secrets:**

- Supabase Vault: `app_cron_site_url` and `app_cron_secret` (see Database Setup)
- `CRON_SECRET` - Vercel environment variable; the Vault secret must match it
- GitHub Secrets for the backstop workflows: `CRON_SECRET` and `SITE_URL` - Production URL (e.g., `https://randonneursontario.ca`)

**Timezone handling:** All event times are interpreted as Toronto time (`America/Toronto`), with proper EST/EDT handling via `createTorontoDate()` in `lib/brmTimes.ts`.

### Digital Card Reminders

Riders who chose a digital brevet card get a reminder email as their start approaches:

```
pg_cron (hourly) → /api/cron/card-reminders → Sweep in-window registrations → Claim + send reminder emails
```

**Workflow:** `.github/workflows/card-reminders.yml`

**How it works:**

1. pg_cron triggers every hour at minute 15 (job `app-cron-card-reminders`); the GitHub workflow also runs on its own schedule as a backstop
2. Calls the `/api/cron/card-reminders` endpoint with `CRON_SECRET` for auth
3. The endpoint calls `sendCardReminders()` in `lib/events/send-card-reminders.ts`, which finds registrations with `brevet_card_type = 'digital'` on scheduled, card-eligible events whose rider start (event start, or an approved pre-ride start) falls 11-12 hours out
4. Late signups, events with no controls saved, riders with no email (`noEmail`), and registrations with no management token (`noToken`) are skipped, each counted separately in the response
5. Each row is claimed by stamping `registrations.card_reminder_sent_at` while it's still `NULL`, then the reminder is sent with a link to the rider's card
6. One run sweeps at most `CARD_REMINDER_BATCH_LIMIT` (500) candidates, oldest registration first, inside the route's 60-second `maxDuration`. A row left over is still an unsent candidate on the next hourly run
7. Setup failures (SES unconfigured, a failed candidate or controls query) throw: the endpoint reports them to Sentry and answers 500, which shows as a 500 in `app_cron_runs` and fails the backstop Actions job. Per-row failures also go to Sentry but leave the run at 200 with the details in `errors`, so one bad row doesn't hide the riders who were emailed

**Required secrets:** the same Vault secrets and `CRON_SECRET` as Event Auto-Completion above (and the same GitHub Secrets for the backstop workflow). All cron endpoints share their bearer-token check via `authorizeCronRequest()` in `lib/cron-auth.ts`.

### Award Announcements

Newly assigned awards are posted to a Slack channel as an hourly digest:

```
pg_cron (hourly) → /api/cron/announce-awards → Fetch unannounced award rows → Post to Slack → Stamp announced_at
```

**Workflow:** `.github/workflows/announce-awards.yml`

**How it works:**

1. pg_cron triggers every hour at minute 30 (job `app-cron-announce-awards`); the GitHub workflow is manual-only
2. Calls the `/api/cron/announce-awards` endpoint with `CRON_SECRET` for auth
3. The endpoint calls `announceNewAwards()` in `lib/awards/announce-awards.ts`, which reads `rider_awards` and `result_awards` rows whose `announced_at` is `NULL` (at most 200 per table per run)
4. Posted as one digest grouped by award: hidden riders are skipped, and result-scoped awards (`result_awards`) only post when their slug is in `ANNOUNCED_RESULT_AWARD_SLUGS` (currently just O-12) — season-scoped awards (`rider_awards`) always post
5. Every fetched row is then stamped with `announced_at`. A Slack failure leaves the rows unstamped and answers 500, so the job fails and the next run retries
6. When `SLACK_AWARDS_WEBHOOK_URL` or `SLACK_AWARDS_WEBHOOK_TOKEN` is unset the endpoint answers 200 with `configured: false` and does nothing

See [Awards: Slack announcements](awards.md#slack-announcements) for grouping, hidden riders, and double-announce edge cases.

**Required secrets:** the same Vault secrets and `CRON_SECRET` as above. The GitHub workflow is manual-only, so it needs the GitHub Secrets only when run by hand.

**Vercel environment variables:** `SLACK_AWARDS_WEBHOOK_URL` (the Slack Workflow Builder webhook trigger URL) and `SLACK_AWARDS_WEBHOOK_TOKEN` (the shared secret the workflow checks), both set for **Production only** so previews never post. The payload is `{token, text}`; `text` is relayed verbatim and link unfurling is controlled on the workflow side.

## On-Demand Cache Revalidation

The site provides a `POST /api/revalidate` endpoint for manually busting cached data when it goes stale outside of normal server actions (e.g., direct Supabase edits, after a deploy).

**Authentication:** Requires `REVALIDATE_SECRET` environment variable (Bearer token).

**Usage:** See [Data Layer: On-demand revalidation API](DATA_LAYER.md#on-demand-revalidation-api) for details.

## Error Monitoring

The site uses **Sentry** for error tracking and performance monitoring.

**Configuration files:**

- `instrumentation.ts` - Server-side initialization
- `instrumentation-client.ts` - Client-side initialization
- `sentry.server.config.ts` - Server config
- `sentry.edge.config.ts` - Edge runtime config

**Required Vercel environment variable:**

- `SENTRY_AUTH_TOKEN` - For source map uploads during builds

Errors are automatically captured for both client and server. View them at [sentry.io](https://sentry.io).

## Key Configuration Files

| File                   | Purpose                                            |
| ---------------------- | -------------------------------------------------- |
| `next.config.ts`       | Next.js configuration (wrapped with Sentry)        |
| `tailwind.config.ts`   | Tailwind CSS customization                         |
| `components.json`      | shadcn/ui component settings                       |
| `supabase/config.toml` | Local Supabase settings                            |
| `.env.local`           | Environment variables (secrets)                    |
| `.github/workflows/`   | GitHub Actions (backstop/manual cron triggers, CI) |

## Common Patterns

### Fetching Data in Server Components

```tsx
// app/calendar/[chapter]/page.tsx
export default async function CalendarPage({ params }: { params: Promise<{ chapter: string }> }) {
  const { chapter } = await params
  const events = await getEventsByChapter(chapter)

  return <CalendarView events={events} />
}
```

### Handling Form Submissions

```tsx
// components/registration-form.tsx
'use client'

export function RegistrationForm({ eventId }: { eventId: string }) {
  async function handleSubmit(formData: FormData) {
    const result = await registerForEvent({
      eventId,
      name: formData.get('name') as string,
      email: formData.get('email') as string,
    })

    if (!result.success) {
      toast.error(result.error)
    }
  }

  return <form action={handleSubmit}>...</form>
}
```

### Using UI Components

```tsx
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'

export function EventCard({ event }: { event: Event }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{event.name}</CardTitle>
      </CardHeader>
      <CardContent>
        <Button asChild>
          <Link href={`/register/${event.slug}`}>Register</Link>
        </Button>
      </CardContent>
    </Card>
  )
}
```

## Related Documentation

- [Getting Started Guide](./GETTING_STARTED.md) - Setup and first steps
- [Data Layer Guide](./DATA_LAYER.md) - Database and data fetching details
- [Contributing Guide](./CONTRIBUTING.md) - How to contribute code
- [Database Schema](./database-schema-plan.md) - Database design
- [Style Guide](./style_guide.md) - UI/UX design guidelines
- [Route Geometry](./route-geometry.md) - Stored, simplified route lines for maps that draw many routes
- [Finish Validator](./finish-validator.md) - Checks a rider's GPS recording against the route and control windows
