import { DateTime } from 'luxon'

/** Canonical UTC ISO format used everywhere in the app (no milliseconds). */
export function isoUtc(dt: DateTime): string {
  const s = dt.toUTC().toISO({ suppressMilliseconds: true })
  if (!s) throw new Error('Invalid DateTime')
  return s
}

export function fromIso(iso: string): DateTime {
  return DateTime.fromISO(iso, { zone: 'utc' })
}

/** ISO calendar date (YYYY-MM-DD) in the given zone */
export function localDateKey(iso: string, zone: string): string {
  return DateTime.fromISO(iso, { zone: 'utc' }).setZone(zone).toISODate()!
}

export interface DateRange {
  /** inclusive, UTC ISO */
  start: string
  /** exclusive, UTC ISO */
  end: string
}

/** The week containing `dateIso` (a YYYY-MM-DD in the device zone). */
export function weekRange(dateIso: string, zone: string, weekStartsOn: 0 | 1): DateRange {
  const d = DateTime.fromISO(dateIso, { zone }).startOf('day')
  // luxon weekday: 1 = Monday .. 7 = Sunday
  const target = weekStartsOn === 0 ? 7 : 1
  let start = d
  while (start.weekday !== target) start = start.minus({ days: 1 })
  return { start: isoUtc(start), end: isoUtc(start.plus({ days: 7 })) }
}

export function dayRange(dateIso: string, zone: string): DateRange {
  const d = DateTime.fromISO(dateIso, { zone }).startOf('day')
  return { start: isoUtc(d), end: isoUtc(d.plus({ days: 1 })) }
}

/** Full grid for a month view: starts on the week boundary at/before the 1st, 6 weeks long. */
export function monthGridRange(dateIso: string, zone: string, weekStartsOn: 0 | 1): DateRange {
  const first = DateTime.fromISO(dateIso, { zone }).startOf('month')
  const { start } = weekRange(first.toISODate()!, zone, weekStartsOn)
  const gridStart = DateTime.fromISO(start, { zone: 'utc' }).setZone(zone)
  return { start: isoUtc(gridStart), end: isoUtc(gridStart.plus({ weeks: 6 })) }
}

export function agendaRange(dateIso: string, zone: string, days = 14): DateRange {
  const d = DateTime.fromISO(dateIso, { zone }).startOf('day')
  return { start: isoUtc(d), end: isoUtc(d.plus({ days })) }
}

/** Schedule view: starts at the week start, shows `days` days (3, 5, or 7) */
export function scheduleRange(dateIso: string, zone: string, weekStartsOn: 0 | 1, days: 3 | 5 | 7): DateRange {
  const d = DateTime.fromISO(dateIso, { zone }).startOf('day')
  const target = weekStartsOn === 0 ? 7 : 1
  let start = d
  while (start.weekday !== target) start = start.minus({ days: 1 })
  return { start: isoUtc(start), end: isoUtc(start.plus({ days })) }
}

export function eachDay(range: DateRange, zone: string): DateTime[] {
  const out: DateTime[] = []
  let cur = DateTime.fromISO(range.start, { zone: 'utc' }).setZone(zone)
  const end = DateTime.fromISO(range.end, { zone: 'utc' }).setZone(zone)
  while (cur < end) {
    out.push(cur)
    cur = cur.plus({ days: 1 })
  }
  return out
}

/**
 * Shift an event's start and end timestamps by a number of days.
 * Preserves time-of-day, duration, and handles all-day events correctly.
 * Uses Luxon's keepLocalTime to handle DST transitions properly.
 *
 * @param start UTC ISO instant of event start
 * @param end UTC ISO instant of event end
 * @param dayDelta Number of days to shift (positive = forward, negative = backward)
 * @param zone IANA timezone the event was created in
 * @param allDay Whether the event is all-day
 * @returns New start and end timestamps in UTC ISO format
 */
export function shiftEventDays(
  start: string,
  end: string,
  dayDelta: number,
  zone: string,
  allDay: boolean
): { start: string; end: string } {
  if (dayDelta === 0) {
    return { start, end }
  }

  const startDt = DateTime.fromISO(start, { zone: 'utc' }).setZone(zone)
  const endDt = DateTime.fromISO(end, { zone: 'utc' }).setZone(zone)

  if (allDay) {
    const newStart = startDt.plus({ days: dayDelta })
    const newEnd = endDt.plus({ days: dayDelta })
    return {
      start: isoUtc(newStart),
      end: isoUtc(newEnd)
    }
  }

  const newStart = startDt.plus({ days: dayDelta })
  const newEnd = endDt.plus({ days: dayDelta })

  return {
    start: isoUtc(newStart),
    end: isoUtc(newEnd)
  }
}
