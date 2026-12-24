'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { confirmRiderEmailChange } from '@/lib/actions/rider-email-change'
import type { EmailChangeView } from '@/lib/riders/email-change'

interface ConfirmEmailChangeProps {
  token: string
  view: EmailChangeView
}

const CLOSED_COPY: Record<
  Exclude<EmailChangeView['status'], 'pending' | 'confirmed'>,
  { title: string; body: string }
> = {
  invalid: {
    title: 'Link Not Valid',
    body: 'This link is not valid. Check that you opened the most recent email from us.',
  },
  expired: {
    title: 'Link Expired',
    body: 'This link has expired. Register again with your new address to get a new one, or ask your chapter VP to update your email.',
  },
  stale: {
    title: 'Nothing to Confirm',
    body: 'The email on your rider record has changed since this link was sent, so there is nothing to confirm.',
  },
  'in-use': {
    title: 'Address Already in Use',
    body: 'Another rider record already uses the new address. Ask your chapter VP to sort it out.',
  },
}

export function ConfirmEmailChange({ token, view }: ConfirmEmailChangeProps) {
  const [isPending, startTransition] = useTransition()
  const [confirmed, setConfirmed] = useState(view.status === 'confirmed')
  const [error, setError] = useState<string | null>(null)

  if (confirmed) {
    return (
      <div className="space-y-4" role="status" data-testid="email-change-confirmed">
        <h1 className="font-serif text-2xl md:text-3xl font-bold">Email Address Updated</h1>
        <p className="text-muted-foreground">
          {view.newEmail ? (
            <>
              Your rider record now uses <strong>{view.newEmail}</strong>.
            </>
          ) : (
            'Your rider record now uses the new address.'
          )}{' '}
          Result and brevet card emails will go there from now on.
        </p>
        <Button asChild variant="outline" className="h-12">
          <Link href="/calendar">See upcoming rides</Link>
        </Button>
      </div>
    )
  }

  if (view.status !== 'pending') {
    const copy = CLOSED_COPY[view.status as keyof typeof CLOSED_COPY]
    return (
      <div className="space-y-4">
        <h1 className="font-serif text-2xl md:text-3xl font-bold">{copy.title}</h1>
        <p className="text-muted-foreground">{copy.body}</p>
      </div>
    )
  }

  const handleConfirm = () => {
    setError(null)
    startTransition(async () => {
      const result = await confirmRiderEmailChange(token)
      if (result.success) {
        setConfirmed(true)
      } else {
        setError(result.error || 'Could not confirm the new email address')
      }
    })
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="font-serif text-2xl md:text-3xl font-bold">Confirm Your New Email</h1>
        <p className="text-muted-foreground">
          {view.riderFirstName ? `Hi ${view.riderFirstName}. ` : ''}A registration under your name
          used a different email address. Confirm it to move your rider record to the new address.
        </p>
      </div>

      <dl className="rounded-lg border border-border bg-muted/30 p-4 text-sm space-y-3">
        <div>
          <dt className="text-muted-foreground">Current address</dt>
          <dd className="font-medium break-all">{view.previousEmail}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">New address</dt>
          <dd className="font-medium break-all">{view.newEmail}</dd>
        </div>
      </dl>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="space-y-3">
        <Button onClick={handleConfirm} disabled={isPending} className="w-full sm:w-auto h-12">
          {isPending ? 'Confirming…' : 'Confirm new email address'}
        </Button>
        <p className="text-sm text-muted-foreground">
          Not you? Close this page. Nothing changes unless you confirm.
        </p>
      </div>
    </div>
  )
}
