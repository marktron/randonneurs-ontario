'use client'

import { useState, useTransition, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  submitRiderResult,
  createResultUploadUrl,
  confirmResultUpload,
  deleteResultFile,
  getRiderUpcomingEvents,
  getChapterUpcomingEvents,
  type ResultSubmissionData,
  type UpcomingEvent,
} from '@/lib/actions/rider-results'
import { createClient as createSupabaseBrowserClient } from '@/lib/supabase-browser'
import { compressImageForUpload } from '@/lib/image-compression'
import { Upload, X, FileText, Image as ImageIcon, ExternalLink, Clock, Route } from 'lucide-react'
import { format } from 'date-fns'
import {
  calculateElapsedMinutes,
  formatElapsedForDisplay,
  formatElapsedForSubmission,
  getAcpTimeLimitMinutes,
  getFinishDayOptions,
} from '@/lib/events/finish-time'
import { isLoginOnlyTrackLink } from '@/lib/finish-validator/track-link-kind'
import {
  detectTrackUpload,
  TRACK_SNIFF_BYTES,
  TRACK_UPLOAD_ACCEPT,
} from '@/lib/finish-validator/upload-format'
import {
  RegistrationSuccess,
  UpcomingEventsLoading,
  UpcomingEventsSection,
} from '@/components/registration/registration-success'

interface ResultSubmissionFormProps {
  token: string
  initialData: ResultSubmissionData
}

type FileUploadState = {
  uploading: boolean
  path: string | null
  url: string | null
  error: string | null
}

