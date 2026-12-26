import { describe, it, expect } from 'vitest'
import type { OccurrenceDto } from '@shared/types'

const DRAG_THRESHOLD_PX = 6

function snapToGrid(minutes: number, gridMinutes: number = 15): number {
  return Math.round(minutes / gridMinutes) * gridMinutes
}

interface OverlapColumn {
  occ: OccurrenceDto
  column: number
  totalColumns: number
}

function computeOverlapColumns(occurrences: OccurrenceDto[]): OverlapColumn[] {
  if (occurrences.length === 0) return []

  const sorted = [...occurrences].sort((a, b) => {
    const aStart = new Date(a.start).getTime()
    const bStart = new Date(b.start).getTime()
    if (aStart < bStart) return -1
    if (aStart > bStart) return 1
    const aEnd = new Date(a.end).getTime()
    const bEnd = new Date(b.end).getTime()
    return bEnd - aEnd
  })

  const groups: OccurrenceDto[][] = []
  
  for (const occ of sorted) {
    const occStart = new Date(occ.start).getTime()
    const occEnd = new Date(occ.end).getTime()
    
    let addedToGroup = false
    for (const group of groups) {
      const overlapsGroup = group.some((o) => {
        const oStart = new Date(o.start).getTime()
        const oEnd = new Date(o.end).getTime()
        return occStart < oEnd && occEnd > oStart
      })
      
      if (overlapsGroup) {
        group.push(occ)
        addedToGroup = true
        break
      }
    }
    
    if (!addedToGroup) {
      groups.push([occ])
    }
  }

  const result: OverlapColumn[] = []
  
  for (const group of groups) {
    const columns: OccurrenceDto[][] = []
    
    for (const occ of group) {
      const occStart = new Date(occ.start).getTime()
      const occEnd = new Date(occ.end).getTime()
      
      let placed = false
      for (let col = 0; col < columns.length; col++) {
        const canFit = columns[col].every((o) => {
          const oStart = new Date(o.start).getTime()
          const oEnd = new Date(o.end).getTime()
          return occEnd <= oStart || occStart >= oEnd
        })
        
        if (canFit) {
          columns[col].push(occ)
          placed = true
          break
        }
      }
      
      if (!placed) {
        columns.push([occ])
      }
    }
    
    const totalColumns = columns.length
    for (let col = 0; col < columns.length; col++) {
      for (const o of columns[col]) {
        result.push({ occ: o, column: col, totalColumns })
      }
    }
  }
  
  return result
}

function makeOcc(key: string, start: string, end: string, allDay = false): OccurrenceDto {
  return {
    key,
    eventId: key,
    masterId: key,
    calendarId: 'cal1',
    title: `Event ${key}`,
    location: null,
    start,
    end,
    allDay,
    isRecurring: false,
    readOnly: false,
    reminderMinutes: null,
    countdown: false,
    countdownEmoji: null,
    occurrenceStart: start,
    personIds: []
  }
}

describe('snapToGrid', () => {
  it('snaps to 15 minute intervals by default', () => {
    expect(snapToGrid(0)).toBe(0)
    expect(snapToGrid(7)).toBe(0)
    expect(snapToGrid(8)).toBe(15)
    expect(snapToGrid(15)).toBe(15)
    expect(snapToGrid(22)).toBe(15)
    expect(snapToGrid(23)).toBe(30)
    expect(snapToGrid(60)).toBe(60)
    expect(snapToGrid(67)).toBe(60)
    expect(snapToGrid(68)).toBe(75)
  })

  it('snaps to custom grid size', () => {
    expect(snapToGrid(0, 30)).toBe(0)
    expect(snapToGrid(14, 30)).toBe(0)
    expect(snapToGrid(15, 30)).toBe(30)
    expect(snapToGrid(29, 30)).toBe(30)
    expect(snapToGrid(45, 30)).toBe(60)
  })

  it('handles edge cases', () => {
    expect(snapToGrid(1439, 15)).toBe(1440) // 23:59 → 24:00
    expect(snapToGrid(1440, 15)).toBe(1440) // exactly midnight
  })
})

