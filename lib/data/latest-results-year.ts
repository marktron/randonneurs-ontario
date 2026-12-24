import { getAvailableYears, getChapterResults } from '@/lib/data/results'
import { isFinishedResultTime } from '@/lib/utils'

/**
 * The newest year in which a results chapter has at least one finish.
 *
 * getAvailableYears lists every year that has an event, and an event is on the
 * calendar months before it is ridden, so each year is checked for a finished
 * result, newest first. Both reads are the cached ones the results pages use,
 * and the first year almost always qualifies.
 */
export async function getLatestResultsYear(urlSlug: string): Promise<number | null> {
  const years = await getAvailableYears(urlSlug)

  for (const year of years) {
    const events = await getChapterResults(urlSlug, year)
    const hasFinish = events.some((event) =>
      [...event.riders, ...(event.teams ?? []).flatMap((team) => team.riders)].some((rider) =>
        isFinishedResultTime(rider.time)
      )
    )
    if (hasFinish) return year
  }

  return null
}
