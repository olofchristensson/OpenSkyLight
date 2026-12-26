import { useState, useRef, useCallback, type PointerEvent } from 'react'
import { DateTime } from 'luxon'
import { eachDay } from '@shared/dates'
import { useEventMutations, useMealMutations, useSettings, useWeather } from '../../api/hooks'
import { useUi, ZONE } from '../../stores/uiStore'
import { occurrenceColor } from '../../lib/colors'
import { isToday } from '../../lib/format'
import { EventCard } from './EventCard'
import { useCalendarData, useViewRange } from './useCalendarData'
import { PlusIcon } from '../../components/icons'
import { MealsDialog, MealStrip, useMealsForRange } from '../meals/Meals'
import { useEventDrag } from './useEventDrag'
import { useToasts } from '../../stores/toastStore'
import { ChoreProgressPills } from './ChoreProgressPills'
import { weatherIcon } from '../weather/WeatherHeader'
import type { WeatherDaily } from '@shared/types'

export function WeekView() {
  const range = useViewRange()
  const { byDay, peopleById, calendarsById } = useCalendarData(range)
  const { data: settings } = useSettings()
  const { data: weather } = useWeather()
  const openCreate = useUi((s) => s.openCreate)
  const openEdit = useUi((s) => s.openEdit)
  const timeFormat = settings?.timeFormat ?? '12h'
  const days = eachDay(range, ZONE)
  const mealsByDay = useMealsForRange(range)
  const mealMutations = useMealMutations()
  const eventMutations = useEventMutations()
  const [mealDate, setMealDate] = useState<string | null>(null)
  const pushToast = useToasts((s) => s.push)

  const weatherByDate = new Map<string, WeatherDaily>()
  if (weather?.daily) {
    for (const d of weather.daily) {
      weatherByDate.set(d.date, d)
    }
  }

  const dayRefs = useRef<Map<string, HTMLDivElement | null>>(new Map())
  const containerRef = useRef<HTMLDivElement>(null)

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

  const setDayRef = useCallback((key: string, el: HTMLDivElement | null) => {
    if (el) {
      dayRefs.current.set(key, el)
    } else {
      dayRefs.current.delete(key)
    }
  }, [])

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 px-6 pb-2">
        <ChoreProgressPills />
      </div>
      <div
        ref={containerRef}
        className="grid min-h-0 flex-1 grid-cols-7 gap-3 px-6 pb-6"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        {days.map((day, i) => {
          const key = day.toISODate()!
          const occurrences = byDay.get(key) ?? []
          const today = isToday(key)
          const isDropTarget = dragging?.started && dropTargetDate === key
          const originalDateKey = dragging?.occ
            ? DateTime.fromISO(dragging.occ.start, { zone: 'utc' }).setZone(ZONE).toISODate()
            : null
          const isOriginalDay = key === originalDateKey
          const dayWeather = weatherByDate.get(key)
          const WeatherIcon = dayWeather ? weatherIcon(dayWeather.code, true) : null

          return (
            <div
              key={key}
              ref={(el) => setDayRef(key, el)}
              className={`animate-rise flex min-h-0 flex-col rounded-card p-2 transition-colors ${
                today ? 'bg-sun-soft shadow-card ring-2 ring-sun' : 'bg-paper-deep/40'
              } ${isDropTarget && !isOriginalDay ? 'ring-2 ring-ember bg-ember/10' : ''}`}
              style={{ animationDelay: `${i * 45}ms` }}
            >
              <button
                type="button"
                onClick={() => openCreate(key)}
                className="pressable group mb-2 flex items-center gap-2 rounded-xl px-2 py-1"
              >
                <div className="flex items-baseline gap-2">
                  <span className={`text-sm font-extrabold uppercase ${today ? 'text-ember-deep' : 'text-ink-faint'}`}>
                    {day.toFormat('ccc')}
                  </span>
                  <span
                    className={`font-display text-3xl ${
                      today
                        ? 'flex h-11 w-11 items-center justify-center rounded-full bg-ember leading-none text-white'
                        : 'text-ink'
                    }`}
                  >
                    {day.day}
                  </span>
                </div>
                {WeatherIcon && dayWeather && (
                  <div className="ml-auto flex items-center gap-1">
                    <WeatherIcon size={16} className="text-ember-deep" />
                    <span className="text-xs font-bold text-ink-faint">{dayWeather.high}°</span>
                  </div>
                )}
                <PlusIcon size={16} className={`${WeatherIcon ? '' : 'ml-auto'} text-ink-faint opacity-0 transition-opacity group-hover:opacity-100`} />
              </button>
              <div
                className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto"
                onClick={(e) => {
                  if (e.target === e.currentTarget && !dragging?.started) openCreate(key)
                }}
              >
                {occurrences.map((occ) => {
                  const isDraggingThis = dragging?.started && dragging.occ.key === occ.key
                  return (
                    <EventCard
                      key={occ.key}
                      occ={occ}
                      color={occurrenceColor(occ, peopleById, calendarsById)}
                      timeFormat={timeFormat}
                      peopleById={peopleById}
                      onTap={() => openEdit(occ)}
                      dragHandlers={{
                        onPointerDown: (e) => startDrag(occ, e),
                        onPointerMove: handlePointerMove,
                        onPointerUp: handlePointerUp,
                        onPointerCancel: handlePointerCancel
                      }}
                      dragStyle={getDragStyles(occ)}
                      isDragging={isDraggingThis}
                      suppressClick={suppressClick}
                    />
                  )
                })}
                {occurrences.length === 0 && (
                  <div className="flex-1" onClick={() => !dragging?.started && openCreate(key)} />
                )}
              </div>
              <div className="mt-2">
                <MealStrip
                  date={key}
                  meals={mealsByDay.get(key) ?? []}
                  onOpen={setMealDate}
                  onMove={(id, date, slot) => mealMutations.move.mutate({ id, date, slot })}
                />
              </div>
            </div>
          )
        })}
        <MealsDialog date={mealDate} meals={mealDate ? (mealsByDay.get(mealDate) ?? []) : []} onClose={() => setMealDate(null)} />
      </div>
    </div>
  )
}

export function dayLabel(dateIso: string): string {
  return DateTime.fromISO(dateIso, { zone: ZONE }).toFormat('cccc, LLLL d')
}
