import { useCallback, useRef, useState, type PointerEvent } from 'react'
import { DateTime } from 'luxon'
import type { OccurrenceDto, EventUpdateInput } from '@shared/types'
import { shiftEventDays, isoUtc } from '@shared/dates'
import { ZONE } from '../../stores/uiStore'

export const DRAG_THRESHOLD_PX = 6

export interface DragState {
  occ: OccurrenceDto
  pointerId: number
  startX: number
  startY: number
  dx: number
  dy: number
  started: boolean
}

export interface DragDropContext {
  dragging: DragState | null
  dropTargetDate: string | null
  dropTargetMinutes: number | null
  justFinishedDrag: boolean
}

export interface UseEventDragResult {
  context: DragDropContext
  canDrag: (occ: OccurrenceDto) => boolean
  startDrag: (occ: OccurrenceDto, e: PointerEvent) => void
  updateDrag: (e: PointerEvent) => void
  endDrag: (e: PointerEvent) => void
  cancelDrag: (e: PointerEvent) => void
  setDropTarget: (date: string | null, minutes?: number | null) => void
  getDragStyles: (occ: OccurrenceDto) => React.CSSProperties
  handleDrop: () => { input: EventUpdateInput; occ: OccurrenceDto } | null
  suppressClick: () => boolean
}

export function useEventDrag(options: {
  onMoveEvent: (input: EventUpdateInput, occ: OccurrenceDto) => void
  onCannotMove?: (occ: OccurrenceDto) => void
}): UseEventDragResult {
  const { onMoveEvent, onCannotMove } = options
  const [dragging, setDragging] = useState<DragState | null>(null)
  const [dropTargetDate, setDropTargetDate] = useState<string | null>(null)
  const [dropTargetMinutes, setDropTargetMinutes] = useState<number | null>(null)
  const [justFinishedDrag, setJustFinishedDrag] = useState(false)
  const draggingRef = useRef<DragState | null>(null)
  const justFinishedRef = useRef(false)

  const canDrag = useCallback((occ: OccurrenceDto): boolean => {
    return !occ.readOnly
  }, [])

  const startDrag = useCallback((occ: OccurrenceDto, e: PointerEvent) => {
    if (!canDrag(occ)) {
      onCannotMove?.(occ)
      return
    }
    if (!e.isPrimary) return

    const target = e.currentTarget as HTMLElement
    target.setPointerCapture(e.pointerId)

    const state: DragState = {
      occ,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      dx: 0,
      dy: 0,
      started: false
    }
    draggingRef.current = state
    justFinishedRef.current = false
    setJustFinishedDrag(false)
    setDragging(state)
  }, [canDrag, onCannotMove])

  const updateDrag = useCallback((e: PointerEvent) => {
    const current = draggingRef.current
    if (!current || e.pointerId !== current.pointerId) return

    const dx = e.clientX - current.startX
    const dy = e.clientY - current.startY
    const started = current.started || Math.hypot(dx, dy) > DRAG_THRESHOLD_PX

    const updated: DragState = { ...current, dx, dy, started }
    draggingRef.current = updated
    setDragging(updated)
  }, [])

  const endDrag = useCallback((e: PointerEvent) => {
    const current = draggingRef.current
    if (!current || e.pointerId !== current.pointerId) return

    const didDrag = current.started
    if (didDrag && dropTargetDate) {
      const result = handleDropInternal(current, dropTargetDate, dropTargetMinutes)
      if (result) {
        onMoveEvent(result.input, result.occ)
      }
    }

    draggingRef.current = null
    setDragging(null)
    setDropTargetDate(null)
    setDropTargetMinutes(null)

    if (didDrag) {
      justFinishedRef.current = true
      setJustFinishedDrag(true)
      requestAnimationFrame(() => {
        setTimeout(() => {
          justFinishedRef.current = false
          setJustFinishedDrag(false)
        }, 50)
      })
    }
  }, [dropTargetDate, dropTargetMinutes, onMoveEvent])

  const cancelDrag = useCallback((e: PointerEvent) => {
    const current = draggingRef.current
    if (!current || e.pointerId !== current.pointerId) return

    draggingRef.current = null
    setDragging(null)
    setDropTargetDate(null)
    setDropTargetMinutes(null)
  }, [])

  const setDropTarget = useCallback((date: string | null, minutes: number | null = null) => {
    setDropTargetDate(date)
    setDropTargetMinutes(minutes)
  }, [])

  const getDragStyles = useCallback((occ: OccurrenceDto): React.CSSProperties => {
    if (!dragging || !dragging.started || dragging.occ.key !== occ.key) {
      return {}
    }
    return {
      transform: `translate(${dragging.dx}px, ${dragging.dy}px)`,
      opacity: 0.7,
      zIndex: 50,
      pointerEvents: 'none',
      transition: 'none'
    }
  }, [dragging])

  const handleDrop = useCallback((): { input: EventUpdateInput; occ: OccurrenceDto } | null => {
    const current = draggingRef.current
    if (!current || !current.started || !dropTargetDate) return null
    return handleDropInternal(current, dropTargetDate, dropTargetMinutes)
  }, [dropTargetDate, dropTargetMinutes])

  const suppressClick = useCallback((): boolean => {
    return justFinishedRef.current || (dragging?.started ?? false)
  }, [dragging?.started])

  return {
    context: { dragging, dropTargetDate, dropTargetMinutes, justFinishedDrag },
    canDrag,
    startDrag,
    updateDrag,
    endDrag,
    cancelDrag,
    setDropTarget,
    getDragStyles,
    handleDrop,
    suppressClick
  }
}

