/**
 * Client-safe navigation resolution module.
 *
 * Imports content/navigation.json as a JSON module (resolved at build time)
 * so it works in both server and client component bundles -- no `fs` needed.
 *
 * The template-expansion helpers (expandItem, resolveHref, getTemplateVariables)
 * live here and are re-exported so lib/content.ts can reuse them for the
 * server-side getNavigation() without duplicating logic.
 */

import navigationJson from '@/content/navigation.json'
import type { NavigationConfig, NavigationConfigRaw, NavItem, NavItemRaw } from '@/types/navigation'
import { getAllChapterSlugs, getChapterInfo } from '@/lib/chapter-config'
import { getCurrentSeasonLabel } from '@/lib/season'

// ---------------------------------------------------------------------------
// Chapter list (sorted by name, computed once at module load)
// ---------------------------------------------------------------------------

const chapters = getAllChapterSlugs()
  .map((slug) => ({ slug, name: getChapterInfo(slug)?.name ?? slug }))
  .sort((a, b) => a.name.localeCompare(b.name))

// ---------------------------------------------------------------------------
// Template variable resolution
// ---------------------------------------------------------------------------

/**
 * Month (1-12) from which a PBP year's own results page is linked. PBP runs
 * in late August and the club enters results afterwards; until then the link
 * stays on the previous edition so it never lands on an empty page.
 */
const PBP_RESULTS_FROM_MONTH = 10

/**
 * The most recent Paris-Brest-Paris edition whose results should be linked.
 * PBP is held every four years (2019, 2023, 2027, ...).
 */
export function latestPbpYear(now: Date = new Date()): number {
  const year = now.getUTCFullYear()
  const month = now.getUTCMonth() + 1
  const edition = year - ((((year - 3) % 4) + 4) % 4)
  return edition === year && month < PBP_RESULTS_FROM_MONTH ? edition - 4 : edition
}

export function getTemplateVariables(): Record<string, string> {
  const currentSeason = getCurrentSeasonLabel()
  const pbpYear = latestPbpYear()
  const graniteAnvilYear = 2025

  return {
    season: currentSeason,
    pbpYear: String(pbpYear),
    graniteAnvilYear: String(graniteAnvilYear),
    slackInvite: process.env.NEXT_PUBLIC_SLACK_INVITE_URL ?? '',
  }
}

export function resolveHref(href: string, variables: Record<string, string>): string {
  return href.replace(/\{\{([\w-]+)\}\}/g, (_, key) => variables[key] ?? `{{${key}}}`)
}

export function expandItem(item: NavItemRaw, variables: Record<string, string>): NavItem[] {
  if (item.separator) return [{ label: '', separator: true }]
  if (item.type === 'heading') return [{ label: item.label ?? '', type: 'heading' }]

  if (item.template === 'chapters') {
    return chapters.map(({ slug, name }) => {
      const chapterVars = {
        ...variables,
        chapter: name,
        'chapter-slug': slug,
      }
      return {
        label: name,
        href: resolveHref(item.href ?? '', chapterVars),
      }
    })
  }

  const resolved: NavItem = { label: item.label ?? '' }
  if (item.href) {
    resolved.href = resolveHref(item.href, variables)
    // A link whose variable resolved to nothing (e.g. {{slackInvite}} with the
    // env var unset) would render as a dead link, so hide it instead.
    if (resolved.href.trim() === '') return []
  }
  // Also derive `external` from the resolved href: the admin editor recomputes
  // the flag from the raw href on save, which drops it for templated links.
  if (item.external || /^https?:\/\//.test(resolved.href ?? '')) resolved.external = true
  if (item.style) resolved.style = item.style
  if (item.children) {
    resolved.children = item.children.flatMap((child) => expandItem(child, variables))
  }

  return [resolved]
}

// ---------------------------------------------------------------------------
// Resolve navigation from the statically imported JSON
// ---------------------------------------------------------------------------

const FALLBACK_NAV: NavigationConfig = {
  items: [{ label: 'Home', href: '/' }],
}

/**
 * Resolve the navigation config using the build-time JSON import.
 * Safe for use in client components (no fs dependency).
 */
export function getResolvedNavigation(): NavigationConfig {
  try {
    const config = navigationJson as NavigationConfigRaw
    const variables = getTemplateVariables()

    return {
      items: config.items.flatMap((item) => expandItem(item, variables)),
    }
  } catch {
    return FALLBACK_NAV
  }
}
