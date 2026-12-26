import { useState } from 'react'
import type { GroceryOffer, RecipeDealScore } from '@shared/types'
import { SWEDISH_CHAINS } from '@shared/types'
import { useDealsState, useDealsOffers, useDealsCategories, useMatchedRecipes, useMealMutations } from '../api/hooks'
import { useToday } from '../lib/dayClock'
import { GhostButton, TextInput } from '../components/ui'

function chainColor(chain: string): string {
  const found = SWEDISH_CHAINS.find((c) => c.name.toLowerCase() === chain.toLowerCase())
  return found?.color ?? '#6B7280'
}

function OfferCard({ offer }: { offer: GroceryOffer }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-line/60 bg-paper-light/50 px-3 py-2">
      <div
        className="mt-0.5 h-6 w-6 shrink-0 rounded"
        style={{ backgroundColor: chainColor(offer.storeName.split(' ')[0] ?? '') }}
      >
        <span className="flex h-full items-center justify-center text-xs font-black text-white">
          {offer.storeName.charAt(0)}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-sm font-bold leading-tight">
              {offer.brand ? `${offer.brand} ` : ''}{offer.productName}
            </div>
            {offer.volume && (
              <div className="text-xs font-semibold text-ink-faint">{offer.volume}</div>
            )}
          </div>
          <div className="text-right">
            <div className="text-sm font-black text-ember">{offer.priceText}</div>
            {offer.discountPercent && (
              <div className="text-xs font-bold text-sage-deep">-{offer.discountPercent}%</div>
            )}
          </div>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-ink-faint">
          <span>{offer.storeName}</span>
          {offer.comparisonPrice && <span>jmf {offer.comparisonPrice}</span>}
          {offer.regularPrice && <span>ord. {offer.regularPrice}</span>}
        </div>
        {offer.condition && (
          <div className="mt-1 text-xs font-semibold text-amber-700">{offer.condition}</div>
        )}
      </div>
    </div>
  )
}

function MatchedRecipeCard({
  score,
  onPlanMeal
}: {
  score: RecipeDealScore
  onPlanMeal: () => void
}) {
  return (
    <div className="rounded-xl border border-line/60 bg-paper-light/50 px-3 py-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-base font-bold">{score.recipeTitle}</div>
          <div className="mt-1 flex flex-wrap gap-2">
            <span className="rounded-full bg-sage-deep/20 px-2 py-0.5 text-xs font-bold text-sage-deep">
              {score.coveragePercent}% matchade
            </span>
            {score.estimatedSavingsPercent > 0 && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-700">
                ~{score.estimatedSavingsPercent}% rabatt
              </span>
            )}
            {score.bestStore && (
              <span className="rounded-full bg-paper-deep px-2 py-0.5 text-xs font-semibold text-ink-faint">
                {score.bestStore}
              </span>
            )}
          </div>
        </div>
        <GhostButton onClick={onPlanMeal}>Planera</GhostButton>
      </div>
      {score.matches.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {score.matches.slice(0, 5).map((m, i) => (
            <span
              key={i}
              className="rounded bg-paper-deep px-1.5 py-0.5 text-xs font-semibold"
              title={`${m.offer.productName} @ ${m.offer.storeName}: ${m.offer.priceText}`}
            >
              {m.ingredientText.slice(0, 20)}{m.ingredientText.length > 20 ? '…' : ''}
            </span>
          ))}
          {score.matches.length > 5 && (
            <span className="text-xs font-semibold text-ink-faint">
              +{score.matches.length - 5} till
            </span>
          )}
        </div>
      )}
    </div>
  )
}

type ViewMode = 'deals' | 'recipes'

export function DealsPage() {
  const today = useToday()
  const { data: dealsState } = useDealsState()
  const { data: categories = [] } = useDealsCategories()
  const { data: matchedRecipes = [] } = useMatchedRecipes()
  const mealMutations = useMealMutations()

  const [viewMode, setViewMode] = useState<ViewMode>('deals')
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)
  const [selectedStore, setSelectedStore] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  const { data: offers = [] } = useDealsOffers({
    storeIds: selectedStore ? [selectedStore] : undefined,
    categories: selectedCategory ? [selectedCategory] : undefined,
    search: search.trim() || undefined
  })

  const stores = dealsState?.stores.filter((s) => s.enabled) ?? []

  if (!dealsState || stores.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <div className="mb-2 text-5xl">🛒</div>
        <h2 className="mb-2 text-xl font-bold">Inga butiker valda</h2>
        <p className="mb-4 text-sm font-semibold text-ink-faint">
          Lägg till butiker i Inställningar → Veckans fynd för att se erbjudanden.
        </p>
      </div>
    )
  }

  const handlePlanMeal = (recipeId: string, recipeTitle: string) => {
    mealMutations.set.mutate({
      date: today,
      slot: 'dinner',
      text: recipeTitle,
      recipeId
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setViewMode('deals')}
          className={`pressable flex-1 rounded-xl px-4 py-2 text-sm font-bold ${
            viewMode === 'deals' ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
          }`}
        >
          Veckans fynd ({dealsState.offerCount})
        </button>
        <button
          type="button"
          onClick={() => setViewMode('recipes')}
          className={`pressable flex-1 rounded-xl px-4 py-2 text-sm font-bold ${
            viewMode === 'recipes' ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
          }`}
        >
          Matchade recept ({matchedRecipes.length})
        </button>
      </div>

      {viewMode === 'deals' ? (
        <>
          <div className="flex flex-wrap gap-2">
            <select
              value={selectedStore ?? ''}
              onChange={(e) => setSelectedStore(e.target.value || null)}
              className="min-h-10 rounded-xl bg-paper-deep px-3 text-sm font-bold"
            >
              <option value="">Alla butiker</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={selectedCategory ?? ''}
              onChange={(e) => setSelectedCategory(e.target.value || null)}
              className="min-h-10 rounded-xl bg-paper-deep px-3 text-sm font-bold"
            >
              <option value="">Alla kategorier</option>
              {categories.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.count})
                </option>
              ))}
            </select>
          </div>
          <TextInput
            value={search}
            onChange={setSearch}
            placeholder="Sök erbjudanden…"
          />
          <div className="flex flex-col gap-2">
            {offers.length === 0 ? (
              <p className="py-4 text-center text-sm font-semibold text-ink-faint">
                Inga erbjudanden matchar filtret
              </p>
            ) : (
              offers.slice(0, 50).map((offer) => (
                <OfferCard key={offer.id} offer={offer} />
              ))
            )}
            {offers.length > 50 && (
              <p className="text-center text-sm font-semibold text-ink-faint">
                Visar 50 av {offers.length} erbjudanden
              </p>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-3">
          {matchedRecipes.length === 0 ? (
            <p className="py-4 text-center text-sm font-semibold text-ink-faint">
              Inga recept matchar veckans erbjudanden. Lägg till recept i Måltider för att se matchningar.
            </p>
          ) : (
            matchedRecipes.map((score) => (
              <MatchedRecipeCard
                key={score.recipeId}
                score={score}
                onPlanMeal={() => handlePlanMeal(score.recipeId, score.recipeTitle)}
              />
            ))
          )}
        </div>
      )}
    </div>
  )
}
