import { useState } from 'react'
import { DateTime } from 'luxon'
import { eachDay, weekRange } from '@shared/dates'
import { useSettings, useWeather } from '../../api/hooks'
import { useUi, ZONE } from '../../stores/uiStore'
import { occurrenceColor } from '../../lib/colors'
import { isToday, textOn, initials } from '../../lib/format'
import { useCalendarData, useViewRange } from './useCalendarData'
import { PlusIcon } from '../../components/icons'
import { MealsDialog, useMealsForRange } from '../meals/Meals'
import { ChoreProgressPills } from './ChoreProgressPills'
import { weatherIcon } from '../weather/WeatherHeader'
import type { OccurrenceDto, PersonDto, WeatherDaily } from '@shared/types'

function PastelEventCard({
  occ,
  color,
  peopleById,
  onClick
}: {
  occ: OccurrenceDto
  color: string
  peopleById: Map<string, PersonDto>
  onClick: () => void
}) {
  const assignedPeople = occ.personIds
    .map((id) => peopleById.get(id))
    .filter((p): p is PersonDto => !!p)
  
  const hasMultiplePeople = assignedPeople.length > 1
  const bgColor = `${color}25`
  
  let bgStyle: React.CSSProperties = {
    backgroundColor: bgColor,
    borderLeft: `3px solid ${color}`
  }
  
  if (hasMultiplePeople && occ.allDay) {
    const stripeColors = assignedPeople.slice(0, 4).map((p) => p.color)
    const gradientStops = stripeColors.map((c, i) => {
      const pct = (i / stripeColors.length) * 100
      const nextPct = ((i + 1) / stripeColors.length) * 100
      return `${c}40 ${pct}%, ${c}40 ${nextPct}%`
    }).join(', ')
    bgStyle = {
      background: `repeating-linear-gradient(135deg, ${gradientStops})`,
      backgroundSize: '12px 12px'
    }
  }

  if (occ.allDay) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="pressable flex w-full items-center gap-1 rounded-lg px-2 py-1 text-left"
        style={{ backgroundColor: color, color: textOn(color) }}
      >
        <span className="truncate text-xs font-bold">{occ.title}</span>
        {assignedPeople.length > 0 && (
          <span
            className="ml-auto flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold"
            style={{ backgroundColor: `${textOn(color)}30`, color: textOn(color) }}
          >
            {initials(assignedPeople[0].name).charAt(0)}
          </span>
        )}
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="pressable flex w-full items-center gap-1 rounded-lg px-2 py-1 text-left"
      style={bgStyle}
    >
      <span className="truncate text-xs font-bold text-ink">{occ.title}</span>
      {assignedPeople.length > 0 && (
        <span
          className="ml-auto flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold"
          style={{ backgroundColor: assignedPeople[0].color, color: textOn(assignedPeople[0].color) }}
        >
          {initials(assignedPeople[0].name).charAt(0)}
        </span>
      )}
    </button>
  )
}

function DayCell({
  day,
  occurrences,
  isCompact,
  peopleById,
  calendarsById,
  weatherDaily,
  onCreateEvent,
  onEditEvent
}: {
  day: DateTime
  occurrences: OccurrenceDto[]
  isCompact?: boolean
  peopleById: Map<string, PersonDto>
  calendarsById: Map<string, import('@shared/types').CalendarDto>
  weatherDaily?: WeatherDaily
  onCreateEvent: () => void
  onEditEvent: (occ: OccurrenceDto) => void
}) {
  const today = isToday(day.toISODate()!)
  const Icon = weatherDaily ? weatherIcon(weatherDaily.code, true) : null
  const maxItems = isCompact ? 2 : 4

  return (
    <div
      className={`flex min-h-0 flex-col rounded-xl p-2 ${
        today ? 'bg-sun-soft ring-2 ring-sun' : 'bg-paper-deep/40'
      }`}
    >
      <button
        type="button"
        onClick={onCreateEvent}
        className="pressable group mb-1 flex items-center gap-2 rounded-lg px-1 py-0.5"
      >
        <span className={`text-xs font-extrabold uppercase ${today ? 'text-ember-deep' : 'text-ink-faint'}`}>
          {day.toFormat('ccc')}
        </span>
        <span
          className={`flex h-7 w-7 items-center justify-center rounded-full font-display text-base ${
            today ? 'bg-ember text-white' : 'text-ink'
          }`}
        >
          {day.day}
        </span>
        {Icon && weatherDaily && (
          <div className="ml-auto flex items-center gap-1">
            <Icon size={12} className="text-ember-deep" />
            <span className="text-[10px] font-bold text-ink-faint">{weatherDaily.high}°</span>
          </div>
        )}
        <PlusIcon size={12} className="ml-auto text-ink-faint opacity-0 transition-opacity group-hover:opacity-100" />
      </button>
      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
        {occurrences.slice(0, maxItems).map((occ) => (
          <PastelEventCard
            key={occ.key}
            occ={occ}
            color={occurrenceColor(occ, peopleById, calendarsById)}
            peopleById={peopleById}
            onClick={() => onEditEvent(occ)}
          />
        ))}
        {occurrences.length > maxItems && (
          <span className="px-1 text-[10px] font-bold text-ink-faint">+{occurrences.length - maxItems} more</span>
        )}
      </div>
    </div>
  )
}

