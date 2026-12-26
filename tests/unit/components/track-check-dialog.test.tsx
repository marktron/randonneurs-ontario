/**
 * @vitest-environment happy-dom
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TrackCheckDialog, TrackCheckPill } from '@/components/admin/track-check-dialog'
import { recheckResultTrack } from '@/lib/actions/result-track-checks'
import { createTorontoDate } from '@/lib/brmTimes'
import type { ResultTrackCheck } from '@/lib/finish-validator/track-check'
import type { ValidationResult } from '@/lib/finish-validator/types'

vi.mock('@/lib/actions/result-track-checks', () => ({
  recheckResultTrack: vi.fn(),
}))

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

const REF = 'event-1/rider-1/gpx-1.fit'
// Saturday 13 June 2026, Toronto time.
const at = (hour: number, minute: number) => createTorontoDate(2026, 5, 13, hour, minute).getTime()

function report(overrides: Partial<ValidationResult> = {}): ValidationResult {
  return {
    verdict: 'validated',
    summary: 'Validated: 204.5 km in 10:26, 3 of 3 controls in their windows',
    elapsedMin: 626,
    finishAt: at(17, 26),
    limitMin: 810,
    passages: [
      {
        name: 'Start: Tim Hortons',
        km: 0,
        openAt: at(7, 0),
        closeAt: at(8, 0),
        arrivedAt: at(6, 50),
        departedAt: at(7, 1),
        passageAt: at(7, 1),
        status: 'ok',
        closestM: 20,
        basis: 'at_control',
      },
      {
        name: 'Midway Cafe',
        km: 101.3,
        openAt: at(9, 59),
        closeAt: at(13, 45),
        arrivedAt: at(11, 40),
        departedAt: at(12, 5),
        passageAt: at(11, 40),
        status: 'ok',
        closestM: 35,
        basis: 'at_control',
      },
      {
        name: 'Finish',
        km: 204.5,
        openAt: at(12, 53),
        closeAt: at(20, 30),
        arrivedAt: at(17, 26),
        departedAt: at(17, 30),
        passageAt: at(17, 26),
        status: 'ok',
        closestM: 15,
        basis: 'at_control',
      },
    ],
    exceptions: [],
    stats: {
      points: 5000,
      timedPoints: 5000,
      trackKm: 205.12,
      coveredKm: 204.31,
      routeKm: 204.5,
      maxOffRouteM: 60,
      longestSilenceMin: 2,
      firstPointAt: at(6, 50),
      lastPointAt: at(17, 30),
    },
    validatorVersion: 'test',
    ...overrides,
  }
}

function check(overrides: Partial<ResultTrackCheck> = {}): ResultTrackCheck {
  return {
    resultId: 'result-1',
    verdict: 'validated',
    summary: 'Validated: 204.5 km in 10:26, 3 of 3 controls in their windows',
    elapsedMinutes: 626,
    report: report(),
    source: 'file',
    trackRef: REF,
    routeSource: 'rwgps',
    validatorVersion: 'test',
    checkedAt: new Date(at(21, 5)).toISOString(),
    ...overrides,
  }
}

const reviewCheck = () =>
  check({
    verdict: 'review',
    summary: 'Needs review: 2 exceptions',
    elapsedMinutes: 626,
    report: report({
      verdict: 'review',
      summary: 'Needs review: 2 exceptions',
      passages: [
        { ...report().passages[0] },
        {
          ...report().passages[1],
          status: 'missed',
          arrivedAt: null,
          departedAt: null,
          passageAt: null,
        },
        { ...report().passages[2], status: 'late' },
      ],
      exceptions: [
        {
          code: 'control_missed',
          severity: 'blocker',
          message: 'The recording never comes within 500 m of Midway Cafe.',
        },
        {
          code: 'route_gap_shortcut',
          severity: 'blocker',
          message: 'Between km 98.0 and km 104.2 the rider took a different road.',
        },
        {
          code: 'late_departure',
          severity: 'note',
          message: 'The rider left the start 1 min after the official start.',
        },
      ],
    }),
  })

function renderDialog(props: Partial<Parameters<typeof TrackCheckDialog>[0]> = {}) {
  const handlers = { onOpenChange: vi.fn(), onChecked: vi.fn(), onUseTime: vi.fn() }
  render(
    <TrackCheckDialog
      riderName="Anne Rider"
      resultId="result-1"
      check={check()}
      currentRef={REF}
      open
      {...handlers}
      {...props}
    />
  )
  return handlers
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('TrackCheckPill', () => {
  it.each([
    ['a clean ride', check(), REF, 'Track OK 10:26', 'ok'],
    ['a ride with exceptions', reviewCheck(), REF, 'Check: 2 exceptions', 'attention'],
    [
      'an unreadable file',
      check({ verdict: 'unreadable', report: { reason: 'x' }, elapsedMinutes: null }),
      REF,
      'Unreadable',
      'muted',
    ],
    [
      'a link that cannot be read',
      check({ verdict: 'unavailable', report: { reason: 'x' }, elapsedMinutes: null }),
      REF,
      'No track data',
      'muted',
    ],
    [
      'a replaced track',
      check(),
      'event-1/rider-1/gpx-2.fit',
      'Track changed, check again',
      'stale',
    ],
    ['a track never checked', null, REF, 'Track not checked', 'none'],
  ] as const)(
    'labels %s in words, with an icon, not by colour alone',
    (_name, c, ref, label, tone) => {
      render(<TrackCheckPill check={c} currentRef={ref} onClick={() => {}} />)

      const pill = screen.getByRole('button', { name: label })
      expect(pill.getAttribute('data-tone')).toBe(tone)
      expect(pill.querySelector('svg')).not.toBeNull()
    }
  )

  it('opens the dialog when clicked', async () => {
    const onClick = vi.fn()
    render(<TrackCheckPill check={check()} currentRef={REF} onClick={onClick} />)

    await userEvent.setup().click(screen.getByRole('button', { name: 'Track OK 10:26' }))

    expect(onClick).toHaveBeenCalledTimes(1)
  })
})

describe('TrackCheckDialog', () => {
  it('shows the summary and each control with its window and passage, in Toronto time', () => {
    renderDialog()

    expect(screen.getByText('Anne Rider')).toBeInTheDocument()
    expect(
      screen.getByText('Validated: 204.5 km in 10:26, 3 of 3 controls in their windows')
    ).toBeInTheDocument()
    expect(screen.getByText(/of the uploaded file, run Jun 13 2026 Sat 21:05/)).toBeInTheDocument()
    expect(
      screen.getByText(/205\.1 km, 204\.3 of 204\.5 km of the route covered/)
    ).toBeInTheDocument()

    const rows = screen.getAllByRole('row')
    expect(rows).toHaveLength(4) // header + 3 controls
    const midway = within(rows[2])
    expect(midway.getByText('Midway Cafe')).toBeInTheDocument()
    expect(midway.getByText('101.3')).toBeInTheDocument()
    expect(midway.getByText('Sat 09:59 to Sat 13:45')).toBeInTheDocument()
    expect(midway.getByText('Sat 11:40')).toBeInTheDocument()
    expect(midway.getByText('In window')).toBeInTheDocument()
    // The start is credited on departure.
    expect(within(rows[1]).getByText('Sat 07:01')).toBeInTheDocument()
  })

  it('lists every exception with its reason, apart from the notes', () => {
    renderDialog({ check: reviewCheck() })

    const exceptions = screen.getByRole('region', { name: 'Exceptions' })
    expect(within(exceptions).getByText(/2 exceptions for you to decide/)).toBeInTheDocument()
    expect(
      within(exceptions).getByText('The recording never comes within 500 m of Midway Cafe.')
    ).toBeInTheDocument()
    expect(
      within(exceptions).getByText('Between km 98.0 and km 104.2 the rider took a different road.')
    ).toBeInTheDocument()
    expect(within(exceptions).queryByText(/left the start 1 min after/)).toBeNull()

    const notes = screen.getByRole('region', { name: 'Notes' })
    expect(within(notes).getByText(/left the start 1 min after/)).toBeInTheDocument()

    const rows = screen.getAllByRole('row')
    expect(within(rows[2]).getByText('Not seen')).toBeInTheDocument()
    expect(within(rows[2]).getByText('—')).toBeInTheDocument()
    expect(within(rows[3]).getByText('Late')).toBeInTheDocument()
  })

  it('shows what the file said about itself among the notes', () => {
    renderDialog({
      check: check({
        report: {
          ...report(),
          track: { format: 'fit', name: null, creator: null, warnings: ['2 files were joined.'] },
        },
      }),
    })

    expect(
      within(screen.getByRole('region', { name: 'Notes' })).getByText('2 files were joined.')
    ).toBeInTheDocument()
  })

  it('shows the plain reason when no check could run', () => {
    const reason =
      "The rider pasted a Strava link. Strava keeps the points of a ride behind the rider's login."
    renderDialog({
      check: check({
        verdict: 'unavailable',
        summary: reason,
        elapsedMinutes: null,
        source: 'link',
        report: { reason },
      }),
    })

    expect(screen.getAllByText(reason)).toHaveLength(1)
    expect(screen.getByText(/of the pasted link/)).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('button', { name: /use this time/i })).toBeNull()
  })

  it('says when the simplified stored line was used', () => {
    renderDialog({ check: check({ routeSource: 'stored_geometry' }) })

    expect(screen.getByText(/simplified stored route line/)).toBeInTheDocument()
  })

  it('warns that the track has changed and offers no time from the old one', () => {
    renderDialog({ currentRef: 'event-1/rider-1/gpx-2.fit' })

    expect(screen.getByRole('status')).toHaveTextContent(/changed their GPS file or link/)
    expect(screen.queryByRole('button', { name: /use this time/i })).toBeNull()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument()
  })

  it('warns that the event has changed since the check and offers no time from it', () => {
    renderDialog({ check: check({ eventChanged: true }) })

    expect(screen.getByRole('status')).toHaveTextContent(
      /start time, controls or route of this event have changed/
    )
    expect(screen.queryByRole('button', { name: /use this time/i })).toBeNull()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument()
  })

  it('says the check is advice and changes nothing', () => {
    renderDialog()

    expect(screen.getByText(/the result stays as it is until you change it/i)).toBeInTheDocument()
  })

  it('hands the tracked time to the row when "Use this time" is clicked, and saves nothing', async () => {
    const { onUseTime } = renderDialog()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Use this time (10:26)' }))

    expect(onUseTime).toHaveBeenCalledWith('10:26')
    expect(recheckResultTrack).not.toHaveBeenCalled()
  })

  it('disables "Use this time" with the reason when the row cannot take it', () => {
    renderDialog({ useTimeDisabledReason: 'Set the status to Finished first.' })

    const button = screen.getByRole('button', { name: 'Use this time (10:26)' })
    expect(button).toBeDisabled()
    expect(button.getAttribute('title')).toBe('Set the status to Finished first.')
  })

  it('hides "Use this time" when the results are read-only', () => {
    renderDialog({ onUseTime: undefined })

    expect(screen.queryByRole('button', { name: /use this time/i })).toBeNull()
  })

  it('runs the check again and passes on what was stored', async () => {
    const fresh = reviewCheck()
    vi.mocked(recheckResultTrack).mockResolvedValue({ success: true, data: fresh })
    const { onChecked } = renderDialog()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Check again' }))

    await waitFor(() => expect(onChecked).toHaveBeenCalledWith(fresh))
    expect(recheckResultTrack).toHaveBeenCalledWith('result-1')
  })

  it('offers "Check now" for a track that was never checked', async () => {
    vi.mocked(recheckResultTrack).mockResolvedValue({ success: true, data: check() })
    const { onChecked } = renderDialog({ check: null })

    expect(screen.getByText(/has not been checked against the route yet/)).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Check now' }))

    await waitFor(() => expect(onChecked).toHaveBeenCalled())
  })

  it('shows the error and keeps the old check when the check cannot be run', async () => {
    vi.mocked(recheckResultTrack).mockResolvedValue({
      success: false,
      error: 'The check could not be saved.',
    })
    const { onChecked } = renderDialog()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Check again' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The check could not be saved.')
    expect(onChecked).not.toHaveBeenCalled()
    // The transition ends a tick after the error shows.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Check again' })).not.toBeDisabled()
    )
  })

  it('recovers when the request itself fails', async () => {
    vi.mocked(recheckResultTrack).mockRejectedValue(new Error('Network down'))
    renderDialog()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Check again' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The check could not be run.')
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Check again' })).not.toBeDisabled()
    )
  })

  it('clears the check when the result no longer has a track', async () => {
    vi.mocked(recheckResultTrack).mockResolvedValue({ success: true, data: null })
    const { onChecked } = renderDialog()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Check again' }))

    await waitFor(() => expect(onChecked).toHaveBeenCalledWith(null))
  })
})
