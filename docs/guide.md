# Admin guide

_Last updated: Mar 18, 2026_

If you have an admin account on the Randonneurs Ontario site, this is your reference for how everything works.

## Getting in

Head to [/admin/login](/admin/login) and sign in with your randonneursontario.ca email and password you were given.

The initial password for your account has been emailed to you, but you should **change your password after you log in for the first time** by going to [your settings](/admin/settings) and choosing a new password. If you've forgotten your password, Mark Allen can reset it for you.

Once you're logged in, you'll see a sidebar on the left with the main navigation. Your name, email, and role are shown at the bottom of the sidebar, along with links to Settings and a Logout button.

## The dashboard

The [dashboard](/admin) is your home screen. It shows:

- **Events needing attention**: a red-bordered card listing completed events that still need results. If you see events here, that's your to-do list.
- **Upcoming events**: the next five scheduled events for your chapter.

Click any event in either list to jump straight to its detail page.

## Events

### Browsing events

The [Events](/admin/events) page shows a filterable table of all events. You can filter by season and chapter using the dropdowns at the top. It defaults to your home chapter's events, but you can switch to "All chapters" to see everything.

Each row shows the event name, chapter, date, distance, rider count, and status badge:

| Status    | Meaning                                                                                                                                                                    |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draft     | Planned for a future season; hidden from the public site, iCal feed, and Epic Ride Weather until published (unless the `SHOW_DRAFT_EVENTS` preview flag is on — see below) |
| Scheduled | Upcoming, not yet happened                                                                                                                                                 |
| Completed | Past the event date, awaiting results                                                                                                                                      |
| Submitted | Results submitted to VP of Brevet Administration                                                                                                                           |
| Cancelled | Won't happen                                                                                                                                                               |

Click any row to open the event detail page.

Use the **List / Grid** toggle on the right of the filters to switch between the table and a month-by-month calendar grid (the same grid as the public calendar). Drafts appear in the grid with a dashed outline in their distance colour, a light tint, and a "Draft" label, so they are easy to tell from the solid published events. Clicking a day's event opens its detail page.

On phones, event rows stack into cards — name and type up top with the status badge in the corner, and the date and distance below — instead of scrolling sideways. The digital brevet card page's Controls and Check-ins tables stack the same way, with a labelled line per field or control.

### Creating an event

Click "New Event" in the top right of the Events page. The form asks for:

1. **Chapter** (required): which chapter is running the event.
2. **Route** (optional): pick from existing routes. Selecting a route auto-fills the distance and name, which saves time.
3. **Event name** (required): something descriptive like "Waterloo Spring 200."
4. **Event type**: brevet, populaire, fleche, or permanent.
5. **Distance** (required): in kilometres.
6. **Date** (required): use the date picker.
7. **Start time and location**: optional but helpful for riders.
8. **Description**: optional, supports Markdown formatting.
9. **Event image**: optional photo to display with the event.
10. **Visibility**: Draft or Published. Events dated in an ACP season after the current one default to Draft so next season can be planned without anything appearing publicly. The ACP season starts Nov 1, so November and December dates count as next season. Current-season events default to Published.

One thing to know: you can't create new brevets for the current season. This is by design. The brevet schedule is set at the start of the year and approved by ACP. You can still edit existing brevets, and you can create populaires, permanents, and fleches for any season. If you need to add a new brevet during the season, contact Mark Allen.

### Planning next season with drafts

Create next season's events as drafts (the default when the date is Nov 1 or later, or in a future year). Drafts are only visible in the admin site. To make them live:

