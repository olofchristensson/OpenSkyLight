/**
 * Magic Import: Smart local parsing for Swedish/English dates, times, schedule lines,
 * and bullet lists. This is the deterministic fallback when no AI is configured.
 */

import { DateTime } from 'luxon'

export type MagicImportItemType = 'event' | 'listItem' | 'recipe'

export interface MagicImportCandidate {
  type: MagicImportItemType
  selected: boolean
  title: string
  date?: string | null
  startTime?: string | null
  endTime?: string | null
  allDay?: boolean
  personName?: string | null
  targetList?: string | null
  note?: string | null
}

export interface MagicImportResult {
  candidates: MagicImportCandidate[]
  parseMethod: 'ai' | 'local'
  warnings: string[]
}

const SWEDISH_MONTHS: Record<string, number> = {
  januari: 1, jan: 1,
  februari: 2, feb: 2,
  mars: 3, mar: 3,
  april: 4, apr: 4,
  maj: 5,
  juni: 6, jun: 6,
  juli: 7, jul: 7,
  augusti: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10,
  november: 11, nov: 11,
  december: 12, dec: 12
}

const ENGLISH_MONTHS: Record<string, number> = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12
}

const SWEDISH_WEEKDAYS: Record<string, number> = {
  måndag: 1, mån: 1, mon: 1,
  tisdag: 2, tis: 2, tue: 2,
  onsdag: 3, ons: 3, wed: 3,
  torsdag: 4, tor: 4, thu: 4,
  fredag: 5, fre: 5, fri: 5,
  lördag: 6, lör: 6, sat: 6,
  söndag: 7, sön: 7, sun: 7
}

const ENGLISH_WEEKDAYS: Record<string, number> = {
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
  sunday: 7, sun: 7
}

