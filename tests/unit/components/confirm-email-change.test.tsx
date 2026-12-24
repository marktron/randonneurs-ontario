/**
 * @vitest-environment happy-dom
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfirmEmailChange } from '@/components/confirm-email-change'
import type { EmailChangeView } from '@/lib/riders/email-change'

const mockConfirm = vi.fn()

vi.mock('@/lib/actions/rider-email-change', () => ({
  confirmRiderEmailChange: (...args: unknown[]) => mockConfirm(...args),
}))

const pending: EmailChangeView = {
  status: 'pending',
  riderFirstName: 'Alex',
  previousEmail: 'old@example.com',
  newEmail: 'new@example.com',
}

describe('ConfirmEmailChange', () => {
  beforeEach(() => {
    mockConfirm.mockReset()
  })

  it('shows both addresses and changes nothing until the button is pressed', () => {
    render(<ConfirmEmailChange token="tok" view={pending} />)

    expect(screen.getByText('old@example.com')).toBeInTheDocument()
    expect(screen.getByText('new@example.com')).toBeInTheDocument()
    expect(mockConfirm).not.toHaveBeenCalled()
  })

  it('confirms with the token and reports the new address', async () => {
    mockConfirm.mockResolvedValueOnce({ success: true })
    const user = userEvent.setup()
    render(<ConfirmEmailChange token="tok" view={pending} />)

    await user.click(screen.getByRole('button', { name: /confirm new email address/i }))

    await waitFor(() => {
      expect(screen.getByTestId('email-change-confirmed')).toHaveTextContent('new@example.com')
    })
    expect(mockConfirm).toHaveBeenCalledWith('tok')
  })

  it('shows the reason when the server refuses', async () => {
    mockConfirm.mockResolvedValueOnce({ success: false, error: 'This link has expired.' })
    const user = userEvent.setup()
    render(<ConfirmEmailChange token="tok" view={pending} />)

    await user.click(screen.getByRole('button', { name: /confirm new email address/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('This link has expired.')
    })
    expect(screen.queryByTestId('email-change-confirmed')).not.toBeInTheDocument()
  })

  it('shows the done state for a link that was already confirmed', () => {
    render(<ConfirmEmailChange token="tok" view={{ ...pending, status: 'confirmed' }} />)

    expect(screen.getByTestId('email-change-confirmed')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /confirm new email/i })).not.toBeInTheDocument()
  })

  it.each([
    ['invalid', /not valid/i],
    ['expired', /expired/i],
    ['stale', /nothing to confirm/i],
    ['in-use', /another rider record/i],
  ] as const)('offers no confirm button for a %s link', (status, copy) => {
    render(<ConfirmEmailChange token="tok" view={{ status }} />)

    expect(screen.getAllByText(copy).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /confirm new email/i })).not.toBeInTheDocument()
  })
})
