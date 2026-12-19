/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ClubSeasonPanel } from '@/components/year-in-review/club-season-panel'

const totals = { distanceKm: 188732, riders: 173, rides: 589, events: 63, superRandonneurs: 32 }
const value = (label: string) =>
  screen.getByText(label, { selector: 'dt' }).parentElement?.querySelector('dd')?.textContent

describe('ClubSeasonPanel', () => {
  it('names the season and pairs each figure with its label', () => {
    render(<ClubSeasonPanel year={2025} note={null} totals={totals} />)
    expect(screen.getByRole('heading', { name: 'The club in 2025' })).toBeInTheDocument()
    expect(value('Ridden by the club')).toBe('188,732km')
    expect(value('Riders')).toBe('173')
    expect(value('Rides')).toBe('589')
    expect(value('Events')).toBe('63')
    expect(value('Super Randonneurs')).toBe('32')
  })

  it('is left out of the printed page', () => {
    render(<ClubSeasonPanel year={2025} note="A note." totals={totals} />)
    expect(screen.getByRole('region', { name: 'The club in 2025' })).toHaveClass('print:hidden')
  })

  it('renders the note as paragraphs with bold, italics and links', () => {
    render(
      <ClubSeasonPanel
        year={2025}
        note={'A **wet** _spring_.\n\nSee the [results](/results).'}
        totals={null}
      />
    )
    const panel = screen.getByRole('region', { name: 'The club in 2025' })
    expect(panel.querySelectorAll('p')).toHaveLength(2)
    expect(panel.querySelector('strong')).toHaveTextContent('wet')
    expect(panel.querySelector('em')).toHaveTextContent('spring')
    expect(screen.getByRole('link', { name: 'results' })).toHaveAttribute('href', '/results')
    expect(panel.querySelector('dl')).toBeNull()
  })

  it('keeps the words of a heading, list or image but not the element', () => {
    render(
      <ClubSeasonPanel
        year={2025}
        note={'# Big news\n\n- one\n\n![alt](/x.png)\n\n<script>bad()</script>'}
        totals={null}
      />
    )
    const panel = screen.getByRole('region', { name: 'The club in 2025' })
    expect(panel.querySelectorAll('h1, ul, li, img, script')).toHaveLength(0)
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    expect(panel).toHaveTextContent('Big news')
  })

  it('renders nothing with neither a note nor totals', () => {
    const { container } = render(<ClubSeasonPanel year={2025} note={null} totals={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})
