import { describe, it, expect } from 'vitest'
import {
  clubLabel,
  validateExternalResult,
  type ExternalResultInput,
} from '@/lib/external-results/types'

const TODAY = '2026-06-15'
const ride = (over: Partial<ExternalResultInput> = {}): ExternalResultInput => ({
  rideDate: '2026-03-14',
  organizer: ' Randonneurs USA ',
  region: ' FL: Southern ',
  eventName: ' Okeechobee 600K ',
  eventType: 'brevet',
  distanceKm: 600,
  finishTime: '38:06',
  homologationNumber: ' 176454 ',
  ...over,
})
const errorOf = (over: Partial<ExternalResultInput>) => {
  const result = validateExternalResult(ride(over), TODAY)
  return result.ok ? null : result.error
}

describe('validateExternalResult', () => {
  it('trims text and turns the time into an interval', () => {
    expect(validateExternalResult(ride(), TODAY)).toEqual({
      ok: true,
      value: {
        ride_date: '2026-03-14',
        organizer: 'Randonneurs USA',
        region: 'FL: Southern',
        event_name: 'Okeechobee 600K',
        event_type: 'brevet',
        distance_km: 600,
        finish_time: '38:06:00',
        homologation_number: '176454',
      },
    })
  })

  it('stores blanks as null', () => {
    const result = validateExternalResult(
      ride({ region: ' ', finishTime: '', homologationNumber: null }),
      TODAY
    )
    expect(result).toMatchObject({
      ok: true,
      value: { region: null, finish_time: null, homologation_number: null },
    })
  })

  it('accepts a ride dated today and a time past 99 hours', () => {
    expect(errorOf({ rideDate: TODAY, finishTime: '116:40' })).toBeNull()
  })

  it.each([
    [{ rideDate: '2026-06-16' }, 'The ride date is in the future'],
    [{ rideDate: '2026-02-30' }, 'Enter the ride date'],
    [{ rideDate: '14/03/2026' }, 'Enter the ride date'],
    [{ organizer: '  ' }, 'Enter the organizing club'],
    [{ eventName: '' }, 'Enter the event name'],
    [{ eventName: 'x'.repeat(161) }, 'The event name is too long'],
    [{ eventType: 'other' as never }, 'Choose an event type'],
    [{ distanceKm: 0 }, 'Enter the distance in whole km, 1 to 5000'],
    [{ distanceKm: 200.5 }, 'Enter the distance in whole km, 1 to 5000'],
    [{ distanceKm: NaN }, 'Enter the distance in whole km, 1 to 5000'],
    [{ finishTime: '13h20' }, 'Enter the finish time as H:MM'],
    [{ finishTime: '13:75' }, 'Enter the finish time as H:MM'],
    [{ finishTime: '0:00' }, 'Enter the finish time'],
    [{ finishTime: '720:00' }, 'The finish time is too long'],
    [{ homologationNumber: 'x'.repeat(41) }, 'The certificate number is too long'],
  ])('rejects %o', (over, message) => {
    expect(errorOf(over)).toBe(message)
  })
})

describe('clubLabel', () => {
  it('joins the club and region, or gives the club alone', () => {
    expect(clubLabel('Randonneurs USA', 'FL: Southern')).toBe('Randonneurs USA · FL: Southern')
    expect(clubLabel('Randonneurs USA', null)).toBe('Randonneurs USA')
  })
})
