import { useState } from 'react'
import { DateTime } from 'luxon'
import { useQuery, useMutation } from '@tanstack/react-query'
import type { MealSlotKind, PlannedMealDto, WeeklyMealPlanDto, WillysCartPreviewDto, StoreExportConfig } from '@shared/types'
import {
  useMealPreferences,
  useMealPlannerMutations,
  useRecipes,
  useStoreExportMutations
} from '../api/hooks'
import { rpc } from '../api/client'
import { Card, GhostButton, PrimaryButton, SectionLabel } from '../components/ui'
import { WillysCartPreview } from '../components/WillysCartPreview'

const SLOT_LABELS: Record<MealSlotKind, string> = {
  breakfast: 'Frukost',
  lunch: 'Lunch',
  dinner: 'Middag',
  snack: 'Mellanmål'
}

const SLOT_COLORS: Record<MealSlotKind, string> = {
  breakfast: '#FFB224',
  lunch: '#46A758',
  dinner: '#D95B3A',
  snack: '#6E56CF'
}

function formatDate(isoDate: string): string {
  const dt = DateTime.fromISO(isoDate)
  return dt.toFormat('cccc d/M', { locale: 'sv' })
}

function MealCard({
  meal,
  onSwap,
  swapping
}: {
  meal: PlannedMealDto
  onSwap: () => void
  swapping: boolean
}) {
  return (
    <div className="rounded-xl border border-line/60 bg-paper-deep/50 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className="rounded-md px-2 py-0.5 text-xs font-black uppercase text-white"
              style={{ backgroundColor: SLOT_COLORS[meal.slot] }}
            >
              {SLOT_LABELS[meal.slot]}
            </span>
            {meal.isQuickMeal && (
              <span className="text-xs font-bold text-ink-faint">⚡ Snabb</span>
            )}
          </div>
          <h3 className="mt-1 text-base font-bold">{meal.recipeTitle}</h3>
          {meal.selectionReason && (
            <p className="text-xs font-semibold text-ink-faint">{meal.selectionReason}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onSwap}
          disabled={swapping}
          className="pressable rounded-lg bg-paper-deep px-3 py-1 text-sm font-bold text-ink-soft"
        >
          {swapping ? '...' : '↻ Byt'}
        </button>
      </div>
      {meal.matchedDeals.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {meal.matchedDeals.slice(0, 3).map((deal, i) => (
            <span
              key={i}
              className="rounded-full bg-ember-pale px-2 py-0.5 text-xs font-bold text-ember-deep"
            >
              🏷️ {deal.offerName.slice(0, 20)}
              {deal.discountPercent ? ` -${deal.discountPercent}%` : ''}
            </span>
          ))}
          {meal.matchedDeals.length > 3 && (
            <span className="text-xs font-bold text-ink-faint">
              +{meal.matchedDeals.length - 3} deals
            </span>
          )}
        </div>
      )}
      {meal.dealSavingsSek && (
        <p className="mt-1 text-xs font-bold text-ember-deep">
          Uppskattat sparat: ~{meal.dealSavingsSek} kr
        </p>
      )}
    </div>
  )
}

