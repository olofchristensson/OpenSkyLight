import { describe, it, expect } from 'vitest'
import { shiftEventDays } from '@shared/dates'

describe('shiftEventDays', () => {
  describe('timed events', () => {
    it('shifts a timed event forward by 1 day', () => {
      const result = shiftEventDays(
        '2024-03-15T14:00:00Z',
        '2024-03-15T15:00:00Z',
        1,
        'America/New_York',
        false
      )
      expect(result.start).toBe('2024-03-16T14:00:00Z')
      expect(result.end).toBe('2024-03-16T15:00:00Z')
    })

    it('shifts a timed event backward by 2 days', () => {
      const result = shiftEventDays(
        '2024-03-15T14:00:00Z',
        '2024-03-15T15:00:00Z',
        -2,
        'America/New_York',
        false
      )
      expect(result.start).toBe('2024-03-13T14:00:00Z')
      expect(result.end).toBe('2024-03-13T15:00:00Z')
    })

    it('preserves event duration', () => {
      const result = shiftEventDays(
        '2024-03-15T10:00:00Z',
        '2024-03-15T12:30:00Z',
        3,
        'America/New_York',
        false
      )
      const startMs = new Date(result.start).getTime()
      const endMs = new Date(result.end).getTime()
      const durationMinutes = (endMs - startMs) / (1000 * 60)
      expect(durationMinutes).toBe(150)
    })
  })

  describe('all-day events', () => {
    it('shifts a single-day all-day event', () => {
      const result = shiftEventDays(
        '2024-03-15T00:00:00Z',
        '2024-03-16T00:00:00Z',
        2,
        'America/New_York',
        true
      )
      expect(result.start).toBe('2024-03-17T00:00:00Z')
      expect(result.end).toBe('2024-03-18T00:00:00Z')
    })

    it('shifts a multi-day all-day event', () => {
      const result = shiftEventDays(
        '2024-03-15T00:00:00Z',
        '2024-03-18T00:00:00Z',
        1,
        'America/New_York',
        true
      )
      expect(result.start).toBe('2024-03-16T00:00:00Z')
      expect(result.end).toBe('2024-03-19T00:00:00Z')
    })
  })

  describe('same-day no-op', () => {
    it('returns unchanged timestamps when dayDelta is 0', () => {
      const start = '2024-03-15T14:00:00Z'
      const end = '2024-03-15T15:00:00Z'
      const result = shiftEventDays(start, end, 0, 'America/New_York', false)
      expect(result.start).toBe(start)
      expect(result.end).toBe(end)
    })

    it('returns unchanged all-day timestamps when dayDelta is 0', () => {
      const start = '2024-03-15T00:00:00Z'
      const end = '2024-03-16T00:00:00Z'
      const result = shiftEventDays(start, end, 0, 'America/New_York', true)
      expect(result.start).toBe(start)
      expect(result.end).toBe(end)
    })
  })

  describe('DST transitions', () => {
    it('handles spring forward (March US DST) correctly for timed events', () => {
      const result = shiftEventDays(
        '2024-03-09T17:00:00Z',
        '2024-03-09T18:00:00Z',
        1,
        'America/New_York',
        false
      )
      expect(result.start).toBe('2024-03-10T16:00:00Z')
      expect(result.end).toBe('2024-03-10T17:00:00Z')
    })

    it('handles fall back (November US DST) correctly for timed events', () => {
      const result = shiftEventDays(
        '2024-11-02T16:00:00Z',
        '2024-11-02T17:00:00Z',
        1,
        'America/New_York',
        false
      )
      expect(result.start).toBe('2024-11-03T17:00:00Z')
      expect(result.end).toBe('2024-11-03T18:00:00Z')
    })

    it('handles European DST (March) correctly', () => {
      const result = shiftEventDays(
        '2024-03-30T12:00:00Z',
        '2024-03-30T13:00:00Z',
        1,
        'Europe/Stockholm',
        false
      )
      expect(result.start).toBe('2024-03-31T11:00:00Z')
      expect(result.end).toBe('2024-03-31T12:00:00Z')
    })
  })

  describe('timezone handling', () => {
    it('works correctly with UTC timezone', () => {
      const result = shiftEventDays(
        '2024-03-15T14:00:00Z',
        '2024-03-15T15:00:00Z',
        1,
        'UTC',
        false
      )
      expect(result.start).toBe('2024-03-16T14:00:00Z')
      expect(result.end).toBe('2024-03-16T15:00:00Z')
    })

    it('works correctly with Pacific timezone', () => {
      const result = shiftEventDays(
        '2024-03-15T20:00:00Z',
        '2024-03-15T21:00:00Z',
        1,
        'America/Los_Angeles',
        false
      )
      expect(result.start).toBe('2024-03-16T20:00:00Z')
      expect(result.end).toBe('2024-03-16T21:00:00Z')
    })
  })

  describe('edge cases', () => {
    it('handles shifting across month boundary', () => {
      const result = shiftEventDays(
        '2024-03-31T14:00:00Z',
        '2024-03-31T15:00:00Z',
        1,
        'America/New_York',
        false
      )
      expect(result.start).toBe('2024-04-01T14:00:00Z')
      expect(result.end).toBe('2024-04-01T15:00:00Z')
    })

    it('handles shifting across year boundary', () => {
      const result = shiftEventDays(
        '2024-12-31T14:00:00Z',
        '2024-12-31T15:00:00Z',
        1,
        'America/New_York',
        false
      )
      expect(result.start).toBe('2025-01-01T14:00:00Z')
      expect(result.end).toBe('2025-01-01T15:00:00Z')
    })

    it('handles large day deltas', () => {
      const result = shiftEventDays(
        '2024-03-15T14:00:00Z',
        '2024-03-15T15:00:00Z',
        30,
        'America/New_York',
        false
      )
      expect(result.start).toBe('2024-04-14T14:00:00Z')
      expect(result.end).toBe('2024-04-14T15:00:00Z')
    })

    it('handles negative large day deltas', () => {
      const result = shiftEventDays(
        '2024-03-15T14:00:00Z',
        '2024-03-15T15:00:00Z',
        -30,
        'America/New_York',
        false
      )
      expect(result.start).toBe('2024-02-14T15:00:00Z')
      expect(result.end).toBe('2024-02-14T16:00:00Z')
    })
  })
})
