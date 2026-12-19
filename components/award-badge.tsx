import { cn } from '@/lib/utils'
import { devData } from '@/lib/dev-data'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

const colorClassesMap = {
  'Completed Devil Week': 'bg-red-200 dark:bg-red-800 text-red-800 dark:text-red-200',
  'First Brevet': 'bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200',
  'Super Randonneur': 'bg-amber-200 dark:bg-amber-800 text-amber-800 dark:text-amber-200',
  'Ontario Rover': 'bg-lime-200 dark:bg-lime-800 text-lime-800 dark:text-lime-200',
  'Ontario Explorer': 'bg-orange-200 dark:bg-orange-800 text-orange-800 dark:text-orange-200',
  'O-5000': 'bg-cyan-200 dark:bg-cyan-800 text-cyan-800 dark:text-cyan-200',
  'O-12': 'bg-violet-200 dark:bg-violet-800 text-violet-800 dark:text-violet-200',
  'Paris-Brest-Paris': 'bg-blue-200 dark:bg-blue-800 text-blue-800 dark:text-blue-200',
  'Granite Anvil': 'bg-fuchsia-200 dark:bg-fuchsia-800 text-fuchsia-800 dark:text-fuchsia-200',
  'Course Record': 'bg-linear-to-tr from-amber-600 to-yellow-500 text-amber-950',
  'Ontario Rouleur': 'bg-sky-200 dark:bg-sky-800 text-sky-800 dark:text-sky-200',
  'Randonneur 5000': 'bg-teal-200 dark:bg-teal-800 text-teal-800 dark:text-teal-200',
  'Randonneur 10000': 'bg-purple-200 dark:bg-purple-800 text-purple-800 dark:text-purple-200',
  // Banquet awards (voted on by members) share one colour
  'Mike Barry/Jock Wadley Award':
    'bg-emerald-200 dark:bg-emerald-800 text-emerald-800 dark:text-emerald-200',
  'Beryl Burton Award': 'bg-emerald-200 dark:bg-emerald-800 text-emerald-800 dark:text-emerald-200',
  'Coronation Cup': 'bg-emerald-200 dark:bg-emerald-800 text-emerald-800 dark:text-emerald-200',
  'Jim Griffin Rookie of the Year':
    'bg-emerald-200 dark:bg-emerald-800 text-emerald-800 dark:text-emerald-200',
  'Organiser of the Year':
    'bg-emerald-200 dark:bg-emerald-800 text-emerald-800 dark:text-emerald-200',
  'Outstanding Performance on a Brevet':
    'bg-emerald-200 dark:bg-emerald-800 text-emerald-800 dark:text-emerald-200',
  'Dan Herbert Award': 'bg-emerald-200 dark:bg-emerald-800 text-emerald-800 dark:text-emerald-200',
  'Half Wheel Award': 'bg-emerald-200 dark:bg-emerald-800 text-emerald-800 dark:text-emerald-200',
  'Special Recognition Award':
    'bg-emerald-200 dark:bg-emerald-800 text-emerald-800 dark:text-emerald-200',
  default: 'bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200',
} as const

const defaultDescriptions: Record<string, string> = {
  'Completed Devil Week': "Rode a 200, 300, 400, and 600km brevet during the club's Devil Week.",
  'First Brevet': 'Rode their first brevet with Randonneurs Ontario.',
  'Super Randonneur': 'Completed a 200, 300, 400, and 600 km brevet in the same season.',
  'Ontario Rover': 'Accumulate 1200 km of Permanents with at least two being 300 km or more.',
  'Ontario Explorer': 'Completed at least one brevet in every chapter during a calendar year.',
  'O-5000': 'Completed at least 5000 km of sanctioned events in a calendar year.',
  'O-12': 'Completed a club-sanctioned 200+ km event for 12 consecutive months.',
  'Ontario Rouleur': 'Completed 4 populaires, a 200 km brevet, and an Audax-style ride.',
  'Paris-Brest-Paris': 'Completed Paris-Brest-Paris',
  'Course Record': 'Fastest recorded time for this route',
  'Granite Anvil': 'Completed the Granite Anvil 1200km brevet',
  'Randonneur 5000':
    'Awarded by ACP to recognize finishing ACP and Randonneurs Mondiaux events totaling at least 5000 km within a four-year period.',
  'Randonneur 10000':
    'Awarded by ACP to recognize finishing ACP and Randonneurs Mondiaux events totaling at least 10000 km within a six-year period.',
  'Mike Barry/Jock Wadley Award':
    "Voted the club's outstanding rider of the year at the members' banquet.",
  'Beryl Burton Award': "Voted the club's best female rider of the year at the members' banquet.",
  'Coronation Cup': "Voted the club's most improved rider of the year at the members' banquet.",
  'Jim Griffin Rookie of the Year': "Voted the club's rookie of the year at the members' banquet.",
  'Organiser of the Year':
    "Voted organiser of the year at the members' banquet for supporting club rides and riders.",
  'Outstanding Performance on a Brevet':
    'Showed fortitude, courage, or generosity on a brevet beyond what the ride normally asks.',
  'Dan Herbert Award': 'Made the club better by mentoring other members.',
  'Half Wheel Award': 'Kept forcing the pace on brevets all season.',
  'Special Recognition Award': 'Completed a ride in the award year worth remembering.',
}

