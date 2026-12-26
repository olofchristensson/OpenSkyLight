import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  AppSettings,
  CalendarCreateInput,
  CalendarUpdateInput,
  ChoreCreateInput,
  ChoreUpdateInput,
  EventCreateInput,
  EventDeleteInput,
  EventUpdateInput,
  MessageCreateInput,
  PersonCreateInput,
  PersonUpdateInput,
  RewardCreateInput,
  RewardUpdateInput
} from '@shared/types'
import { rpc, uploadAvatar } from './client'

/** Phone tabs get suspended constantly — focus/reconnect refetch is the real
 * freshness mechanism; the 20s interval covers a phone left on the counter. */
const LIVE = { refetchInterval: 20_000, refetchOnWindowFocus: true, refetchOnReconnect: true } as const

export function usePeople() {
  return useQuery({ queryKey: ['people'], queryFn: () => rpc('people:list', undefined), ...LIVE })
}

export function useLists() {
  return useQuery({ queryKey: ['lists'], queryFn: () => rpc('lists:getAll', undefined), ...LIVE })
}

export function useMeals(start: string, end: string) {
  return useQuery({
    queryKey: ['meals', start, end],
    queryFn: () => rpc('meals:getRange', { start, end }),
    ...LIVE
  })
}

export function useChoresDay(date: string) {
  return useQuery({ queryKey: ['choresDay', date], queryFn: () => rpc('chores:getDay', { date }), ...LIVE })
}

export function useChores() {
  return useQuery({ queryKey: ['chores'], queryFn: () => rpc('chores:list', undefined), ...LIVE })
}

export function useChoresTasks(date: string) {
  return useQuery({ queryKey: ['choresTasks', date], queryFn: () => rpc('chores:getTasks', { date }), ...LIVE })
}

export function useBalances() {
  return useQuery({ queryKey: ['balances'], queryFn: () => rpc('stars:balances', undefined), ...LIVE })
}

export function useOccurrences(start: string, end: string) {
  return useQuery({
    queryKey: ['occurrences', start, end],
    queryFn: () => rpc('events:getOccurrences', { start, end }),
    ...LIVE
  })
}

export function useInvalidatingMutation<TInput, TOutput>(
  fn: (input: TInput) => Promise<TOutput>,
  keys: string[][]
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      for (const key of keys) void queryClient.invalidateQueries({ queryKey: key })
    }
  })
}

export function useListMutations() {
  const keys = [['lists']]
  return {
    create: useInvalidatingMutation(
      (input: { name: string; color: string; kind: 'grocery' | 'todo' | 'custom' }) => rpc('lists:create', input),
      keys
    ),
    addItem: useInvalidatingMutation((input: { listId: string; text: string; sectionId?: string | null }) => rpc('listItems:add', input), keys),
    toggleItem: useInvalidatingMutation((input: { id: string }) => rpc('listItems:toggle', input), keys),
    removeItem: useInvalidatingMutation((input: { id: string }) => rpc('listItems:delete', input), keys),
    clearChecked: useInvalidatingMutation((input: { listId: string }) => rpc('listItems:clearChecked', input), keys),
    moveItem: useInvalidatingMutation((input: { itemId: string; sectionId: string | null }) => rpc('listItems:move', input), keys),
    addSection: useInvalidatingMutation((input: { listId: string; name: string }) => rpc('listSections:add', input), keys),
    updateSection: useInvalidatingMutation((input: { id: string; name: string }) => rpc('listSections:update', input), keys),
    removeSection: useInvalidatingMutation((input: { id: string }) => rpc('listSections:delete', input), keys)
  }
}

export function useMealMutations() {
  return {
    set: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'meals:set'>>[1]) => rpc('meals:set', input),
      [['meals']]
    ),
    move: useInvalidatingMutation((input: Parameters<typeof rpc<'meals:move'>>[1]) => rpc('meals:move', input), [
      ['meals']
    ]),
    addIngredients: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'meals:addIngredients'>>[1]) => rpc('meals:addIngredients', input),
      [['meals'], ['lists']]
    )
  }
}

export function useRecipes() {
  return useQuery({ queryKey: ['recipes'], queryFn: () => rpc('recipes:list', undefined), ...LIVE })
}

export function useChoreMutations() {
  const keys = [['choresDay'], ['choresTasks'], ['chores'], ['balances']]
  return {
    create: useInvalidatingMutation((input: ChoreCreateInput) => rpc('chores:create', input), keys),
    update: useInvalidatingMutation((input: ChoreUpdateInput) => rpc('chores:update', input), keys),
    complete: useInvalidatingMutation(
      (input: { choreId: string; date: string; personId?: string }) => rpc('chores:complete', input),
      keys
    ),
    uncomplete: useInvalidatingMutation(
      (input: { choreId: string; date: string; personId?: string }) => rpc('chores:uncomplete', input),
      keys
    )
  }
}

