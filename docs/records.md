# Records Page

The Records page (`/records`) displays club achievements and rankings across various categories. It celebrates the accomplishments of individual riders and tracks club-wide milestones.

## Record Categories

### Lifetime Achievements

All-time rankings based on a rider's complete history with Randonneurs Ontario.

| Record                          | Description                                          |
| ------------------------------- | ---------------------------------------------------- |
| Most Completed Events           | Total count of successful finishes (all event types) |
| Highest Total Distance          | Cumulative kilometers from all completed events      |
| Most Active Seasons             | Number of distinct seasons with at least one finish  |
| Most Completed Devil Week       | Number of years completing Devil Week                |
| Most Super Randonneur Awards    | Number of Super Randonneur awards earned             |
| Most Permanents Completed       | Total permanent event completions                    |
| Longest Active Streak           | Most consecutive seasons with at least one finish    |
| Longest Super Randonneur Streak | Most consecutive seasons earning Super Randonneur    |

#### Streak Display Logic

Only streaks that could still be active are shown (ending in current or previous season):

- **Active streak**: Rider finished in the current season - shows streak length only
- **Potential streak**: Rider's last finish was the previous season - shows "through YYYY" to indicate the streak is alive but not yet extended

Streaks that ended more than one season ago are excluded since they can no longer be extended.

#### 2020 Bridge Year

The 2020 season is treated as a bridge year in both the Active Streak and Super Randonneur Streak calculations. Because the club ran very few events in 2020 due to COVID-19, a rider who didn't qualify in 2020 does not have their streak broken by that single year. 2020 counts toward streak length only when the rider actually qualified that season.

### ACP Awards

Recipients of distance awards from Audax Club Parisien. These lists show all recipients (not ranked), sorted by most recent first. Initially limited to 10 entries with a "Show all" toggle to expand the full list.

| Record           | Description                                  |
| ---------------- | -------------------------------------------- |
| Randonneur 10000 | 10,000+ km in ACP/RM events within six years |
| Randonneur 5000  | 5,000+ km in ACP/RM events within four years |

### Season Records

Best single-season performances.

| Record                       | Description                                       |
| ---------------------------- | ------------------------------------------------- |
| Most Events in a Season      | Highest event count in a single season            |
| Highest Season Distance      | Most kilometers in a single season                |
| Most Events in {season}      | Top riders by finished event count in that season |
| Highest Distance in {season} | Top riders by distance in that season             |

The two `{season}` tables are shown once per season, for up to two seasons:

- **Last season** (current season minus one) always shows, as the final standings.
- **Current season** shows above it once at least one rider has a finish in that season.

The current season comes from `NEXT_PUBLIC_CURRENT_SEASON`, which is rolled forward before the new year's first ride. Hiding the current season's pair until it has finishers keeps the page from showing two empty tables in that gap. There is no threshold or date cutoff: the first finish of the new season makes its tables appear, and last season's stay below them all year.

### Club Achievements

Season-by-season club statistics.

| Record                      | Description                                                 |
| --------------------------- | ----------------------------------------------------------- |
| Most Unique Riders          | Season with the most individual participants                |
| Most Events Organized       | Season with the most events that had a finisher (see below) |
| Highest Total Club Distance | Season with the highest cumulative distance                 |

An event counts toward Most Events Organized when at least one rider finished it. Permanents and the "other" chapter (the Flèche, Paris-Brest-Paris) are left out, and the event's own status does not matter. This is the same count as "Events" on the year in review club panel (`get_season_club_totals`), and a test in `tests/integration-real/season-club-totals.test.ts` holds the two together.

### Popular Routes

Route popularity metrics (excludes permanent routes).

| Record               | Description                              |
| -------------------- | ---------------------------------------- |
| Most Frequently Used | Routes used in the most events           |
| Most Riders          | Routes with the most unique participants |

### Paris-Brest-Paris

Records from the world's oldest cycling event.

| Record           | Description                         |
| ---------------- | ----------------------------------- |
| Most Completions | Most PBP finishes by a single rider |
| Fastest Times    | Fastest PBP finish times            |

### Granite Anvil

Records from Ontario's premier 1200km grand randonnée.

| Record           | Description                        |
| ---------------- | ---------------------------------- |
| Most Completions | Most Granite Anvil finishes        |
| Fastest Times    | Fastest Granite Anvil finish times |

## Technical Details

### Caching Strategy

Records are cached at two different intervals:

- **Historical records** (24 hours): Lifetime achievements, past season records, club achievements, route popularity, PBP, and Granite Anvil records
- **Season leaders** (1 hour): Event and distance leaders for the current and previous season. The previous season uses the short interval too, because its results keep arriving after the season is rolled forward

### Data Sources

- All completion counts use `status = 'finished'` filter
- PBP events identified by `events.name = 'Paris-Brest-Paris'`
- Granite Anvil events identified by `events.collection = 'granite-anvil'`
- Super Randonneur counts use the `rider_awards` table (`super-randonneur` slug), counting award rows — a rider can earn it more than once per season
- Devil Week counts use a dedicated RPC (`get_rider_devil_week_counts`): the `completed-devil-week` award is result-scoped (each of the four series rides carries a `result_awards` row), so the function counts distinct event years rather than rows — one Devil Week per calendar year means distinct years = completed series
- Award recipient lists use `result_awards` with slugs:
  - `r-10000` (Randonneur 10000)
  - `r-5000` (Randonneur 5000)

### Files

- **Page**: `app/records/page.tsx`
- **Data module**: `lib/data/records.ts`
- **Types**: `types/records.ts`
- **Components**:
  - `components/record-section.tsx` - Section container with title
  - `components/record-table.tsx` - Record tables with mobile card fallback
  - `components/award-recipient-table.tsx` - Client component for award recipient lists with expand/collapse

### Event Types Included

All event types count toward completion records:

- `brevet`
- `populaire`
- `fleche`
- `permanent`

Route popularity excludes permanents to focus on organized group events.

Rides with other clubs are never counted. They are stored in
`external_results`, which no record reads, so a rider's own page can show
higher totals than this page does. See [external-results.md](external-results.md).
