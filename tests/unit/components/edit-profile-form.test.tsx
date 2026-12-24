/**
 * @vitest-environment happy-dom
 */

import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { EditProfileForm } from '@/components/admin/edit-profile-form'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))

vi.mock('@/lib/actions/auth', () => ({
  updateProfile: vi.fn(),
}))

const chapters = [
  { id: 'c-1', name: 'Toronto', slug: 'toronto' },
  { id: 'c-2', name: 'Huron', slug: 'huron' },
]

describe('EditProfileForm chapter field', () => {
  it('lets an admin pick a default chapter', () => {
    render(
      <EditProfileForm
        initialName="Ann"
        initialPhone={null}
        initialChapterId="c-1"
        chapters={chapters}
      />
    )

    expect(screen.getByText('Default Chapter')).toBeInTheDocument()
    expect(screen.getByRole('combobox')).not.toBeDisabled()
    expect(screen.queryByTestId('chapter-locked-note')).not.toBeInTheDocument()
  })

  it('shows a chapter admin their chapter as fixed, with who can change it', () => {
    render(
      <EditProfileForm
        initialName="Ann"
        initialPhone={null}
        initialChapterId="c-1"
        chapters={chapters}
        chapterLocked
      />
    )

    expect(screen.queryByText('Default Chapter')).not.toBeInTheDocument()
    expect(screen.getByRole('combobox')).toBeDisabled()
    expect(screen.getByTestId('chapter-locked-note')).toHaveTextContent('set by a super admin')
  })
})
