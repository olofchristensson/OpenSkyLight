import { useState, useRef, useEffect, useCallback, type PointerEvent } from 'react'
import { DateTime } from 'luxon'
import { useEventMutations, useSettings, useWeather } from '../../api/hooks'
import { useUi, ZONE } from '../../stores/uiStore'
import { occurrenceColor } from '../../lib/colors'
import { isToday, textOn, formatTime, initials } from '../../lib/format'
import { useCalendarData, useViewRange } from './useCalendarData'
import { useEventDrag, computeOverlapColumns, snapToGrid, type OverlapColumn } from './useEventDrag'
import { useToasts } from '../../stores/toastStore'
import { useNow } from '../../lib/useNow'
import { PlusIcon, MinusIcon } from '../../components/icons'
import { weatherIcon } from '../weather/WeatherHeader'
import { ChoreProgressPills } from './ChoreProgressPills'
import type { OccurrenceDto, PersonDto, WeatherDaily } from '@shared/types'

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const DEFAULT_START_HOUR = 7
const MIN_HOUR_HEIGHT = 40
const MAX_HOUR_HEIGHT = 120
const GRID_MINUTES = 15

function formatHour(hour: number, timeFormat: '12h' | '24h'): string {
  if (timeFormat === '24h') return `${hour.toString().padStart(2, '0')}:00`
  if (hour === 0) return '12 AM'
  if (hour === 12) return '12 PM'
  if (hour < 12) return `${hour} AM`
  return `${hour - 12} PM`
}

function getOccurrencePosition(
  occ: OccurrenceDto,
  dayStart: DateTime,
  hourHeight: number,
  column: number = 0,
  totalColumns: number = 1
) {
  const start = DateTime.fromISO(occ.start, { zone: 'utc' }).setZone(ZONE)
  const end = DateTime.fromISO(occ.end, { zone: 'utc' }).setZone(ZONE)
  
  const startOfDay = dayStart.startOf('day')
  const endOfDay = dayStart.endOf('day')
  
  const clampedStart = start < startOfDay ? startOfDay : start
  const clampedEnd = end > endOfDay ? endOfDay : end
  
  const topMinutes = clampedStart.hour * 60 + clampedStart.minute
  const bottomMinutes = clampedEnd.hour * 60 + clampedEnd.minute
  
  const top = (topMinutes / 60) * hourHeight
  const height = Math.max(((bottomMinutes - topMinutes) / 60) * hourHeight, hourHeight * 0.5)
  
  const columnWidth = 100 / totalColumns
  const left = `${column * columnWidth}%`
  const width = `calc(${columnWidth}% - 4px)`
  
  return { top, height, left, width }
}