export interface Award {
  id?: string
  title: string
  description?: string | null
}

interface AwardBadgeProps {
  award: Award
  className?: string
}

function getColorClasses(title: string): string {
  return colorClassesMap[title as keyof typeof colorClassesMap] || colorClassesMap.default
}

/**
 * The award's badge text colour as a class for plain text on a light page
 * (the year in review awards line), e.g. `text-amber-800` for Super
 * Randonneur. Taken from the badge classes so the two never drift apart.
 */
export function awardTextClass(title: string): string {
  return (
    getColorClasses(title)
      .split(' ')
      .find((c) => c.startsWith('text-')) ?? 'text-zinc-800'
  )
}

function getDescription(award: Award): string {
  return award.description || defaultDescriptions[award.title] || ''
}

export function AwardBadge({ award, className }: AwardBadgeProps) {
  const description = getDescription(award)

  const badge = (
    <span
      {...devData('awards', award.id)}
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
        getColorClasses(award.title),
        className
      )}
    >
      {award.title}
    </span>
  )

  if (!description) {
    return badge
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{badge}</TooltipTrigger>
      <TooltipContent>
        <p className="max-w-xs">{description}</p>
      </TooltipContent>
    </Tooltip>
  )
}

interface AwardBadgeListProps {
  awards: Award[]
  className?: string
}

export function AwardBadgeList({ awards, className }: AwardBadgeListProps) {
  if (awards.length === 0) return null

  return (
    <div className={cn('flex flex-wrap gap-1', className)}>
      {awards.map((award, index) => (
        <AwardBadge key={`${award.title}-${index}`} award={award} />
      ))}
    </div>
  )
}

export interface AwardCount {
  title: string
  description?: string | null
  count: number
}

interface AwardSummaryProps {
  awards: AwardCount[]
  className?: string
  prepend?: React.ReactNode
}

export function AwardSummary({ awards, className, prepend }: AwardSummaryProps) {
  if (awards.length === 0 && !prepend) return null

  return (
    <div className={cn('flex flex-wrap gap-2', className)}>
      {prepend}
      {awards.map((award) => {
        const description = getDescription(award)

        const badge = (
          <span
            key={award.title}
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
              getColorClasses(award.title)
            )}
          >
            {award.title}
            {award.count > 1 && <span className="opacity-75">× {award.count}</span>}
          </span>
        )

        if (!description) {
          return badge
        }

        return (
          <Tooltip key={award.title}>
            <TooltipTrigger asChild>{badge}</TooltipTrigger>
            <TooltipContent>
              <p className="max-w-xs">{description}</p>
            </TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}

/**
 * Aggregate awards from results into counts by title
 */
export function aggregateAwards(awards: Award[]): AwardCount[] {
  const countMap = new Map<string, { count: number; description: string | null }>()

  for (const award of awards) {
    const existing = countMap.get(award.title)
    if (existing) {
      existing.count++
    } else {
      countMap.set(award.title, {
        count: 1,
        description: award.description ?? null,
      })
    }
  }

  return Array.from(countMap.entries())
    .map(([title, { count, description }]) => ({
      title,
      description,
      count,
    }))
    .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title))
}
