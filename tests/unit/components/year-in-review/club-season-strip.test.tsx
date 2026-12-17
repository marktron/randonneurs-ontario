/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ClubSeasonStrip } from '@/components/year-in-review/club-season-strip'

const totals = { distanceKm: 188732, riders: 173, rides: 589, events: 63, superRandonneurs: 32 }

describe('ClubSeasonStrip', () => {
  it('names the season and pairs each figure with its label', () => {
    render(<ClubSeasonStrip year={2025} totals={totals} />)
    expect(screen.getByRole('heading', { name: 'The club in 2025' })).toBeInTheDocument()
    const value = (label: string) =>
      screen.getByText(label, { selector: 'dt' }).parentElement?.querySelector('dd')?.textContent
    expect(value('Distance')).toBe('188,732 km')
    expect(value('Riders')).toBe('173')
    expect(value('Rides')).toBe('589')
    expect(value('Events')).toBe('63')
    expect(value('Super Randonneurs')).toBe('32')
  })

  it('is left out of the printed page', () => {
    render(<ClubSeasonStrip year={2025} totals={totals} />)
    expect(screen.getByRole('region', { name: 'The club in 2025' })).toHaveClass('print:hidden')
  })
})
