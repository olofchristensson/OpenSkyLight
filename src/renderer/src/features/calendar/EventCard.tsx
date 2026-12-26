import type { PointerEvent } from 'react'
import type { OccurrenceDto, PersonDto } from '@shared/types'
import { formatTime, textOn, initials } from '../../lib/format'
import { MapPinIcon, RepeatIcon } from '../../components/icons'

function InitialBadge({ person, size = 'sm' }: { person: PersonDto; size?: 'sm' | 'md' }) {
  const sizeClasses = size === 'md' ? 'h-7 w-7 text-xs' : 'h-5 w-5 text-[10px]'
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full font-bold ${sizeClasses}`}
      style={{ backgroundColor: person.color, color: textOn(person.color) }}
      title={person.name}
    >
      {initials(person.name).charAt(0)}
    </span>
  )
}

export function PersonBadges({
  personIds,
  peopleById,
  size = 'sm'
}: {
  personIds: string[]
  peopleById: Map<string, PersonDto>
  size?: 'sm' | 'md'
}) {
  const people = personIds.map((id) => peopleById.get(id)).filter((p): p is PersonDto => !!p)
  if (people.length === 0) return null
  
  return (
    <span className={`flex shrink-0 ${size === 'md' ? '-space-x-2' : '-space-x-1'}`}>
      {people.slice(0, 3).map((p) => (
        <InitialBadge key={p.id} person={p} size={size} />
      ))}
      {people.length > 3 && (
        <span className={`flex items-center justify-center rounded-full bg-paper-deep font-bold ring-2 ring-card ${
          size === 'md' ? 'h-7 w-7 text-xs' : 'h-5 w-5 text-[10px]'
        }`}>
          +{people.length - 3}
        </span>
      )}
    </span>
  )
}

export function PersonDots({ personIds, peopleById }: { personIds: string[]; peopleById: Map<string, PersonDto> }) {
  if (personIds.length < 2) return null
  return (
    <span className="ml-auto flex shrink-0 -space-x-1.5">
      {personIds.slice(0, 4).map((id) => {
        const p = peopleById.get(id)
        if (!p) return null
        return (
          <span
            key={id}
            className="h-3.5 w-3.5 rounded-full ring-2 ring-card"
            style={{ backgroundColor: p.color }}
          />
        )
      })}
    </span>
  )
}

export interface DragHandlers {
  onPointerDown: (e: PointerEvent) => void
  onPointerMove: (e: PointerEvent) => void
  onPointerUp: (e: PointerEvent) => void
  onPointerCancel: (e: PointerEvent) => void
}

function getMultiPersonBackground(personIds: string[], peopleById: Map<string, PersonDto>, baseColor: string): React.CSSProperties {
  const people = personIds.map((id) => peopleById.get(id)).filter((p): p is PersonDto => !!p)
  if (people.length <= 1) {
    return { backgroundColor: `${baseColor}20` }
  }
  
  const stripeColors = people.slice(0, 4).map((p) => p.color)
  const gradientStops = stripeColors.map((c, i) => {
    const pct = (i / stripeColors.length) * 100
    const nextPct = ((i + 1) / stripeColors.length) * 100
    return `${c}20 ${pct}%, ${c}20 ${nextPct}%`
  }).join(', ')
  
  return {
    background: `repeating-linear-gradient(135deg, ${gradientStops})`,
    backgroundSize: '16px 16px'
  }
}

export function EventCard({
  occ,
  color,
  timeFormat,
  peopleById,
  onTap,
  size = 'md',
  dragHandlers,
  dragStyle,
  isDragging,
  suppressClick
}: {
  occ: OccurrenceDto
  color: string
  timeFormat: '12h' | '24h'
  peopleById: Map<string, PersonDto>
  onTap: () => void
  size?: 'md' | 'lg'
  dragHandlers?: DragHandlers
  dragStyle?: React.CSSProperties
  isDragging?: boolean
  suppressClick?: () => boolean
}) {
  const handleClick = (e: React.MouseEvent) => {
    if (isDragging || suppressClick?.()) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    onTap()
  }

  const hasMultiplePeople = occ.personIds.length > 1

  if (occ.allDay) {
    const bgStyle = hasMultiplePeople
      ? getMultiPersonBackground(occ.personIds, peopleById, color)
      : { backgroundColor: color }
    
    return (
      <button
        type="button"
        onClick={handleClick}
        {...dragHandlers}
        className={`pressable relative flex w-full items-center gap-2 rounded-xl px-3 text-left font-bold shadow-card ${
          size === 'lg' ? 'min-h-14 text-lg' : 'min-h-11 text-[15px]'
        } ${!occ.readOnly && dragHandlers ? 'cursor-grab active:cursor-grabbing touch-none' : ''}`}
        style={{ 
          ...bgStyle,
          color: hasMultiplePeople ? 'var(--color-ink)' : textOn(color),
          borderLeft: hasMultiplePeople ? `4px solid ${color}` : undefined,
          ...dragStyle 
        }}
      >
        <span className="min-w-0 flex-1 truncate">{occ.title}</span>
        {occ.isRecurring && <RepeatIcon size={14} className="shrink-0 opacity-70" />}
        <PersonBadges personIds={occ.personIds} peopleById={peopleById} size={size === 'lg' ? 'md' : 'sm'} />
      </button>
    )
  }

  const bgStyle = getMultiPersonBackground(occ.personIds, peopleById, color)
  
  return (
    <button
      type="button"
      onClick={handleClick}
      {...dragHandlers}
      className={`pressable relative w-full rounded-xl text-left shadow-card ${
        size === 'lg' ? 'p-4' : 'px-3 py-2'
      } ${!occ.readOnly && dragHandlers ? 'cursor-grab active:cursor-grabbing touch-none' : ''}`}
      style={{ ...bgStyle, borderLeft: `4px solid ${color}`, ...dragStyle }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={`font-extrabold ${size === 'lg' ? 'text-base' : 'text-[13px]'}`} style={{ color }}>
              {formatTime(occ.start, timeFormat)}
            </span>
            {occ.isRecurring && <RepeatIcon size={13} className="shrink-0 text-ink-faint" />}
          </div>
          <div className={`truncate font-bold text-ink ${size === 'lg' ? 'text-xl' : 'text-[15px]'}`}>{occ.title}</div>
          {size === 'lg' && occ.location && (
            <div className="mt-1 flex items-center gap-1 text-sm font-semibold text-ink-soft">
              <MapPinIcon size={14} />
              <span className="truncate">{occ.location}</span>
            </div>
          )}
        </div>
        <PersonBadges personIds={occ.personIds} peopleById={peopleById} size={size === 'lg' ? 'md' : 'sm'} />
      </div>
    </button>
  )
}
