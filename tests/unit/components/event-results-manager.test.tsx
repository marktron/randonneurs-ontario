/**
 * @vitest-environment happy-dom
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { EventResultsManager } from '@/components/admin/event-results-manager'
import {
  updateResult,
  adminCancelRegistration,
  adminRestoreRegistration,
} from '@/lib/actions/results'
import type { CheckinEvidence } from '@/lib/checkin-evidence'
import { recheckResultTrack } from '@/lib/actions/result-track-checks'
import type { ResultTrackCheck } from '@/lib/finish-validator/track-check'
import { toast } from 'sonner'

// Mock server actions used by the rider rows so the component renders cleanly
vi.mock('@/lib/actions/results', () => ({
  createResult: vi.fn(),
  updateResult: vi.fn(),
  deleteResult: vi.fn(),
  updateRegistrationTeamName: vi.fn(),
  adminCancelRegistration: vi.fn(),
  adminRestoreRegistration: vi.fn(),
  revalidateMembership: vi.fn(),
}))

vi.mock('@/lib/actions/result-track-checks', () => ({
  recheckResultTrack: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}))

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

// AddRiderDialog has its own complex dependencies — stub it out, but keep the
// success callback reachable so tests can drive "rider was added".
vi.mock('@/components/admin/add-rider-dialog', () => ({
  AddRiderDialog: ({ onRiderAdded }: { onRiderAdded?: (riderId: string) => void }) => (
    <button data-testid="stub-add-rider" onClick={() => onRiderAdded?.('rider-flip')}>
      stub add rider
    </button>
  ),
}))

// Stub Submit as a plain button so tests can drive the post-submit transition.
vi.mock('@/components/admin/submit-results-button', () => ({
  SubmitResultsButton: ({ onSuccess }: { onSuccess?: () => void }) => (
    <button data-testid="stub-submit-results" onClick={() => onSuccess?.()}>
      stub submit results
    </button>
  ),
}))

type Registration = Parameters<typeof EventResultsManager>[0]['registrations'][number]
type Result = Parameters<typeof EventResultsManager>[0]['results'][number]

function makeRegistration(
  overrides: Partial<Registration> & { riderId: string; firstName: string; lastName: string }
): Registration {
  const { riderId, firstName, lastName, ...rest } = overrides
  return {
    id: `reg-${riderId}`,
    rider_id: riderId,
    registered_at: '2026-04-01T00:00:00Z',
    status: 'registered',
    notes: null,
    team_name: null,
    is_team_captain: false,
    share_registration: true,
    brevet_card_type: null,
    riders: {
      id: riderId,
      first_name: firstName,
      last_name: lastName,
      email: `${firstName.toLowerCase()}@example.com`,
      phone: null,
      emergency_contact_name: null,
      emergency_contact_phone: null,
      rider_memberships: [],
    },
    ...rest,
  } as Registration
}

const baseProps = {
  eventId: 'event-1',
  eventName: 'Test Brevet',
  eventDate: '2026-05-15',
  eventType: 'brevet',
  eventStatus: 'scheduled',
  isPastEvent: false,
  season: 2026,
  distanceKm: 200,
  cancelledRegistrations: [],
  results: [] as Result[],
}

describe('EventResultsManager — first event badge', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the "First event" badge for riders in firstTimeRiderIds', () => {
    render(
      <EventResultsManager
        {...baseProps}
        registrations={[
          makeRegistration({ riderId: 'rider-newbie', firstName: 'Nora', lastName: 'Newbie' }),
          makeRegistration({ riderId: 'rider-veteran', firstName: 'Vera', lastName: 'Veteran' }),
        ]}
        firstTimeRiderIds={['rider-newbie']}
      />
    )

    const newbieRow = screen.getByText('Nora Newbie').closest('tr')!
    const veteranRow = screen.getByText('Vera Veteran').closest('tr')!

    expect(within(newbieRow).getByText('First event')).toBeTruthy()
    expect(within(veteranRow).queryByText('First event')).toBeNull()
  })

  it('renders no badge when firstTimeRiderIds is empty', () => {
    render(
      <EventResultsManager
        {...baseProps}
        registrations={[
          makeRegistration({ riderId: 'rider-1', firstName: 'Alex', lastName: 'Andrews' }),
        ]}
        firstTimeRiderIds={[]}
      />
    )

    expect(screen.queryByText('First event')).toBeNull()
  })

  it('renders the badge for a rider whose only result for this event is DNF', () => {
    // The page-level helper excludes DNS prior results — anything else (including
    // DNF for the *current* event) should still leave them flagged as first-time
    // because the current event's results are excluded from the prior-results check.
    const result: Result = {
      id: 'result-1',
      rider_id: 'rider-newbie',
      finish_time: null,
      status: 'dnf',
      team_name: null,
      distance_km: 200,
      note: null,
      gpx_url: null,
      gpx_file_path: null,
      control_card_front_path: null,
      control_card_back_path: null,
      rider_notes: null,
      submitted_at: null,
      submission_token: null,
      riders: {
        id: 'rider-newbie',
        first_name: 'Nora',
        last_name: 'Newbie',
        email: 'nora@example.com',
      },
    }

    render(
      <EventResultsManager
        {...baseProps}
        registrations={[
          makeRegistration({ riderId: 'rider-newbie', firstName: 'Nora', lastName: 'Newbie' }),
        ]}
        results={[result]}
        firstTimeRiderIds={['rider-newbie']}
      />
    )

    const row = screen.getByText('Nora Newbie').closest('tr')!
    expect(within(row).getByText('First event')).toBeTruthy()
  })
})

describe('EventResultsManager — brevet card type badge', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the "Digital card" badge for a digital registration', () => {
    render(
      <EventResultsManager
        {...baseProps}
        registrations={[
          makeRegistration({
            riderId: 'rider-digital',
            firstName: 'Dana',
            lastName: 'Digital',
            brevet_card_type: 'digital',
          }),
        ]}
        firstTimeRiderIds={[]}
      />
    )

    const row = screen.getByText('Dana Digital').closest('tr')!
    expect(within(row).getByText('Digital card')).toBeTruthy()
  })

  it('does not render the "Digital card" badge for a paper registration', () => {
    render(
      <EventResultsManager
        {...baseProps}
        registrations={[
          makeRegistration({
            riderId: 'rider-paper',
            firstName: 'Paul',
            lastName: 'Paper',
            brevet_card_type: 'paper',
          }),
        ]}
        firstTimeRiderIds={[]}
      />
    )

    const row = screen.getByText('Paul Paper').closest('tr')!
    expect(within(row).queryByText('Digital card')).toBeNull()
  })

  it('does not render the "Digital card" badge when brevet_card_type is null (default paper)', () => {
    render(
      <EventResultsManager
        {...baseProps}
        registrations={[
          makeRegistration({
            riderId: 'rider-default',
            firstName: 'Nell',
            lastName: 'Nullcard',
            brevet_card_type: null,
          }),
        ]}
        firstTimeRiderIds={[]}
      />
    )

    const row = screen.getByText('Nell Nullcard').closest('tr')!
    expect(within(row).queryByText('Digital card')).toBeNull()
  })
})

describe('EventResultsManager — membership badges', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows "Trial used" badge for incomplete: membership riders with a Trial Member entry for the season', () => {
    const reg = makeRegistration({
      riderId: 'rider-trial',
      firstName: 'Tara',
      lastName: 'Trial',
      status: 'incomplete: membership',
    })
    reg.riders!.rider_memberships = [{ membership_type: 'Trial Member', season: 2026 }]

    render(<EventResultsManager {...baseProps} registrations={[reg]} firstTimeRiderIds={[]} />)

    const row = screen.getByText('Tara Trial').closest('tr')!
    expect(within(row).getByText('Trial used')).toBeTruthy()
    expect(within(row).queryByText('Missing membership')).toBeNull()
  })

  it('shows "Missing membership" badge for incomplete: membership riders with no current-season membership', () => {
    const reg = makeRegistration({
      riderId: 'rider-nomemb',
      firstName: 'Nina',
      lastName: 'Nomemb',
      status: 'incomplete: membership',
    })

    render(<EventResultsManager {...baseProps} registrations={[reg]} firstTimeRiderIds={[]} />)

    const row = screen.getByText('Nina Nomemb').closest('tr')!
    expect(within(row).getByText('Missing membership')).toBeTruthy()
    expect(within(row).queryByText('Trial used')).toBeNull()
  })
})

describe('EventResultsManager — flèche distance flooring', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('floors decimal distances before sending to updateResult so Postgres INT does not reject them', async () => {
    vi.mocked(updateResult).mockResolvedValue({ success: true })

    const result: Result = {
      id: 'result-fleche-1',
      rider_id: 'rider-fleche',
      finish_time: '24:00:00',
      status: 'finished',
      team_name: 'Team Alpha',
      distance_km: 360,
      note: null,
      gpx_url: null,
      gpx_file_path: null,
      control_card_front_path: null,
      control_card_back_path: null,
      rider_notes: null,
      submitted_at: null,
      submission_token: null,
      riders: {
        id: 'rider-fleche',
        first_name: 'Fiona',
        last_name: 'Fleche',
        email: 'fiona@example.com',
      },
    }

    render(
      <EventResultsManager
        {...baseProps}
        eventType="fleche"
        registrations={[
          makeRegistration({
            riderId: 'rider-fleche',
            firstName: 'Fiona',
            lastName: 'Fleche',
          }),
        ]}
        results={[result]}
        firstTimeRiderIds={[]}
      />
    )

    const row = screen.getByText('Fiona Fleche').closest('tr')!
    const distanceInput = within(row).getByPlaceholderText('km') as HTMLInputElement

    fireEvent.change(distanceInput, { target: { value: '380.95' } })
    fireEvent.blur(distanceInput)

    await waitFor(() => {
      expect(vi.mocked(updateResult)).toHaveBeenCalled()
    })

    const [, payload] = vi.mocked(updateResult).mock.calls[0]
    expect(payload.distanceKm).toBe(380)
  })
})

describe('EventResultsManager — mobile card layout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const finishedResult: Result = {
    id: 'result-mobile',
    rider_id: 'rider-mobile',
    finish_time: '10:30:00',
    status: 'finished',
    team_name: null,
    distance_km: 200,
    note: null,
    gpx_url: 'https://www.strava.com/activities/123',
    gpx_file_path: null,
    control_card_front_path: null,
    control_card_back_path: null,
    rider_notes: 'Great ride, thanks to the volunteers!',
    submitted_at: '2026-05-16T00:00:00Z',
    submission_token: null,
    riders: {
      id: 'rider-mobile',
      first_name: 'Mona',
      last_name: 'Mobile',
      email: 'mona@example.com',
    },
  }

  it('renders mobile-only field labels for the stacked card layout', () => {
    render(
      <EventResultsManager
        {...baseProps}
        registrations={[
          makeRegistration({ riderId: 'rider-mobile', firstName: 'Mona', lastName: 'Mobile' }),
        ]}
        results={[finishedResult]}
        firstTimeRiderIds={[]}
      />
    )

    const row = screen.getByText('Mona Mobile').closest('tr')!
    for (const label of ['Status', 'Time', 'Evidence', 'Note']) {
      const el = within(row).getByText(label)
      expect(el.className).toContain('sm:hidden')
    }
    expect(within(row).getByText('Great ride, thanks to the volunteers!')).toBeTruthy()
  })

  it('hides empty Time, Evidence, and Note cells from the mobile card but keeps them on desktop', () => {
    render(
      <EventResultsManager
        {...baseProps}
        registrations={[
          makeRegistration({ riderId: 'rider-empty', firstName: 'Edna', lastName: 'Empty' }),
        ]}
        firstTimeRiderIds={[]}
      />
    )

    const row = screen.getByText('Edna Empty').closest('tr')!
    const timeCell = within(row).getByPlaceholderText('HH:MM').closest('td')!
    const evidenceCell = within(row).getByText('Evidence').closest('td')!
    const noteCell = within(row).getByText('Note').closest('td')!

    for (const cell of [timeCell, evidenceCell, noteCell]) {
      expect(cell.className).toContain('hidden')
      expect(cell.className).toContain('sm:table-cell')
    }
  })

  it('shows the Time cell in the mobile card once the rider is marked finished', () => {
    render(
      <EventResultsManager
        {...baseProps}
        registrations={[
          makeRegistration({ riderId: 'rider-mobile', firstName: 'Mona', lastName: 'Mobile' }),
        ]}
        results={[finishedResult]}
        firstTimeRiderIds={[]}
      />
    )

    const row = screen.getByText('Mona Mobile').closest('tr')!
    const timeCell = within(row).getByPlaceholderText('HH:MM').closest('td')!
    expect(timeCell.className).toContain('flex')
    expect(timeCell.className).not.toContain('hidden')
  })

  it('hides the column header row on mobile', () => {
    const { container } = render(
      <EventResultsManager
        {...baseProps}
        registrations={[
          makeRegistration({ riderId: 'rider-1', firstName: 'Alex', lastName: 'Andrews' }),
        ]}
        firstTimeRiderIds={[]}
      />
    )

    const thead = container.querySelector('thead')!
    expect(thead.className).toContain('hidden')
    expect(thead.className).toContain('sm:table-header-group')
  })
})

describe('EventResultsManager — rider phone', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the rider phone number as a tel: link when present', () => {
    const reg = makeRegistration({
      riderId: 'rider-phone',
      firstName: 'Pat',
      lastName: 'Phone',
    })
    reg.riders!.phone = '416-555-1234'

    render(<EventResultsManager {...baseProps} registrations={[reg]} firstTimeRiderIds={[]} />)

    const row = screen.getByText('Pat Phone').closest('tr')!
    const link = within(row).getByText('416-555-1234')
    expect(link).toBeTruthy()
    expect(link.getAttribute('href')).toBe('tel:416-555-1234')
  })

  it('renders no phone line when the rider has no phone', () => {
    const reg = makeRegistration({
      riderId: 'rider-nophone',
      firstName: 'Quinn',
      lastName: 'Quiet',
    })

    render(<EventResultsManager {...baseProps} registrations={[reg]} firstTimeRiderIds={[]} />)

    const row = screen.getByText('Quinn Quiet').closest('tr')!
    expect(within(row).queryByText(/tel:/)).toBeNull()
  })
})

describe('EventResultsManager — check-in evidence', () => {
  const NO_FLAGS = {
    outOfRadius: false,
    noGps: false,
    early: false,
    late: false,
    lateSync: false,
  }

  const evidence: CheckinEvidence = {
    'rider-1': [
      {
        name: 'Start',
        distanceKm: 0,
        checkin: {
          checkedInAt: '2026-05-15T12:00:00Z',
          method: 'gps',
          flags: NO_FLAGS,
          distanceToControlM: 40,
          accuracyM: 12,
          locationFailureReason: null,
          locationFailureStage: null,
          locationElapsedMs: null,
          locationContext: null,
          note: null,
        },
      },
      { name: 'Finish', distanceKm: 200, checkin: null },
    ],
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows the stamp for a rider with check-ins even without a result row', () => {
    const registration = makeRegistration({
      riderId: 'rider-1',
      firstName: 'Anne',
      lastName: 'Rider',
    })
    render(
      <EventResultsManager
        {...baseProps}
        registrations={[registration]}
        firstTimeRiderIds={[]}
        checkinEvidence={evidence}
      />
    )
    expect(screen.getByTitle('View digital check-ins')).toBeTruthy()
  })

  it('shows no stamp for a rider without check-ins', () => {
    const registration = makeRegistration({
      riderId: 'rider-2',
      firstName: 'Bob',
      lastName: 'Nocard',
    })
    render(
      <EventResultsManager
        {...baseProps}
        registrations={[registration]}
        firstTimeRiderIds={[]}
        checkinEvidence={evidence}
      />
    )
    expect(screen.queryByTitle('View digital check-ins')).toBeNull()
  })

  it('opens the check-in dialog on click', async () => {
    const user = userEvent.setup()
    const registration = makeRegistration({
      riderId: 'rider-1',
      firstName: 'Anne',
      lastName: 'Rider',
    })
    render(
      <EventResultsManager
        {...baseProps}
        registrations={[registration]}
        firstTimeRiderIds={[]}
        checkinEvidence={evidence}
      />
    )
    await user.click(screen.getByTitle('View digital check-ins'))
    expect(screen.getByText('Digital card check-ins')).toBeTruthy()
    expect(screen.getByText('Start — 0 km')).toBeTruthy()
  })
})

describe('EventResultsManager — un-cancelling in the same page session', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  // Cancelling is optimistic: the row is hidden client-side rather than
  // re-fetched. router.refresh() preserves client state, so re-adding the rider
  // has to clear that optimistic entry — otherwise the restored registration
  // stays hidden until a full page reload.
  it('returns a rider cancelled this session to the registered list when re-added', async () => {
    const user = userEvent.setup()
    vi.mocked(adminCancelRegistration).mockResolvedValue({ success: true })

    const registration = makeRegistration({
      riderId: 'rider-flip',
      firstName: 'Fred',
      lastName: 'Flip',
    })
    // A second rider who stays registered, so the participants table is always
    // rendered and stays the first table on the page.
    const anchor = makeRegistration({
      riderId: 'rider-anchor',
      firstName: 'Ann',
      lastName: 'Anchor',
    })

    render(
      <EventResultsManager
        {...baseProps}
        registrations={[anchor, registration]}
        firstTimeRiderIds={[]}
      />
    )

    // Cancel: the rider drops out of the participant table into "Cancelled".
    const fredRow = screen.getByText('Fred Flip').closest('tr')!
    await user.click(within(fredRow).getByTitle('Cancel registration'))
    await user.click(screen.getByRole('button', { name: 'Cancel Registration' }))
    // The participants table is rendered first, the "Cancelled" table second.
    const participantsTable = () => screen.getAllByRole('table')[0]

    await waitFor(() => expect(screen.getByText(/Cancelled \(1\)/)).toBeTruthy())
    expect(within(participantsTable()).queryByText('Fred Flip')).toBeNull()

    // Re-add via the Add Rider dialog. The server now has the rider registered
    // again, so the component must drop its optimistic cancellation.
    await user.click(screen.getByTestId('stub-add-rider'))

    await waitFor(() => expect(screen.queryByText(/Cancelled \(/)).toBeNull())
    expect(within(participantsTable()).getByText('Fred Flip')).toBeTruthy()
  })

  it('restores a rider from the Cancelled section', async () => {
    const user = userEvent.setup()
    vi.mocked(adminRestoreRegistration).mockResolvedValue({ success: true })

    render(
      <EventResultsManager
        {...baseProps}
        registrations={[]}
        cancelledRegistrations={[
          {
            id: 'reg-rider-gone',
            rider_id: 'rider-gone',
            cancelled_at: '2026-04-02T00:00:00Z',
            riders: { first_name: 'Gina', last_name: 'Gone', email: 'gina@example.com' },
          },
        ]}
        firstTimeRiderIds={[]}
      />
    )

    await user.click(screen.getByRole('button', { name: /Restore/ }))
    // Trigger and dialog action share the label; the dialog action renders last.
    const restoreButtons = screen.getAllByRole('button', { name: /^Restore$/ })
    await user.click(restoreButtons[restoreButtons.length - 1])

    await waitFor(() => expect(adminRestoreRegistration).toHaveBeenCalledWith('reg-rider-gone'))
  })
})

describe('EventResultsManager — submitted events are read-only', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const finishedFleche: Result = {
    id: 'result-frozen',
    rider_id: 'rider-frozen',
    finish_time: '22:00:00',
    status: 'finished',
    team_name: 'Team Frost',
    distance_km: 360,
    note: null,
    gpx_url: null,
    gpx_file_path: null,
    control_card_front_path: null,
    control_card_back_path: null,
    rider_notes: null,
    submitted_at: null,
    submission_token: null,
    riders: {
      id: 'rider-frozen',
      first_name: 'Freya',
      last_name: 'Frozen',
      email: 'freya@example.com',
    },
  }

  function renderWithStatus(eventStatus: string) {
    render(
      <EventResultsManager
        {...baseProps}
        eventType="fleche"
        eventStatus={eventStatus}
        isPastEvent
        registrations={[
          makeRegistration({ riderId: 'rider-frozen', firstName: 'Freya', lastName: 'Frozen' }),
        ]}
        results={[finishedFleche]}
        firstTimeRiderIds={[]}
      />
    )
    return screen.getByText('Freya Frozen').closest('tr')!
  }

  function inlineEditors(row: HTMLElement) {
    return {
      status: within(row).getByRole('combobox'),
      time: within(row).getByPlaceholderText('HH:MM'),
      team: within(row).getByPlaceholderText('Team name'),
      distance: within(row).getByPlaceholderText('km'),
    }
  }

  it('hides Add Rider and disables every inline editor on a submitted event', () => {
    const row = renderWithStatus('submitted')

    expect(screen.queryByRole('button', { name: 'Add Rider' })).toBeNull()
    for (const editor of Object.values(inlineEditors(row))) {
      expect(editor).toBeDisabled()
    }
  })

  it('keeps Add Rider and the inline editors on a completed event', () => {
    const row = renderWithStatus('completed')

    expect(screen.getByRole('button', { name: 'Add Rider' })).toBeTruthy()
    for (const editor of Object.values(inlineEditors(row))) {
      expect(editor).not.toBeDisabled()
    }
  })

  it('locks the page as soon as Submit Results succeeds, without a reload', async () => {
    const row = renderWithStatus('completed')

    await userEvent.click(screen.getByTestId('stub-submit-results'))

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Add Rider' })).toBeNull()
    })
    for (const editor of Object.values(inlineEditors(row))) {
      expect(editor).toBeDisabled()
    }
  })
})

describe('EventResultsManager — track check', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(updateResult).mockResolvedValue({ success: true })
  })

  const FILE = 'event-1/rider-1/gpx-1.fit'

  function makeResult(overrides: Partial<Result> = {}): Result {
    return {
      id: 'result-1',
      rider_id: 'rider-1',
      finish_time: '10:30:00',
      status: 'finished',
      team_name: null,
      distance_km: 200,
      note: null,
      gpx_url: null,
      gpx_file_path: FILE,
      control_card_front_path: null,
      control_card_back_path: null,
      rider_notes: null,
      submitted_at: '2026-05-16T01:00:00Z',
      submission_token: null,
      riders: { id: 'rider-1', first_name: 'Anne', last_name: 'Rider', email: 'anne@example.com' },
      ...overrides,
    }
  }

  function makeCheck(overrides: Partial<ResultTrackCheck> = {}): ResultTrackCheck {
    return {
      resultId: 'result-1',
      verdict: 'validated',
      summary: 'Validated: 204.5 km in 10:26, 5 of 5 controls in their windows',
      elapsedMinutes: 626,
      report: {
        verdict: 'validated',
        summary: 'Validated: 204.5 km in 10:26, 5 of 5 controls in their windows',
        elapsedMin: 626,
        finishAt: 0,
        limitMin: 810,
        passages: [],
        exceptions: [],
        stats: {
          points: 1,
          timedPoints: 1,
          trackKm: 204,
          coveredKm: 204,
          routeKm: 204.5,
          maxOffRouteM: 10,
          longestSilenceMin: 1,
          firstPointAt: 0,
          lastPointAt: 1,
        },
        validatorVersion: 'test',
      },
      source: 'file',
      trackRef: FILE,
      routeSource: 'rwgps',
      validatorVersion: 'test',
      checkedAt: '2026-05-16T01:01:00Z',
      ...overrides,
    }
  }

  function renderManager(
    result: Result,
    trackChecks: Record<string, ResultTrackCheck> | undefined,
    eventStatus = 'completed'
  ) {
    render(
      <EventResultsManager
        {...baseProps}
        eventStatus={eventStatus}
        isPastEvent
        registrations={[
          makeRegistration({ riderId: 'rider-1', firstName: 'Anne', lastName: 'Rider' }),
        ]}
        results={[result]}
        firstTimeRiderIds={[]}
        trackChecks={trackChecks}
      />
    )
    return screen.getByText('Anne Rider').closest('tr')!
  }

  it('shows the verdict next to the evidence of the result it belongs to', () => {
    const row = renderManager(makeResult(), { 'result-1': makeCheck() })

    expect(within(row).getByRole('button', { name: 'Track OK 10:26' })).toBeTruthy()
    // The file itself stays one click away, as before.
    expect(within(row).getByTitle('Download GPX file')).toBeTruthy()
  })

  it('shows a check for another result on no row', () => {
    const row = renderManager(makeResult(), {
      'result-other': makeCheck({ resultId: 'result-other' }),
    })

    expect(within(row).queryByRole('button', { name: /Track OK/ })).toBeNull()
    expect(within(row).getByRole('button', { name: 'Track not checked' })).toBeTruthy()
  })

  it('shows nothing for a result with no file and no link', () => {
    const row = renderManager(makeResult({ gpx_file_path: null, gpx_url: null }), {
      'result-1': makeCheck(),
    })

    expect(within(row).queryByRole('button', { name: /track/i })).toBeNull()
  })

  it('says the track changed when the rider has replaced the file since the check', () => {
    const row = renderManager(makeResult({ gpx_file_path: 'event-1/rider-1/gpx-2.fit' }), {
      'result-1': makeCheck(),
    })

    expect(within(row).getByRole('button', { name: 'Track changed, check again' })).toBeTruthy()
  })

  it('opens the dialog with the summary', async () => {
    const user = userEvent.setup()
    const row = renderManager(makeResult(), { 'result-1': makeCheck() })

    await user.click(within(row).getByRole('button', { name: 'Track OK 10:26' }))

    expect(
      screen.getByText('Validated: 204.5 km in 10:26, 5 of 5 controls in their windows')
    ).toBeTruthy()
  })

  it('"Use this time" fills in the Time field and saves nothing until the organizer does', async () => {
    const user = userEvent.setup()
    const row = renderManager(makeResult(), { 'result-1': makeCheck() })
    const time = within(row).getByPlaceholderText('HH:MM') as HTMLInputElement
    expect(time.value).toBe('10:30')

    await user.click(within(row).getByRole('button', { name: 'Track OK 10:26' }))
    await user.click(screen.getByRole('button', { name: 'Use this time (10:26)' }))

    expect(time.value).toBe('10:26')
    expect(updateResult).not.toHaveBeenCalled()
    expect(toast.info).toHaveBeenCalledWith(
      expect.stringMatching(/not saved yet.*press Enter or leave the Time field/i)
    )

    // Saving is the existing flow: leaving the field (or Enter) writes it.
    fireEvent.blur(time)
    await waitFor(() =>
      expect(updateResult).toHaveBeenCalledWith(
        'result-1',
        expect.objectContaining({ status: 'finished', finishTime: '10:26' })
      )
    )
  })

  it('offers no "Use this time" on a submitted event', async () => {
    const user = userEvent.setup()
    const row = renderManager(makeResult(), { 'result-1': makeCheck() }, 'submitted')

    await user.click(within(row).getByRole('button', { name: 'Track OK 10:26' }))

    expect(screen.queryByRole('button', { name: /use this time/i })).toBeNull()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeTruthy()
  })

  it('will not fill in a time for a result that is not marked finished', async () => {
    const user = userEvent.setup()
    const row = renderManager(makeResult({ status: 'dnf', finish_time: null }), {
      'result-1': makeCheck(),
    })

    await user.click(within(row).getByRole('button', { name: 'Track OK 10:26' }))

    expect(screen.getByRole('button', { name: 'Use this time (10:26)' })).toBeDisabled()
  })

  it('updates the pill after "Check again", without changing the result', async () => {
    const user = userEvent.setup()
    vi.mocked(recheckResultTrack).mockResolvedValue({
      success: true,
      data: makeCheck({
        verdict: 'unavailable',
        elapsedMinutes: null,
        report: { reason: 'No route.' },
        summary: 'No route.',
      }),
    })
    const row = renderManager(makeResult(), { 'result-1': makeCheck() })

    await user.click(within(row).getByRole('button', { name: 'Track OK 10:26' }))
    await user.click(screen.getByRole('button', { name: 'Check again' }))

    await waitFor(() =>
      // The row sits behind the open dialog, hidden from the accessibility tree.
      expect(within(row).getByRole('button', { name: 'No track data', hidden: true })).toBeTruthy()
    )
    expect(recheckResultTrack).toHaveBeenCalledWith('result-1')
    expect(updateResult).not.toHaveBeenCalled()
  })
})