function handleDropInternal(
  drag: DragState,
  targetDate: string,
  targetMinutes: number | null = null
): { input: EventUpdateInput; occ: OccurrenceDto } | null {
  const { occ } = drag

  const occStartDt = DateTime.fromISO(occ.start, { zone: 'utc' }).setZone(ZONE)
  const occEndDt = DateTime.fromISO(occ.end, { zone: 'utc' }).setZone(ZONE)
  const originalDateKey = occStartDt.toISODate()!
  const originalMinutes = occStartDt.hour * 60 + occStartDt.minute

  const dateChanged = originalDateKey !== targetDate
  const timeChanged = targetMinutes !== null && targetMinutes !== originalMinutes

  if (!dateChanged && !timeChanged) {
    return null
  }

  let newStart: string
  let newEnd: string

  if (targetMinutes !== null && !occ.allDay) {
    const durationMs = occEndDt.diff(occStartDt).milliseconds
    const targetDt = DateTime.fromISO(targetDate, { zone: ZONE })
      .startOf('day')
      .plus({ minutes: targetMinutes })
    const targetEndDt = targetDt.plus({ milliseconds: durationMs })
    newStart = isoUtc(targetDt)
    newEnd = isoUtc(targetEndDt)
  } else {
    const targetDt = DateTime.fromISO(targetDate, { zone: ZONE })
    const dayDelta = Math.round(targetDt.diff(occStartDt.startOf('day'), 'days').days)
    const shifted = shiftEventDays(occ.start, occ.end, dayDelta, ZONE, occ.allDay)
    newStart = shifted.start
    newEnd = shifted.end
  }

  const input: EventUpdateInput = {
    id: occ.eventId,
    scope: occ.isRecurring ? 'this' : 'all',
    occurrenceStart: occ.occurrenceStart,
    changes: {
      start: newStart,
      end: newEnd,
      tz: ZONE
    }
  }

  return { input, occ }
}

export function snapToGrid(minutes: number, gridMinutes: number = 15): number {
  return Math.round(minutes / gridMinutes) * gridMinutes
}

export function getMinutesFromY(
  y: number,
  containerTop: number,
  hourHeight: number
): number {
  const relativeY = y - containerTop
  const rawMinutes = (relativeY / hourHeight) * 60
  return snapToGrid(Math.max(0, Math.min(rawMinutes, 24 * 60 - 15)))
}

export interface OverlapColumn {
  occ: OccurrenceDto
  column: number
  totalColumns: number
}

export function computeOverlapColumns(occurrences: OccurrenceDto[]): OverlapColumn[] {
  if (occurrences.length === 0) return []

  const sorted = [...occurrences].sort((a, b) => {
    const aStart = DateTime.fromISO(a.start, { zone: 'utc' })
    const bStart = DateTime.fromISO(b.start, { zone: 'utc' })
    if (aStart < bStart) return -1
    if (aStart > bStart) return 1
    const aEnd = DateTime.fromISO(a.end, { zone: 'utc' })
    const bEnd = DateTime.fromISO(b.end, { zone: 'utc' })
    return bEnd.diff(aEnd).milliseconds
  })

  const groups: OccurrenceDto[][] = []
  
  for (const occ of sorted) {
    const occStart = DateTime.fromISO(occ.start, { zone: 'utc' })
    const occEnd = DateTime.fromISO(occ.end, { zone: 'utc' })
    
    let addedToGroup = false
    for (const group of groups) {
      const overlapsGroup = group.some((o) => {
        const oStart = DateTime.fromISO(o.start, { zone: 'utc' })
        const oEnd = DateTime.fromISO(o.end, { zone: 'utc' })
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
      const occStart = DateTime.fromISO(occ.start, { zone: 'utc' })
      const occEnd = DateTime.fromISO(occ.end, { zone: 'utc' })
      
      let placed = false
      for (let col = 0; col < columns.length; col++) {
        const canFit = columns[col].every((o) => {
          const oStart = DateTime.fromISO(o.start, { zone: 'utc' })
          const oEnd = DateTime.fromISO(o.end, { zone: 'utc' })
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
      for (const occ of columns[col]) {
        result.push({ occ, column: col, totalColumns })
      }
    }
  }
  
  return result
}

