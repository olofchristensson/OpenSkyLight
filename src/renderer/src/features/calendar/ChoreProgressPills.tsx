import { DateTime } from 'luxon'
import { useChoresDay, usePeople } from '../../api/hooks'
import { useUi, ZONE } from '../../stores/uiStore'
import type { DayChoreDto, PersonDto } from '@shared/types'
import { textOn } from '../../lib/format'

interface PersonProgress {
  person: PersonDto
  done: number
  total: number
}

function computeProgress(chores: DayChoreDto[], people: PersonDto[]): PersonProgress[] {
  const byPerson = new Map<string, { done: number; total: number }>()
  
  for (const person of people) {
    byPerson.set(person.id, { done: 0, total: 0 })
  }
  
  for (const chore of chores) {
    if (chore.upForGrabs) continue
    if (!chore.personId) continue
    const stats = byPerson.get(chore.personId)
    if (stats) {
      stats.total++
      if (chore.completed) stats.done++
    }
  }
  
  return people
    .map((person) => {
      const stats = byPerson.get(person.id)
      return {
        person,
        done: stats?.done ?? 0,
        total: stats?.total ?? 0
      }
    })
    .filter((p) => p.total > 0)
}

function ProgressPill({ progress }: { progress: PersonProgress }) {
  const { person, done, total } = progress
  const hiddenPeople = useUi((s) => s.hiddenPeople)
  const togglePerson = useUi((s) => s.togglePerson)
  const isHidden = hiddenPeople.includes(person.id)
  const percentage = total > 0 ? (done / total) * 100 : 0
  const initial = person.name.charAt(0).toUpperCase()

  return (
    <button
      type="button"
      onClick={() => togglePerson(person.id)}
      className={`pressable relative flex items-center gap-2 overflow-hidden rounded-full border-2 px-3 py-1.5 transition-all ${
        isHidden ? 'opacity-50 grayscale' : ''
      }`}
      style={{
        borderColor: person.color,
        backgroundColor: `${person.color}15`
      }}
      title={`${person.name}: ${done}/${total} chores done${isHidden ? ' (hidden)' : ''}`}
    >
      <div
        className="absolute inset-y-0 left-0 transition-all"
        style={{
          width: `${percentage}%`,
          backgroundColor: `${person.color}30`
        }}
      />
      <div className="relative z-10 flex items-center gap-2">
        <span
          className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold"
          style={{ backgroundColor: person.color, color: textOn(person.color) }}
        >
          {initial}
        </span>
        <span className="text-sm font-bold" style={{ color: person.color }}>
          {done}/{total}
        </span>
      </div>
    </button>
  )
}

export function ChoreProgressPills() {
  const { data: people = [] } = usePeople()
  const today = DateTime.now().setZone(ZONE).toISODate()!
  const { data: chores = [] } = useChoresDay(today)
  
  const progressList = computeProgress(chores, people)
  
  if (progressList.length === 0) return null
  
  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-2">
      {progressList.map((progress) => (
        <ProgressPill key={progress.person.id} progress={progress} />
      ))}
    </div>
  )
}