- **One at a time**: open the event and change its status from Draft to Scheduled. This also creates the Epic Ride Weather page, but only if the event has a Ride with GPS route. Epic Ride Weather holds at most 10 unpublished events per account and can't publish one without a route, so routeless events are left off until you add the route and save.
- **Whole season** (one chapter at a time): on the Events page, pick a chapter in the chapter filter (the button doesn't appear on All Chapters) and click **Publish <year> season (N drafts)**. The batch follows the ACP season, Nov 1 to Oct 31, labelled by the year it ends in: the 2027 season runs Nov 1, 2026 to Oct 31, 2027, so a chapter's November and December rides go out with the following season. If the chapter has drafts in more than one ACP season you'll see one button per season. The confirmation lists every event it will publish, and each of those drafts becomes Scheduled. Any admin can do this; chapter admins can only publish their own chapter. The season filter doesn't affect the button.

Scheduled is a draft's only status move — the dropdown offers nothing else, and Cancelled and Completed are refused. To discard a draft, delete it.

Publishing cannot be undone from the site — cancel individual events instead. The `NEXT_PUBLIC_CURRENT_SEASON` setting is unrelated: it only changes which season the admin filters, records, and membership pages default to.

### Previewing drafts on the public site

Setting the server-only environment variable `SHOW_DRAFT_EVENTS=true` makes draft events visible on the public site, so members can review a season's schedule before it's finalized. This is a Vercel environment variable, not an admin setting — changing it requires a redeploy to take effect. Because the affected reads' cache keys include the flag's state, that redeploy alone is enough — there's no separate cache-busting step to run.

With the flag on:

- The public calendar (list and grid views, all chapters) shows drafts alongside scheduled events. They're styled distinctly — a dashed, medal-coloured distance badge and a small "Draft" label — and the list view shows a plain "Details" button instead of the red "Register" button.
- A dashed notice appears above the calendar filters. When all drafts fall in one calendar year, it reads: "The {year} schedule is a draft. Events and dates may change. Registration opens once the schedule is final." When drafts span multiple calendar years (typically on the All Chapters view), it reads: "Some events on this calendar are drafts. Events and dates may change. Registration opens once the schedule is final."
- A draft's own event page (`/register/[slug]`) shows a "This event is a draft" alert instead of the registration form, and its title and search-engine indexing reflect that it's a preview, not a public listing.

What stays hidden regardless of the flag: the iCal feed, the sitemap, the home page's Upcoming Rides block, and Epic Ride Weather sync. Registration for a draft is refused server-side even with the flag on, so there's no way to actually sign up for one.

Turn the flag off (or leave it unset) once the season is ready to publish for real, at which point drafts should already be flipped to Scheduled via the normal publishing flow above.

### The event detail page

You'll spend most of your time here. From this page you can:

- **Edit** the event details (pencil icon).
- **Print control cards** for the event.
- **Change the event status** using the dropdown. The dropdown only offers the moves allowed from the event's current status (table below). "Submitted" is never in the dropdown: an event becomes submitted only through the **Submit Results** button, which emails the results to the VP of Brevet Administration. Once an event is submitted the dropdown is replaced by a "Submitted" badge, and the event is frozen: its details, results, check-ins and controls can no longer be edited, and it can't be deleted.
- When you set an event to **Cancelled**, a dialog opens with the event's current description in a textarea. Add a short cancellation note at the top — that note appears on the public event page so riders who missed the cancellation email can see what happened. If the event has results recorded, the dialog also warns that they will be deleted.
- **Delete** the event (with confirmation). You'll be warned if the event has registrations.
- **Email all participants** using a pre-populated mailto link, this will open in your email client with the participants on BCC and the subject prefilled with the event name.

#### Allowed status changes

| From      | Can move to                                           |
| --------- | ----------------------------------------------------- |
| Draft     | Scheduled (publish)                                   |
| Scheduled | Completed, Cancelled                                  |
| Completed | Submitted (Submit Results only), Cancelled, Scheduled |
| Cancelled | Scheduled                                             |
| Submitted | Nothing; submitted is final                           |

The status dropdown can't submit an event, and the server refuses to set Submitted any other way: use the **Submit Results** button.

Completed can go back to Scheduled so you can reopen an event the system completed too early, for example after a postponed start. A cancelled event can't jump straight to Completed, because that would skip creating the pending results and the email asking riders to submit; set it back to Scheduled first. Choosing the status an event already has does nothing.

#### Correcting a submitted event

There is no way to reopen a submitted event from the admin site, by design: the page hides Edit, Delete and Add Rider, and the result fields are read-only. If a submitted result is wrong, ask the webmaster. They reopen the event with a direct database update from Submitted back to Completed (`UPDATE events SET status = 'completed' WHERE id = '<event id>' AND status = 'submitted'`), the one move out of Submitted the database allows. The chapter VP then fixes the results and presses **Submit Results** again, which sends a fresh results email to the VP of Brevet Administration.

### Event status auto-completion

The system automatically marks an event **Completed** within an hour after the event’s final control closing time, and sends participants an email asking them to submit results.

If that doesn’t happen, you can manually set the event to Completed, which will trigger the email requesting results.

#### Managing results

The bottom half of the event detail page is the results manager. It shows a combined list of registered riders and any results that have been entered.

For each rider, you can:

- **Set a status**: finished, DNF (did not finish), DNS (did not start), OTL (over time limit), or DQ (disqualified).
- **Enter a finish time** in HH:MM format.
- **Add a note** if needed.
- **View rider-submitted evidence**: if a rider submitted their own result, you'll see their GPX file and control card photos.

On phones, the results table converts each rider row into a stacked card with labelled fields (Status, Time, Evidence, Note), so long rider notes wrap at full width instead of forcing the table to scroll sideways. Fields with nothing to show (an empty note, no evidence, or a time input that isn't editable yet) are omitted from the card.

A **First event** badge appears next to riders who have never shown up to a Randonneurs Ontario event before — that is, they have no result recorded for any other event with a status other than DNS. DNF, OTL, DQ, finished, and pending results all count as having shown up, so the badge only highlights brand-new riders. Use it as a heads-up to introduce yourself, walk them through the controls, and make them feel welcome.

You can also add riders using the "Add Rider" button, which is available for both scheduled and completed events (not submitted ones; see [Correcting a submitted event](#correcting-a-submitted-event)). For scheduled events, this adds a registration; for completed events, it adds a result entry. Search by name to find an existing rider, or create a new rider directly from the dialog.

If a registration has been cancelled (by the rider or an admin), it appears in a "Cancelled" section below the main table showing the rider's name, email, and cancellation date. This gives you a complete picture of who registered, even if they later cancelled. Cancelled riders are not included in the rider count or email list.

When all results are entered, use the "Submit Results" button to have the system send the results to the VP of Ride Administration (you will be cc'd on the email). This changes the event status to "submitted." From then on the results manager is read-only: the status, time, team and distance fields are disabled and the Add Rider button is gone.

## Routes

The [Routes](/admin/routes) page lists all routes across all chapters. You can filter by chapter and search by name. This list was pre-populated with all the RWGPS routes in the route library on randonneursontario.ca, and historical route names from our event records.

Routes with a RWGPS route link are "active" by default, and will appear on the site. You can edit any route to change the RWGPS URL, upload a cue sheet, or link to another source for routing information.

### Creating a route

Click "Add Route" and fill in:

- **Name** (required): e.g., "Waterloo-Brantford-Waterloo."
- **Chapter** (required): the chapter that owns this route.
- **Distance** in kilometres.
- **Collection**: brevets, permanents, etc.
- **RWGPS ID**: if the route is on RideWithGPS, paste the route ID here and it'll link up automatically.
- **Cue sheet URL**: link to a PDF or document with turn-by-turn directions.
- **Description and notes**: Markdown-supported fields for route details.

Routes can be toggled active or inactive. Inactive routes won't show up as options when creating new events.

## Members

The [Members](/admin/riders) page lists all riders in the system. You can search by name and filter by chapter (based on the rider's most recent membership).

Click any rider to open their detail page, which shows:

- **Rider details**: edit their name and email address.
- **Season history**: a year-by-year sidebar (2018 to present) showing which years they held a membership (green dot), how many events they finished, and their total distance for each season.
- **Registrations and results**: tables of all their event registrations and results, with links to the event detail pages.

The summary line at the top shows their gender, total registrations, total results, and all-time distance.

## Chapter Reports

The [Chapter Reports](/admin/reports) page gives you a season-level overview of your chapter's activity. Use the season and chapter dropdowns to filter the data.

The page shows:

- **Summary cards**: total members (new vs returning), retention rate compared to the prior year, unique riders, and total distance ridden.
- **Events by Distance**: how many events were held at each distance (Populaire, 200, 300, 400, 600, 1000+) and how many riders finished them.
- **Participation Breakdown**: counts of finished, DNF, DNS, and OTL results.
- **Top Riders**: the 10 riders with the most distance for the season, with links to their profiles.
- **Year over Year**: a 5-season comparison table showing members, events, riders, and total distance.
- **Rode Without Membership**: riders who have finished results this season but don't have a membership on file. This is useful for outreach — these riders may need a reminder to renew.

Chapter admins see their own chapter's data by default. Full admins can switch between chapters or view all chapters combined.

## Results

The [Results](/admin/results) page is a read-only overview of all results across chapters. Filter by season and chapter. Click the eye icon on any row to jump to that event's detail page, where you can actually edit things.

In practice, you'll manage results from the event detail page. This page is more useful for scanning the season's activity at a glance.

## News

The [News](/admin/news) page manages the announcements shown on the homepage and the [News & Notices](/news) page on the public site.

### Creating a news item

Click "New Item" and fill in:

- **Title** (required): the headline.
- **Teaser**: a one-line summary for the homepage card. If you leave this blank, the first few lines of the content are used instead.
- **Content**: the full text, written in Markdown. You get a live preview as you type.
- **Published toggle**: flip this on to make the item visible on the public site. You can save an item as unpublished to draft it and publish later.

### Editing and deleting

Click any news item in the list to edit it. You can update the title, content, teaser, and published status. There's a delete button if you need to remove an item entirely.

## Content Pages

[Pages](/admin/pages) are standalone content pages with their own URL, like `/about` or `/policies`.

### Creating a page

Click "New Page" and provide:

- **Title**: displayed as the page heading.
- **Description**: a brief summary (used for SEO/meta tags, and displayed beneath the title on the page).
- **Slug**: the URL path. A slug of `about` creates a page at `/about`.
- **Content**: written in Markdown with a live preview panel.

Pages are stored as Markdown files and rendered on the public site with the editorial typography styles.

To include a page in the site's global navigation menu, add it to the appropriate section on the [Navigation](/admin/navigation) screen.

After you save a new page or update the site navigation, **it will take several minutes to appear on the live website** since the process involves automatically rebuilding and redeploying the site's codebase.

## Audit log

The [Audit Log](/admin/logs) shows the 100 most recent admin actions. Every create, update, delete, and status change is recorded with a timestamp, who did it, and what changed.

The log is read-only. Nobody can modify or delete entries. If something looks wrong in the data, check here first to figure out what happened.

## Settings

Click "Settings" in the sidebar footer to manage your own account:

- **Edit your name and phone number.**
- **Set your default chapter**: this controls which chapter's data you see by default on the Events page.
- **Change your password.**
- **View your email and role** (read-only).

## How registration works

### Brevet and populaire registration

Riders register for scheduled events (brevets and populaires) through the public site at `/register/[event-slug]`. The form collects their name, email, cell phone, gender (optional), emergency contact, and any notes. The cell phone is required and is normalized the same way as the emergency contact phone (e.g. `4165551234` → `416-555-1234`); organizers can use it to reach a rider during a ride. It appears beside the rider on the admin event page as a clickable `tel:` link, and is included in the page's "Copy rider info" output alongside each rider's email and emergency contact.

When a rider submits the form, several things happen behind the scenes:

1. **Rider lookup.** The system searches for an existing rider by email. If the email isn't found but a similar name exists without an email on file, the rider is shown a matching dialog so they can link to their existing record rather than creating a duplicate.
2. **CCN membership verification.** The system checks the Cycling Canada Network (CCN) API to confirm the rider has a current-season membership. The result is cached in our database for the season so we don't query CCN every time.
   - If a valid membership is found (Individual, Family, or Additional Family Member), registration proceeds normally.
   - If the rider has a **Trial Membership**, the system checks whether they've already used it (one event per season). If it's already been used, registration is blocked and they're directed to upgrade at `/membership`.
   - If **no membership** is found, registration is created with an incomplete status and the rider sees an error modal directing them to `/membership` to join the club. You'll see their missing status in the admin so that you can reach out and assist if needed.
3. **Confirmation email.** A confirmation email is sent to the rider with the event details, location, and route link. If there were membership issues, the email includes a message about them. The chapter VP is CC'd on all confirmation emails.

Rider data (name, email, cell phone, emergency contact) is saved to localStorage in the browser, so returning riders don't have to re-enter it every time.

### Permanent registration

Permanents work differently from scheduled events. Instead of registering for a specific event, riders go to [/register/permanent](/register/permanent) and configure their own ride:

1. **Pick a route** from the list of active permanent routes (grouped by chapter, searchable).
2. **Choose a date.** Registration closes at 8 p.m. Eastern the day before the ride.
3. **Set a start time, direction and, on loops, a start point.** Direction (as posted or reversed) defaults to as posted. On loop routes a rider can also start somewhere else on the route by tapping a map or typing a distance, and naming the place. Alternate starts are for loops only.
4. Fill in the same rider info as a brevet registration.

Behind the scenes, the system creates an event record for that route, date and direction. If another rider has already registered for the same route, date and direction, they share the same event record, so the first rider to register sets the start time and start point. Later riders see that start and join it; to start somewhere else or at another time they have to pick another date. If everyone on a ride has cancelled, or nobody has registered for it within 15 minutes of its start being set, the next rider can set a new start. Membership verification and confirmation emails work the same way as brevets, and the email names the start point.

**A note about permanent control cards:** Currently, you still have to generate and email the control card to permanent riders. Making that more self-service is an upcoming future enhancement. When you import controls for a permanent, the tool recalculates the control points and distances for the way the rider is riding it: reversed, from an alternate start, or both. On the control pages, a line above the control list says what the rider chose, for example "Starts at Tim Hortons, Uxbridge, 100.0 km into the posted route." The rider's start becomes the first and last control.

Two warnings can appear above the control list after an import. One says the route has changed since the rider chose their start, so check the start control's distance and location. The other says the start is past the end of the current route and was not applied, so set the start control by hand. If a rider's pin turns out to be wrong, edit the control rows by hand and save. If a ride had controls saved for a start and a new rider changes the start after everyone cancelled, the saved controls are removed and you import them again.

## Common workflows

### Pre-season setup

1. Create and verify routes for the season.
2. Create events for each brevet on the schedule (this is typically done all at once, late in the calendar year).
3. Add populaires and permanents as they're planned throughout the season.

### Before an event

1. Check the event page to monitor registrations and membership statuses.
2. Print out control cards. The control card tool pre-populates all registered riders, lets you add blank cards, and customize the control point display names.
3. Email all participants if needed. The event admin page has an "email all participants" button that opens your email client with the participants' email addresses and a subject line pre-populated.

### After an event

1. Check the dashboard for the "Events needing attention" card.
2. Review all rider-submitted results and their evidence. When a rider sends a GPS file (GPX, FIT or TCX) or a RideWithGPS trip link, the site compares the recording with the route and each control's opening and closing time, and shows the outcome beside the evidence: "Track OK 10:26" means the ride followed the route and passed every control inside its window, "Check: 2 exceptions" means something needs your eye, and "No track data" or "Unreadable" means there was nothing to compare (a Strava, Garmin or Komoot link, for example, can only be opened by a person; ask the rider for the file). Click it to see each control's passage time and the reason for every exception. "Check again" re-runs it, and "Use this time" fills in the Time field for you to save. The check is advice: it never sets a status or a time by itself, and you make the ruling. Rides under 200 km, flèches and events with no start time or route are not checked. See `docs/finish-validator.md`.
3. Enter any additional results for riders (status and finish time).
4. Click "Submit Results" when everything is entered to submit results to VP of Brevet Administration.

### Posting news

1. Go to News, click "New Item."
2. Write the content in Markdown.
3. Toggle "Published" on when it's ready.
4. It'll appear on the homepage immediately.
