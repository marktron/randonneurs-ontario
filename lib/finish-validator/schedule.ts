/**
 * Schedules a track check to run after the response, so a rider's submission
 * does not wait on the file download, RideWithGPS or the check itself.
 * Server only; mirrors `lib/route-geometry/schedule.ts`.
 */
import { after } from 'next/server'
import { logError } from '@/lib/errors'
import { checkResultTrack } from './check-result'

/**
 * Never throws and never affects the caller's result. `after()` is best
 * effort: a check that is lost (a timeout, a restart) leaves no row, and the
 * organizer's "Check track" button runs it again.
 */
export function scheduleResultTrackCheck(resultId: string): void {
  try {
    after(async () => {
      // checkResultTrack reports its own failures; this guards the unexpected.
      try {
        await checkResultTrack(resultId)
      } catch (err) {
        logError(err, { operation: 'scheduleResultTrackCheck', context: { resultId } })
      }
    })
  } catch (err) {
    logError(err, { operation: 'scheduleResultTrackCheck', skipSentry: true })
  }
}