const TIME_PATTERN = /(\d{1,2})[:.h]?(\d{2})?\s*(am|pm|fm|em)?/gi
const DATE_PATTERN_DMY = /(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?/
const DATE_PATTERN_ISO = /(\d{4})-(\d{2})-(\d{2})/

function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

function parseTime(timeStr: string): { hour: number; minute: number } | null {
  const match = timeStr.match(/(\d{1,2})[:.h]?(\d{2})?\s*(am|pm|fm|em)?/i)
  if (!match) return null

  let hour = parseInt(match[1], 10)
  const minute = match[2] ? parseInt(match[2], 10) : 0
  const period = match[3]?.toLowerCase()

  if (period === 'pm' || period === 'em') {
    if (hour < 12) hour += 12
  } else if (period === 'am' || period === 'fm') {
    if (hour === 12) hour = 0
  }

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null
  return { hour, minute }
}

function formatTime(h: number, m: number): string {
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`
}

function parseRelativeDate(text: string, today: DateTime): DateTime | null {
  const lower = text.toLowerCase().trim()

  if (lower === 'today' || lower === 'idag') return today
  if (lower === 'tomorrow' || lower === 'imorgon') return today.plus({ days: 1 })
  if (lower === 'yesterday' || lower === 'igår') return today.minus({ days: 1 })

  const inDaysMatch = lower.match(/in\s+(\d+)\s+days?|om\s+(\d+)\s+dagar?/)
  if (inDaysMatch) {
    const days = parseInt(inDaysMatch[1] || inDaysMatch[2], 10)
    return today.plus({ days })
  }

  const nextMatch = lower.match(/next\s+(\w+)|nästa\s+(\w+)/)
  if (nextMatch) {
    const dayWord = (nextMatch[1] || nextMatch[2]).toLowerCase()
    const targetDay = SWEDISH_WEEKDAYS[dayWord] ?? ENGLISH_WEEKDAYS[dayWord]
    if (targetDay) {
      const diff = (targetDay - today.weekday + 7) % 7 || 7
      return today.plus({ days: diff })
    }
  }

  for (const [word, day] of Object.entries({ ...SWEDISH_WEEKDAYS, ...ENGLISH_WEEKDAYS })) {
    if (lower.startsWith(word)) {
      const diff = (day - today.weekday + 7) % 7
      return today.plus({ days: diff === 0 ? 7 : diff })
    }
  }

  return null
}

function parseAbsoluteDate(text: string, today: DateTime): DateTime | null {
  const isoMatch = text.match(DATE_PATTERN_ISO)
  if (isoMatch) {
    const dt = DateTime.fromISO(text.match(DATE_PATTERN_ISO)![0], { zone: today.zoneName ?? 'local' })
    return dt.isValid ? dt : null
  }

  const dmyMatch = text.match(DATE_PATTERN_DMY)
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10)
    const month = parseInt(dmyMatch[2], 10)
    let year = dmyMatch[3] ? parseInt(dmyMatch[3], 10) : today.year
    if (year < 100) year += 2000
    const dt = DateTime.fromObject({ year, month, day }, { zone: today.zoneName ?? 'local' })
    return dt.isValid ? dt : null
  }

  const monthMatch = text.toLowerCase().match(/(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(\w+)(?:\s+(\d{4}))?|(\w+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?/)
  if (monthMatch) {
    let day: number, monthNum: number, year: number

    if (monthMatch[1] && monthMatch[2]) {
      day = parseInt(monthMatch[1], 10)
      const monthWord = monthMatch[2].toLowerCase()
      monthNum = SWEDISH_MONTHS[monthWord] ?? ENGLISH_MONTHS[monthWord]
      year = monthMatch[3] ? parseInt(monthMatch[3], 10) : today.year
    } else if (monthMatch[4] && monthMatch[5]) {
      const monthWord = monthMatch[4].toLowerCase()
      monthNum = SWEDISH_MONTHS[monthWord] ?? ENGLISH_MONTHS[monthWord]
      day = parseInt(monthMatch[5], 10)
      year = monthMatch[6] ? parseInt(monthMatch[6], 10) : today.year
    } else {
      return null
    }

    if (!monthNum || day < 1 || day > 31) return null
    const dt = DateTime.fromObject({ year, month: monthNum, day }, { zone: today.zoneName ?? 'local' })
    return dt.isValid ? dt : null
  }

  return null
}

function parseDate(text: string, today: DateTime): DateTime | null {
  return parseRelativeDate(text, today) ?? parseAbsoluteDate(text, today)
}

function extractTimeRange(line: string): { startTime: string | null; endTime: string | null; cleanedLine: string } {
  const rangePattern = /(\d{1,2}[:.h]?\d{0,2}\s*(?:am|pm|fm|em)?)\s*[-–]\s*(\d{1,2}[:.h]?\d{0,2}\s*(?:am|pm|fm|em)?)/i
  const rangeMatch = line.match(rangePattern)

  if (rangeMatch) {
    const start = parseTime(rangeMatch[1])
    const end = parseTime(rangeMatch[2])
    return {
      startTime: start ? formatTime(start.hour, start.minute) : null,
      endTime: end ? formatTime(end.hour, end.minute) : null,
      cleanedLine: line.replace(rangePattern, '').trim()
    }
  }

  const singleMatch = line.match(TIME_PATTERN)
  if (singleMatch) {
    const time = parseTime(singleMatch[0])
    return {
      startTime: time ? formatTime(time.hour, time.minute) : null,
      endTime: null,
      cleanedLine: line.replace(TIME_PATTERN, '').trim()
    }
  }

  return { startTime: null, endTime: null, cleanedLine: line }
}

function isBulletLine(line: string): boolean {
  return /^[\s]*[-•*✓✗☐☑○●►▶→⇒]\s+/u.test(line) || /^\s*\d+[.)]\s+/.test(line)
}

function extractBulletContent(line: string): string {
  return line
    .replace(/^[\s]*[-•*✓✗☐☑○●►▶→⇒]\s+/u, '')
    .replace(/^\s*\d+[.)]\s+/, '')
    .trim()
}

function isLikelyScheduleLine(line: string): boolean {
  if (TIME_PATTERN.test(line)) return true
  if (DATE_PATTERN_DMY.test(line) || DATE_PATTERN_ISO.test(line)) return true

  const lower = line.toLowerCase()
  const hasDateWord = ['måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag', 'söndag',
    'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
    'today', 'tomorrow', 'idag', 'imorgon', 'nästa', 'next'].some(w => lower.includes(w))

  if (hasDateWord) return true

  const hasMonthWord = [...Object.keys(SWEDISH_MONTHS), ...Object.keys(ENGLISH_MONTHS)]
    .some(m => lower.includes(m))

  return hasMonthWord
}

export function parseTextLocally(text: string, tz: string): MagicImportResult {
  const today = DateTime.now().setZone(tz)
  const candidates: MagicImportCandidate[] = []
  const warnings: string[] = []

  const normalized = normalizeText(text)
  const lines = normalized.split(/\n+/).map(l => l.trim()).filter(l => l.length > 0)

  let currentDate: DateTime | null = null
  let contextPerson: string | null = null

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.length < 3) continue

    if (line.match(/^[-=_]{3,}$/) || line.match(/^\*{3,}$/)) continue

    const dateMatch = parseDate(line, today)
    if (dateMatch && line.match(/^(måndag|tisdag|onsdag|torsdag|fredag|lördag|söndag|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next|nästa|\d{1,2}[\/.-]|idag|imorgon|today|tomorrow)/i)) {
      currentDate = dateMatch
      continue
    }

    if (isBulletLine(line)) {
      const content = extractBulletContent(line)
      if (content.length < 2) continue

      if (isLikelyScheduleLine(content)) {
        const { startTime, endTime, cleanedLine } = extractTimeRange(content)
        let eventDate = currentDate

        const lineDate = parseDate(content, today)
        if (lineDate) {
          eventDate = lineDate
        }

        if (eventDate || startTime) {
          const title = cleanedLine
            .replace(DATE_PATTERN_DMY, '')
            .replace(DATE_PATTERN_ISO, '')
            .replace(/^[\s,:-]+|[\s,:-]+$/g, '')
            .trim()

          if (title.length >= 2) {
            candidates.push({
              type: 'event',
              selected: true,
              title,
              date: eventDate?.toISODate() ?? null,
              startTime,
              endTime,
              allDay: !startTime,
              personName: contextPerson
            })
          }
        }
      } else {
        candidates.push({
          type: 'listItem',
          selected: true,
          title: content,
          note: null
        })
      }
      continue
    }

    if (isLikelyScheduleLine(line)) {
      const { startTime, endTime, cleanedLine } = extractTimeRange(line)
      let eventDate = currentDate

      const lineDate = parseDate(line, today)
      if (lineDate) {
        eventDate = lineDate
      }

      let title = cleanedLine
        .replace(DATE_PATTERN_DMY, '')
        .replace(DATE_PATTERN_ISO, '')

      for (const word of [...Object.keys(SWEDISH_WEEKDAYS), ...Object.keys(ENGLISH_WEEKDAYS)]) {
        const regex = new RegExp(`^${word}\\s*:?\\s*`, 'i')
        title = title.replace(regex, '')
      }

      title = title.replace(/^[\s,:-]+|[\s,:-]+$/g, '').trim()

      if (title.length >= 2 && (eventDate || startTime)) {
        candidates.push({
          type: 'event',
          selected: true,
          title,
          date: eventDate?.toISODate() ?? null,
          startTime,
          endTime,
          allDay: !startTime,
          personName: contextPerson
        })
      }
    }
  }

  if (candidates.length === 0 && lines.length > 0) {
    for (const line of lines.slice(0, 20)) {
      const content = line.trim()
      if (content.length >= 2 && content.length <= 200) {
        candidates.push({
          type: 'listItem',
          selected: true,
          title: content
        })
      }
    }
    if (candidates.length > 0) {
      warnings.push('No dates/times found — treating as list items')
    }
  }

  return {
    candidates,
    parseMethod: 'local',
    warnings
  }
}

export function parseIcsText(text: string, tz: string): MagicImportResult {
  const candidates: MagicImportCandidate[] = []
  const warnings: string[] = []

  const eventBlocks = text.split(/BEGIN:VEVENT/i).slice(1)

  for (const block of eventBlocks) {
    const getField = (name: string): string | null => {
      const match = block.match(new RegExp(`${name}[^:]*:(.+?)(?:\\r?\\n|$)`, 'i'))
      return match?.[1]?.replace(/\\n/g, '\n').replace(/\\,/g, ',').trim() ?? null
    }

    const summary = getField('SUMMARY')
    if (!summary) continue

    const dtstart = getField('DTSTART')
    let date: string | null = null
    let startTime: string | null = null
    let allDay = false

    if (dtstart) {
      if (dtstart.length === 8) {
        const dt = DateTime.fromFormat(dtstart, 'yyyyMMdd', { zone: tz })
        if (dt.isValid) {
          date = dt.toISODate()
          allDay = true
        }
      } else {
        const dt = DateTime.fromFormat(dtstart.replace('Z', ''), "yyyyMMdd'T'HHmmss", { zone: 'utc' })
        if (dt.isValid) {
          const local = dt.setZone(tz)
          date = local.toISODate()
          startTime = local.toFormat('HH:mm')
        }
      }
    }

    const dtend = getField('DTEND')
    let endTime: string | null = null
    if (dtend && !allDay) {
      const dt = DateTime.fromFormat(dtend.replace('Z', ''), "yyyyMMdd'T'HHmmss", { zone: 'utc' })
      if (dt.isValid) {
        endTime = dt.setZone(tz).toFormat('HH:mm')
      }
    }

    const location = getField('LOCATION')
    const description = getField('DESCRIPTION')

    candidates.push({
      type: 'event',
      selected: true,
      title: summary,
      date,
      startTime,
      endTime,
      allDay,
      note: [location, description].filter(Boolean).join(' · ') || null
    })
  }

  if (candidates.length === 0 && text.includes('VCALENDAR')) {
    warnings.push('ICS file found but no events extracted')
  }

  return {
    candidates,
    parseMethod: 'local',
    warnings
  }
}

export function detectInputType(text: string): 'ics' | 'schedule' | 'list' | 'mixed' {
  if (text.includes('BEGIN:VCALENDAR') || text.includes('BEGIN:VEVENT')) {
    return 'ics'
  }

  const lines = text.split('\n').filter(l => l.trim())
  const bulletLines = lines.filter(isBulletLine).length
  const scheduleLines = lines.filter(isLikelyScheduleLine).length

  if (scheduleLines > lines.length * 0.3) return 'schedule'
  if (bulletLines > lines.length * 0.5) return 'list'
  if (scheduleLines > 0 && bulletLines > 0) return 'mixed'

  return bulletLines > scheduleLines ? 'list' : 'schedule'
}
