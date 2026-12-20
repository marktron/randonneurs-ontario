'use client'

import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { rehypeTableLabels } from '@/lib/rehype-table-labels'

interface MarkdownContentProps {
  content: string
  /**
   * Responsive tables for content pages. On desktop (lg and up) a table
   * breaks out of the reading column: it grows to fit its content, centred
   * on the column, up to max-w-6xl or the viewport, while body text keeps
   * its line length. Below lg each row becomes a stacked card of
   * label/value pairs (`.table-cards` in globals.css). Only for layouts
   * where the column is centred in the page with free space either side,
   * so it is off by default and other tables keep the plain scroll wrapper.
   */
  wideTables?: boolean
}

// The table is sized and centred itself, so the wrapper stays in the column
// and narrow tables still fill it (min-w-full). Below lg, table-cards stacks
// each row, so nothing needs to scroll.
const WIDE_WRAPPER = 'overflow-x-auto lg:overflow-x-visible'
const WIDE_TABLE =
  'table-cards lg:relative lg:left-1/2 lg:w-max lg:min-w-full lg:max-w-[min(72rem,calc(100vw-3rem))] lg:-translate-x-1/2'

export function MarkdownContent({ content, wideTables = false }: MarkdownContentProps) {
  return (
    <div className="prose prose-lg prose-editorial max-w-none prose-headings:font-serif prose-headings:tracking-tight prose-a:underline-offset-4 prose-a:decoration-border prose-a:hover:text-primary prose-a:hover:decoration-primary">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={wideTables ? [rehypeTableLabels] : undefined}
        components={{
          table: ({ children }) => (
            <div className={wideTables ? WIDE_WRAPPER : 'overflow-x-auto'}>
              <table className={wideTables ? WIDE_TABLE : undefined}>{children}</table>
            </div>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}