export function ResultSubmissionForm({ token, initialData }: ResultSubmissionFormProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  // A registration with an approved pre-ride runs on its own start; everything
  // below (day options, elapsed time) must anchor to it, not the event's start.
  const startDate =
    initialData.preRideDate != null ? initialData.preRideDate : initialData.eventDate
  const startTime =
    initialData.preRideDate != null ? initialData.preRideStartTime : initialData.eventStartTime

  // Form state
  const [status, setStatus] = useState<string>(
    initialData.currentStatus === 'pending' ? 'finished' : initialData.currentStatus
  )
  const dayOptions = getFinishDayOptions(startDate, startTime, initialData.eventDistance)
  const useClockTimeInput = dayOptions.length > 0 && startTime !== null
  const initialFinish = decodeInitialFinish(initialData.finishTime, startTime, dayOptions.length)
  // Clock-time + day mode (used when we know the event's start time)
  const [finishClockTime, setFinishClockTime] = useState(initialFinish.clockTime)
  const [finishDayOffset, setFinishDayOffset] = useState(initialFinish.dayOffset)
  // Elapsed fallback (used when start_time is missing on the event)
  const [finishHours, setFinishHours] = useState(initialFinish.elapsedHours)
  const [finishMinutes, setFinishMinutes] = useState(initialFinish.elapsedMinutes)
  const [gpxUrl, setGpxUrl] = useState(initialData.gpxUrl || '')
  const [riderNotes, setRiderNotes] = useState(initialData.riderNotes || '')
  const [error, setError] = useState<string | null>(null)
  const [finishTimeError, setFinishTimeError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [upcomingEvents, setUpcomingEvents] = useState<UpcomingEvent[]>([])
  const [suggestedEvents, setSuggestedEvents] = useState<UpcomingEvent[]>([])
  const [loadingEvents, setLoadingEvents] = useState(false)

  // File upload state
  const [gpxFile, setGpxFile] = useState<FileUploadState>({
    uploading: false,
    path: initialData.gpxFilePath,
    url: initialData.gpxFilePath
      ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/rider-submissions/${initialData.gpxFilePath}`
      : null,
    error: null,
  })
  const [controlCardFront, setControlCardFront] = useState<FileUploadState>({
    uploading: false,
    path: initialData.controlCardFrontPath,
    url: initialData.controlCardFrontPath
      ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/rider-submissions/${initialData.controlCardFrontPath}`
      : null,
    error: null,
  })
  const [controlCardBack, setControlCardBack] = useState<FileUploadState>({
    uploading: false,
    path: initialData.controlCardBackPath,
    url: initialData.controlCardBackPath
      ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/rider-submissions/${initialData.controlCardBackPath}`
      : null,
    error: null,
  })

  // File input refs
  const gpxInputRef = useRef<HTMLInputElement>(null)
  const frontInputRef = useRef<HTMLInputElement>(null)
  const backInputRef = useRef<HTMLInputElement>(null)

  async function handleFileUpload(
    file: File,
    fileType: 'gpx' | 'control_card_front' | 'control_card_back',
    setState: React.Dispatch<React.SetStateAction<FileUploadState>>
  ) {
    setState((prev) => ({ ...prev, uploading: true, error: null }))

    // Every exit path must clear `uploading`, or the slot's input and buttons
    // stay disabled until reload.
    const fail = (message: string) =>
      setState((prev) => ({ ...prev, uploading: false, error: message }))

    try {
      // 0. Compress images in the browser before upload (HEIC → JPEG, resize)
      const uploadFile = await compressImageForUpload(file)

      // Browsers report a FIT file as "application/octet-stream" and (Safari
      // especially) a .gpx file as "" — neither passes our server validation
      // or the Supabase Storage bucket allowlist. So for a ride file, read the
      // start of it, work out what it is (GPX, TCX or FIT) and bake that
      // format's MIME type into a new File object — supabase-js's
      // uploadToSignedUrl wraps Blob bodies in FormData and uses the File's
      // intrinsic .type as the multipart Content-Type, ignoring any contentType
      // option we pass. A file that is none of the three is turned away here.
      let fileToUpload = uploadFile
      if (fileType === 'gpx') {
        const head = new Uint8Array(await uploadFile.slice(0, TRACK_SNIFF_BYTES).arrayBuffer())
        const detected = detectTrackUpload(head, uploadFile.name)
        if (!detected.ok) {
          fail(detected.error)
          return
        }
        if (uploadFile.type !== detected.contentType) {
          fileToUpload = new File([uploadFile], uploadFile.name, {
            type: detected.contentType,
            lastModified: uploadFile.lastModified,
          })
        }
      }

      // 1. Ask the server for a signed upload URL (avoids the server-action body limit)
      const signed = await createResultUploadUrl({
        token,
        fileType,
        fileName: fileToUpload.name,
        contentType: fileToUpload.type,
        fileSize: fileToUpload.size,
      })

      if (!signed.success || !signed.data) {
        fail(signed.error || 'Upload failed')
        return
      }

      // 2. Upload directly to Supabase Storage using the signed URL
      const supabase = createSupabaseBrowserClient()
      const { error: uploadError } = await supabase.storage
        .from('rider-submissions')
        .uploadToSignedUrl(signed.data.path, signed.data.uploadToken, fileToUpload, {
          upsert: false,
        })

      if (uploadError) {
        fail(uploadError.message || 'Upload failed')
        return
      }

      // 3. Tell the server the upload finished so it persists the path
      const confirmed = await confirmResultUpload({
        token,
        fileType,
        path: signed.data.path,
      })

      if (!confirmed.success || !confirmed.data) {
        fail(confirmed.error || 'Upload failed')
        return
      }

      setState({
        uploading: false,
        path: confirmed.data.path,
        url: confirmed.data.url,
        error: null,
      })
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Upload failed')
    }
  }

  async function handleFileDelete(
    fileType: 'gpx' | 'control_card_front' | 'control_card_back',
    setState: React.Dispatch<React.SetStateAction<FileUploadState>>,
    inputRef: React.RefObject<HTMLInputElement | null>
  ) {
    setState((prev) => ({ ...prev, uploading: true, error: null }))

    // Same rule as handleFileUpload: every exit clears `uploading`, or the slot
    // and the Submit button stay disabled until reload.
    const fail = (message: string) =>
      setState((prev) => ({ ...prev, uploading: false, error: message }))

    try {
      const result = await deleteResultFile(token, fileType)

      if (!result.success) {
        fail(result.error || 'Delete failed')
        return
      }

      setState({ uploading: false, path: null, url: null, error: null })
      if (inputRef.current) {
        inputRef.current.value = ''
      }
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Delete failed')
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setFinishTimeError(null)

    // The form is noValidate: the native bubbles ("Invalid value") are too
    // vague for the one failure riders actually hit — typing the hour and
    // minute in the time input while the AM/PM segment is still placeholder
    // text that looks filled in. Validate here with messages that name the
    // missing piece instead.
    const formEl = e.currentTarget

    if (!status) {
      setError('Please select your finish status')
      return
    }

    let finishTime: string | null = null
    if (status === 'finished') {
      if (useClockTimeInput && startTime) {
        if (!finishClockTime) {
          const timeInput = formEl.elements.namedItem('finishClockTime')
          const isPartial = timeInput instanceof HTMLInputElement && timeInput.validity.badInput
          setFinishTimeError(
            isPartial
              ? 'Your finish time is incomplete — set AM or PM to complete it.'
              : 'Please enter your finish time, including AM or PM.'
          )
          if (timeInput instanceof HTMLInputElement) timeInput.focus()
          return
        }
        const elapsed = calculateElapsedMinutes(startTime, finishClockTime, finishDayOffset)
        if (elapsed === null) {
          setFinishTimeError('Finish time must be after the event start time.')
          return
        }
        finishTime = formatElapsedForSubmission(elapsed)
      } else if (finishHours && finishMinutes) {
        finishTime = `${finishHours}:${finishMinutes.padStart(2, '0')}`
      } else {
        setError('Please enter your elapsed time (hours and minutes).')
        return
      }

      const urlInput = formEl.elements.namedItem('gpxUrl')
      if (urlInput instanceof HTMLInputElement && urlInput.validity.typeMismatch) {
        setError('The activity link doesn’t look like a valid URL — check it and try again.')
        return
      }
    }

    startTransition(async () => {
      const submission = await submitRiderResult({
        token,
        status: status as 'finished' | 'dnf' | 'dns',
        finishTime,
        gpxUrl: gpxUrl || null,
        riderNotes: riderNotes || null,
      })

      if (submission.success) {
        setSuccess(true)
        router.refresh()

        // Fetch upcoming events for the rider
        setLoadingEvents(true)
        try {
          const upcomingResult = await getRiderUpcomingEvents(initialData.riderId)
          if (upcomingResult.success && upcomingResult.data && upcomingResult.data.length > 0) {
            setUpcomingEvents(upcomingResult.data)
          } else if (initialData.chapterSlug) {
            // No upcoming events - fetch suggested events from the same chapter
            const suggestedResult = await getChapterUpcomingEvents(
              initialData.chapterSlug,
              initialData.riderId,
              3
            )
            if (suggestedResult.success && suggestedResult.data) {
              setSuggestedEvents(suggestedResult.data)
            }
          }
        } catch {
          // Silently fail - the events are a nice-to-have
        } finally {
          setLoadingEvents(false)
        }
      } else {
        setError(submission.error || 'Submission failed')
      }
    })
  }

  if (!initialData.canSubmit) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 md:p-8">
        <div className="text-center py-8">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-amber-100 dark:bg-amber-900/30 mb-4">
            <svg
              className="w-6 h-6 text-amber-600 dark:text-amber-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
          </div>
          {initialData.lockedReason === 'organizer' ? (
            <>
              <h2 className="font-serif text-2xl tracking-tight mb-2">
                Result Recorded by the Organizer
              </h2>
              <p className="text-sm text-muted-foreground" data-testid="locked-by-organizer">
                The organizer has already recorded your result for this event.
                <br />
                Contact your chapter VP if you need to make changes.
              </p>
            </>
          ) : (
            <>
              <h2 className="font-serif text-2xl tracking-tight mb-2">Results Already Submitted</h2>
              <p className="text-sm text-muted-foreground">
                The results for this event have already been submitted to ACP.
                <br />
                Contact your chapter VP if you need to make changes.
              </p>
            </>
          )}
        </div>
      </div>
    )
  }

  if (success) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 md:p-8">
        <RegistrationSuccess title="Result Submitted!">
          Thank you for submitting your result.
          <br />
          Your chapter VP will review and submit to ACP.
        </RegistrationSuccess>

        {loadingEvents && <UpcomingEventsLoading />}

        {!loadingEvents && upcomingEvents.length > 0 && (
          <UpcomingEventsSection
            title="Your Upcoming Events"
            events={upcomingEvents}
            isRegistered
          />
        )}

        {!loadingEvents && upcomingEvents.length === 0 && suggestedEvents.length > 0 && (
          <UpcomingEventsSection
            title="Ready for Your Next Ride?"
            description={`Here are some upcoming events in ${initialData.chapterName}`}
            events={suggestedEvents}
          />
        )}
      </div>
    )
  }

  const eventDate = format(new Date(initialData.eventDate + 'T00:00:00'), 'EEEE, MMMM d, yyyy')
  const needsTrack =
    initialData.currentStatus === 'finished' &&
    !initialData.gpxUrl &&
    !initialData.gpxFilePath &&
    !initialData.submittedAt

  return (
    <div className="md:rounded-2xl md:border md:border-border md:bg-card md:p-8">
      {/* Event Header */}
      <header className="mb-8 pb-6 border-b border-border text-center">
        <p className="text-base md:text-lg mb-1">
          Result for <span className="font-medium">{initialData.riderName}</span>
        </p>
        <h1 className="font-serif text-2xl md:text-3xl tracking-tight mb-2">
          {initialData.eventName}
        </h1>
        <p className="text-sm text-muted-foreground">
          {eventDate} · {initialData.eventDistance} km · {initialData.chapterName}
        </p>
      </header>

      {needsTrack ? (
        <div className="flex items-start gap-3 mb-6 pb-6 border-b border-border">
          <div className="flex-shrink-0 w-10 h-10 rounded-full bg-muted flex items-center justify-center">
            <Route className="h-5 w-5 text-muted-foreground" />
          </div>
          <div>
            <p className="font-medium text-sm">Almost done — add your ride track</p>
            <p className="text-sm text-muted-foreground">
              Your finish is recorded. Add your Strava link or GPX file below to complete your
              submission.
            </p>
          </div>
        </div>
      ) : initialData.submittedAt ? (
        <div className="flex items-start gap-3 mb-6 pb-6 border-b border-border">
          <div className="flex-shrink-0 w-10 h-10 rounded-full bg-muted flex items-center justify-center">
            <Clock className="h-5 w-5 text-muted-foreground" />
          </div>
          <div>
            <p className="font-medium text-sm">Previously Submitted</p>
            <p className="text-sm text-muted-foreground">
              You can update your submission below if needed.
            </p>
          </div>
        </div>
      ) : null}

      <form className="space-y-6" onSubmit={handleSubmit} noValidate>
        {error && (
          <div role="alert" className="p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
            {error}
          </div>
        )}

        {/* Status */}
        <div className="space-y-2">
          <Label htmlFor="status">Finish Status</Label>
          <Select value={status} onValueChange={setStatus} disabled={isPending}>
            <SelectTrigger id="status" className="w-full">
              <SelectValue placeholder="Select your finish status…" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="finished">Finished</SelectItem>
              <SelectItem value="dnf">Did Not Finish (DNF)</SelectItem>
              <SelectItem value="dns">Did Not Start (DNS)</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Finish Time - only show if finished */}
        {status === 'finished' && useClockTimeInput && startTime && (
          <FinishClockTimeFields
            startTime={startTime}
            distanceKm={initialData.eventDistance}
            dayOptions={dayOptions}
            clockTime={finishClockTime}
            onClockTimeChange={(value) => {
              setFinishClockTime(value)
              setFinishTimeError(null)
            }}
            error={finishTimeError}
            dayOffset={finishDayOffset}
            onDayOffsetChange={setFinishDayOffset}
            disabled={isPending}
          />
        )}

        {status === 'finished' && !useClockTimeInput && (
          <div className="space-y-2">
            <Label>Elapsed Time</Label>
            <p className="text-xs text-muted-foreground">
              This event doesn’t have a recorded start time, so please enter how long your ride took
              (start to finish control).
            </p>
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <Input
                  id="finishHours"
                  type="number"
                  min="0"
                  max="999"
                  placeholder="0"
                  value={finishHours}
                  onChange={(e) => setFinishHours(e.target.value)}
                  disabled={isPending}
                  required={status === 'finished'}
                  className="text-center tabular-nums"
                />
                <p className="text-xs text-muted-foreground text-center mt-1">hours</p>
              </div>
              <span className="text-xl text-muted-foreground font-medium pb-5">:</span>
              <div className="flex-1">
                <Input
                  id="finishMinutes"
                  type="number"
                  min="0"
                  max="59"
                  placeholder="00"
                  value={finishMinutes}
                  onChange={(e) => setFinishMinutes(e.target.value)}
                  disabled={isPending}
                  required={status === 'finished'}
                  className="text-center tabular-nums"
                />
                <p className="text-xs text-muted-foreground text-center mt-1">minutes</p>
              </div>
            </div>
          </div>
        )}

        {/* Ride Evidence Section - only show if finished */}
        {status === 'finished' && (
          <div className="space-y-2">
            <Label htmlFor="gpxUrl">Strava or GPS Activity Link</Label>
            <Input
              id="gpxUrl"
              name="gpxUrl"
              type="url"
              placeholder="https://www.strava.com/activities/…"
              value={gpxUrl}
              onChange={(e) => setGpxUrl(e.target.value)}
              disabled={isPending}
            />
            {/* GPX file upload - inline link style */}
            <input
              ref={gpxInputRef}
              type="file"
              accept={TRACK_UPLOAD_ACCEPT}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) handleFileUpload(file, 'gpx', setGpxFile)
              }}
              disabled={isPending || gpxFile.uploading}
              className="hidden"
            />
            {gpxFile.path && gpxFile.url ? (
              <div className="flex items-center gap-2 text-sm">
                <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                <a
                  href={gpxFile.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  {gpxFile.path.split('/').pop()}
                </a>
                <button
                  type="button"
                  onClick={() => handleFileDelete('gpx', setGpxFile, gpxInputRef)}
                  disabled={isPending || gpxFile.uploading}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                {gpxFile.uploading ? (
                  'Uploading…'
                ) : (
                  <>
                    or{' '}
                    <button
                      type="button"
                      onClick={() => gpxInputRef.current?.click()}
                      disabled={isPending}
                      className="text-primary hover:underline"
                    >
                      upload your GPX or FIT file
                    </button>
                  </>
                )}
              </p>
            )}
            {!gpxFile.path && !gpxFile.uploading && isLoginOnlyTrackLink(gpxUrl) && (
              <p className="text-xs text-muted-foreground" data-testid="track-file-hint">
                A link like this can only be opened by a person. Upload the GPX or FIT file as well
                and your ride can be confirmed automatically.
              </p>
            )}
            {gpxFile.error && (
              <p role="alert" className="text-xs text-destructive">
                {gpxFile.error}
              </p>
            )}
          </div>
        )}

        {/* Control Card Photos - only show if finished, not a populaire, and
            the rider didn't use the digital brevet card (no paper card to
            photograph in that case) */}
        {status === 'finished' &&
          initialData.eventType !== 'populaire' &&
          !initialData.usedDigitalCard && (
            <fieldset
              className="bg-muted/50 border border-border rounded-lg p-4 space-y-4"
              disabled={isPending}
            >
              <legend className="text-sm font-medium px-1">Control Card Photos</legend>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Front of Card</Label>
                  <FileUploadField
                    inputRef={frontInputRef}
                    state={controlCardFront}
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                    icon={<ImageIcon className="h-4 w-4" />}
                    label="Upload front"
                    disabled={isPending}
                    onUpload={(file) =>
                      handleFileUpload(file, 'control_card_front', setControlCardFront)
                    }
                    onDelete={() =>
                      handleFileDelete('control_card_front', setControlCardFront, frontInputRef)
                    }
                  />
                </div>

                <div className="space-y-2">
                  <Label>Back of Card</Label>
                  <FileUploadField
                    inputRef={backInputRef}
                    state={controlCardBack}
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                    icon={<ImageIcon className="h-4 w-4" />}
                    label="Upload back"
                    disabled={isPending}
                    onUpload={(file) =>
                      handleFileUpload(file, 'control_card_back', setControlCardBack)
                    }
                    onDelete={() =>
                      handleFileDelete('control_card_back', setControlCardBack, backInputRef)
                    }
                  />
                </div>
              </div>
            </fieldset>
          )}

        {/* Notes */}
        <div className="space-y-2">
          <Label htmlFor="riderNotes">Feedback for Ride Organizers (optional)</Label>
          <Textarea
            id="riderNotes"
            placeholder="Any notes about your ride (e.g. route conditions, suggestions, etc.)"
            rows={3}
            value={riderNotes}
            onChange={(e) => setRiderNotes(e.target.value)}
            disabled={isPending}
          />
        </div>

        {/* Submit */}
        <Button
          type="submit"
          className="w-full"
          size="lg"
          disabled={
            isPending ||
            gpxFile.uploading ||
            controlCardFront.uploading ||
            controlCardBack.uploading
          }
        >
          {isPending ? 'Saving…' : 'Submit Your Result'}
        </Button>

        <p className="text-xs text-muted-foreground text-center">
          Results are not official until reviewed by the Ride Organizer.
        </p>
      </form>
    </div>
  )
}

interface FinishClockTimeFieldsProps {
  startTime: string
  distanceKm: number
  dayOptions: ReturnType<typeof getFinishDayOptions>
  clockTime: string
  onClockTimeChange: (value: string) => void
  error: string | null
  dayOffset: number
  onDayOffsetChange: (value: number) => void
  disabled: boolean
}

function FinishClockTimeFields({
  startTime,
  distanceKm,
  dayOptions,
  clockTime,
  onClockTimeChange,
  error,
  dayOffset,
  onDayOffsetChange,
  disabled,
}: FinishClockTimeFieldsProps) {
  // True while the native time input holds a partial entry — typically the
  // hour and minute typed but AM/PM still an unset placeholder, which reads
  // as filled in even though the input's value is still empty.
  const [hasPartialEntry, setHasPartialEntry] = useState(false)
  const elapsedMinutes = clockTime ? calculateElapsedMinutes(startTime, clockTime, dayOffset) : null
  const limitMinutes = getAcpTimeLimitMinutes(distanceKm)
  const isOverLimit = elapsedMinutes !== null && elapsedMinutes > limitMinutes
  const showDaySelector = dayOptions.length > 1

  return (
    <div className="space-y-2">
      <Label htmlFor="finishClockTime">Finish Time</Label>
      <p className="text-xs text-muted-foreground">
        Enter the time of your last control card stamp at the finish.
      </p>
      {showDaySelector && (
        <div
          role="radiogroup"
          aria-label="Finish day"
          className="grid grid-cols-2 sm:grid-cols-3 gap-2"
        >
          {dayOptions.map((opt) => {
            const selected = opt.offset === dayOffset
            return (
              <button
                key={opt.offset}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={disabled}
                onClick={() => onDayOffsetChange(opt.offset)}
                className={
                  'rounded-md border px-3 py-2 text-sm transition-colors ' +
                  (selected
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted')
                }
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      )}
      <Input
        id="finishClockTime"
        name="finishClockTime"
        type="time"
        value={clockTime}
        onChange={(e) => {
          onClockTimeChange(e.target.value)
          setHasPartialEntry(e.target.value === '' && e.target.validity.badInput)
        }}
        onBlur={(e) => setHasPartialEntry(e.target.value === '' && e.target.validity.badInput)}
        disabled={disabled}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hasPartialEntry ? 'finishClockTimeMessage' : undefined}
        className="tabular-nums"
      />
      {error ? (
        <p id="finishClockTimeMessage" role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : hasPartialEntry ? (
        <p id="finishClockTimeMessage" className="text-xs text-amber-600 dark:text-amber-400">
          Set AM or PM to complete your finish time.
        </p>
      ) : null}
      {elapsedMinutes !== null && (
        <p
          className={
            'text-xs ' +
            (isOverLimit ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground')
          }
        >
          Elapsed: {formatElapsedForDisplay(elapsedMinutes)}
          {isOverLimit && (
            <>
              {' '}
              · past the ACP cutoff of {formatElapsedForDisplay(limitMinutes)}. Your chapter VP will
              follow up about how to record this ride.
            </>
          )}
        </p>
      )}
    </div>
  )
}

interface FileUploadFieldProps {
  inputRef: React.RefObject<HTMLInputElement | null>
  state: FileUploadState
  accept: string
  icon: React.ReactNode
  label: string
  disabled: boolean
  onUpload: (file: File) => void
  onDelete: () => void
}

function FileUploadField({
  inputRef,
  state,
  accept,
  icon,
  label,
  disabled,
  onUpload,
  onDelete,
}: FileUploadFieldProps) {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      onUpload(file)
    }
  }

  if (state.path && state.url) {
    return (
      <div>
        <div className="flex items-center gap-2 p-2 rounded-lg border border-border bg-background">
          <a
            href={state.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 flex items-center gap-2 text-sm text-primary hover:underline truncate"
          >
            {icon}
            <span className="truncate">{state.path.split('/').pop()}</span>
            <ExternalLink className="h-3 w-3 flex-shrink-0" />
          </a>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onDelete}
            disabled={disabled || state.uploading}
            className="h-8 w-8 p-0"
          >
            <X className="h-4 w-4" />
            <span className="sr-only">Remove</span>
          </Button>
        </div>
        {state.error && (
          <p role="alert" className="text-xs text-destructive mt-1">
            {state.error}
          </p>
        )}
      </div>
    )
  }

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        onChange={handleChange}
        disabled={disabled || state.uploading}
        className="hidden"
      />
      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={() => inputRef.current?.click()}
        disabled={disabled || state.uploading}
      >
        {state.uploading ? (
          <>
            <span className="animate-spin mr-2">…</span>
            Uploading…
          </>
        ) : (
          <>
            <Upload className="h-4 w-4 mr-2" />
            {label}
          </>
        )}
      </Button>
      {state.error && (
        <p role="alert" className="text-xs text-destructive mt-1">
          {state.error}
        </p>
      )}
    </div>
  )
}

interface DecodedInitialFinish {
  clockTime: string
  dayOffset: number
  elapsedHours: string
  elapsedMinutes: string
}

function decodeInitialFinish(
  finishTime: string | null,
  startTime: string | null,
  dayOptionCount: number
): DecodedInitialFinish {
  if (!finishTime) {
    return { clockTime: '', dayOffset: 0, elapsedHours: '', elapsedMinutes: '' }
  }
  const [rawHours, rawMinutes] = finishTime.split(':')
  const elapsedHours = rawHours || ''
  const elapsedMinutes = rawMinutes || ''

  if (!startTime) {
    return { clockTime: '', dayOffset: 0, elapsedHours, elapsedMinutes }
  }
  const [sh, sm] = startTime.split(':').map(Number)
  const eh = parseInt(rawHours || '0', 10)
  const em = parseInt(rawMinutes || '0', 10)
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) {
    return { clockTime: '', dayOffset: 0, elapsedHours, elapsedMinutes }
  }
  const totalFinishMin = sh * 60 + sm + eh * 60 + em
  const dayOffset = Math.min(
    Math.max(0, dayOptionCount - 1),
    Math.floor(totalFinishMin / (24 * 60))
  )
  const minOnDay = totalFinishMin - dayOffset * 24 * 60
  const ch = Math.floor(minOnDay / 60)
  const cm = minOnDay % 60
  const clockTime = `${String(ch).padStart(2, '0')}:${String(cm).padStart(2, '0')}`
  return { clockTime, dayOffset, elapsedHours, elapsedMinutes }
}
