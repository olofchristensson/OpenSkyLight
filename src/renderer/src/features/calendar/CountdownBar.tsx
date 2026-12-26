import { useEffect, useState } from 'react'
import { useCountdowns, useEventDetail, useEventMutations } from '../../api/hooks'
import { useUi } from '../../stores/uiStore'
import { Dialog } from '../../components/ui'
import { XIcon, PencilIcon } from '../../components/icons'
import type { CountdownDto } from '@shared/types'

const ROTATE_MS = 8000

/**
 * The countdown strip: "🎄 in 9 days — Christmas at Grandma's", sitting under
 * the header in every view.
 *
 * Two slots rather than a scrolling row: a countdown is meant to be read from
 * across the kitchen, so showing four of them smaller would defeat the point.
 * The rest rotate through, and tapping opens the full list.
 */
export function CountdownBar() {
  const { data: countdowns = [] } = useCountdowns()
  const [offset, setOffset] = useState(0)
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    if (countdowns.length <= 2) {
      setOffset(0)
      return
    }
    const t = setInterval(() => setOffset((n) => (n + 1) % countdowns.length), ROTATE_MS)
    return () => clearInterval(t)
  }, [countdowns.length])

  if (countdowns.length === 0) return null
  const shown = countdowns.length <= 2
    ? countdowns
    : [countdowns[offset % countdowns.length], countdowns[(offset + 1) % countdowns.length]]

  return (
    <>
      <button
        type="button"
        onClick={() => setShowAll(true)}
        className="flex w-full flex-wrap items-center justify-center gap-x-6 gap-y-1 bg-paper-deep/60 px-6 py-2 text-center"
        aria-label="Show all countdowns"
      >
        {shown.map((c) => (
          <span key={c.masterId} className="flex items-baseline gap-2">
            <span aria-hidden className="text-xl">{c.emoji}</span>
            <span className="text-base font-extrabold text-ink-soft">{c.label}</span>
            <span className="max-w-[38ch] truncate text-base font-bold text-ink">{c.title}</span>
          </span>
        ))}
        {countdowns.length > 2 && (
          <span className="text-sm font-bold text-ink-faint">+{countdowns.length - 2} more</span>
        )}
      </button>
      {showAll && (
        <CountdownDialog countdowns={countdowns} onClose={() => setShowAll(false)} />
      )}
    </>
  )
}

function CountdownDialog({ countdowns, onClose }: { countdowns: CountdownDto[]; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} title="Counting down">
      <div className="flex flex-col gap-3">
        {countdowns.map((c) => (
          <CountdownRow key={c.masterId} countdown={c} onClose={onClose} />
        ))}
        {countdowns.length === 0 && (
          <div className="py-8 text-center text-base font-semibold text-ink-faint">
            No countdowns yet. Enable countdown on an event to see it here.
          </div>
        )}
      </div>
    </Dialog>
  )
}

function CountdownRow({ countdown, onClose }: { countdown: CountdownDto; onClose: () => void }) {
  const openEdit = useUi((s) => s.openEdit)
  const { data: eventDetail } = useEventDetail(countdown.eventId)
  const mutations = useEventMutations()
  const [removing, setRemoving] = useState(false)

  const handleEdit = () => {
    if (!eventDetail) return
    onClose()
    openEdit({
      key: `${countdown.eventId}|${countdown.start}`,
      eventId: countdown.eventId,
      masterId: countdown.masterId,
      calendarId: eventDetail.calendarId,
      title: countdown.title,
      location: eventDetail.location,
      start: countdown.start,
      end: eventDetail.endAt,
      allDay: eventDetail.allDay,
      isRecurring: !!eventDetail.rrule,
      readOnly: eventDetail.readOnly,
      reminderMinutes: eventDetail.reminderMinutes,
      countdown: eventDetail.countdown,
      countdownEmoji: eventDetail.countdownEmoji,
      occurrenceStart: countdown.start,
      personIds: eventDetail.personIds
    })
  }

  const handleRemoveCountdown = () => {
    if (removing) return
    setRemoving(true)
    mutations.update.mutate(
      {
        id: countdown.masterId,
        scope: 'all',
        occurrenceStart: countdown.start,
        changes: { countdown: false }
      },
      {
        onSettled: () => setRemoving(false)
      }
    )
  }

  return (
    <div className="group flex items-center gap-4 rounded-2xl bg-paper-deep/50 p-4 transition-colors hover:bg-paper-deep/70">
      <span className="text-4xl" aria-hidden>{countdown.emoji}</span>
      <button
        type="button"
        onClick={handleEdit}
        className="min-w-0 flex-1 text-left"
        disabled={!eventDetail}
      >
        <div className="truncate text-xl font-extrabold text-ink">{countdown.title}</div>
        <div className="text-base font-bold text-ink-soft">{countdown.label}</div>
      </button>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={handleEdit}
          disabled={!eventDetail}
          className="pressable rounded-lg p-2 text-ink-soft opacity-0 transition-opacity hover:bg-paper-deep group-hover:opacity-100"
          aria-label="Edit event"
        >
          <PencilIcon size={18} />
        </button>
        <button
          type="button"
          onClick={handleRemoveCountdown}
          disabled={removing}
          className="pressable rounded-lg p-2 text-ink-soft opacity-0 transition-opacity hover:bg-ember/20 hover:text-ember group-hover:opacity-100"
          aria-label="Remove countdown"
        >
          <XIcon size={18} />
        </button>
      </div>
    </div>
  )
}
