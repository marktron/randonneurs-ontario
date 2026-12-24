# Registration Form Building Blocks

The three registration forms (scheduled events, fleche, permanents) share their
rider-details plumbing. When touching registration UI, change the shared pieces —
don't re-inline them (see GitHub issue #82 for the duplication this replaced).

## Modules

| Module                                             | Owns                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/registration-storage.ts`                      | The `ro-registration` localStorage record (`SavedRegistrationData`), including `brevetCardType` (`lib/brevet-card.ts`). Also read by `control-card-form.tsx` and `my-rides-section.tsx`. A record saved before this field existed simply has no key — `getSavedRegistrationData` returns it as-is; the hook normalises on read. |
| `hooks/use-registration-form.ts`                   | Rider-field state (including `brevetCardType`, defaulting to `'paper'`), load/persist of saved data, error/success/membership/match-dialog state, a11y focus+scroll effects, `handleRegistrationResult()` branching, optional upcoming-events fetch.                                                                            |
| `components/registration/registration-fields.tsx`  | `RegistrationError`, `RiderInfoFields` (name/email/phone/gender), `EmergencyContactFields`, `BrevetCardTypeField` (paper/digital brevet card radio choice — omitted from the flèche form, which has no digital card), `ShareRegistrationCheckbox`, `NotesField`. All take the hook's return value as `form`.                    |
| `components/registration/registration-success.tsx` | `RegistrationSuccess` (green checkmark), `UpcomingEventsLoading`, `UpcomingEventsSection`, `UpcomingEventCard`. Also used by `result-submission-form.tsx`.                                                                                                                                                                      |
| `components/registration/registration-dialogs.tsx` | `RegistrationDialogs` — rider-match dialog, membership error modal, and the email-typo confirmation dialog.                                                                                                                                                                                                                     |
| `components/registration/email-confirm-dialog.tsx` | `EmailConfirmDialog` — blocking "did you mean …?" confirmation raised by the server-side typo guard. See [email-typo-guard.md](email-typo-guard.md).                                                                                                                                                                            |

## Permanent start picker

The permanent form adds two pieces on top of the shared ones.

- **Start picker.** Once a route is chosen (and no existing ride sets the start), the form shows a "Start location" field. By default it reads "Posted start: <name>", named by `postedStartControlName` from the route's own start control, or "The route's posted start" when the track is unavailable or no control sits at the start; this shows on point-to-point routes too. On loop routes a "Start somewhere else on the route" button below it opens `components/route-start-dialog.tsx`. The dialog fills the screen on a phone and is a large centred dialog (up to 56rem wide, 90% of the viewport height) from `sm` up. The map is only in the dialog, never inline in the form: inside a scrolling form it took over the page's scroll and wheel. The dialog holds `components/route-start-picker.tsx`, a Leaflet map of the route that takes the height left over after the pass chooser and the control list. Those controls scroll on their own if a phone is short. Leaflet re-measures through a `ResizeObserver` and fits the route once the map has a size, so the dialog's open animation does not leave grey strips. The map stays on whole zoom levels, since fractional zoom leaves hairline gaps between tiles. The dialog opens with focus on itself, not on its first field, so nothing looks already chosen; Tab then reaches the map, its zoom buttons, the control list and Done. The rider taps the route or picks a control from the list. There is no typed-distance field, so a start between controls can only be set by tapping the map. Distances are measured along the route as posted, even for a reversed ride. A tap snaps to the nearest point on the route; where the route passes that spot more than once the rider chooses the pass. A choice applies as it is made, and a line above "Done" shows the current start. Once an alternate start is chosen, the dialog asks for "Name of your start location" below the control list (200 characters at most; it appears as the first and last control on the card). Done will not close while that name is empty: it shows "Please name your start location" next to the field and focuses it. Escape, the overlay and the close button close without checking, and with the posted start selected Done just closes. Back in the form, a chosen start shows as "Starts N km into the posted route from <name>" with "Change" (reopens the dialog on the current start) and "Use the posted start" (clears the start and the name). A start the rider left without a name shows a short note that it still needs one, and "Change" then opens the dialog on the name field; the form's own submit check ("Please name your start location") stays as a backstop. Closing with no start chosen leaves the opening button. Focus returns to "Change", or to the opening button if no start was chosen. The form gets the track and the route's controls from `getPermanentRouteTrack` and offers the start only when the track is a loop. It sends the server only `startOffsetKm` and the place name. The server derives coordinates from the cached track.
- **Starting at a control.** The map marks the route's controls with small flags. The base of each flag's pole sits on the control, so the pennant flies clear of the route line. Controls at the posted start or finish (within 0.1 km of either end) get no flag, because the white posted-start dot covers them. Controls that share a name and sit within 150 m of each other are one flag, and its tooltip lists every pass ("Cafe, 30.0 km and 120.0 km"). `offeredControlPlaces` in `lib/routeTrack.ts` does this grouping. Tapping a flag sets the start to that control's own distance, not to a re-snapped tap position. If the control is passed more than once, the first pass is chosen and the pass chooser offers the others. When the chosen start is exactly a control, that flag turns blue with a blue dot at its base in place of the usual pin. Each flag takes taps only where the rider sees it: a 44 px circle centred on the control plus a slim area over the pennant, so a tap on the route beside a control still reaches the map. Flags and the posted-start dot are not keyboard tab stops; the list below is the keyboard path. Below the map, a "Start location" list gives the same choice for keyboard and small-screen use, with one option per pass in route order. The list opens on its first entry, the posted start (named after the route's own start control when one sits at km 0 or at the route end, e.g. "Posted start: London (0.0 km)"); choosing it clears the start like "Use the posted start". It shows the current control when the chosen start is exactly one, a disabled "Custom starting control" entry for any other start, and it is left out when the route offers no controls. Picking a control, from a flag or from the list, fills "Name of your start location" with the control's name when the field is empty or still holds an earlier suggestion. Text the rider typed is never replaced. An unedited suggestion belongs to its control: if the start then moves anywhere else (a map tap, a typed distance, or clearing it), the name field is emptied, so a control's name is never printed for a start that is not there. Choosing another pass of the same control keeps it. Typed or edited text is never touched, and changing route clears the start, the name and the suggestion.
- **Existing-ride lock.** When the rider picks a route, date and direction, the form calls `getExistingPermanentRide`. If a ride already exists, a notice states its start, the time field shows that ride's time and is disabled, and the picker is hidden; the form submits the existing ride's time and start. The lookup returns nothing for a ride nobody is on that can be taken over (see "Direction and alternate start" in `docs/control-cards.md`), so the form stays editable in that case. Start time must be `HH:MM`.

## How a form is assembled

Each form keeps only its unique sections (fleche team picker, permanent
route/date/direction section) and its own submit handler:

1. `const form = useRegistrationForm({ upcomingEventsEventId })` — pass an event
   id to fetch "More Upcoming Events" after success; omit for permanents.
2. The submit handler calls the right server action with `...form.riderPayload`
   plus form-specific fields, inside `form.startTransition`. Factor this into a
   `submitRegistration(…, emailOverride?)` helper the submit handler and the
   email-confirmation retry can both call — the retry has no form event to read
   `notes` from, so stash it on every submit rather than only `onNeedsMatch`.
3. Pass the result to `form.handleRegistrationResult(result, { onNeedsMatch })`.
   `onNeedsMatch` stashes context needed by the follow-up
   `completeRegistrationWithRider` call (pending notes / pending event id).
4. Add a `handleEmailConfirm(accepted)` that calls
   `form.acceptEmailSuggestion()` or `form.keepTypedEmail()` and resubmits with
   the returned address. Both resolvers **return** the address rather than only
   setting state, because the resubmit fires in the same tick and would
   otherwise still read the old value.
5. Render
   `<RegistrationDialogs form={form} onSelectRider={…} onConfirmEmail={handleEmailConfirm} />`
   after the form.

## Rider match claims

When the submitted email matches no rider but the name is close to existing
riders, the form opens the match dialog and resubmits through
`completeRegistrationWithRider` with the chosen rider's id. That id comes from
the browser and the caller is not signed in, so a name is treated as enough to
link a ride and nothing more.

| The chosen rider                        | What `completeRegistrationWithRider` does                                                                                                                                               |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| is hidden, or the id does not exist     | Refuses with "Selected rider not found". The match search never offers hidden riders.                                                                                                   |
| scores under 0.7 against the name typed | Refuses.                                                                                                                                                                                |
| has no email on file                    | Sets email, phone and emergency contact, and writes a `rider_merges` row. The stored name is never overwritten. Gender is written only if the form sent one.                            |
| has a different email on file           | Links the registration and changes nothing on the rider. Writes a `rider_email_change_requests` row, emails the address on file a confirm link, and returns `emailChangePending: true`. |
| has the same email on file              | Updates phone and emergency contact, as the email-first path does.                                                                                                                      |

**Do not write name or email onto an existing rider from this action.** The
email is where result and brevet card links go, and it is the identity a rider
account signs in with (`docs/rider-accounts.md` links an account to the rider
whose `email` matches). Overwriting it from an unauthenticated form is account
takeover.

### Confirming a new email

- `lib/riders/email-change.ts` holds the logic. `requestRiderEmailChange` keeps
  one open request per rider and new address, re-sends at most once every 24
  hours, and refreshes the token when it does. Links last 14 days.
- The email (`buildRiderEmailChangeEmail`) goes only to the address on file,
  with the chapter VP on reply-to.
- `/registration/confirm-email/[token]` only reads. The change happens when the
  rider presses the button, which calls `confirmRiderEmailChange`. Mail
  scanners prefetch links, so a GET must never confirm.
- Confirming moves `riders.email` and nothing else. It is refused when the link
  has expired, when the rider's email is no longer the one the link was sent to,
  or when another rider record already has the new address (`riders.email` has
  no unique index). It is safe to repeat.
- Until the change is confirmed, result and card emails keep going to the old
  address. A rider who has lost that mailbox needs an admin to edit their email.
- The first-claim rule for riders with no email is a known limit: whoever
  claims a historical record first gets it. The `rider_merges` row is the trail.

Covered by `tests/integration-real/registration/rider-match-claim.test.ts`.

## Testing

- `tests/unit/lib/registration-storage.test.ts` and
  `tests/unit/hooks/use-registration-form.test.ts` cover the shared modules.
- The per-form test files exercise the shared components through each form.
