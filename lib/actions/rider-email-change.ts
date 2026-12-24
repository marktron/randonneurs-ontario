/**
 * Confirm a rider email change from the link sent to the address on file.
 *
 * PUBLIC action: the token in the link is the authorization. The page only
 * reads; the change happens here, on an explicit button press, so a mail
 * scanner that prefetches the link cannot confirm it.
 */
'use server'

import { applyEmailChange, type EmailChangeStatus } from '@/lib/riders/email-change'
import { handleActionError } from '@/lib/errors'
import type { ActionResult } from '@/types/actions'

const FAILURE_MESSAGES: Record<Exclude<EmailChangeStatus, 'confirmed' | 'pending'>, string> = {
  invalid: 'This link is not valid.',
  expired: 'This link has expired. Register again to get a new one, or contact your chapter VP.',
  stale:
    'The email on your record has changed since this link was sent, so there is nothing to confirm.',
  'in-use':
    'Another rider record already uses the new address. Contact your chapter VP to sort it out.',
}

export async function confirmRiderEmailChange(token: string): Promise<ActionResult> {
  try {
    const status = await applyEmailChange(token)
    if (status === 'confirmed') return { success: true }
    if (status === 'pending') return { success: false, error: 'Could not confirm. Try again.' }
    return { success: false, error: FAILURE_MESSAGES[status] }
  } catch (error) {
    return handleActionError(
      error,
      { operation: 'confirmRiderEmailChange' },
      'Could not confirm the new email address'
    )
  }
}