function PastelEventCard({
  occ,
  color,
  timeFormat,
  peopleById,
  style,
  onClick,
  dragHandlers,
  isDragging,
  suppressClick
}: {
  occ: OccurrenceDto
  color: string
  timeFormat: '12h' | '24h'
  peopleById: Map<string, PersonDto>
  style: React.CSSProperties
  onClick: () => void
  dragHandlers?: {
    onPointerDown: (e: PointerEvent) => void
    onPointerMove: (e: PointerEvent) => void
    onPointerUp: (e: PointerEvent) => void
    onPointerCancel: (e: PointerEvent) => void
  }
  isDragging?: boolean
  suppressClick?: () => boolean
}) {
  const assignedPeople = occ.personIds
    .map((id) => peopleById.get(id))
    .filter((p): p is PersonDto => !!p)
  
  const bgColor = `${color}25`
  const borderColor = color
  
  const bgStyle: React.CSSProperties = {
    backgroundColor: bgColor,
    borderLeft: `4px solid ${borderColor}`
  }

  const handleClick = (e: React.MouseEvent) => {
    if (isDragging || suppressClick?.()) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    onClick()
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      {...dragHandlers}
      className={`pressable absolute overflow-hidden rounded-lg p-2 text-left shadow-sm transition-shadow hover:shadow-md ${
        !occ.readOnly && dragHandlers ? 'cursor-grab active:cursor-grabbing touch-none' : ''
      } ${isDragging ? 'z-50 shadow-lg opacity-80' : ''}`}
      style={{ ...bgStyle, ...style }}
    >
      <div className="flex flex-col h-full overflow-hidden">
        <div className="flex items-start justify-between gap-1">
          <div className="min-w-0 flex-1 overflow-hidden">
            <div className="text-xs font-bold truncate" style={{ color: borderColor }}>
              {formatTime(occ.start, timeFormat)}
            </div>
            <div className="truncate text-sm font-bold text-ink">{occ.title}</div>
          </div>
          {assignedPeople.length > 0 && (
            <div className="flex shrink-0 -space-x-1">
              {assignedPeople.slice(0, 2).map((p) => (
                <span
                  key={p.id}
                  className="flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-bold ring-1 ring-white/50"
                  style={{ backgroundColor: p.color, color: textOn(p.color) }}
                  title={p.name}
                >
                  {initials(p.name).charAt(0)}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </button>
  )
}

function AllDayStrip({
  days,
  byDay,
  peopleById,
  calendarsById,
  onEventClick
}: {
  days: DateTime[]
  byDay: Map<string, OccurrenceDto[]>
  peopleById: Map<string, PersonDto>
  calendarsById: Map<string, import('@shared/types').CalendarDto>
  onEventClick: (occ: OccurrenceDto) => void
}) {
  const allDayEvents = new Map<string, OccurrenceDto[]>()
  
  for (const day of days) {
    const key = day.toISODate()!
    const occs = byDay.get(key) ?? []
    allDayEvents.set(key, occs.filter((o) => o.allDay))
  }
  
  const hasAnyAllDay = Array.from(allDayEvents.values()).some((arr) => arr.length > 0)
  if (!hasAnyAllDay) return null
  
  return (
    <div className="mb-2 grid gap-1" style={{ gridTemplateColumns: `60px repeat(${days.length}, 1fr)` }}>
      <div />
      {days.map((day) => {
        const key = day.toISODate()!
        const events = allDayEvents.get(key) ?? []
        return (
          <div key={key} className="flex flex-col gap-1">
            {events.slice(0, 3).map((occ) => {
              const color = occurrenceColor(occ, peopleById, calendarsById)
              return (
                <button
                  key={occ.key}
                  type="button"
                  onClick={() => onEventClick(occ)}
                  className="pressable truncate rounded-md px-2 py-1 text-xs font-bold"
                  style={{ backgroundColor: color, color: textOn(color) }}
                >
                  {occ.title}
                </button>
              )
            })}
            {events.length > 3 && (
              <span className="px-2 text-[10px] font-bold text-ink-faint">+{events.length - 3} more</span>
            )}
          </div>
        )
      })}
    </div>
  )
}

function DayHeader({
  day,
  weatherDaily
}: {
  day: DateTime
  weatherDaily?: WeatherDaily
}) {
  const today = isToday(day.toISODate()!)
  const Icon = weatherDaily ? weatherIcon(weatherDaily.code, true) : null
  
  return (
    <div className={`flex flex-col items-center gap-1 pb-2 ${today ? 'text-ember-deep' : 'text-ink'}`}>
      <span className={`text-xs font-extrabold uppercase ${today ? 'text-ember-deep' : 'text-ink-faint'}`}>
        {day.toFormat('ccc')}
      </span>
      <span
        className={`flex h-10 w-10 items-center justify-center rounded-full font-display text-xl ${
          today ? 'bg-ember text-white' : ''
        }`}
      >
        {day.day}
      </span>
      {weatherDaily && Icon && (
        <div className="flex items-center gap-1">
          <Icon size={14} className="text-ember-deep" />
          <span className="text-[10px] font-bold">
            {weatherDaily.high}°
            <span className="text-ink-faint"> {weatherDaily.low}°</span>
          </span>
        </div>
      )}
    </div>
  )
}

export function ScheduleView() {
  const { data: settings } = useSettings()
  const { data: weather } = useWeather()
  const scheduleDays = settings?.scheduleDays ?? 5
  const initialHourHeight = settings?.scheduleHourHeight ?? 60
  const timeFormat = settings?.timeFormat ?? '12h'
  
  const [hourHeight, setHourHeight] = useState(initialHourHeight)
  const scrollRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const dayRefs = useRef<Map<string, HTMLDivElement | null>>(new Map())
  const now = useNow()
  
  const range = useViewRange()
  const { byDay, peopleById, calendarsById } = useCalendarData(range)
  const openCreate = useUi((s) => s.openCreate)
  const openEdit = useUi((s) => s.openEdit)
  const focusedDate = useUi((s) => s.focusedDate)
  const eventMutations = useEventMutations()
  const pushToast = useToasts((s) => s.push)
  
  const weekStartsOn = settings?.weekStartsOn ?? 0
  const focusedDt = DateTime.fromISO(focusedDate, { zone: ZONE })
  const target = weekStartsOn === 0 ? 7 : 1
  let start = focusedDt
  while (start.weekday !== target) start = start.minus({ days: 1 })
  
  const days = Array.from({ length: scheduleDays }, (_, i) => start.plus({ days: i }))
  
  const weatherByDate = new Map<string, WeatherDaily>()
  if (weather?.daily) {
    for (const d of weather.daily) {
      weatherByDate.set(d.date, d)
    }
  }
  
  const {
    context: { dragging, dropTargetDate, dropTargetMinutes },
    startDrag,
    updateDrag,
    endDrag,
    cancelDrag,
    setDropTarget,
    getDragStyles,
    suppressClick
  } = useEventDrag({
    onMoveEvent: (input, occ) => {
      eventMutations.update.mutate(input, {
        onSuccess: () => pushToast(`Moved "${occ.title}"`)
      })
    },
    onCannotMove: (occ) => {
      pushToast(`Cannot move "${occ.title}" — it's from a read-only calendar`)
    }
  })
  
  useEffect(() => {
    if (scrollRef.current) {
      const scrollTop = DEFAULT_START_HOUR * hourHeight
      scrollRef.current.scrollTop = scrollTop
    }
  }, [hourHeight])
  
  const handleZoomIn = () => setHourHeight((h) => Math.min(h + 20, MAX_HOUR_HEIGHT))
  const handleZoomOut = () => setHourHeight((h) => Math.max(h - 20, MIN_HOUR_HEIGHT))
  
  const currentTimeTop = (now.hour * 60 + now.minute) / 60 * hourHeight
  const todayKey = now.toISODate()!

  const findDropTarget = useCallback((e: PointerEvent) => {
    if (!gridRef.current) return
    
    const x = e.clientX
    const y = e.clientY
    
    for (const [dateKey, el] of dayRefs.current) {
      if (!el) continue
      const rect = el.getBoundingClientRect()
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        const relativeY = y - rect.top + (scrollRef.current?.scrollTop ?? 0)
        const rawMinutes = (relativeY / hourHeight) * 60
        const snappedMinutes = snapToGrid(Math.max(0, Math.min(rawMinutes, 24 * 60 - GRID_MINUTES)), GRID_MINUTES)
        setDropTarget(dateKey, snappedMinutes)
        return
      }
    }
    setDropTarget(null, null)
  }, [hourHeight, setDropTarget])

  const handlePointerMove = useCallback((e: PointerEvent) => {
    updateDrag(e)
    if (dragging?.started) {
      findDropTarget(e)
    }
  }, [dragging?.started, updateDrag, findDropTarget])
  
  const handleSlotClick = (day: DateTime) => {
    if (suppressClick()) return
    const dateKey = day.toISODate()!
    openCreate(dateKey)
  }

  const setDayRef = useCallback((key: string, el: HTMLDivElement | null) => {
    if (el) {
      dayRefs.current.set(key, el)
    } else {
      dayRefs.current.delete(key)
    }
  }, [])

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line/30 px-4 pb-2">
        <ChoreProgressPills />
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleZoomOut}
            className="pressable rounded-lg p-2 text-ink-soft hover:bg-paper-deep"
            aria-label="Zoom out"
          >
            <MinusIcon size={18} />
          </button>
          <button
            type="button"
            onClick={handleZoomIn}
            className="pressable rounded-lg p-2 text-ink-soft hover:bg-paper-deep"
            aria-label="Zoom in"
          >
            <PlusIcon size={18} />
          </button>
        </div>
      </div>
      
      <div className="grid border-b border-line/30" style={{ gridTemplateColumns: `60px repeat(${days.length}, 1fr)` }}>
        <div />
        {days.map((day) => (
          <DayHeader
            key={day.toISODate()}
            day={day}
            weatherDaily={weatherByDate.get(day.toISODate()!)}
          />
        ))}
      </div>
      
      <AllDayStrip
        days={days}
        byDay={byDay}
        peopleById={peopleById}
        calendarsById={calendarsById}
        onEventClick={openEdit}
      />
      
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto"
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => endDrag(e)}
        onPointerCancel={(e) => cancelDrag(e)}
      >
        <div ref={gridRef} className="relative grid" style={{ gridTemplateColumns: `60px repeat(${days.length}, 1fr)` }}>
          <div className="sticky left-0 z-10 bg-paper">
            {HOURS.map((hour) => (
              <div
                key={hour}
                className="border-b border-line/20 pr-2 text-right text-xs font-bold text-ink-faint"
                style={{ height: hourHeight }}
              >
                {formatHour(hour, timeFormat)}
              </div>
            ))}
          </div>
          
          {days.map((day) => {
            const dayKey = day.toISODate()!
            const dayOccs = (byDay.get(dayKey) ?? []).filter((o) => !o.allDay)
            const isCurrentDay = dayKey === todayKey
            const overlapColumns = computeOverlapColumns(dayOccs)
            const columnMap = new Map<string, OverlapColumn>()
            for (const col of overlapColumns) {
              columnMap.set(col.occ.key, col)
            }
            
            const isDropTargetDay = dragging?.started && dropTargetDate === dayKey
            const dropIndicatorTop = isDropTargetDay && dropTargetMinutes !== null
              ? (dropTargetMinutes / 60) * hourHeight
              : null
            
            return (
              <div
                key={dayKey}
                ref={(el) => setDayRef(dayKey, el)}
                className={`relative border-l border-line/20 ${isDropTargetDay ? 'bg-ember/5' : ''}`}
              >
                {HOURS.map((hour) => (
                  <div
                    key={hour}
                    className="border-b border-line/20 hover:bg-paper-deep/30"
                    style={{ height: hourHeight }}
                    onClick={() => handleSlotClick(day)}
                  />
                ))}
                
                {isCurrentDay && (
                  <div
                    className="pointer-events-none absolute left-0 right-0 z-20 flex items-center"
                    style={{ top: currentTimeTop }}
                  >
                    <div className="h-2 w-2 rounded-full bg-ember" />
                    <div className="h-0.5 flex-1 bg-ember" />
                  </div>
                )}

                {dropIndicatorTop !== null && (
                  <div
                    className="pointer-events-none absolute left-0 right-0 z-30 h-1 bg-ember rounded-full"
                    style={{ top: dropIndicatorTop - 2 }}
                  />
                )}
                
                {dayOccs.map((occ) => {
                  const colData = columnMap.get(occ.key)
                  const { top, height, left, width } = getOccurrencePosition(
                    occ,
                    day,
                    hourHeight,
                    colData?.column ?? 0,
                    colData?.totalColumns ?? 1
                  )
                  const color = occurrenceColor(occ, peopleById, calendarsById)
                  const isDraggingThis = dragging?.started && dragging.occ.key === occ.key
                  
                  return (
                    <PastelEventCard
                      key={occ.key}
                      occ={occ}
                      color={color}
                      timeFormat={timeFormat}
                      peopleById={peopleById}
                      style={{ top, height, left, width, ...getDragStyles(occ) }}
                      onClick={() => openEdit(occ)}
                      dragHandlers={{
                        onPointerDown: (e) => startDrag(occ, e),
                        onPointerMove: handlePointerMove,
                        onPointerUp: (e) => endDrag(e),
                        onPointerCancel: (e) => cancelDrag(e)
                      }}
                      isDragging={isDraggingThis}
                      suppressClick={suppressClick}
                    />
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