export function MealPlannerPage() {
  const { data: prefs } = useMealPreferences()
  const { data: recipes = [] } = useRecipes()
  const mutations = useMealPlannerMutations()
  const exportMutations = useStoreExportMutations()

  const [plan, setPlan] = useState<WeeklyMealPlanDto | null>(null)
  const [generating, setGenerating] = useState(false)
  const [approving, setApproving] = useState(false)
  const [swappingMeal, setSwappingMeal] = useState<string | null>(null)
  const [copiedFormat, setCopiedFormat] = useState<string | null>(null)
  const [willysPreview, setWillysPreview] = useState<WillysCartPreviewDto | null>(null)
  const [loadingWillys, setLoadingWillys] = useState(false)

  const { data: storeConfigs } = useQuery({
    queryKey: ['storeExportConfigs'],
    queryFn: () => rpc('storeExport:getConfigs', undefined)
  })

  const willysConfig = storeConfigs?.find((c: StoreExportConfig) => c.storeId === 'willys')
  const willysEnabled = willysConfig?.hasCredentials && willysConfig?.cartExportEnabled

  const prepareWillysCart = useMutation({
    mutationFn: async (ingredients: Array<{ name: string; quantity: number; unit: string | null }>) => {
      setLoadingWillys(true)
      return rpc('willys:prepareCart', { ingredients })
    },
    onSuccess: (preview) => {
      setWillysPreview(preview)
      setLoadingWillys(false)
    },
    onError: () => {
      setLoadingWillys(false)
    }
  })

  const today = DateTime.now()
  const nextMonday = today.plus({ days: ((8 - today.weekday) % 7) || 7 })
  const weekStart = nextMonday.toISODate()!

  const handleGenerate = async (useAi: boolean) => {
    setGenerating(true)
    try {
      const result = await mutations.generatePlan.mutateAsync({
        weekStart,
        slots: ['dinner'],
        useAi
      })
      setPlan(result)
    } finally {
      setGenerating(false)
    }
  }

  const handleSwap = async (meal: PlannedMealDto) => {
    if (!plan) return
    setSwappingMeal(`${meal.date}-${meal.slot}`)
    try {
      const alternative = await mutations.swapMeal.mutateAsync({
        currentRecipeId: meal.recipeId,
        date: meal.date,
        slot: meal.slot,
        excludeRecipeIds: plan.meals.map((m) => m.recipeId)
      })
      if (alternative) {
        setPlan({
          ...plan,
          meals: plan.meals.map((m) =>
            m.date === meal.date && m.slot === meal.slot ? alternative : m
          )
        })
      }
    } finally {
      setSwappingMeal(null)
    }
  }

  const handleApprove = async () => {
    if (!plan) return
    setApproving(true)
    try {
      await mutations.approvePlan.mutateAsync({
        weekStart: plan.weekStart,
        meals: plan.meals.map((m) => ({
          date: m.date,
          slot: m.slot,
          recipeId: m.recipeId
        }))
      })
      setPlan(null)
    } finally {
      setApproving(false)
    }
  }

  const handleCopyList = async (format: 'text' | 'markdown' | 'csv' | 'json') => {
    if (!plan) return
    const recipeIds = plan.meals.map((m) => m.recipeId)
    await exportMutations.copyList.mutateAsync({ recipeIds, format })
    setCopiedFormat(format)
    setTimeout(() => setCopiedFormat(null), 2000)
  }

  const handlePrepareWillysCart = async () => {
    if (!plan) return
    const recipeIds = plan.meals.map((m) => m.recipeId)
    const list = await mutations.aggregateList.mutateAsync(recipeIds)
    if (list) {
      const ingredients = list.items
        .filter((i: { inPantry: boolean }) => !i.inPantry)
        .map((i: { name: string; quantity: number; unit: string | null }) => ({
          name: i.name,
          quantity: i.quantity,
          unit: i.unit
        }))
      prepareWillysCart.mutate(ingredients)
    }
  }

  const noRecipes = recipes.length === 0

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <SectionLabel>Föreslå veckomeny</SectionLabel>
        <p className="mb-3 text-sm font-semibold text-ink-faint">
          Låt OpenSkyLight föreslå en veckomeny baserat på receptbiblioteket, skafferiet och veckans erbjudanden.
        </p>

        {noRecipes ? (
          <p className="text-sm font-bold text-ember-deep">
            Importera recept först (gå till Recept-fliken) för att kunna generera en veckomeny.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <PrimaryButton
              onClick={() => handleGenerate(false)}
              disabled={generating}
            >
              {generating ? 'Genererar...' : '🍽️ Föreslå middag'}
            </PrimaryButton>
            {prefs?.aiConfig?.hasApiKey && (
              <GhostButton
                onClick={() => handleGenerate(true)}
                disabled={generating}
              >
                ✨ Med AI
              </GhostButton>
            )}
          </div>
        )}

        {prefs && (
          <div className="mt-3 text-xs font-semibold text-ink-faint">
            Familj: {prefs.adults} vuxna, {prefs.children} barn
            {prefs.dietaryRestrictions.length > 0 && (
              <> · Undvik: {prefs.dietaryRestrictions.join(', ')}</>
            )}
          </div>
        )}
      </Card>

      {plan && (
        <>
          <Card>
            <div className="mb-2 flex items-center justify-between">
              <SectionLabel>
                Veckomeny {DateTime.fromISO(plan.weekStart).toFormat('d/M', { locale: 'sv' })}
              </SectionLabel>
              {plan.aiGenerated && (
                <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-bold text-violet-800">
                  ✨ AI-genererad
                </span>
              )}
            </div>

            {plan.aiExplanation && (
              <p className="mb-3 rounded-lg bg-paper-deep/60 p-2 text-sm font-semibold italic text-ink-soft">
                {plan.aiExplanation}
              </p>
            )}

            {plan.warnings.length > 0 && (
              <div className="mb-3">
                {plan.warnings.map((w, i) => (
                  <p key={i} className="text-sm font-bold text-ember-deep">⚠️ {w}</p>
                ))}
              </div>
            )}

            {Object.entries(
              plan.meals.reduce((acc, meal) => {
                ;(acc[meal.date] ??= []).push(meal)
                return acc
              }, {} as Record<string, PlannedMealDto[]>)
            ).map(([date, dayMeals]) => (
              <div key={date} className="mb-4">
                <h3 className="mb-2 text-sm font-black text-ink-faint">{formatDate(date)}</h3>
                <div className="flex flex-col gap-2">
                  {dayMeals.map((meal) => (
                    <MealCard
                      key={`${meal.date}-${meal.slot}`}
                      meal={meal}
                      onSwap={() => handleSwap(meal)}
                      swapping={swappingMeal === `${meal.date}-${meal.slot}`}
                    />
                  ))}
                </div>
              </div>
            ))}

            <div className="mt-4 flex items-center gap-4 border-t border-line/60 pt-3">
              {plan.pantryItemsUsed > 0 && (
                <span className="text-sm font-bold text-ink-soft">
                  🏠 {plan.pantryItemsUsed} ingredienser hemma
                </span>
              )}
              {plan.totalDealSavingsSek && (
                <span className="text-sm font-bold text-ember-deep">
                  🏷️ ~{plan.totalDealSavingsSek} kr sparat
                </span>
              )}
            </div>
          </Card>

          <Card>
            <SectionLabel>Godkänn & lägg till</SectionLabel>
            <p className="mb-3 text-sm font-semibold text-ink-faint">
              Godkänn veckan för att fylla i måltidskalendern och lägga till ingredienserna i inköpslistan.
            </p>
            <div className="flex flex-wrap gap-2">
              <PrimaryButton onClick={handleApprove} disabled={approving}>
                {approving ? 'Sparar...' : '✓ Godkänn veckan'}
              </PrimaryButton>
              <GhostButton onClick={() => setPlan(null)}>Avbryt</GhostButton>
            </div>
          </Card>

          <Card>
            <SectionLabel>Exportera inköpslista</SectionLabel>
            <p className="mb-3 text-sm font-semibold text-ink-faint">
              Kopiera inköpslistan till urklipp för att använda i en annan app eller dela.
            </p>
            <div className="flex flex-wrap gap-2">
              <GhostButton onClick={() => handleCopyList('text')}>
                📋 Text {copiedFormat === 'text' && '✓'}
              </GhostButton>
              <GhostButton onClick={() => handleCopyList('markdown')}>
                📝 Markdown {copiedFormat === 'markdown' && '✓'}
              </GhostButton>
              <GhostButton onClick={() => handleCopyList('csv')}>
                📊 CSV {copiedFormat === 'csv' && '✓'}
              </GhostButton>
              <GhostButton onClick={() => handleCopyList('json')}>
                🔧 JSON {copiedFormat === 'json' && '✓'}
              </GhostButton>
            </div>
          </Card>

          {willysEnabled && (
            <Card>
              <div className="flex items-center gap-3 mb-3">
                <div
                  className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-bold"
                  style={{ backgroundColor: '#e3000b' }}
                >
                  W
                </div>
                <div>
                  <SectionLabel>Lägg i Willys-varukorgen</SectionLabel>
                  <p className="text-sm text-gray-500">
                    Sök och lägg ingredienser direkt i din Willys-varukorg
                  </p>
                </div>
              </div>
              <PrimaryButton
                onClick={handlePrepareWillysCart}
                disabled={loadingWillys}
              >
                {loadingWillys ? 'Söker produkter...' : '🛒 Förbered Willys-varukorg'}
              </PrimaryButton>
            </Card>
          )}

          {!willysEnabled && willysConfig?.hasCredentials === false && (
            <Card>
              <div className="flex items-center gap-3">
                <div
                  className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-bold opacity-50"
                  style={{ backgroundColor: '#e3000b' }}
                >
                  W
                </div>
                <div>
                  <SectionLabel>Willys-integration</SectionLabel>
                  <p className="text-sm text-gray-500">
                    Logga in med ditt Willys-konto i Inställningar för att lägga varor direkt i varukorgen.
                  </p>
                </div>
              </div>
            </Card>
          )}
        </>
      )}

      {willysPreview && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <WillysCartPreview
              preview={willysPreview}
              onClose={() => setWillysPreview(null)}
              onSuccess={() => setWillysPreview(null)}
            />
          </div>
        </div>
      )}
    </div>
  )
}
