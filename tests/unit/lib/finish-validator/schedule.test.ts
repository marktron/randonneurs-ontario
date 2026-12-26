import { describe, it, expect, vi, beforeEach } from 'vitest'

const afterCallbacks: (() => unknown)[] = []
const mockAfter = vi.fn((callback: () => unknown) => {
  afterCallbacks.push(callback)
})
vi.mock('next/server', () => ({ after: (callback: () => unknown) => mockAfter(callback) }))

const mockCheckResultTrack = vi.fn()
vi.mock('@/lib/finish-validator/check-result', () => ({
  checkResultTrack: (...args: unknown[]) => mockCheckResultTrack(...args),
}))

const mockLogError = vi.fn()
vi.mock('@/lib/errors', () => ({ logError: (...args: unknown[]) => mockLogError(...args) }))

import { scheduleResultTrackCheck } from '@/lib/finish-validator/schedule'

beforeEach(() => {
  vi.clearAllMocks()
  afterCallbacks.length = 0
  mockCheckResultTrack.mockResolvedValue({ ok: true })
})

describe('scheduleResultTrackCheck', () => {
  it('runs the check after the response, not before', async () => {
    scheduleResultTrackCheck('result-1')

    expect(mockAfter).toHaveBeenCalledTimes(1)
    expect(mockCheckResultTrack).not.toHaveBeenCalled()

    await afterCallbacks[0]()

    expect(mockCheckResultTrack).toHaveBeenCalledWith('result-1')
  })

  it('swallows a check that throws, so the response is never affected', async () => {
    mockCheckResultTrack.mockRejectedValue(new Error('boom'))
    scheduleResultTrackCheck('result-1')

    await expect(afterCallbacks[0]()).resolves.toBeUndefined()

    expect(mockLogError).toHaveBeenCalled()
  })

  it('does not throw when there is no request to run after', () => {
    mockAfter.mockImplementationOnce(() => {
      throw new Error('`after` was called outside a request scope')
    })

    expect(() => scheduleResultTrackCheck('result-1')).not.toThrow()
    expect(mockLogError).toHaveBeenCalled()
  })
})