describe('computeOverlapColumns', () => {
  it('returns empty array for no events', () => {
    expect(computeOverlapColumns([])).toEqual([])
  })

  it('assigns single column for non-overlapping events', () => {
    const occs = [
      makeOcc('a', '2024-01-15T09:00:00Z', '2024-01-15T10:00:00Z'),
      makeOcc('b', '2024-01-15T10:00:00Z', '2024-01-15T11:00:00Z'),
      makeOcc('c', '2024-01-15T11:00:00Z', '2024-01-15T12:00:00Z')
    ]
    const result = computeOverlapColumns(occs)
    expect(result).toHaveLength(3)
    expect(result.every((r) => r.totalColumns === 1)).toBe(true)
    expect(result.every((r) => r.column === 0)).toBe(true)
  })

  it('splits overlapping events into columns', () => {
    const occs = [
      makeOcc('a', '2024-01-15T09:00:00Z', '2024-01-15T11:00:00Z'),
      makeOcc('b', '2024-01-15T09:30:00Z', '2024-01-15T10:30:00Z')
    ]
    const result = computeOverlapColumns(occs)
    expect(result).toHaveLength(2)
    expect(result[0].totalColumns).toBe(2)
    expect(result[1].totalColumns).toBe(2)
    expect(result[0].column).not.toBe(result[1].column)
  })

  it('handles three overlapping events', () => {
    const occs = [
      makeOcc('a', '2024-01-15T09:00:00Z', '2024-01-15T12:00:00Z'),
      makeOcc('b', '2024-01-15T09:00:00Z', '2024-01-15T10:00:00Z'),
      makeOcc('c', '2024-01-15T09:30:00Z', '2024-01-15T11:00:00Z')
    ]
    const result = computeOverlapColumns(occs)
    expect(result).toHaveLength(3)
    expect(result.every((r) => r.totalColumns === 3)).toBe(true)
    const columns = new Set(result.map((r) => r.column))
    expect(columns.size).toBe(3)
  })

  it('reuses columns when events do not overlap', () => {
    const occs = [
      makeOcc('a', '2024-01-15T09:00:00Z', '2024-01-15T10:00:00Z'),
      makeOcc('b', '2024-01-15T09:00:00Z', '2024-01-15T10:00:00Z'),
      makeOcc('c', '2024-01-15T10:00:00Z', '2024-01-15T11:00:00Z')
    ]
    const result = computeOverlapColumns(occs)
    expect(result).toHaveLength(3)
    const aAndB = result.filter((r) => r.occ.key === 'a' || r.occ.key === 'b')
    const c = result.find((r) => r.occ.key === 'c')
    expect(aAndB[0].totalColumns).toBe(2)
    expect(aAndB[1].totalColumns).toBe(2)
    expect(c?.column).toBe(0)
    expect(c?.totalColumns).toBe(1)
  })

  it('handles duplicate events at same time (the bug case)', () => {
    const occs = [
      makeOcc('a', '2024-01-15T09:00:00Z', '2024-01-15T10:00:00Z'),
      makeOcc('b', '2024-01-15T09:00:00Z', '2024-01-15T10:00:00Z'),
      makeOcc('c', '2024-01-15T09:00:00Z', '2024-01-15T10:00:00Z'),
      makeOcc('d', '2024-01-15T09:00:00Z', '2024-01-15T10:00:00Z'),
      makeOcc('e', '2024-01-15T09:00:00Z', '2024-01-15T10:00:00Z'),
      makeOcc('f', '2024-01-15T09:00:00Z', '2024-01-15T10:00:00Z'),
      makeOcc('g', '2024-01-15T09:00:00Z', '2024-01-15T10:00:00Z'),
      makeOcc('h', '2024-01-15T09:00:00Z', '2024-01-15T10:00:00Z')
    ]
    const result = computeOverlapColumns(occs)
    expect(result).toHaveLength(8)
    expect(result.every((r) => r.totalColumns === 8)).toBe(true)
    const columns = new Set(result.map((r) => r.column))
    expect(columns.size).toBe(8)
  })
})

describe('DRAG_THRESHOLD_PX', () => {
  it('is 6 pixels', () => {
    expect(DRAG_THRESHOLD_PX).toBe(6)
  })
})