export function useCalendars() {
  return useQuery({ queryKey: ['calendars'], queryFn: () => rpc('calendars:list', undefined), ...LIVE })
}

export interface EventDraft {
  calendarId: string
  title: string
  location: string
  date: string // yyyy-MM-dd
  startTime: string // HH:mm
  endTime: string // HH:mm
  allDay: boolean
  personIds: string[]
  repeat: 'once' | 'daily' | 'weekly' | 'monthly' | 'yearly'
}

export function useEventMutations() {
  const keys = [['occurrences']]
  const create = useInvalidatingMutation(
    (input: EventCreateInput) => rpc('events:create', input),
    keys
  )
  const update = useInvalidatingMutation(
    (input: EventUpdateInput) => rpc('events:update', input),
    keys
  )
  const remove = useInvalidatingMutation(
    (input: EventDeleteInput) => rpc('events:delete', input),
    keys
  )
  return { create, update, remove }
}

export function useAiImport() {
  return useInvalidatingMutation(
    (input: { text: string; images: string[]; tz: string }) => rpc('ai:importEvents', input),
    [['occurrences']]
  )
}

export function useMagicImport() {
  return useMutation({
    mutationFn: (input: { text: string; images: string[]; tz: string }) => rpc('magicImport:parse', input)
  })
}

export function useAvatarMutation() {
  // raw bytes over the dedicated large-body route — a 256px PNG busts the 64 KB RPC cap
  return useInvalidatingMutation(
    (input: { personId: string; bytes: ArrayBuffer }) => uploadAvatar(input.personId, input.bytes),
    [['people']]
  )
}

export function useWallNote() {
  return useQuery({
    queryKey: ['wallnote'],
    queryFn: () => rpc('wallnote:get', undefined),
    ...LIVE
  })
}

export function useWallNoteMutation() {
  return useInvalidatingMutation(
    (input: { text: string }) => rpc('wallnote:set', input),
    [['wallnote']]
  )
}

export function useMessages() {
  return useQuery({ queryKey: ['messages'], queryFn: () => rpc('messages:list', undefined), ...LIVE })
}

export function useMessageMutations() {
  const keys = [['messages']]
  return {
    create: useInvalidatingMutation((input: MessageCreateInput) => rpc('messages:create', input), keys),
    remove: useInvalidatingMutation((input: { id: string }) => rpc('messages:delete', input), keys)
  }
}

export function useRecipeMutations() {
  return {
    importUrl: useInvalidatingMutation(
      (input: { url: string }) => rpc('recipes:importUrl', input),
      [['recipes']]
    ),
    remove: useInvalidatingMutation((input: { id: string }) => rpc('recipes:delete', input), [['recipes']])
  }
}

export function useGroceries() {
  return useQuery({ queryKey: ['groceries'], queryFn: () => rpc('groceries:getState', undefined), ...LIVE })
}

export function useReceipts() {
  return useQuery({ queryKey: ['groceries', 'receipts'], queryFn: () => rpc('groceries:listReceipts', undefined), ...LIVE })
}

export function useGroceriesMutations() {
  const keys = [['groceries']]
  return {
    pantryAdd: useInvalidatingMutation((input: Parameters<typeof rpc<'pantry:add'>>[1]) => rpc('pantry:add', input), keys),
    pantryUpdate: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'pantry:update'>>[1]) => rpc('pantry:update', input),
      keys
    ),
    pantryAdjust: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'pantry:adjust'>>[1]) => rpc('pantry:adjust', input),
      keys
    ),
    pantryRemove: useInvalidatingMutation((input: { id: string }) => rpc('pantry:remove', input), keys),
    shoppingAdd: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'shopping:add'>>[1]) => rpc('shopping:add', input),
      keys
    ),
    shoppingToggle: useInvalidatingMutation((input: { id: string }) => rpc('shopping:toggle', input), keys),
    shoppingRemove: useInvalidatingMutation((input: { id: string }) => rpc('shopping:remove', input), keys),
    shoppingClear: useInvalidatingMutation(() => rpc('shopping:clearChecked', undefined), keys),
    addLowStock: useInvalidatingMutation(() => rpc('shopping:addLowStock', undefined), keys),
    applyReceipt: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'groceries:applyReceipt'>>[1]) => rpc('groceries:applyReceipt', input),
      keys
    ),
    receiptDetail: useMutation({ mutationFn: (scanId: string) => rpc('groceries:receiptDetail', { scanId }) }),
    copyList: useMutation({ mutationFn: (format: 'text' | 'csv') => rpc('groceries:copyList', { format }) }),
    openFrys: useMutation({ mutationFn: (query?: string) => rpc('groceries:openFrys', { query }) })
  }
}

