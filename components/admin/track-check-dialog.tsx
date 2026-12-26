'use client'

import { useState, useTransition } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import {
  CircleCheck,
  CircleDashed,
  CircleSlash,
  Loader2,
  RefreshCw,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { formatCardDate, formatControlTime } from '@/lib/brmTimes'
import { cn } from '@/lib/utils'
import { recheckResultTrack } from '@/lib/actions/result-track-checks'
import {
  describeTrackCheck,
  formatElapsed,
  isTrackCheckStale,
  isValidationReport,
  type ResultTrackCheck,
  type TrackCheckTone,
} from '@/lib/finish-validator/track-check'
import type { PassageStatus } from '@/lib/finish-validator/types'

/** Shape and wording carry the meaning; colour only repeats it (docs/style_guide.md). */
const TONE: Record<TrackCheckTone | 'none', { icon: LucideIcon; className: string }> = {
  ok: {
    icon: CircleCheck,
    className:
      'border-green-600/50 bg-green-50 text-green-800 dark:bg-green-950/30 dark:text-green-300',
  },
  attention: {
    icon: TriangleAlert,
    className:
      'border-amber-500/60 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
  },
  muted: { icon: CircleSlash, className: 'border-border bg-muted text-muted-foreground' },
  stale: { icon: RefreshCw, className: 'border-dashed border-border text-muted-foreground' },
  none: { icon: CircleDashed, className: 'border-dashed border-border text-muted-foreground' },
}

const PASSAGE_LABEL: Record<PassageStatus, string> = {
  ok: 'In window',
  early: 'Early',
  late: 'Late',
  missed: 'Not seen',
}

interface TrackCheckPillProps {
  /** The stored check, or null when this result's track has not been checked yet. */
  check: ResultTrackCheck | null
  /** The track the result carries now (`trackRefOf`). */
  currentRef: string | null
  onClick: () => void
}

/** Compact verdict next to a result's evidence icons. Opens the dialog. */
export function TrackCheckPill({ check, currentRef, onClick }: TrackCheckPillProps) {
  const pill = check ? describeTrackCheck(check, currentRef) : null
  const tone = TONE[pill?.tone ?? 'none']
  const Icon = tone.icon
  const label = pill?.label ?? 'Track not checked'
  return (
    <button
      type="button"
      onClick={onClick}
      title="View the track check"
      data-tone={pill?.tone ?? 'none'}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums transition-colors hover:border-primary',
        tone.className
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {label}
    </button>
  )
}

interface TrackCheckDialogProps {
  riderName: string
  resultId: string
  check: ResultTrackCheck | null
  currentRef: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called with what a new check stored; null when the result no longer has a track. */
  onChecked: (check: ResultTrackCheck | null) => void
  /**
   * Called with the tracked time as H:MM. Only pre-fills the finish-time
   * field; the organizer still saves it. Omit to hide the button.
   */
  onUseTime?: (time: string) => void
  /** Why "Use this time" cannot be used right now, if it cannot. */
  useTimeDisabledReason?: string | null
}

const when = (ms: number | null) => (ms == null ? '—' : formatControlTime(new Date(ms)))

/**
 * The finish validator's verdict for one result: summary, each control's
 * window and detected passage, and every exception with its reason. Reads
 * only; "Check again" re-runs the check and "Use this time" pre-fills the
 * time field. Nothing here changes the result. See docs/finish-validator.md.
 */
export function TrackCheckDialog({
  riderName,
  resultId,
  check,
  currentRef,
  open,
  onOpenChange,
  onChecked,
  onUseTime,
  useTimeDisabledReason,
}: TrackCheckDialogProps) {
  const [checking, startCheck] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const stale = check ? isTrackCheckStale(check, currentRef) : false
  const report = check && isValidationReport(check.report) ? check.report : null
  const reason = check && !report ? (check.report as { reason?: string }).reason : null
  const blockers = report?.exceptions.filter((e) => e.severity === 'blocker') ?? []
  const notes = report?.exceptions.filter((e) => e.severity === 'note') ?? []
  const trackWarnings = report?.track?.warnings ?? []
  // The event is no longer what this check judged the ride against.
  const eventChanged = !stale && !!check?.eventChanged
  const elapsed =
    !stale && !eventChanged && check?.elapsedMinutes != null ? check.elapsedMinutes : null

  const runCheck = () => {
    setError(null)
    startCheck(async () => {
      try {
        const res = await recheckResultTrack(resultId)
        if (!res.success) {
          setError(res.error || 'The check could not be run.')
          return
        }
        onChecked(res.data ?? null)
        if (!res.data) toast.info('This result no longer has a GPS file or link to check.')
      } catch {
        setError('The check could not be run.')
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{riderName}</DialogTitle>
          <DialogDescription>
            Track check
            {check && (
              <>
                {' '}
                of the {check.source === 'file' ? 'uploaded file' : 'pasted link'}, run{' '}
                {formatCardDate(new Date(check.checkedAt))}{' '}
                {formatControlTime(new Date(check.checkedAt))}
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          {!check && (
            <p>
              This result has a GPS file or link that has not been checked against the route yet.
            </p>
          )}

          {stale && (
            <p
              role="status"
              className="flex items-start gap-2 rounded-md border border-dashed border-border p-3"
            >
              <RefreshCw className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                The rider has changed their GPS file or link since this check was run. What follows
                is for the old one. Check again to see the new one.
              </span>
            </p>
          )}

          {eventChanged && (
            <p
              role="status"
              className="flex items-start gap-2 rounded-md border border-dashed border-border p-3"
            >
              <RefreshCw className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                The start time, controls or route of this event have changed since this check was
                run. What follows was judged against the event as it was. Check again.
              </span>
            </p>
          )}

          {check && <p className="font-medium">{check.summary}</p>}
          {reason && reason !== check?.summary && <p>{reason}</p>}

          {report && (
            <p className="text-xs text-muted-foreground tabular-nums">
              Recording: {report.stats.trackKm.toFixed(1)} km, {report.stats.coveredKm.toFixed(1)}{' '}
              of {report.stats.routeKm.toFixed(1)} km of the route covered.
              {check?.routeSource === 'stored_geometry' &&
                ' Compared with the simplified stored route line, because RideWithGPS could not be reached.'}
            </p>
          )}

          {blockers.length > 0 && (
            <section aria-label="Exceptions">
              <h3 className="mb-1 flex items-center gap-1.5 font-medium">
                <TriangleAlert className="h-4 w-4" aria-hidden="true" />
                {blockers.length === 1 ? '1 exception' : `${blockers.length} exceptions`} for you to
                decide
              </h3>
              <ul className="list-disc space-y-1 pl-5">
                {blockers.map((e, i) => (
                  <li key={`${e.code}-${i}`}>{e.message}</li>
                ))}
              </ul>
            </section>
          )}

          {report && report.passages.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Control</TableHead>
                  <TableHead className="text-right">km</TableHead>
                  <TableHead>Open to close</TableHead>
                  <TableHead>Passage</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.passages.map((p, i) => (
                  <TableRow key={`${p.name}-${i}`}>
                    <TableCell className="whitespace-normal break-words font-medium">
                      {p.name}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{p.km.toFixed(1)}</TableCell>
                    <TableCell className="tabular-nums">
                      {when(p.openAt)} to {when(p.closeAt)}
                    </TableCell>
                    <TableCell className="tabular-nums">{when(p.passageAt)}</TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1">
                        {p.status === 'ok' ? (
                          <CircleCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {PASSAGE_LABEL[p.status]}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {(notes.length > 0 || trackWarnings.length > 0) && (
            <section aria-label="Notes">
              <h3 className="mb-1 font-medium">Notes</h3>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                {notes.map((e, i) => (
                  <li key={`${e.code}-${i}`}>{e.message}</li>
                ))}
                {trackWarnings.map((w, i) => (
                  <li key={`warning-${i}`}>{w}</li>
                ))}
              </ul>
            </section>
          )}

          <p className="text-xs text-muted-foreground">
            Times are Toronto time. This check is advice: the result stays as it is until you change
            it.
          </p>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter className="gap-2 sm:items-center">
          {onUseTime && elapsed != null && (
            <Button
              type="button"
              variant="outline"
              disabled={checking || !!useTimeDisabledReason}
              title={
                useTimeDisabledReason ||
                'Fills in the Time field for you to save. Does not save by itself.'
              }
              onClick={() => onUseTime(formatElapsed(elapsed))}
            >
              Use this time ({formatElapsed(elapsed)})
            </Button>
          )}
          <Button type="button" onClick={runCheck} disabled={checking}>
            {checking ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            )}
            {check ? 'Check again' : 'Check now'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
