/**
 * The club's written note for one season, shown in the club panel above a
 * rider's year in review page. One Markdown file per season at
 * `content/year-in-review/<year>.md`, the same text for every rider.
 *
 * No file, or an empty one, means no note. A file whose frontmatter sets
 * `draft: true` shows in development only, as `content/pages` drafts do, so
 * unfinished text cannot reach riders.
 */
import fs from 'fs'
import path from 'path'
import matter from 'gray-matter'

const noteDirectory = path.join(process.cwd(), 'content/year-in-review')

export function getClubNote(year: number): string | null {
  // `year` is a validated season number, so the path cannot leave the directory.
  if (!Number.isInteger(year)) return null
  try {
    const file = fs.readFileSync(path.join(noteDirectory, `${year}.md`), 'utf8')
    const { data, content } = matter(file)
    if (data.draft === true && process.env.NODE_ENV === 'production') return null
    return content.trim() || null
  } catch {
    return null
  }
}