/** The display's settings, and the one way to change them from the phone. */
export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => rpc('settings:getAll', undefined), ...LIVE })
}

export function useSettingsPatch() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<AppSettings>) => rpc('settings:set', { patch }),
    onSuccess: (settings) => {
      queryClient.setQueryData(['settings'], settings)
      // the palette and the frame change what every other page looks like
      void queryClient.invalidateQueries()
    }
  })
}

/** Rewards are the other half of the star mechanic: what a child saves for. */
export function useRewards() {
  return useQuery({
    queryKey: ['rewards'],
    queryFn: () => rpc('rewards:list', { includeInactive: true }),
    ...LIVE
  })
}

/** Redemptions waiting for a grown-up to hand the thing over. */
export function useRedemptions() {
  return useQuery({ queryKey: ['redemptions'], queryFn: () => rpc('rewards:redemptions', undefined), ...LIVE })
}

export function useRewardMutations() {
  const keys = [['rewards'], ['balances'], ['redemptions'], ['history']]
  return {
    create: useInvalidatingMutation((input: RewardCreateInput) => rpc('rewards:create', input), keys),
    update: useInvalidatingMutation((input: RewardUpdateInput) => rpc('rewards:update', input), keys),
    remove: useInvalidatingMutation((input: { id: string }) => rpc('rewards:delete', input), keys),
    grant: useInvalidatingMutation((input: { redemptionId: string }) => rpc('rewards:grant', input), keys)
  }
}

export function useCalendarMutations() {
  const keys = [['calendars'], ['occurrences'], ['syncStatus']]
  return {
    create: useInvalidatingMutation((input: CalendarCreateInput) => rpc('calendars:create', input), keys),
    update: useInvalidatingMutation((input: CalendarUpdateInput) => rpc('calendars:update', input), keys),
    remove: useInvalidatingMutation((input: { id: string }) => rpc('calendars:delete', input), keys),
    addUsHolidays: useInvalidatingMutation(() => rpc('calendars:addUsHolidays', undefined), keys),
    setPerson: useInvalidatingMutation(
      (input: { calendarId: string; personId: string | null }) => rpc('caldav:setCalendarPerson', input),
      keys
    )
  }
}

/** Whether the last sync actually worked — the phone's only way to tell. */
export function useSyncStatus() {
  return useQuery({ queryKey: ['syncStatus'], queryFn: () => rpc('sync:getStatus', undefined), ...LIVE })
}

export function useSyncNow() {
  return useInvalidatingMutation(() => rpc('sync:now', undefined), [
    ['syncStatus'],
    ['occurrences'],
    ['calendars']
  ])
}

/**
 * Family members, which is where a household starts: chores hang off a person,
 * so a phone that cannot add one cannot set anything else up.
 */
export function usePeopleMutations() {
  const keys = [['people'], ['chores'], ['choresDay'], ['balances'], ['occurrences']]
  return {
    create: useInvalidatingMutation((input: PersonCreateInput) => rpc('people:create', input), keys),
    update: useInvalidatingMutation((input: PersonUpdateInput) => rpc('people:update', input), keys),
    remove: useInvalidatingMutation((input: { id: string }) => rpc('people:delete', input), keys),
    removeAvatar: useInvalidatingMutation((input: { id: string }) => rpc('people:removeAvatar', input), keys),
    /** The photo goes through the large-body route; main crops it to 256×256. */
    setAvatar: useInvalidatingMutation(
      (input: { personId: string; bytes: ArrayBuffer }) => uploadAvatar(input.personId, input.bytes),
      keys
    )
  }
}

export function useDealsState() {
  return useQuery({ queryKey: ['dealsState'], queryFn: () => rpc('deals:getState', undefined), ...LIVE })
}

export function useDealsSettings() {
  return useQuery({ queryKey: ['dealsSettings'], queryFn: () => rpc('deals:getSettings', undefined), ...LIVE })
}

export function useDealsOffers(opts?: { storeIds?: string[]; categories?: string[]; search?: string }) {
  return useQuery({
    queryKey: ['dealsOffers', opts?.storeIds, opts?.categories, opts?.search],
    queryFn: () => rpc('deals:getOffers', opts ?? {}),
    ...LIVE
  })
}

