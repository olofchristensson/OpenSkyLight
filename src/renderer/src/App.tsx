import { useEffect, useRef } from 'react'
import { usePushInvalidation, useSettings } from './api/hooks'
import { startWallDayClock } from './lib/dayClock'
import { useTheme } from './lib/useTheme'
import { useUi } from './stores/uiStore'
import { isCalendarView } from '@shared/views'
import { HomeView } from './features/home/HomeView'
import { Header, Fab } from './features/shell/Header'
import { Sidebar } from './features/shell/Sidebar'
import { Toasts } from './features/shell/Toasts'
import { StarShower } from './components/StarShower'
import { UpdateBanner } from './features/shell/UpdateBanner'
import { WeekView } from './features/calendar/WeekView'
import { WeekTwoRowView } from './features/calendar/WeekTwoRowView'
import { DayView } from './features/calendar/DayView'
import { MonthView } from './features/calendar/MonthView'
import { AgendaView } from './features/calendar/AgendaView'
import { ScheduleView } from './features/calendar/ScheduleView'
import { ChoresView } from './features/chores/ChoresView'
import { TasksView } from './features/chores/TasksView'
import { ListsView } from './features/lists/ListsView'
import { GroceriesView } from './features/groceries/GroceriesView'
import { RemindersView } from './features/reminders/RemindersView'
import { RewardsView } from './features/rewards/RewardsView'
import { RecipesView } from './features/recipes/RecipesView'
import { AssistantView } from './features/assistant/AssistantView'
import { EventEditor } from './features/calendar/EventEditor'
import { CountdownBar } from './features/calendar/CountdownBar'
import { SettingsSheet } from './features/settings/SettingsSheet'
import { KioskOverlays } from './features/kiosk/KioskOverlays'
import { OskTray } from './components/Osk'

function WeekViewSwitch() {
  const { data: settings } = useSettings()
  const weekTwoRow = settings?.weekTwoRow ?? false
  return weekTwoRow ? <WeekTwoRowView /> : <WeekView />
}

export default function App() {
  usePushInvalidation()
  useTheme()
  useEffect(() => {
    startWallDayClock()
  }, [])
  const view = useUi((s) => s.view)
  const { data: settings } = useSettings()

  const bootApplied = useRef(false)
  useEffect(() => {
    if (!settings || bootApplied.current) return
    bootApplied.current = true
    const state = useUi.getState()
    if (settings.defaultView !== state.view && state.view === 'home') {
      state.setView(settings.defaultView)
    }
  }, [settings])

  return (
    <div className="relative flex h-full">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header />
        <CountdownBar />
        <main className="min-h-0 flex-1">
          {view === 'home' && <HomeView />}
          {view === 'schedule' && <ScheduleView />}
          {view === 'week' && <WeekViewSwitch />}
          {view === 'day' && <DayView />}
          {view === 'month' && <MonthView />}
          {view === 'agenda' && <AgendaView />}
          {view === 'chores' && <ChoresView />}
          {view === 'tasks' && <TasksView />}
          {view === 'lists' && <ListsView />}
          {view === 'groceries' && <GroceriesView />}
          {view === 'reminders' && <RemindersView />}
          {view === 'rewards' && <RewardsView />}
          {view === 'recipes' && <RecipesView />}
          {view === 'assistant' && <AssistantView />}
        </main>
        {isCalendarView(view) && view !== 'home' && <Fab />}
      </div>
      <EventEditor />
      <SettingsSheet />
      <OskTray />
      <Toasts />
      <StarShower />
      <UpdateBanner />
      <KioskOverlays />
    </div>
  )
}
