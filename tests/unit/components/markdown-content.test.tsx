/**
 * @vitest-environment happy-dom
 */

import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { MarkdownContent } from '@/components/markdown-content'

const TABLE_MD = `Intro paragraph.

| Number | Rider |
| --- | --- |
| 1059170 | Alasvand |
`

describe('MarkdownContent tables', () => {
  it('keeps tables inside a scrolling wrapper by default', () => {
    const { container } = render(<MarkdownContent content={TABLE_MD} />)
    const table = container.querySelector('table')!

    expect(table.parentElement!.className).toBe('overflow-x-auto')
    expect(table.className).toBe('')
    // No card labels: these tables stay plain tables at every width.
    expect(container.querySelector('td')!.hasAttribute('data-label')).toBe(false)
  })

  it('lets tables break out of the column on desktop when wideTables is set', () => {
    const { container } = render(<MarkdownContent content={TABLE_MD} wideTables />)
    const table = container.querySelector('table')!
    const wrapper = table.parentElement!

    // At lg the wrapper stops clipping the table.
    expect(wrapper.classList.contains('lg:overflow-x-visible')).toBe(true)
    // The table sizes to its content, never narrower than the column, capped at max-w-6xl / viewport.
    expect(table.classList.contains('lg:w-max')).toBe(true)
    expect(table.classList.contains('lg:min-w-full')).toBe(true)
    expect(table.className).toContain('lg:max-w-[min(72rem,calc(100vw-3rem))]')
  })

  it('labels each body cell with its column header for the mobile card layout', () => {
    const { container } = render(<MarkdownContent content={TABLE_MD} wideTables />)
    const table = container.querySelector('table')!

    expect(table.classList.contains('table-cards')).toBe(true)
    const cells = [...container.querySelectorAll('tbody td')]
    expect(cells.map((td) => td.getAttribute('data-label'))).toEqual(['Number', 'Rider'])
    expect(cells.map((td) => td.textContent)).toEqual(['1059170', 'Alasvand'])
    // Header cells are not labelled.
    expect(container.querySelector('th')!.hasAttribute('data-label')).toBe(false)
  })

  it('labels every row and uses the plain text of formatted headers', () => {
    const md = `| **Ride** | [Time](https://example.com) |
| --- | --- |
| A | 10:00 |
| B | 11:00 |
`
    const { container } = render(<MarkdownContent content={md} wideTables />)

    expect(
      [...container.querySelectorAll('tbody td')].map((td) => td.getAttribute('data-label'))
    ).toEqual(['Ride', 'Time', 'Ride', 'Time'])
  })

  it('does not widen anything other than tables', () => {
    const { container } = render(<MarkdownContent content={TABLE_MD} wideTables />)

    expect(container.querySelector('p')!.className).toBe('')
  })
})
