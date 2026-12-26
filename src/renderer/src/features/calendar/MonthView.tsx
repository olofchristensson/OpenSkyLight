import { useCallback, useRef, type PointerEvent } from 'react'
import { DateTime } from 'luxon'
import { eachDay } from '@shared/dates'
import { useEventMutations, useWeather } from '../../api/hooks'
import { useUi, ZONE } from '../../stores/uiStore'
import { occurrenceColor } from '../../lib/colors'
import { isToday, textOn } from '../../lib/format'
import { useCalendarData, useViewRange } from './useCalendarData'
import { useEventDrag } from './useEventDrag'
import { useToasts } from '../../stores/toastStore'
import { ChoreProgressPills } from './ChoreProgressPills'
import { weatherIcon } from '../weather/WeatherHeader'
import type { WeatherDaily } from '@shared/types'

const MAX_PILLS = 3

export function MonthView() {
  const range = useViewRange()
  const { byDay, peopleById, calendarsById } = useCalendarData(range)
  const { data: weather } = useWeather()
  const focusedDate = useUi((s) => s.focusedDate)
  const setFocusedDate = useUi((s) => s.setFocusedDate)
  const setView = useUi((s) => s.setView)
  const days = eachDay(range, ZONE)
  const focusedMonth = DateTime.fromISO(focusedDate, { zone: ZONE }).month
  const eventMutations = useEventMutations()
  const pushToast = useToasts((s) => s.push)

  const weatherByDate = new Map<string, WeatherDaily>()
  if (weather?.daily) {
    for (const d of weather.daily) {
      weatherByDate.set(d.date, d)
    }
  }

  const dayRefs = useRef<Map<string, HTMLElement | null>>(new Map())

  const {
    context: { dragging, dropTargetDate },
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
        onSuccess: () => {
          pushToast(`Moved "${occ.title}"`)
        }
      })
    },
    onCannotMove: (occ) => {
      pushToast(`Cannot move "${occ.title}" — it's from a read-only calendar`)
    }
  })

  const findDayFromPointer = useCallback((e: PointerEvent): string | null => {
    const x = e.clientX
    const y = e.clientY
    for (const [dateKey, el] of dayRefs.current) {
      if (!el) continue
      const rect = el.getBoundingClientRect()
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        return dateKey
      }
    }
    return null
  }, [])

  const handlePointerMove = useCallback((e: PointerEvent) => {
    updateDrag(e)
    if (dragging?.started) {
      const day = findDayFromPointer(e)
      setDropTarget(day)
    }
  }, [dragging?.started, updateDrag, findDayFromPointer, setDropTarget])

  const handlePointerUp = useCallback((e: PointerEvent) => {
    endDrag(e)
  }, [endDrag])

  const handlePointerCancel = useCallback((e: PointerEvent) => {
    cancelDrag(e)
  }, [cancelDrag])

  const setDayRef = useCallback((key: string, el: HTMLElement | null) => {
    if (el) {
      dayRefs.current.set(key, el)
    } else {
      dayRefs.current.delete(key)
    }
  }, [])

  const openDay = (key: string): void => {
    if (dragging?.started) return
    setFocusedDate(key)
    setView('day')
  }

  return (
    <div
      className="flex h-full flex-col px-6 pb-6"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      <div className="shrink-0 pb-2">
        <ChoreProgressPills />
      </div>
      <div className="grid grid-cols-7 gap-x-2 pb-1">
        {days.slice(0, 7).map((d) => (
          <div key={d.toISODate()} className="px-2 text-sm font-extrabold uppercase text-ink-faint">
            {d.toFormat('ccc')}
          </div>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6 gap-2">
        {days.map((day, i) => {
          const key = day.toISODate()!
          const occurrences = byDay.get(key) ?? []
          const today = isToday(key)
          const inMonth = day.month === focusedMonth
          const overflow = occurrences.length - MAX_PILLS
          const isDropTarget = dragging?.started && dropTargetDate === key
          const originalDateKey = dragging?.occ
            ? DateTime.fromISO(dragging.occ.start, { zone: 'utc' }).setZone(ZONE).toISODate()
            : null
          const isOriginalDay = key === originalDateKey
          const dayWeather = weatherByDate.get(key)
          const WeatherIcon = dayWeather ? weatherIcon(dayWeather.code, true) : null

          return (
            <button
              key={key}
              type="button"
              ref={(el) => setDayRef(key, el)}
              onClick={() => openDay(key)}
              className={`animate-rise pressable flex min-h-0 flex-col overflow-hidden rounded-2xl p-1.5 text-left transition-colors ${
                today ? 'bg-sun-soft ring-2 ring-sun' : inMonth ? 'bg-card/80 shadow-card' : 'bg-paper-deep/30'
              } ${isDropTarget && !isOriginalDay ? 'ring-2 ring-ember bg-ember/10' : ''}`}
              style={{ animationDelay: `${Math.min(i * 12, 400)}ms` }}
            >
              <div className="mb-1 flex items-center justify-between">
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-full font-display text-lg ${
                    today ? 'bg-ember text-white' : inMonth ? 'text-ink' : 'text-ink-faint'
                  }`}
                >
                  {day.day}
                </span>
                {WeatherIcon && dayWeather && (
                  <div className="flex items-center gap-0.5">
                    <WeatherIcon size={12} className="text-ember-deep" />
                    <span className="text-[9px] font-bold text-ink-faint">{dayWeather.high}°</span>
                  </div>
                )}
              </div>
              <span className="flex min-h-0 flex-col gap-1 overflow-hidden">
                {occurrences.slice(0, MAX_PILLS).map((occ) => {
                  const color = occurrenceColor(occ, peopleById, calendarsById)
                  const isDraggingThis = dragging?.started && dragging.occ.key === occ.key
                  const dragStyle = getDragStyles(occ)
                  const canDragThis = !occ.readOnly
                  return (
                    <span
                      key={occ.key}
                      className={`truncate rounded-md px-1.5 py-0.5 text-xs font-bold ${
                        canDragThis ? 'cursor-grab active:cursor-grabbing touch-none' : ''
                      }`}
                      style={{
                        ...(occ.allDay
                          ? { backgroundColor: color, color: textOn(color) }
                          : { backgroundColor: `${color}20`, color: 'var(--color-ink)', borderLeft: `3px solid ${color}` }),
                        ...dragStyle
                      }}
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        startDrag(occ, e)
                      }}
                      onPointerMove={(e) => {
                        e.stopPropagation()
                        handlePointerMove(e)
                      }}
                      onPointerUp={(e) => {
                        e.stopPropagation()
                        handlePointerUp(e)
                      }}
                      onPointerCancel={(e) => {
                        e.stopPropagation()
                        handlePointerCancel(e)
                      }}
                      onClick={(e) => {
                        if (isDraggingThis || suppressClick()) {
                          e.stopPropagation()
                          e.preventDefault()
                        }
                      }}
                    >
                      {occ.title}
                    </span>
                  )
                })}
                {overflow > 0 && <span className="px-1.5 text-xs font-extrabold text-ink-faint">+{overflow} more</span>}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
