import { NextResponse, type NextRequest } from 'next/server'
import { getChapterMeta } from '@/lib/data/results'
import { getLatestResultsYear } from '@/lib/data/latest-results-year'

/**
 * /results/latest/{chapter} redirects to the newest year that has results.
 *
 * The nav links here for Paris-Brest-Paris, which runs every four years: a
 * year computed from the date points at an empty page for the months between
 * January and the event. The nav is rendered inside client components, so it
 * cannot look the year up itself.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ chapter: string }> }
) {
  const { chapter } = await params

  if (!getChapterMeta(chapter)) {
    return new NextResponse('Not found', { status: 404 })
  }

  const year = await getLatestResultsYear(chapter)
  const target = year ? `/results/${year}/${chapter}` : '/results'

  // Temporary: the target moves when a new year gets results.
  return NextResponse.redirect(new URL(target, request.url), 307)
}
