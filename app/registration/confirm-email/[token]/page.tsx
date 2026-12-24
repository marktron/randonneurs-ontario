import { PageShell } from '@/components/page-shell'
import { ConfirmEmailChange } from '@/components/confirm-email-change'
import { loadEmailChange } from '@/lib/riders/email-change'

interface PageProps {
  params: Promise<{ token: string }>
}

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Confirm Email Address',
  robots: { index: false, follow: false },
}

/**
 * Landing page for the link sent to a rider's address on file when a
 * registration picked their record with a different email. Loading this page
 * changes nothing (mail scanners prefetch links); the change happens when the
 * button in `ConfirmEmailChange` is pressed.
 */
export default async function ConfirmEmailChangePage({ params }: PageProps) {
  const { token } = await params
  const view = await loadEmailChange(token)

  return (
    <PageShell>
      <div className="content-container-wide py-8 md:py-12">
        <div className="max-w-2xl mx-auto">
          <ConfirmEmailChange token={token} view={view} />
        </div>
      </div>
    </PageShell>
  )
}
