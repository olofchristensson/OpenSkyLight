import { useState } from 'react'
import type { CalendarViewKind } from '@shared/types'
import { useUi } from '../../stores/uiStore'
import {
  HomeIcon,
  CalendarIcon,
  ClipboardIcon,
  StarIcon,
  UtensilsIcon,
  ShoppingBagIcon,
  ListIcon,
  BedIcon,
  BotIcon,
  GearIcon,
  ChevronDownIcon
} from '../../components/icons'
import { isCalendarView } from '@shared/views'

interface SidebarItem {
  id: CalendarViewKind | 'calendar'
  icon: typeof HomeIcon
  label: string
  subItems?: { id: CalendarViewKind; label: string }[]
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'home', icon: HomeIcon, label: 'Home' },
  {
    id: 'calendar',
    icon: CalendarIcon,
    label: 'Calendar',
    subItems: [
      { id: 'schedule', label: 'Schedule' },
      { id: 'day', label: 'Day' },
      { id: 'week', label: 'Week' },
      { id: 'month', label: 'Month' },
      { id: 'agenda', label: 'Agenda' }
    ]
  },
  { id: 'chores', icon: ClipboardIcon, label: 'Tasks' },
  { id: 'rewards', icon: StarIcon, label: 'Rewards' },
  { id: 'recipes', icon: UtensilsIcon, label: 'Meals' },
  { id: 'groceries', icon: ShoppingBagIcon, label: 'Groceries' },
  { id: 'lists', icon: ListIcon, label: 'Lists' },
  { id: 'reminders', icon: BedIcon, label: 'Sleep' },
  { id: 'assistant', icon: BotIcon, label: 'Assistant' }
]

function SidebarButton({
  item,
  isActive,
  onClick,
  isExpanded,
  onToggleExpand
}: {
  item: SidebarItem
  isActive: boolean
  onClick: () => void
  isExpanded?: boolean
  onToggleExpand?: () => void
}) {
  const Icon = item.icon
  const hasSubItems = item.subItems && item.subItems.length > 0

  return (
    <button
      type="button"
      onClick={hasSubItems ? onToggleExpand : onClick}
      className={`pressable flex w-full flex-col items-center gap-1 rounded-xl px-2 py-2.5 transition-colors ${
        isActive ? 'bg-ember/15 text-ember-deep' : 'text-ink-soft hover:bg-paper-deep/70'
      }`}
      aria-label={item.label}
    >
      <div className="relative">
        <Icon size={22} />
        {hasSubItems && (
          <ChevronDownIcon
            size={12}
            className={`absolute -bottom-1 -right-1.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
          />
        )}
      </div>
      <span className="text-[10px] font-bold leading-tight">{item.label}</span>
    </button>
  )
}

export function Sidebar() {
  const view = useUi((s) => s.view)
  const setView = useUi((s) => s.setView)
  const setSettingsOpen = useUi((s) => s.setSettingsOpen)
  const [calendarExpanded, setCalendarExpanded] = useState(false)

  const isCalendarActive = isCalendarView(view) && view !== 'home'

  const handleItemClick = (item: SidebarItem) => {
    if (item.id === 'calendar') {
      setCalendarExpanded(!calendarExpanded)
    } else {
      setView(item.id as CalendarViewKind)
    }
  }

  const handleSubItemClick = (subId: CalendarViewKind) => {
    setView(subId)
    setCalendarExpanded(false)
  }

  return (
    <aside className="flex h-full w-20 shrink-0 flex-col border-r border-line/30 bg-paper py-3">
      <nav className="flex flex-1 flex-col items-center gap-1 overflow-y-auto px-2">
        {SIDEBAR_ITEMS.map((item) => {
          const isActive =
            item.id === 'calendar'
              ? isCalendarActive
              : item.id === view || (item.id === 'chores' && (view === 'chores' || view === 'tasks'))

          return (
            <div key={item.id} className="w-full">
              <SidebarButton
                item={item}
                isActive={isActive}
                onClick={() => handleItemClick(item)}
                isExpanded={item.id === 'calendar' ? calendarExpanded : undefined}
                onToggleExpand={item.id === 'calendar' ? () => setCalendarExpanded(!calendarExpanded) : undefined}
              />
              {item.id === 'calendar' && calendarExpanded && item.subItems && (
                <div className="mt-1 flex flex-col gap-0.5 rounded-lg bg-paper-deep/50 p-1">
                  {item.subItems.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => handleSubItemClick(sub.id)}
                      className={`pressable rounded-md px-2 py-1.5 text-[10px] font-bold transition-colors ${
                        view === sub.id ? 'bg-ember/15 text-ember-deep' : 'text-ink-soft hover:bg-paper-deep'
                      }`}
                    >
                      {sub.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </nav>
      <div className="mt-auto flex flex-col items-center gap-1 border-t border-line/30 px-2 pt-3">
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="pressable flex w-full flex-col items-center gap-1 rounded-xl px-2 py-2.5 text-ink-soft hover:bg-paper-deep/70"
          aria-label="Settings"
        >
          <GearIcon size={22} />
          <span className="text-[10px] font-bold leading-tight">Settings</span>
        </button>
      </div>
    </aside>
  )
}
