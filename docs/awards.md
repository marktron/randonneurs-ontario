# Awards System

Awards are displayed on rider profile pages (`/riders/[slug]`) to recognize various achievements in randonneuring.

## Overview

Awards have two scopes, determined by the `awards.award_type` column:

- **Result-scoped** (`award_type = 'result'`): Earned for a specific event result. Stored in the `result_awards` junction table. Examples: First Brevet, Completed Devil Week.
- **Season-scoped** (`award_type = 'season'`): Earned across a full season (not tied to any single result). Stored in the `rider_awards` table. Example: Super Randonneur.

## Database Schema

### `awards` Table

- `id` - UUID primary key
- `slug` - Unique text identifier
- `title` - Display name of the award
- `description` - Optional description of the award criteria
- `award_type` - Scope discriminator: `'result'` (default) or `'season'`

### `result_awards` Junction Table

For result-scoped awards:

- `result_id` - References the result that earned the award
- `award_id` - References the award
- `announced_at` - When the row was posted to Slack; `NULL` = not yet (see [Slack announcements](#slack-announcements))

### `rider_awards` Table

For season-scoped awards:

- `id` - UUID primary key
- `rider_id` - References the rider (CASCADE delete)
- `award_id` - References the award
- `season` - The season (year) the award was earned
- `note` - Optional context (e.g., "Earned at RM 600 in Quebec")
- `created_at`, `updated_at` - Timestamps with auto-update trigger
- `auto_assigned` - `true` for rows written by a reconcile trigger; manual rows are `false`
- `announced_at` - When the row was posted to Slack; `NULL` = not yet (see [Slack announcements](#slack-announcements))

No unique constraint on rider+award+season — a rider can earn the same season award multiple times in one season.

RLS: public SELECT, admin-only INSERT/UPDATE/DELETE (not chapter_admin, since season awards may span chapters).

## Available Awards

| Award                               | Scope  | Description                                                | Badge Color   |
| ----------------------------------- | ------ | ---------------------------------------------------------- | ------------- |
| First Brevet                        | result | Rode their first brevet with Randonneurs Ontario           | Zinc          |
| Super Randonneur                    | season | Completed 200, 300, 400, and 600 km brevets in one season  | Amber         |
| Completed Devil Week                | result | Completed 200, 300, 400, and 600 km during Devil Week      | Red           |
| Ontario Rover                       | season | 1200 km of Permanents with at least two 300+ km            | Lime          |
| Ontario Explorer                    | season | Completed a brevet in every chapter during a calendar year | Emerald       |
| O-5000                              | season | Completed 5000+ km of sanctioned events in a calendar year | Cyan          |
| O-12                                | season | Completed a 200+ km event for 12 consecutive months        | Violet        |
| Ontario Rouleur                     | season | Completed 4 populaires, a brevet, and an Audax-style event | Sky           |
| Paris-Brest-Paris                   | result | Completed Paris-Brest-Paris                                | Blue          |
| Granite Anvil                       | result | Completed the Granite Anvil 1200 km brevet                 | Fuchsia       |
| Mike Barry/Jock Wadley Award        | season | Outstanding rider, voted on by members                     | Emerald       |
| Beryl Burton Award                  | season | Outstanding woman rider, voted on by members               | Emerald       |
| Coronation Cup                      | season | Most improved rider, voted on by members                   | Emerald       |
| Jim Griffin Rookie of the Year      | season | Best new rider, voted on by members                        | Emerald       |
| Organiser of the Year               | season | Organised and supported club rides                         | Emerald       |
| Outstanding Performance on a Brevet | season | Fortitude, courage, or generosity on a brevet              | Emerald       |
| Dan Herbert Award                   | season | Mentored other members                                     | Emerald       |
| Half Wheel Award                    | season | Kept forcing the pace on brevets                           | Emerald       |
| Special Recognition Award           | season | Completed something worth remembering                      | Emerald       |
| Course Record\*                     | —      | Fastest recorded time for a route                          | Gold gradient |

\*Course Record is a **calculated award** that is not stored in the database. It is computed dynamically on the route detail page (`/routes/[chapter]/[slug]`) by finding the fastest finish time among all results for that route. If multiple riders share the same fastest time, they all receive the Course Record badge.

## Awards Page (`/awards`)

Dedicated page displaying Ontario club awards, ACP distance awards, and club honours (the member-voted banquet awards). Each Ontario award section shows the award badge image, description, and a table of recipients. The O-5000 section includes a distance column showing the rider's total season distance.

### Ontario Awards

Displayed in order: O-12, Ontario Explorer, O-5000, Ontario Rouleur, Ontario Rover.

### ACP Awards

Randonneur 10000 and Randonneur 5000 — moved here from the `/records` page.

### Club Honours

The second group on the page, between the achievement awards and the ACP awards, with a jump nav at the top linking to the three groups (Achievement awards, Club honours, ACP awards). These nine awards are voted on by members and presented at the annual banquet; the page notes that none were presented for 2020. Display order: Mike Barry/Jock Wadley (full width, via `RecordSection`), then Beryl Burton, Coronation Cup, Jim Griffin Rookie of the Year, Organiser of the Year, Outstanding Performance on a Brevet, Dan Herbert, Half Wheel, and Special Recognition in a two-column grid on `lg` (single column below), each rendered by `ClubHonourSection`. Mike Barry/Jock Wadley, Beryl Burton, and Coronation Cup carry static subtitles ("Outstanding Rider", "Best Female Rider", "Most Improved Rider") that live in the page, not the DB.

Recipients come from `getClubHonours()`. Name-only recipients (`rider_id` NULL, `recipient_name` set, e.g. an organizing committee) come back from `get_award_recipients` with `rider_slug` null and render as plain text without a profile link.

All nine club honours share the emerald badge colour in `components/award-badge.tsx` and have default tooltip descriptions there. Profile badges show "× N" for repeat winners via the existing `AwardSummary` component.

### Data Fetching

Award recipient data is fetched in `lib/data/awards.ts`:

- **`getOntarioAwards()`** — Fetches recipients for all five Ontario awards in parallel. Uses `get_award_recipients` for most awards, and `get_award_recipients_with_distance` for O-5000.
- **`getAcpAwards()`** — Fetches Randonneur 10000 and 5000 recipients.
- **`getClubHonours()`** — Fetches recipients for the nine club honours in parallel via `get_award_recipients`.

All use `unstable_cache` with 24-hour TTL and `awards` cache tags.

### Components

- **`AwardRecipientTable`** — Displays rider name and year. Title prop is optional. Recipients with a null `riderSlug` render without a link.
- **`ClubHonourSection`** — Compact award block (optional subtitle, h3 title, description, recipient table) used in the club honours grid.
- **`AwardRecipientDistanceTable`** — Like `AwardRecipientTable` but with a distance column showing `seasonDistance`. Used for O-5000.
- **`RecordSection`** — Shared with `/records`. Accepts an optional `image` prop for badge display alongside the section header.

### Database Function

**`get_award_recipients_with_distance(slug)`** — Returns recipients with their total season distance. Like `get_award_recipients`, it handles both season-scoped and result-scoped awards via `UNION ALL`. The distance comes from `ontario_season_distance_km(rider_id, season)`, the same helper the O-5000 trigger uses, so the number shown always equals the qualifying total: `results.distance_km` (not `events.distance_km`, for correct flèche handling) summed over finished results, excluding non-flèche events under the `other` chapter (in practice, Paris-Brest-Paris).

## Components

### `AwardBadge`

Displays a single award badge with tooltip showing the award description.

```tsx
import { AwardBadge } from '@/components/award-badge'
;<AwardBadge award={{ title: 'Super Randonneur', description: null }} />
```

### `AwardBadgeList`

Displays multiple award badges in a flex-wrap layout.

```tsx
import { AwardBadgeList } from '@/components/award-badge'
;<AwardBadgeList
  awards={[
    { title: 'Super Randonneur', description: null },
    { title: 'First Brevet', description: null },
  ]}
/>
```

### `AwardSummary`

Displays aggregated awards with counts (for header summaries).

```tsx
import { AwardSummary, aggregateAwards } from '@/components/award-badge'

// Aggregate all awards from results AND season awards
const allAwards = [
  ...yearResults.flatMap(yr => yr.results.flatMap(r => r.awards ?? [])),
  ...yearResults.flatMap(yr => yr.seasonAwards ?? []),
]
const aggregatedAwards = aggregateAwards(allAwards)

<AwardSummary awards={aggregatedAwards} />
// Renders: "Super Randonneur × 3" "First Brevet" "O-5000 × 2"
```

The count ("× N") only displays when an award has been earned more than once.

## Styling

Award badges follow the club's design system:

- Small rounded pill badges
- Color-coded by award type (see table above)
- Dark mode support with inverted colors
- Tooltips display award descriptions on hover

## Data Fetching

Awards are fetched from two sources in `getRiderResults` (`lib/data/results.ts`):

1. **Result-scoped awards** — joined through `result_awards` in the main results query:

```typescript
.select(`
  ...,
  result_awards (
    awards (
      id, title, description
    )
  )
`)
```

2. **Season-scoped awards** — queried separately from `rider_awards`:

```typescript
const { data: seasonAwards } = await supabase
  .from('rider_awards')
  .select('season, awards(id, title, description)')
  .eq('rider_id', rider.id)
```

Season awards are grouped by year and attached to the corresponding `RiderYearResults.seasonAwards` array. They display in the year section header on the rider profile page, not attached to any specific result row.

### Database Functions

The `/records` page functions handle both award scopes:

- **`get_award_recipients(slug)`** — UNION query across `rider_awards` (season) and `result_awards` (result), branching on `awards.award_type`
- **`get_award_recipients_with_distance(slug)`** — Same dual-source pattern as above, but also returns each recipient's total season distance via `results.distance_km`
- **`get_rider_award_counts(slug, limit)`** — Same dual-source pattern, counting award rows (a rider can earn the same season award multiple times in one season)
- **`get_rider_sr_streaks(season, limit)`** — Queries `rider_awards` directly for SR streak calculations

## Adding New Awards

To add a brand-new award type to the catalogue:

1. Insert the award into the `awards` table with the appropriate `award_type`:
   - `'result'` — earned for a specific event (linked via `result_awards`)
   - `'season'` — earned across a season (linked via `rider_awards`)
2. Add color classes to `colorClassesMap` in `components/award-badge.tsx`
3. Add a default description to `defaultDescriptions` in `components/award-badge.tsx`

To assign an existing award to a rider:

- Use the admin page at **`/admin/awards`** (full admins only). Pick the award; the form
  adapts to the award's scope:
  - **Result-scoped**: pick a rider, then a specific result. The result must already
    exist; if it doesn't, create it from the event admin page first.
  - **Season-scoped**: pick a rider, the season (year), and an optional note.
- The page is assign-only. Mistakes are corrected directly in the database.

## Automatically Assigned Awards

Not every award can be computed from results. **Ontario Rouleur** stays
application-based by design: its "Audax-style ride" slot means a ride done as a
group throughout, which the results data cannot show, so the club historian
validates applications by hand (decided 2026-09-22). **O-12** also stays manual
for now (decided 2026-09-22): up to four of the twelve monthly rides may be
off-club, so the site can never see a complete run. The ACP awards (Randonneur 5000 and 10000) are granted by ACP and are never
computed here.

**Open seasons.** Every auto-assigned award reconciles only **open** seasons and
leaves everything older frozen and hand-curated. `is_open_season(season, today)`
(in `supabase/migrations/20260921115900_is_open_season.sql`) is the single
definition: the current calendar year is always open, and the previous year
stays open **through January 31** so a late-December ride entered in early
January still earns its award. Every season-gated reconciler below, including
the earlier Super Randonneur and Devil Week ones, calls it. Where the sections
below say "current season", read "open season".

### First Brevet

First Brevet is assigned automatically by a database trigger. There is no admin
action required — it follows the rider's results.

**Rule.** A rider gets First Brevet on their **earliest finished `brevet` result**.
Populaires, flèches, and permanents never trigger the award.

**Mechanics.** `trg_results_first_brevet` (defined in
`supabase/migrations/20260526120000_auto_assign_first_brevet.sql`) fires on every
INSERT, DELETE, and status/event_id/rider_id UPDATE on `results`. It calls
`reconcile_first_brevet_for_rider(rider_id)`, which:

1. Finds the rider's earliest finished `brevet` result (ties broken by `results.id`).
2. Deletes any First Brevet rows on the wrong result for that rider.
3. Inserts a First Brevet row on the correct result.
4. If the rider has no qualifying result, removes any stale First Brevet rows.

A second trigger (`trg_result_awards_unique_first_brevet`, BEFORE INSERT on
`result_awards`) rejects manual duplicates — a rider can only ever hold one
First Brevet row.

**Out-of-order data.** If a rider's 2025 brevet is entered first and then their
2020 brevet is added later, the award automatically moves to the 2020 result.

**Status changes.** Flipping the awarded result from `finished` to `dnf` moves the
award to the next-earliest finished brevet, if any.

**Rider merges.** When two riders are merged via `mergeRiders`, the source
rider's results have their `rider_id` updated to the target. The trigger
reconciles both riders — the source ends up with no award, and the target keeps
exactly one award, on whichever finished brevet (across both riders' history)
is earliest.

**Manual overrides.** The admin assign form at `/admin/awards` still accepts First
Brevet, but the trigger will reconcile any out-of-spec assignments the next time
that rider's results change.

### Completed Devil Week

Completed Devil Week is assigned automatically by a database trigger for the
**current season only**. Closed seasons are frozen and hand-curated.

**Rule.** The four (or more) events of a season's Devil Week are tagged
`events.collection = 'devil-week'`. A rider earns the award for a season when
that season has **at least four** tagged events and the rider has a
`status='finished'` result **with a `finish_time`** for **every** one of them. A
finished result with no recorded time does not count.

**Mechanics.** `trg_results_devil_week` (in
`supabase/migrations/20260625150136_auto_assign_devil_week.sql`) fires on every
INSERT, DELETE, and status/finish_time/event_id/rider_id/season UPDATE on
`results`. It calls `reconcile_devil_week_for_rider_season(rider_id, season)`,
which no-ops unless `season` is the live calendar year, then either tags **each**
of the rider's results on that season's tagged events with a
`completed-devil-week` row (when the series is complete) or removes them (when it
is not). The award is result-scoped, so the series shows on all of its rides.

**Tagging new seasons.** Each season, set `events.collection = 'devil-week'` on
that year's Devil Week events; the trigger handles the rest as results arrive.

**Status changes / deletions.** Flipping a qualifying result to `dnf`, clearing
its `finish_time`, or deleting it re-runs the reconciler and removes the
now-unearned award from the whole series.

**Known limitation.** The trigger fires on `results` changes only; editing an
event's `collection` or date does not re-reconcile results pointing at it
(matches First Brevet).

### Super Randonneur

Super Randonneur (SR) is assigned automatically by a database trigger for the
**current season only**. Closed seasons (2025 and earlier, and any season once
the calendar year rolls over) are frozen and hand-curated.

**Rule.** A qualifying ride is a **finished `brevet`** result at exactly 200, 300,
400, or 600 km. SR needs the **full set** — one 200, one 300, one 400, and one 600
— in a single season. There is **no substitution**: a longer ride never stands in
for a shorter one, so `200, 300, 600, 600` does not qualify, and neither does
`200, 300, 400, 1000`. A 1000/1200/1300 km brevet contributes nothing to SR.
SR can be earned an unlimited number of times per season. With `nX` = count of
qualifying rides at exactly X km, the number of SRs is
`LEAST(n200, n300, n400, n600)`. Permanents, flèches, and populaires never count.

**Mechanics.** `trg_results_super_randonneur` (in
`supabase/migrations/20260820120000_auto_assign_super_randonneur.sql`) fires on every
INSERT, DELETE, and status/event_id/distance_km/rider_id/season UPDATE on
`results`. It calls `reconcile_super_randonneur_for_rider_season(rider_id, season)`,
which no-ops unless `season` is the live calendar year, then adds or removes
**auto-assigned** `rider_awards` rows (`auto_assigned = true`) so their count
equals the computed SR count.

**Manual rows and off-club rides.** Auto rows never touch manual rows
(`auto_assigned = false`). When a rider's qualifying ride was ridden at another
club, the site shows fewer than four qualifying rides, so the auto count is short
— an admin assigns the missing SR by hand. Auto and manual rows are additive.
**Operational rule:** in the current season, only manually add an SR for off-club
series _beyond_ what is auto-computed, to avoid double-counting.
Recording the off-club rides on the rider's page (see
[external-results.md](external-results.md)) does not change any of this: those
rides are display only and no reconciler reads them, so an off-club SR is still
assigned by hand.

**Status changes / deletions.** Flipping a qualifying result to `dnf` or deleting
it re-runs the reconciler and removes the now-unsupported auto SR.

**Deploying mid-season.** The trigger only fires when a result row changes, so
results submitted before it existed would otherwise sit unawarded. A one-time
companion migration
(`supabase/migrations/20260820120100_super_randonneur_current_season_backfill.sql`)
reconciles every rider holding a current-season brevet result at an SR distance,
which grants the award to those who already completed a series and is a no-op for
everyone else. It only ever reaches the live season — the reconciler it calls is
season-gated — so history is untouched.

Run `scripts/preflight-sr-current-season.ts` (read-only) **before** that deploy.
The reconciler ignores manual rows and treats them as additive, on the assumption
that a manual row means an off-club series _beyond_ the computable count. An SR
assigned by hand for the current season before the trigger existed breaks that
assumption — the reconcile adds an auto row on top and the rider holds two SRs
for one series. The preflight lists those overlaps so they can be cleared, or
confirmed as genuine off-club extras, first.

**Cache invalidation.** SR is season-scoped, so it surfaces on `/awards`,
`/records` and rider pages, which cache for 24h under the `awards`, `records` and
`riders` tags. The trigger writes inside Postgres, so nothing in the app knows an
award changed — `revalidateResultsTags()` therefore busts those tags on every
results change. Anything that writes `rider_awards` outside a server action (a
migration, a psql session) bypasses this entirely and needs a manual
`POST /api/revalidate` with `{"tags":["awards","records"]}`.

**Known limitation.** The trigger fires on `results` changes only; editing an
event's `event_type` or `event_date` does not re-reconcile results pointing at it
(matches First Brevet).

### Ontario Explorer

Ontario Explorer is assigned automatically by a database trigger for the
**current season only**. Closed seasons are frozen and hand-curated.

**Rule.** A qualifying ride is a **finished `brevet`** result of **200 km or
more**. The rider needs at least one qualifying ride in **each of the four active
chapters** (Toronto, Huron, Ottawa, Simcoe) in a single season. Brevets filed
under Niagara, Other, or Permanent count for nothing. Populaires, flèches, and
permanents never count. The award is earned **at most once per season**; the
"can be earned multiple times" wording on `/awards` refers to separate years.
The 200 km floor exists so an event mistyped as a brevet cannot cover a chapter
(see GitHub issue #134 for the admin-form guard).

**Mechanics.** `trg_results_ontario_explorer` (in
`supabase/migrations/20260921120000_auto_assign_ontario_explorer.sql`) fires on
every INSERT, DELETE, and status/event_id/distance_km/rider_id/season UPDATE on
`results`. It calls `reconcile_ontario_explorer_for_rider_season(rider_id, season)`,
which no-ops unless `season` is the live calendar year, then adds or removes the
single **auto-assigned** `rider_awards` row (`auto_assigned = true`) so it matches
whether the rider currently covers all four chapters.

**Manual rows.** Same contract as Super Randonneur: auto rows never touch manual
rows (`auto_assigned = false`), and the two are additive. Do not hand-assign a
current-season Ontario Explorer that the trigger can compute, or the rider ends
up with two.

**Status changes / deletions / reassignment.** Flipping a qualifying result to
`dnf`, deleting it, or moving it to another rider re-runs the reconciler for
every affected rider and adds or removes the award accordingly.

**Deploying mid-season.** The companion migration
(`supabase/migrations/20260921120100_ontario_explorer_current_season_backfill.sql`)
reconciles every rider holding a current-season finished brevet, granting the
award to those who already covered all four chapters. It is season-gated, so
history is untouched. Run `scripts/preview-ontario-explorer.ts` (read-only)
against production **before** deploying to confirm the expected recipients and
spot any manual current-season row that would double up.

**Cache invalidation.** Same as Super Randonneur: `revalidateResultsTags()` busts
the `awards`, `records` and `riders` tags on every results change, and any write
outside a server action (the backfill migration included) needs a manual
`POST /api/revalidate` with `{"tags":["awards","records","riders"]}`.

**Known limitation.** The trigger fires on `results` changes only; editing an
event's `event_type`, `chapter_id`, or `event_date` does not re-reconcile results
pointing at it (matches First Brevet and Super Randonneur).

### O-5000

O-5000 is assigned automatically by a database trigger for the **current season
only**. Closed seasons are frozen and hand-curated.

**Rule.** At least **5000 km** of finished results in a single season on events
ridden in Ontario. Brevets, populaires, permanents, and flèches all count.
Distance is the per-rider `results.distance_km` (so flèche team distances are
used as ridden), summed over `status = 'finished'` results. "In Ontario" is
expressed through the chapter: every chapter counts, including the inactive
Niagara chapter and the Permanent chapter, **except** non-flèche events under the
`other` chapter. In practice `other` holds only the annual club Flèche (counts)
and Paris-Brest-Paris (does not). The award is earned **at most once per
season**; the "can be earned multiple times" wording on `/awards` refers to
separate years.

**Mechanics.** `trg_results_o_5000` (in
`supabase/migrations/20260921130000_auto_assign_o_5000.sql`) fires on every
INSERT, DELETE, and status/event_id/distance_km/rider_id/season UPDATE on
`results`. It calls `reconcile_o_5000_for_rider_season(rider_id, season)`, which
no-ops unless `season` is the live calendar year, computes the season total via
`ontario_season_distance_km(rider_id, season)`, and adds or removes the single
**auto-assigned** `rider_awards` row (`auto_assigned = true`) to match.

**Shared distance helper.** `ontario_season_distance_km` is also what
`get_award_recipients_with_distance` uses for the distance column on `/awards`
(changed in `20260921130100_award_distance_excludes_other_chapter.sql`), so the
displayed total and the qualifying total can never disagree.

**Manual rows.** Same contract as Super Randonneur: auto rows never touch manual
rows (`auto_assigned = false`), and the two are additive. Do not hand-assign a
current-season O-5000 that the trigger can compute, or the rider ends up with two.

**Status changes / deletions / reassignment / distance edits.** Flipping a
result to `dnf`, deleting it, correcting its `distance_km`, or moving it to
another rider re-runs the reconciler for every affected rider. Correcting the
_event's_ distance also reaches the reconciler, via the propagation trigger
described under [Event distance corrections](#event-distance-corrections).

**Deploying mid-season.** The companion migration
(`supabase/migrations/20260921130200_o_5000_current_season_backfill.sql`)
reconciles every rider holding a current-season finished result, granting the
award to those already past 5000 km. It is season-gated, so history is
untouched. Run `scripts/preview-o-5000.ts` (read-only) against production
**before** deploying to confirm the expected recipients and spot any manual
current-season row that would double up.

**Cache invalidation.** Same as Super Randonneur: `revalidateResultsTags()` busts
the `awards`, `records` and `riders` tags on every results change, and any write
outside a server action (the backfill migration included) needs a manual
`POST /api/revalidate` with `{"tags":["awards","records","riders"]}`.

**Known limitation.** The trigger fires on `results` changes only; editing an
event's `event_type`, `chapter_id`, or `event_date` does not re-reconcile results
pointing at it (matches the other auto-assigned awards).

### Ontario Rover

Ontario Rover is assigned automatically by a database trigger for windows that
close in the **current season**. It differs from the other auto-assigned awards
in that it **accumulates across seasons**.

**Rule.** Finish **1200 km of permanents**, over any period, with **at least two
of those permanents being 300 km or more**. Only `status = 'finished'` results
on `event_type = 'permanent'` events count; distance is `results.distance_km`.
The award was created in **2025**, and only permanents from the 2025 season
onward count; earlier rides are ignored entirely. Earned an unlimited number of
times.

"Over any period" is implemented as **greedy windows**, which is how the award
was given by hand (verified against every hand-assigned row on
2026-09-21): replay the rider's permanents in date order, accumulating km and
the count of 300+ rides. The moment both thresholds are met the award is earned,
dated to the season of the ride that closed the window, and a **fresh window
starts from the next ride**. Nothing carries over, so 2400 km whose only two
300s fall in the first window is one Rover, not two. Under the alternative
"global" reading (total km over 1200, capped by 300+ rides over two) Peter Grant
would hold two, but he was given one.

**Mechanics.** `trg_results_ontario_rover` (in
`supabase/migrations/20260921140000_auto_assign_ontario_rover.sql`) fires on
every INSERT, DELETE, and status/event_id/distance_km/rider_id/season UPDATE on
`results`, for every results row (a brevet change is a cheap no-op). It calls
`reconcile_ontario_rover_for_rider(rider_id)`, which replays the rider's
permanent history **from 2025 on**, counts the windows that close in the live calendar year, and
adds or removes **auto-assigned** `rider_awards` rows (`auto_assigned = true`)
in that season to match. Windows that closed in earlier seasons are replayed
(they decide where the current window starts) but **never written**.

**Prior-season edits matter.** Because the replay spans every season from 2025,
correcting or deleting a 2025 permanent can legitimately move where a 2026
window closes. The trigger handles this since it fires on any of the rider's
results.

**Manual rows.** Same contract as Super Randonneur: auto rows never touch manual
rows (`auto_assigned = false`), and the two are additive. Do not hand-assign a
current-season Rover that the trigger can compute, or the rider ends up with two.
Historical (prior-season) rows are hand-curated; if the replay shows a missing
one, `scripts/preview-ontario-rover.ts` prints a ready-to-review INSERT for it.

**Deploying mid-season.** The companion migration
(`supabase/migrations/20260921140100_ontario_rover_current_season_backfill.sql`)
reconciles every rider holding a current-season finished permanent. A window can
only close in the current season on a current-season ride, so that covers
everyone who could be owed one. Run `scripts/preview-ontario-rover.ts`
(read-only) against production **before** deploying to confirm the expected
recipients and spot any manual current-season row that would double up.

**Cache invalidation.** Same as Super Randonneur: `revalidateResultsTags()` busts
the `awards`, `records` and `riders` tags on every results change, and any write
outside a server action (the backfill migration included) needs a manual
`POST /api/revalidate` with `{"tags":["awards","records","riders"]}`.

**Known limitation.** The trigger fires on `results` changes only; editing an
event's `event_type` or `event_date` does not re-reconcile results pointing at it
(matches the other auto-assigned awards).

### Paris-Brest-Paris and Granite Anvil

Both event-completion badges are assigned automatically by a database trigger
for the **current season only**. They are result-scoped: finishing the event
earns the badge on that result.

**Rule.** Events are identified by `events.collection`, never by name:

- `paris-brest-paris`: any finished result earns Paris-Brest-Paris.
- `granite-anvil`: a finished result earns Granite Anvil when the event is
  **1200 km or longer**. The 1000 km edition shares the tag but has never
  earned the award, and the 200 km companion ride is untagged.

**Mechanics.** `trg_results_event_completion_awards` (in
`supabase/migrations/20260921150000_auto_assign_event_completion_awards.sql`)
fires on every INSERT and status/event_id/season UPDATE on `results` and calls
`reconcile_event_completion_awards_for_result(result_id)`. It no-ops unless the
result is in the live calendar year and its event carries one of the two tags,
then adds the `result_awards` row when the result is `finished` (and long enough,
for Granite Anvil) or removes it otherwise. Deleting a result drops the row via
the FK cascade. The same migration tags the historical PBP events and runs a
current-season reconcile that is a no-op in years when neither event is held.

**Manual rows.** `result_awards` has no `auto_assigned` flag. The reconciler only
ever removes a badge from a result on a **tagged** event, so a badge assigned by
hand to a result on an untagged event survives every reconcile.

**Tagging new editions.** When creating the next PBP or Granite Anvil event, set
`events.collection` to `paris-brest-paris` or `granite-anvil` (the admin event
form has no field for this yet; set it directly). Without the tag nothing is
awarded, and adding the tag later does not re-reconcile existing results, since
the trigger fires on `results` changes only.

### Event distance corrections

`results.distance_km` is copied from `events.distance_km` when a result is
created, and every distance-based award and total above sums the result column,
never the event column. Correcting an event's distance after results are in
therefore used to leave every result at the old figure. Seen on 2026-04-12:
Jumbo's 2-Port Romp was corrected from 75 to 80 km after all 15 results were
submitted, and a rider later finished the season at 4997 km with no O-5000
because her result still said 75.

`trg_events_propagate_distance` (migration
`20261102120000_propagate_event_distance_to_results.sql`, `AFTER UPDATE OF
distance_km ON events`) closes this:

- Results on the event whose `distance_km` equals the **old** event distance
  move to the new one.
- Results carrying any other value are per-rider overrides (shortened course,
  etc.) and are left alone.
- Flèche events are skipped: there the result distance is the team's distance
  and the event figure is nominal.

The cascaded `UPDATE results` fires the results-side reconcilers row by row, so
O-5000, Ontario Rover and the awards-page totals follow the correction with no
further action. Like every other trigger write, it bypasses the Next.js cache:
after correcting a distance outside a server action, `POST /api/revalidate` with
`{"tags":["awards","records","riders"]}`.

Covered by `tests/integration-real/event-distance-propagation.test.ts`.

## Slack announcements

Every season-scoped award (`rider_awards`), manual or automatic, is posted
once to a Slack channel through a Slack Workflow Builder webhook trigger
(`hooks.slack.com/triggers/...`). The request body is `{ token, text }`: `token`
is a shared secret the club admin's workflow checks, and `text` is relayed to
the channel verbatim. Link unfurling is controlled on the workflow side, not by
the app. Two env vars configure it: `SLACK_AWARDS_WEBHOOK_URL` and
`SLACK_AWARDS_WEBHOOK_TOKEN`. Result-scoped awards
(`result_awards`) only post when their slug is in the
`ANNOUNCED_RESULT_AWARD_SLUGS` allowlist in `lib/awards/announce-awards.ts` —
today just `o-12`. Course Record is computed rather than stored, so it is
never announced.

**Outbox column.** Awards are written by triggers and by admin server actions,
so the app doesn't see most writes. Instead, `rider_awards.announced_at` and
`result_awards.announced_at` act as an outbox: `NULL` means not yet posted.
Migration `20260923120000_award_announcements.sql` added the columns, stamped
every existing row so nothing historical is posted, and added partial indexes
on `announced_at IS NULL`.

**Cron.** pg_cron (job `app-cron-announce-awards`, see
[Database Setup](database-setup.md#cron-triggers)) calls
`/api/cron/announce-awards` every hour at minute 30. The
`.github/workflows/announce-awards.yml` workflow is manual-only. The route calls
`announceNewAwards()` in `lib/awards/announce-awards.ts`, which:

1. Returns `configured: false` without touching the database when
   `SLACK_AWARDS_WEBHOOK_URL` or `SLACK_AWARDS_WEBHOOK_TOKEN` is unset (dev,
   preview).
2. Fetches up to `ANNOUNCE_BATCH_LIMIT` (200) unannounced rows from each table.
   Anything past the cap waits for the next hour.
3. Drops rows for hidden riders and for result awards outside
   `ANNOUNCED_RESULT_AWARD_SLUGS` (see below), then posts a digest of what's
   left, grouped by award. Season awards get the season in the heading
   (`*Super Randonneur 2026*`); result awards use the bare title and add the
   event name and date to each rider's line. Each rider links to their public
   profile. Long digests are split into several messages of up to about 3000
   characters, breaking between award groups; a single group too long for one
   message is split between riders with its heading repeated.
4. Stamps `announced_at = now()` on every fetched row.

**Hidden riders.** Rows for riders with `riders.hidden = true` are fetched and
stamped but never posted. They are not filtered out in the query, because
unstamped rows would sit at the head of every batch forever.

**Unlisted result awards.** Decided 2026-09-23: only result awards whose slug
is in `ANNOUNCED_RESULT_AWARD_SLUGS` post, currently just O-12 (`o-12`). First
Brevet, Completed Devil Week, Paris-Brest-Paris, Granite Anvil, and any future
result-scoped award stay off the channel. Season-scoped awards all announce.
Rows for an unlisted slug are fetched and stamped exactly
like hidden riders' rows, silently, rather than filtered out of the query.
That keeps `announced_at IS NULL` meaning "pending" and keeps the partial
index small, and it means adding a slug to the allowlist later doesn't dump
its entire historical backlog into Slack — only rows written after the change
are ever unstamped. Season-scoped awards are unaffected; the `isAnnounceable()`
helper in `lib/awards/announce-awards.ts` is the single place this rule is
applied, checked before hidden riders (so a hidden rider's unlisted-award row
counts only as hidden in `AnnounceResult`, never double-counted).

**Retry behaviour.** The sweep posts first and stamps second. If Slack rejects a
post, nothing is stamped, the route answers 500, the Actions job fails, and the
next hourly run tries the same rows again. If the stamp fails after a
successful post, the next run posts those awards a second time. This is the
opposite of the card-reminder sweep, which claims before sending: a duplicate
Slack message is visible and rare, while a silently lost announcement is the
failure this feature exists to avoid.

**Known double announcements.** An announcement is tied to a row, not to "rider
X earned award Y". Anything that deletes a row and writes a new one announces
again:

- An award removed and later restored (by an admin, or by a reconciler after a
  result is corrected) is a new row.
- First Brevet moves to a rider's earlier result when an older brevet is
  entered or riders are merged, which deletes one `result_awards` row and
  inserts another.
- First Brevet is not season-gated, so entering a historical brevet for a rider
  with no brevets on record posts a First Brevet for that old event.

**Silencing a row by hand.** To stop a row from being posted, stamp it before
the next run:

```sql
UPDATE rider_awards SET announced_at = now() WHERE id = '<id>';
UPDATE result_awards SET announced_at = now()
  WHERE result_id = '<result_id>' AND award_id = '<award_id>';
-- Or silence everything pending, e.g. before a bulk import:
UPDATE rider_awards SET announced_at = now() WHERE announced_at IS NULL;
UPDATE result_awards SET announced_at = now() WHERE announced_at IS NULL;
```