export function useDealsCategories() {
  return useQuery({
    queryKey: ['dealsCategories'],
    queryFn: () => rpc('deals:getCategories', undefined),
    ...LIVE
  })
}

export function useMatchedRecipes() {
  return useQuery({
    queryKey: ['matchedRecipes'],
    queryFn: () => rpc('deals:matchRecipes', undefined),
    ...LIVE
  })
}

export function useDealsMutations() {
  const keys = [['dealsState'], ['dealsOffers'], ['dealsCategories'], ['matchedRecipes']]
  return {
    setSettings: useInvalidatingMutation(
      (patch: Parameters<typeof rpc<'deals:setSettings'>>[1]['patch']) =>
        rpc('deals:setSettings', { patch }),
      [['dealsSettings']]
    ),
    searchStores: useMutation({
      mutationFn: (params: { postalCode: string; limit?: number }) =>
        rpc('deals:searchStores', params)
    }),
    addStore: useInvalidatingMutation(
      (store: Parameters<typeof rpc<'deals:addStore'>>[1]) =>
        rpc('deals:addStore', store),
      keys
    ),
    removeStore: useInvalidatingMutation(
      (storeId: string) => rpc('deals:removeStore', { storeId }),
      keys
    ),
    toggleStore: useInvalidatingMutation(
      (params: { storeId: string; enabled: boolean }) =>
        rpc('deals:toggleStore', params),
      keys
    ),
    refreshNow: useInvalidatingMutation(() => rpc('deals:refreshNow', undefined), keys)
  }
}

/** ===== PHASE 4: MEAL PLANNER HOOKS ===== */

export function useMealPreferences() {
  return useQuery({
    queryKey: ['mealPreferences'],
    queryFn: () => rpc('mealPlanner:getPreferences', undefined),
    ...LIVE
  })
}

export function useMealPlannerMutations() {
  const keys = [['mealPreferences'], ['mealPlan'], ['meals'], ['groceries']]
  return {
    setPreferences: useInvalidatingMutation(
      (patch: Parameters<typeof rpc<'mealPlanner:setPreferences'>>[1]['patch']) =>
        rpc('mealPlanner:setPreferences', { patch }),
      [['mealPreferences']]
    ),
    setAiConfig: useInvalidatingMutation(
      (input: { endpointUrl: string; model: string; apiKey: string }) =>
        rpc('mealPlanner:setAiConfig', input),
      [['mealPreferences']]
    ),
    clearAiConfig: useInvalidatingMutation(
      () => rpc('mealPlanner:clearAiConfig', undefined),
      [['mealPreferences']]
    ),
    generatePlan: useMutation({
      mutationFn: (input: Parameters<typeof rpc<'mealPlanner:generatePlan'>>[1]) =>
        rpc('mealPlanner:generatePlan', input)
    }),
    swapMeal: useMutation({
      mutationFn: (input: Parameters<typeof rpc<'mealPlanner:swapMeal'>>[1]) =>
        rpc('mealPlanner:swapMeal', input)
    }),
    aggregateList: useMutation({
      mutationFn: (recipeIds: string[]) =>
        rpc('mealPlanner:aggregateList', { recipeIds })
    }),
    approvePlan: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'mealPlanner:approvePlan'>>[1]) =>
        rpc('mealPlanner:approvePlan', input),
      keys
    )
  }
}

export function useStoreExportConfigs() {
  return useQuery({
    queryKey: ['storeExportConfigs'],
    queryFn: () => rpc('storeExport:getConfigs', undefined),
    ...LIVE
  })
}

export function useStoreExportMutations() {
  const keys = [['storeExportConfigs']]
  return {
    setCredentials: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'storeExport:setCredentials'>>[1]) =>
        rpc('storeExport:setCredentials', input),
      keys
    ),
    enable: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'storeExport:enable'>>[1]) =>
        rpc('storeExport:enable', input),
      keys
    ),
    copyList: useMutation({
      mutationFn: (input: { recipeIds: string[]; format: 'text' | 'markdown' | 'csv' | 'json' }) =>
        rpc('storeExport:copyList', input)
    }),
    preparePreview: useMutation({
      mutationFn: (input: { storeId: string; recipeIds: string[] }) =>
        rpc('storeExport:preparePreview', input)
    }),
    execute: useMutation({
      mutationFn: (input: { storeId: string; confirmed: boolean }) =>
        rpc('storeExport:execute', input)
    })
  }
}
