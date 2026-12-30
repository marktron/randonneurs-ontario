/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/actions/external-results', () => ({
  createExternalResult: vi.fn(),
  updateExternalResult: vi.fn(),
  deleteExternalResult: vi.fn(),
  previewRusaImport: vi.fn(),
  importExternalResults: vi.fn(),
}))

import { ExternalResultsManager } from '@/components/admin/external-results-manager'

describe('ExternalResultsManager', () => {
  it('offers add and import, and says so when a rider has no rides', () => {
    render(<ExternalResultsManager riderId="r1" riderName="Jane Doe" results={[]} />)
    expect(screen.getByText('No rides with other clubs recorded.')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Add ride/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Import from RUSA/ })).toBeTruthy()
  })

  // A failed read must not look like an empty history: an admin would enter
  // the rides again, and rides without a certificate number can be duplicated.
  it('reports a failed load instead of an empty list, with no way to add or import', () => {
    render(<ExternalResultsManager riderId="r1" riderName="Jane Doe" results={[]} loadFailed />)
    expect(screen.getByRole('alert').textContent).toMatch(/Could not load/)
    expect(screen.queryByText('No rides with other clubs recorded.')).toBeNull()
    expect(screen.queryByRole('button', { name: /Add ride/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Import from RUSA/ })).toBeNull()
  })
})