export function WeekTwoRowView() {
  const range = useViewRange()
  const { byDay, peopleById, calendarsById } = useCalendarData(range)
  const { data: settings } = useSettings()
  const { data: weather } = useWeather()
  const openCreate = useUi((s) => s.openCreate)
  const openEdit = useUi((s) => s.openEdit)
  const focusedDate = useUi((s) => s.focusedDate)
  const days = eachDay(range, ZONE)
  const mealsByDay = useMealsForRange(range)
  const [mealDate, setMealDate] = useState<string | null>(null)
  
  const weatherByDate = new Map<string, WeatherDaily>()
  if (weather?.daily) {
    for (const d of weather.daily) {
      weatherByDate.set(d.date, d)
    }
  }
  
  const weekStartsOn = settings?.weekStartsOn ?? 0
  const focusedDt = DateTime.fromISO(focusedDate, { zone: ZONE })
  const target = weekStartsOn === 0 ? 7 : 1
  let currentWeekStart = focusedDt
  while (currentWeekStart.weekday !== target) currentWeekStart = currentWeekStart.minus({ days: 1 })
  const nextWeekStart = currentWeekStart.plus({ weeks: 1 })
  
  const nextWeekRange = weekRange(nextWeekStart.toISODate()!, ZONE, weekStartsOn)
  const { byDay: nextWeekByDay } = useCalendarData(nextWeekRange)
  const nextWeekDays = eachDay(nextWeekRange, ZONE)

  const topRowDays = days.slice(0, 4)
  const bottomRowDays = days.slice(4, 7)

  return (
    <div className="flex h-full flex-col gap-3 px-4 pb-4">
      <ChoreProgressPills />
      
      <div className="grid flex-1 grid-cols-4 gap-2">
        {topRowDays.map((day, i) => {
          const key = day.toISODate()!
          return (
            <div key={key} className="animate-rise min-h-0" style={{ animationDelay: `${i * 30}ms` }}>
              <DayCell
                day={day}
                occurrences={byDay.get(key) ?? []}
                peopleById={peopleById}
                calendarsById={calendarsById}
                weatherDaily={weatherByDate.get(key)}
                onCreateEvent={() => openCreate(key)}
                onEditEvent={openEdit}
              />
            </div>
          )
        })}
      </div>
      
      <div className="grid flex-1 grid-cols-4 gap-2">
        {bottomRowDays.map((day, i) => {
          const key = day.toISODate()!
          return (
            <div key={key} className="animate-rise min-h-0" style={{ animationDelay: `${(i + 4) * 30}ms` }}>
              <DayCell
                day={day}
                occurrences={byDay.get(key) ?? []}
                peopleById={peopleById}
                calendarsById={calendarsById}
                weatherDaily={weatherByDate.get(key)}
                onCreateEvent={() => openCreate(key)}
                onEditEvent={openEdit}
              />
            </div>
          )
        })}
        
        <div className="animate-rise flex min-h-0 flex-col rounded-xl bg-paper-deep/30 p-2" style={{ animationDelay: '210ms' }}>
          <div className="mb-1 px-1 text-xs font-extrabold text-ink-faint uppercase">Next Week</div>
          <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
            {nextWeekDays.slice(0, 3).map((day) => {
              const key = day.toISODate()!
              const occs = nextWeekByDay.get(key) ?? []
              if (occs.length === 0) return null
              return (
                <div key={key} className="flex items-center gap-2">
                  <span className="w-8 text-[10px] font-bold text-ink-faint">{day.toFormat('ccc')}</span>
                  <div className="flex min-w-0 flex-1 flex-wrap gap-1">
                    {occs.slice(0, 2).map((occ) => {
                      const color = occurrenceColor(occ, peopleById, calendarsById)
                      return (
                        <span
                          key={occ.key}
                          className="truncate rounded px-1.5 py-0.5 text-[10px] font-bold"
                          style={occ.allDay ? { backgroundColor: color, color: textOn(color) } : { backgroundColor: `${color}25`, color }}
                        >
                          {occ.title}
                        </span>
                      )
                    })}
                    {occs.length > 2 && <span className="text-[10px] font-bold text-ink-faint">+{occs.length - 2}</span>}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
      
      <MealsDialog date={mealDate} meals={mealDate ? (mealsByDay.get(mealDate) ?? []) : []} onClose={() => setMealDate(null)} />
    </div>
  )
}
