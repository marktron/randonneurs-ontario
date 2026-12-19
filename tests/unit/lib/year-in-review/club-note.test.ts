import { afterEach, describe, expect, it, vi } from 'vitest'

const mockRead = vi.fn()
vi.mock('fs', () => ({
  default: { readFileSync: (...args: unknown[]) => mockRead(...args) },
  readFileSync: (...args: unknown[]) => mockRead(...args),
}))

import { getClubNote } from '@/lib/year-in-review/club-note'

describe('getClubNote', () => {
  afterEach(() => {
    mockRead.mockReset()
    vi.unstubAllEnvs()
  })

  it("reads the season's file and drops the frontmatter", () => {
    mockRead.mockReturnValue('---\ntitle: x\n---\n\nA wet spring.\n')
    expect(getClubNote(2025)).toBe('A wet spring.')
    expect(String(mockRead.mock.calls[0][0])).toMatch(/content\/year-in-review\/2025\.md$/)
  })

  it('is null when the season has no file', () => {
    mockRead.mockImplementation(() => {
      throw new Error('ENOENT')
    })
    expect(getClubNote(2025)).toBeNull()
  })

  it('is null for an empty file', () => {
    mockRead.mockReturnValue('---\ndraft: false\n---\n\n  \n')
    expect(getClubNote(2025)).toBeNull()
  })

  it('hides a draft in production and shows it elsewhere', () => {
    mockRead.mockReturnValue('---\ndraft: true\n---\n\nNot finished.\n')
    vi.stubEnv('NODE_ENV', 'production')
    expect(getClubNote(2025)).toBeNull()
    vi.stubEnv('NODE_ENV', 'development')
    expect(getClubNote(2025)).toBe('Not finished.')
  })

  it('reads nothing for a year that is not a whole number', () => {
    expect(getClubNote(2025.5)).toBeNull()
    expect(mockRead).not.toHaveBeenCalled()
  })
})
