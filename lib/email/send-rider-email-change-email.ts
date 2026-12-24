import { sendEmail, fromEmail, isEmailConfigured } from './ses'
import { buildRiderEmailChangeEmail, type RiderEmailChangeEmailData } from './templates'
import { getVpEmail } from './vp-emails'
import { logError } from '@/lib/errors'
import type { SendEmailResult } from './send-registration-email'

/**
 * Asks the address a rider already has on file to confirm a new one. Reply-to
 * is the chapter VP of the event the registration was for, so "that wasn't
 * me" reaches a person. The VP is not cc'd: this is between the club and the
 * rider's existing address.
 */
export async function sendRiderEmailChangeEmail(
  data: RiderEmailChangeEmailData & { to: string; chapterSlug: string | null }
): Promise<SendEmailResult> {
  if (!isEmailConfigured()) {
    console.warn('AWS SES not configured, skipping email')
    return { success: true }
  }

  const { subject, text, html } = buildRiderEmailChangeEmail(data)
  const vpEmail = data.chapterSlug ? getVpEmail(data.chapterSlug) : null

  try {
    await sendEmail({
      to: data.to,
      from: fromEmail,
      replyTo: vpEmail || undefined,
      subject,
      text,
      html,
    })
    return { success: true }
  } catch (error) {
    logError(error, { operation: 'sendRiderEmailChangeEmail' })
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown email error',
    }
  }
}
