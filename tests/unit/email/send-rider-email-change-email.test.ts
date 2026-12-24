import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockSendEmail, mockIsEmailConfigured } = vi.hoisted(() => ({
  mockSendEmail: vi.fn(),
  mockIsEmailConfigured: vi.fn(() => true),
}))

vi.mock('@/lib/email/ses', () => ({
  sendEmail: mockSendEmail,
  fromEmail: 'no-reply@randonneurs.to',
  isEmailConfigured: mockIsEmailConfigured,
}))

import { sendRiderEmailChangeEmail } from '@/lib/email/send-rider-email-change-email'
import { buildRiderEmailChangeEmail } from '@/lib/email/templates'

const data = {
  to: 'old@example.com',
  chapterSlug: null,
  riderFirstName: 'Alex',
  rideName: 'Gentle Start 200',
  newEmail: 'new@example.com',
  confirmUrl: 'https://example.test/registration/confirm-email/abc',
  expiresInDays: 14,
}

describe('sendRiderEmailChangeEmail', () => {
  beforeEach(() => {
    mockSendEmail.mockReset()
    mockSendEmail.mockResolvedValue(undefined)
    mockIsEmailConfigured.mockReturnValue(true)
  })

  it('sends to the address on file only, never to the new address', async () => {
    const result = await sendRiderEmailChangeEmail(data)

    expect(result).toEqual({ success: true })
    expect(mockSendEmail).toHaveBeenCalledTimes(1)
    const options = mockSendEmail.mock.calls[0][0]
    expect(options.to).toBe('old@example.com')
    expect(options.cc).toBeUndefined()
    expect(JSON.stringify([options.to, options.cc, options.replyTo])).not.toContain(
      'new@example.com'
    )
  })

  it('reports a failed send without throwing', async () => {
    mockSendEmail.mockRejectedValueOnce(new Error('SES down'))

    expect(await sendRiderEmailChangeEmail(data)).toEqual({ success: false, error: 'SES down' })
  })

  it('skips quietly when email is not configured', async () => {
    mockIsEmailConfigured.mockReturnValue(false)

    expect(await sendRiderEmailChangeEmail(data)).toEqual({ success: true })
    expect(mockSendEmail).not.toHaveBeenCalled()
  })
})

describe('buildRiderEmailChangeEmail', () => {
  it('names the ride and the new address, carries the link, and says nothing has changed', () => {
    const { subject, text, html } = buildRiderEmailChangeEmail(data)

    expect(subject).toMatch(/confirm your new email/i)
    for (const body of [text, html]) {
      expect(body).toContain('Gentle Start 200')
      expect(body).toContain('new@example.com')
      expect(body).toContain(data.confirmUrl)
      expect(body).toContain('14 days')
      expect(body).toMatch(/has not changed/)
    }
  })

  it('escapes values in the HTML body', () => {
    const { html } = buildRiderEmailChangeEmail({
      ...data,
      riderFirstName: '<b>Alex</b>',
      rideName: 'Tom & Jerry 200',
    })

    expect(html).not.toContain('<b>Alex</b>')
    expect(html).toContain('Tom &amp; Jerry 200')
  })
})
