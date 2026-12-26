import { DateTime } from 'luxon'
import { useState } from 'react'
import { usePeople, useSettings } from '../../api/hooks'
import { useUi, ZONE } from '../../stores/uiStore'
import { IconButton } from '../../components/ui'
import { CameraIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon } from '../../components/icons'
import { WeatherButton } from '../weather/WeatherHeader'
import { Avatar } from '../../components/Avatar'
import { useNow } from '../../lib/useNow'
import { viewHasPeriod, viewMovement } from '@shared/views'
import type { CalendarViewKind } from '@shared/types'
import { CameraCaptureDialog } from '../kiosk/CameraCaptureDialog'

function periodLabel(view: CalendarViewKind, focusedDate: string, weekStartsOn: 0 | 1, scheduleDays: 3 | 5 | 7): string {
  const d = DateTime.fromISO(focusedDate, { zone: ZONE })
  switch (view) {
    case 'month':
      return d.toFormat('LLLL yyyy')
    case 'agenda':
      return `From ${d.toFormat('LLL d')}`
    case 'schedule':
    case 'week': {
      const target = weekStartsOn === 0 ? 7 : 1
      let start = d
      while (start.weekday !== target) start = start.minus({ days: 1 })
      const days = view === 'schedule' ? scheduleDays : 7
      const end = start.plus({ days: days - 1 })
      return start.month === end.month
        ? `${start.toFormat('LLL d')} – ${end.toFormat('d')}`
        : `${start.toFormat('LLL d')} – ${end.toFormat('LLL d')}`
    }
    default:
      return d.toFormat('LLL d')
  }
}

export function Header() {
  const now = useNow()
  const { data: settings } = useSettings()
  const { data: people = [] } = usePeople()
  const view = useUi((s) => s.view)
  const focusedDate = useUi((s) => s.focusedDate)
  const step = useUi((s) => s.step)
  const goToday = useUi((s) => s.goToday)
  const hiddenPeople = useUi((s) => s.hiddenPeople)
  const togglePerson = useUi((s) => s.togglePerson)
  const weekStartsOn = settings?.weekStartsOn ?? 0
  const scheduleDays = settings?.scheduleDays ?? 5
  const timeFormat = settings?.timeFormat ?? '12h'
  const [cameraOpen, setCameraOpen] = useState(false)

  return (
    <header className="flex items-center gap-3 border-b border-line/30 px-4 py-3">
      <button type="button" onClick={goToday} className="pressable flex shrink-0 items-center gap-3 text-left">
        <div>
          <div className="font-display text-2xl leading-none font-semibold tracking-tight">
            {now.toFormat('cccc')}
          </div>
          <div className="mt-0.5 text-sm font-bold text-ink-soft">{now.toFormat('LLLL d')}</div>
        </div>
        <div className="w-px self-stretch bg-ink-faint/30" />
        <div className="font-display text-2xl leading-none font-semibold tracking-tight tabular-nums">
          {timeFormat === '24h' ? (
            now.toFormat('HH:mm')
          ) : (
            <>
              {now.toFormat('h:mm')}
              <span className="ml-1 text-sm font-bold text-ink-soft">
                {now.toFormat('a').toLowerCase()}
              </span>
            </>
          )}
        </div>
      </button>

      <WeatherButton />

      {viewHasPeriod(view) && (
        <div className="flex shrink-0 items-center gap-1 rounded-xl bg-paper-deep/70 p-1">
          <IconButton label={viewMovement(view) === 'month' ? 'Previous month' : 'Previous'} onClick={() => step(-1)} className="h-9 w-9">
            <ChevronLeftIcon size={18} />
          </IconButton>
          <button
            type="button"
            onClick={goToday}
            className="pressable min-w-20 rounded-lg px-2 py-1.5 text-center text-sm font-extrabold text-ink"
          >
            {periodLabel(view, focusedDate, weekStartsOn, scheduleDays)}
          </button>
          <IconButton label={viewMovement(view) === 'month' ? 'Next month' : 'Next'} onClick={() => step(1)} className="h-9 w-9">
            <ChevronRightIcon size={18} />
          </IconButton>
        </div>
      )}

      <div className="flex-1" />

      {people.length > 0 && (
        <div className={`flex shrink-0 items-center ${people.length >= 4 ? '-space-x-1.5' : 'gap-1'}`}>
          {people.map((p) => {
            const hidden = hiddenPeople.includes(p.id)
            return (
              <button
                key={p.id}
                type="button"
                aria-label={`${hidden ? 'Show' : 'Hide'} ${p.name}`}
                title={p.name}
                onClick={() => togglePerson(p.id)}
                className={`pressable flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-2 ring-paper transition-all ${
                  hidden ? 'opacity-35 grayscale' : 'shadow-card'
                }`}
              >
                <Avatar person={p} className="h-9 w-9 rounded-full text-xs" />
              </button>
            )
          })}
        </div>
      )}

      <IconButton label="Take a photo" onClick={() => setCameraOpen(true)} className="h-10 w-10">
        <CameraIcon size={20} />
      </IconButton>

      <CameraCaptureDialog open={cameraOpen} onClose={() => setCameraOpen(false)} />
    </header>
  )
}

export function Fab() {
  const openCreate = useUi((s) => s.openCreate)
  return (
    <button
      type="button"
      aria-label="Add event"
      onClick={() => openCreate()}
      className="pressable fixed right-7 bottom-7 z-30 flex h-16 w-16 items-center justify-center rounded-full bg-ember text-white shadow-float hover:bg-ember-deep"
    >
      <PlusIcon size={28} />
    </button>
  )
}
