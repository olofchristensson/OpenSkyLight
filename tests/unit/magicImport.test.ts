import { describe, it, expect } from 'vitest'
import { parseTextLocally, parseIcsText, detectInputType } from '../../src/shared/magicImport'

describe('magicImport - detectInputType', () => {
  it('detects ICS calendar format', () => {
    const icsText = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
DTSTART:20240315T090000Z
DTEND:20240315T100000Z
SUMMARY:Team Meeting
END:VEVENT
END:VCALENDAR`
    expect(detectInputType(icsText)).toBe('ics')
  })

  it('detects schedule format with Swedish weekdays', () => {
    expect(detectInputType('måndag 09:00 Fotboll')).toBe('schedule')
    expect(detectInputType('tis 14:30 tandläkare')).toBe('schedule')
  })

  it('detects schedule format with English weekdays', () => {
    expect(detectInputType('Monday 09:00 Soccer')).toBe('schedule')
    expect(detectInputType('Wed 2pm dentist')).toBe('schedule')
  })

  it('detects list format', () => {
    expect(detectInputType('- milk\n- bread\n- eggs')).toBe('list')
    expect(detectInputType('* apples\n* bananas')).toBe('list')
  })

  it('detects other format when no clear pattern', () => {
    const result = detectInputType('Hello world')
    expect(['mixed', 'schedule', 'list']).toContain(result)
  })
})

describe('magicImport - parseTextLocally', () => {
  const tz = 'Europe/Stockholm'

  it('parses Swedish weekday schedules with bullets', () => {
    const text = '- måndag 09:00-10:00 fotboll'
    const result = parseTextLocally(text, tz)
    
    expect(result.parseMethod).toBe('local')
    expect(result.candidates.length).toBeGreaterThan(0)
    expect(result.candidates[0].type).toBe('event')
    expect(result.candidates[0].title).toContain('fotboll')
    expect(result.candidates[0].startTime).toBe('09:00')
    expect(result.candidates[0].endTime).toBe('10:00')
  })

  it('parses schedules with time ranges', () => {
    const text = '- monday 10:00-11:00 team meeting'
    const result = parseTextLocally(text, tz)
    
    expect(result.parseMethod).toBe('local')
    expect(result.candidates.length).toBeGreaterThan(0)
    expect(result.candidates[0].type).toBe('event')
    expect(result.candidates[0].startTime).toBe('10:00')
    expect(result.candidates[0].endTime).toBe('11:00')
  })

  it('parses grocery list items with bullets', () => {
    const text = `- mjölk
- bröd
- ägg
- ost`
    const result = parseTextLocally(text, tz)
    
    expect(result.candidates.length).toBe(4)
    expect(result.candidates.every(c => c.type === 'listItem')).toBe(true)
    expect(result.candidates[0].title).toBe('mjölk')
    expect(result.candidates[1].title).toBe('bröd')
  })

  it('parses numbered list items', () => {
    const text = `1. köp mjölk
2. hämta paket
3. städa`
    const result = parseTextLocally(text, tz)
    
    expect(result.candidates.length).toBe(3)
    expect(result.candidates[0].title).toBe('köp mjölk')
    expect(result.candidates[0].type).toBe('listItem')
  })

  it('parses asterisk bullet list items', () => {
    const text = `* apples
* bananas
* oranges`
    const result = parseTextLocally(text, tz)
    
    expect(result.candidates.length).toBe(3)
    expect(result.candidates.every(c => c.type === 'listItem')).toBe(true)
  })

  it('handles empty text gracefully', () => {
    const result = parseTextLocally('', tz)
    expect(result.candidates.length).toBe(0)
  })

  it('returns local parse method', () => {
    const text = '- some item'
    const result = parseTextLocally(text, tz)
    
    expect(result.parseMethod).toBe('local')
  })
})

describe('magicImport - parseIcsText', () => {
  const tz = 'Europe/Stockholm'

  it('parses a simple ICS event', () => {
    const ics = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Test//EN
BEGIN:VEVENT
DTSTART:20240315T140000Z
DTEND:20240315T150000Z
SUMMARY:Team Meeting
DESCRIPTION:Weekly standup
UID:test-event-1
END:VEVENT
END:VCALENDAR`

    const result = parseIcsText(ics, tz)
    
    expect(result.parseMethod).toBe('local')
    expect(result.candidates.length).toBe(1)
    expect(result.candidates[0].title).toBe('Team Meeting')
    expect(result.candidates[0].type).toBe('event')
    expect(result.candidates[0].date).toBe('2024-03-15')
    expect(result.candidates[0].startTime).toBe('15:00')
    expect(result.candidates[0].endTime).toBe('16:00')
  })

  it('parses multiple ICS events', () => {
    const ics = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
DTSTART:20240315T090000Z
DTEND:20240315T100000Z
SUMMARY:Morning Meeting
UID:event-1
END:VEVENT
BEGIN:VEVENT
DTSTART:20240315T140000Z
DTEND:20240315T150000Z
SUMMARY:Afternoon Call
UID:event-2
END:VEVENT
END:VCALENDAR`

    const result = parseIcsText(ics, tz)
    
    expect(result.candidates.length).toBe(2)
    expect(result.candidates[0].title).toBe('Morning Meeting')
    expect(result.candidates[1].title).toBe('Afternoon Call')
  })

  it('handles all-day events', () => {
    const ics = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
DTSTART;VALUE=DATE:20240315
DTEND;VALUE=DATE:20240316
SUMMARY:Birthday
UID:event-allday
END:VEVENT
END:VCALENDAR`

    const result = parseIcsText(ics, tz)
    
    expect(result.candidates.length).toBe(1)
    expect(result.candidates[0].title).toBe('Birthday')
    expect(result.candidates[0].allDay).toBe(true)
    expect(result.candidates[0].startTime).toBeNull()
    expect(result.candidates[0].endTime).toBeNull()
  })

  it('handles escaped characters in ICS', () => {
    const ics = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
DTSTART:20240315T140000Z
DTEND:20240315T150000Z
SUMMARY:Meeting with John\\, Jane & co
UID:event-escape
END:VEVENT
END:VCALENDAR`

    const result = parseIcsText(ics, tz)
    
    expect(result.candidates[0].title).toBe('Meeting with John, Jane & co')
  })

  it('returns empty for invalid ICS', () => {
    const result = parseIcsText('not an ICS file', tz)
    expect(result.candidates.length).toBe(0)
  })
})

describe('magicImport - parseIcsText edge cases', () => {
  const tz = 'Europe/Stockholm'

  it('handles ICS with LOCATION property', () => {
    const ics = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
DTSTART:20240315T140000Z
DTEND:20240315T150000Z
SUMMARY:Conference Call
LOCATION:Zoom Meeting
UID:event-loc
END:VEVENT
END:VCALENDAR`

    const result = parseIcsText(ics, tz)
    
    expect(result.candidates.length).toBe(1)
    expect(result.candidates[0].title).toBe('Conference Call')
  })
})
