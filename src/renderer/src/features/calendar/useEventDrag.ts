import { useCallback, useRef, useState, type PointerEvent } from 'react'
import { DateTime } from 'luxon'
import type { OccurrenceDto, EventUpdateInput } from '@shared/types'
import { shiftEventDays } from '@shared/dates'
import { ZONE } from '../../stores/uiStore'

const DRAG_THRESHOLD_PX = 8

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
}

export interface UseEventDragResult {
  context: DragDropContext
  canDrag: (occ: OccurrenceDto) => boolean
  startDrag: (occ: OccurrenceDto, e: PointerEvent) => void
  updateDrag: (e: PointerEvent) => void
  endDrag: (e: PointerEvent) => void
  cancelDrag: (e: PointerEvent) => void
  setDropTarget: (date: string | null) => void
  getDragStyles: (occ: OccurrenceDto) => React.CSSProperties
  handleDrop: () => { input: EventUpdateInput; occ: OccurrenceDto } | null
}

export function useEventDrag(options: {
  onMoveEvent: (input: EventUpdateInput, occ: OccurrenceDto) => void
  onCannotMove?: (occ: OccurrenceDto) => void
}): UseEventDragResult {
  const { onMoveEvent, onCannotMove } = options
  const [dragging, setDragging] = useState<DragState | null>(null)
  const [dropTargetDate, setDropTargetDate] = useState<string | null>(null)
  const draggingRef = useRef<DragState | null>(null)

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

    if (current.started && dropTargetDate) {
      const result = handleDropInternal(current, dropTargetDate)
      if (result) {
        onMoveEvent(result.input, result.occ)
      }
    }

    draggingRef.current = null
    setDragging(null)
    setDropTargetDate(null)
  }, [dropTargetDate, onMoveEvent])

  const cancelDrag = useCallback((e: PointerEvent) => {
    const current = draggingRef.current
    if (!current || e.pointerId !== current.pointerId) return

    draggingRef.current = null
    setDragging(null)
    setDropTargetDate(null)
  }, [])

  const setDropTarget = useCallback((date: string | null) => {
    setDropTargetDate(date)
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
    return handleDropInternal(current, dropTargetDate)
  }, [dropTargetDate])

  return {
    context: { dragging, dropTargetDate },
    canDrag,
    startDrag,
    updateDrag,
    endDrag,
    cancelDrag,
    setDropTarget,
    getDragStyles,
    handleDrop
  }
}

function handleDropInternal(
  drag: DragState,
  targetDate: string
): { input: EventUpdateInput; occ: OccurrenceDto } | null {
  const { occ } = drag

  const occStartDt = DateTime.fromISO(occ.start, { zone: 'utc' }).setZone(ZONE)
  const originalDateKey = occStartDt.toISODate()!

  if (originalDateKey === targetDate) {
    return null
  }

  const targetDt = DateTime.fromISO(targetDate, { zone: ZONE })
  const dayDelta = Math.round(targetDt.diff(occStartDt.startOf('day'), 'days').days)

  const { start: newStart, end: newEnd } = shiftEventDays(
    occ.start,
    occ.end,
    dayDelta,
    ZONE,
    occ.allDay
  )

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

export function getDayFromPointer(
  e: PointerEvent,
  containerRef: React.RefObject<HTMLElement | null>,
  dayRects: Map<string, DOMRect>
): string | null {
  if (!containerRef.current) return null
  
  const x = e.clientX
  const y = e.clientY

  for (const [dateKey, rect] of dayRects) {
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
      return dateKey
    }
  }

  return null
}
