/**
 * Smart Weekly Meal Planner Service
 *
 * Generates weekly meal plans by combining:
 * - Local recipe library (including Mealie-imported recipes)
 * - Family preferences (adults, children, dietary restrictions, budget)
 * - Pantry items (boost matching recipes, exclude from shopping list)
 * - Matpriskollen weekly deals (prioritize savings)
 *
 * Works out-of-the-box with zero API keys via the local planner.
 * Optional AI mode uses an LLM for creative menu suggestions.
 */
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { pantryItems, recipes } from '../db/schema'
import { isNull } from 'drizzle-orm'
import type { SettingsService } from './settingsService'
import type { GroceryDealsService } from './groceryDealsService'
import { normalizeItemName } from '@shared/groceries/normalize'
import { normalizeSwedishIngredient, matchIngredientToOffer } from '@shared/groceries/swedishDeals'
import type {
  MealPreferencesDto,
  MealSlotKind,
  RecipeDto,
  PlannedMealDto,
  WeeklyMealPlanDto,
  GenerateMealPlanRequest,
  SwapMealRequest,
  AggregatedShoppingItem,
  GroupedShoppingList,
  SwedishAisle
} from '@shared/types'
import { DEFAULT_MEAL_PREFERENCES } from '@shared/types'
import { safeStorage } from 'electron'

const AI_API_KEY_SETTING = 'mealplanner.aiApiKeyEncrypted'

function encryptSecret(plain: string): string {
  const available = (() => {
    try {
      return safeStorage?.isEncryptionAvailable() ?? false
    } catch {
      return false
    }
  })()
  const buf = available ? safeStorage.encryptString(plain) : Buffer.from(`plain:${plain}`, 'utf8')
  return buf.toString('base64')
}

function decryptSecret(b64: string): string {
  const buf = Buffer.from(b64, 'base64')
  const asString = buf.toString('utf8')
  if (asString.startsWith('plain:')) return asString.slice(6)
  return safeStorage.decryptString(buf)
}

interface ParsedIngredient {
  text: string
  normalized: string
  quantity: number
  unit: string | null
}

function parseIngredient(text: string): ParsedIngredient {
  const normalized = normalizeSwedishIngredient(text)
  const quantityMatch = text.match(/^(\d+(?:[.,]\d+)?)\s*(g|kg|ml|l|dl|cl|st|msk|tsk|förp|burk|påse)?/i)
  let quantity = 1
  let unit: string | null = null
  if (quantityMatch) {
    quantity = parseFloat(quantityMatch[1].replace(',', '.')) || 1
    unit = quantityMatch[2]?.toLowerCase() ?? null
  }
  return { text, normalized, quantity, unit }
}

function categorizeIngredient(text: string): SwedishAisle {
  const lower = text.toLowerCase()

  const fruitVeg = ['tomat', 'potatis', 'lök', 'morot', 'gurka', 'sallad', 'paprika', 'citron', 'lime', 'äpple', 'banan', 'apelsin', 'avokado', 'vitlök', 'ingefära', 'chili', 'persilja', 'dill', 'basilika', 'koriander', 'spenat', 'broccoli', 'blomkål', 'zucchini', 'aubergine', 'champinjon', 'svamp']
  if (fruitVeg.some((w) => lower.includes(w))) return 'frukt-gront'

  const dairy = ['mjölk', 'grädde', 'smör', 'ost', 'yoghurt', 'fil', 'crème', 'creme', 'kvarg', 'mozzarella', 'parmesan', 'feta', 'ägg']
  if (dairy.some((w) => lower.includes(w))) return 'mejeri'

  const meatFish = ['kyckling', 'nöt', 'fläsk', 'lamm', 'fisk', 'lax', 'torsk', 'räk', 'bacon', 'korv', 'skinka', 'köttfärs', 'biff', 'filé', 'kassler']
  if (meatFish.some((w) => lower.includes(w))) return 'kott-fisk'

  const frozen = ['frys', 'frysta', 'fryst', 'glass']
  if (frozen.some((w) => lower.includes(w))) return 'frys'

  const bread = ['bröd', 'limpa', 'baguette', 'ciabatta', 'tortilla', 'pitabröd']
  if (bread.some((w) => lower.includes(w))) return 'brod'

  const pantry = ['ris', 'pasta', 'nudlar', 'linser', 'bönor', 'kikärtor', 'mjöl', 'socker', 'havregryn', 'müsli', 'cornflakes']
  if (pantry.some((w) => lower.includes(w))) return 'torrvaror'

  const canned = ['konserv', 'krossad', 'passerad', 'tomat', 'kokosmjölk', 'tonfisk', 'majs']
  if (canned.some((w) => lower.includes(w))) return 'skafferi'

  const spices = ['salt', 'peppar', 'krydd', 'timjan', 'oregano', 'curry', 'paprika', 'kanel', 'vanilj', 'soja', 'vinäger', 'olja', 'olivolja']
  if (spices.some((w) => lower.includes(w))) return 'kryddor'

  const drinks = ['juice', 'läsk', 'vatten', 'kaffe', 'te']
  if (drinks.some((w) => lower.includes(w))) return 'dryck'

  return 'ovrigt'
}

function recipeToDto(row: typeof recipes.$inferSelect): RecipeDto {
  return {
    id: row.id,
    title: row.title,
    ingredients: safeParse(row.ingredients),
    instructions: row.instructions,
    tags: safeParse(row.tags),
    sourceUrl: null
  }
}

function safeParse(s: string | null): string[] {
  if (!s) return []
  try {
    const v = JSON.parse(s)
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}

function estimateCookingTime(recipe: RecipeDto): number {
  const instructionsLength = recipe.instructions?.length ?? 0
  const ingredientCount = recipe.ingredients.length
  const hasSlowCook = recipe.tags.some((t) => t.toLowerCase().includes('slow') || t.toLowerCase().includes('långkok'))
  if (hasSlowCook) return 120
  const baseTime = Math.min(90, 15 + ingredientCount * 3 + instructionsLength / 100)
  return Math.round(baseTime)
}

function containsDietaryRestriction(recipe: RecipeDto, restrictions: string[]): boolean {
  if (restrictions.length === 0) return false
  const text = `${recipe.title} ${recipe.ingredients.join(' ')} ${recipe.tags.join(' ')}`.toLowerCase()
  return restrictions.some((r) => {
    const lower = r.toLowerCase()
    if (lower === 'gluten') return text.includes('mjöl') || text.includes('pasta') || text.includes('bröd') || text.includes('vete')
    if (lower === 'dairy' || lower === 'mjölk' || lower === 'laktos') return text.includes('mjölk') || text.includes('grädde') || text.includes('smör') || text.includes('ost')
    if (lower === 'nuts' || lower === 'nötter') return text.includes('nöt') || text.includes('mandel') || text.includes('cashew') || text.includes('jordnöt')
    if (lower === 'eggs' || lower === 'ägg') return text.includes('ägg')
    if (lower === 'shellfish' || lower === 'skaldjur') return text.includes('räk') || text.includes('krabba') || text.includes('mussla')
    return text.includes(lower)
  })
}

export function createMealPlannerService(
  db: AppDb,
  settings: SettingsService,
  deals: GroceryDealsService
) {
  function getSecretValue(key: string): string | null {
    const encrypted = settings.getRaw(key)
    if (!encrypted) return null
    try {
      return decryptSecret(encrypted)
    } catch {
      return null
    }
  }

  function setSecretValue(key: string, value: string): void {
    const encrypted = encryptSecret(value)
    settings.setRaw(key, encrypted)
  }

  function deleteSecretValue(key: string): void {
    settings.deleteRaw(key)
  }

  function getPreferences(): MealPreferencesDto {
    const raw = settings.getRaw('mealPlanner.preferences')
    if (!raw) return DEFAULT_MEAL_PREFERENCES
    try {
      const parsed = JSON.parse(raw)
      return { ...DEFAULT_MEAL_PREFERENCES, ...parsed }
    } catch {
      return DEFAULT_MEAL_PREFERENCES
    }
  }

  function setPreferences(patch: Partial<MealPreferencesDto>): MealPreferencesDto {
    const current = getPreferences()
    const updated = { ...current, ...patch }
    if (patch.aiConfig !== undefined) {
      updated.aiConfig = patch.aiConfig
        ? { ...patch.aiConfig, hasApiKey: patch.aiConfig.hasApiKey }
        : null
    }
    settings.setRaw('mealPlanner.preferences', JSON.stringify(updated))
    return updated
  }

  function setAiApiKey(apiKey: string | null): void {
    if (apiKey) {
      setSecretValue(AI_API_KEY_SETTING, apiKey)
    } else {
      deleteSecretValue(AI_API_KEY_SETTING)
    }
  }

  function getAiApiKey(): string | null {
    return getSecretValue(AI_API_KEY_SETTING)
  }

  function getAllRecipes(): RecipeDto[] {
    return db
      .select()
      .from(recipes)
      .where(isNull(recipes.deletedAt))
      .all()
      .map(recipeToDto)
  }

  function getPantryItems(): Map<string, number> {
    const items = new Map<string, number>()
    const rows = db
      .select()
      .from(pantryItems)
      .where(isNull(pantryItems.deletedAt))
      .all()
    for (const row of rows) {
      items.set(row.nameKey, row.quantity)
    }
    return items
  }

  function scoreRecipe(
    recipe: RecipeDto,
    prefs: MealPreferencesDto,
    pantry: Map<string, number>,
    isQuickDay: boolean
  ): { score: number; pantryMatches: number; dealMatches: number; isQuick: boolean; reasons: string[] } {
    const reasons: string[] = []
    let score = 50

    if (containsDietaryRestriction(recipe, prefs.dietaryRestrictions)) {
      return { score: -1000, pantryMatches: 0, dealMatches: 0, isQuick: false, reasons: ['Innehåller allergen/restriktion'] }
    }

    const cookTime = estimateCookingTime(recipe)
    const isQuick = cookTime <= prefs.quickDinnerMaxMinutes

    if (isQuickDay) {
      if (isQuick) {
        score += 30
        reasons.push('Snabb att laga')
      } else {
        score -= 20
      }
    }

    let pantryMatches = 0
    for (const ing of recipe.ingredients) {
      const normalized = normalizeItemName(ing)
      if (pantry.has(normalized)) {
        pantryMatches++
        score += 5
      }
    }
    if (pantryMatches > 0) {
      reasons.push(`${pantryMatches} ingredienser hemma`)
    }

    const dealState = deals.getState()
    const enabledStoreIds = dealState.stores.filter((s) => s.enabled).map((s) => s.id)
    const offers = deals.getOffers({ storeIds: enabledStoreIds })
    let dealMatches = 0
    let totalDiscount = 0
    for (const ing of recipe.ingredients) {
      const match = matchIngredientToOffer(ing, offers)
      if (match) {
        dealMatches++
        totalDiscount += match.offer.discountPercent ?? 0
        score += 8
      }
    }
    if (dealMatches > 0) {
      reasons.push(`${dealMatches} ingredienser på rea`)
    }

    if (recipe.tags.includes('familjevänlig') || recipe.tags.includes('barnvänlig')) {
      score += 10
      reasons.push('Familjevänlig')
    }

    score += Math.random() * 10

    return { score, pantryMatches, dealMatches, isQuick, reasons }
  }

  function generateLocalPlan(request: GenerateMealPlanRequest): WeeklyMealPlanDto {
    const prefs = getPreferences()
    const allRecipes = getAllRecipes()
    const pantry = getPantryItems()
    const warnings: string[] = []

    if (allRecipes.length === 0) {
      return {
        weekStart: request.weekStart,
        meals: [],
        totalEstimatedCostSek: null,
        totalDealSavingsSek: null,
        pantryItemsUsed: 0,
        aiGenerated: false,
        aiExplanation: null,
        warnings: ['Inga recept tillgängliga. Importera recept först.']
      }
    }

    const weekStart = DateTime.fromISO(request.weekStart)
    const meals: PlannedMealDto[] = []
    const usedRecipeIds = new Set<string>()
    const skipDates = new Set(request.skipDates ?? [])

    for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
      const date = weekStart.plus({ days: dayOffset }).toISODate()!
      if (skipDates.has(date)) continue

      const isQuickDay = prefs.quickWeekdayDinners.includes(dayOffset as 0 | 1 | 2 | 3 | 4 | 5 | 6)

      for (const slot of request.slots) {
        const availableRecipes = allRecipes.filter((r) => !usedRecipeIds.has(r.id))
        if (availableRecipes.length === 0) {
          warnings.push(`Slut på unika recept för ${date} ${slot}`)
          continue
        }

        const scored = availableRecipes
          .map((r) => ({ recipe: r, ...scoreRecipe(r, prefs, pantry, isQuickDay && slot === 'dinner') }))
          .filter((s) => s.score > 0)
          .sort((a, b) => b.score - a.score)

        if (scored.length === 0) {
          warnings.push(`Inga lämpliga recept för ${date} ${slot}`)
          continue
        }

        const chosen = scored[0]
        usedRecipeIds.add(chosen.recipe.id)

        const dealState = deals.getState()
        const enabledStoreIds = dealState.stores.filter((s) => s.enabled).map((s) => s.id)
        const offers = deals.getOffers({ storeIds: enabledStoreIds })
        const matchedDeals: PlannedMealDto['matchedDeals'] = []
        for (const ing of chosen.recipe.ingredients) {
          const match = matchIngredientToOffer(ing, offers)
          if (match) {
            matchedDeals.push({
              ingredientText: ing,
              offerName: match.offer.productName,
              storeName: match.offer.storeName,
              discountPercent: match.offer.discountPercent
            })
          }
        }

        meals.push({
          date,
          slot,
          recipeId: chosen.recipe.id,
          recipeTitle: chosen.recipe.title,
          estimatedCostSek: null,
          dealSavingsSek: matchedDeals.length > 0 ? matchedDeals.length * 10 : null,
          matchedDeals,
          isQuickMeal: chosen.isQuick,
          selectionReason: chosen.reasons.join(', ') || 'Varierad meny'
        })
      }
    }

    const totalDealSavings = meals.reduce((sum, m) => sum + (m.dealSavingsSek ?? 0), 0)
    const pantryUsed = new Set<string>()
    for (const meal of meals) {
      const recipe = allRecipes.find((r) => r.id === meal.recipeId)
      if (recipe) {
        for (const ing of recipe.ingredients) {
          const normalized = normalizeItemName(ing)
          if (pantry.has(normalized)) pantryUsed.add(normalized)
        }
      }
    }

    return {
      weekStart: request.weekStart,
      meals,
      totalEstimatedCostSek: null,
      totalDealSavingsSek: totalDealSavings > 0 ? totalDealSavings : null,
      pantryItemsUsed: pantryUsed.size,
      aiGenerated: false,
      aiExplanation: null,
      warnings
    }
  }

  async function generateAiPlan(request: GenerateMealPlanRequest): Promise<WeeklyMealPlanDto> {
    const prefs = getPreferences()
    const apiKey = getAiApiKey()
    if (!prefs.aiConfig || !apiKey) {
      return generateLocalPlan(request)
    }

    const allRecipes = getAllRecipes()
    const pantry = getPantryItems()
    const pantryList = [...pantry.keys()].slice(0, 30).join(', ')

    const dealState = deals.getState()
    const enabledStoreIds = dealState.stores.filter((s) => s.enabled).map((s) => s.id)
    const topDeals = deals
      .getOffers({ storeIds: enabledStoreIds })
      .slice(0, 50)
      .map((o) => `${o.productName} (${o.priceText}, ${o.discountPercent ?? 0}% rabatt)`)
      .join(', ')

    const recipeList = allRecipes
      .slice(0, 40)
      .map((r) => `- ${r.title} (ID: ${r.id})`)
      .join('\n')

    const systemPrompt = `Du är en svensk familjeveckomeny-planerare. Svara endast med giltig JSON.

Familjen: ${prefs.adults} vuxna, ${prefs.children} barn
Allergier/restriktioner: ${prefs.dietaryRestrictions.join(', ') || 'Inga'}
Budget: ${prefs.weeklyBudgetSek ? `${prefs.weeklyBudgetSek} kr/vecka` : 'Ingen gräns'}
Snabbmiddagsdagar (vardagar): ${prefs.quickWeekdayDinners.map((d) => ['Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör', 'Sön'][d]).join(', ')}
Max tillagningstid snabbmiddag: ${prefs.quickDinnerMaxMinutes} min

Hemma i skafferiet: ${pantryList || 'Tomt'}

Veckans erbjudanden: ${topDeals || 'Inga deals tillgängliga'}

Tillgängliga recept:
${recipeList}`

    const userPrompt = `Skapa en veckomeny för ${request.slots.join(', ')} från ${request.weekStart}.
${request.skipDates?.length ? `Hoppa över: ${request.skipDates.join(', ')}` : ''}

Returnera JSON med denna struktur:
{
  "meals": [
    { "date": "YYYY-MM-DD", "slot": "dinner", "recipeId": "...", "reason": "..." }
  ],
  "explanation": "Kort förklaring av menyvalet"
}`

    try {
      const response = await fetch(`${prefs.aiConfig.endpointUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: prefs.aiConfig.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ],
          temperature: 0.7,
          max_tokens: 2000
        }),
        signal: AbortSignal.timeout(30_000)
      })

      if (!response.ok) {
        throw new Error(`AI API returned ${response.status}`)
      }

      const data = (await response.json()) as { choices?: { message?: { content?: string } }[] }
      const content = data.choices?.[0]?.message?.content
      if (!content) throw new Error('Empty AI response')

      const jsonMatch = content.match(/\{[\s\S]*\}/)
      if (!jsonMatch) throw new Error('No JSON in AI response')

      const aiPlan = JSON.parse(jsonMatch[0]) as {
        meals: { date: string; slot: MealSlotKind; recipeId: string; reason: string }[]
        explanation: string
      }

      const localPlan = generateLocalPlan(request)

      const aiMeals: PlannedMealDto[] = []
      for (const aiMeal of aiPlan.meals) {
        const recipe = allRecipes.find((r) => r.id === aiMeal.recipeId)
        if (!recipe) continue

        const localMeal = localPlan.meals.find((m) => m.date === aiMeal.date && m.slot === aiMeal.slot)
        aiMeals.push({
          date: aiMeal.date,
          slot: aiMeal.slot,
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          estimatedCostSek: localMeal?.estimatedCostSek ?? null,
          dealSavingsSek: localMeal?.dealSavingsSek ?? null,
          matchedDeals: localMeal?.matchedDeals ?? [],
          isQuickMeal: estimateCookingTime(recipe) <= prefs.quickDinnerMaxMinutes,
          selectionReason: aiMeal.reason || 'AI-vald'
        })
      }

      return {
        ...localPlan,
        meals: aiMeals.length > 0 ? aiMeals : localPlan.meals,
        aiGenerated: aiMeals.length > 0,
        aiExplanation: aiPlan.explanation || null
      }
    } catch (err) {
      console.error('[mealPlanner] AI plan failed, falling back to local:', err)
      const localPlan = generateLocalPlan(request)
      localPlan.warnings.push(`AI-planering misslyckades: ${err instanceof Error ? err.message : 'Okänt fel'}`)
      return localPlan
    }
  }

  async function generatePlan(request: GenerateMealPlanRequest): Promise<WeeklyMealPlanDto> {
    if (request.useAi) {
      return generateAiPlan(request)
    }
    return generateLocalPlan(request)
  }

  function swapMeal(request: SwapMealRequest): PlannedMealDto | null {
    const prefs = getPreferences()
    const allRecipes = getAllRecipes()
    const pantry = getPantryItems()

    const dayOfWeek = DateTime.fromISO(request.date).weekday - 1
    const isQuickDay = prefs.quickWeekdayDinners.includes(dayOfWeek as 0 | 1 | 2 | 3 | 4 | 5 | 6)

    const excludeIds = new Set([request.currentRecipeId, ...(request.excludeRecipeIds ?? [])])
    let candidates = allRecipes.filter((r) => !excludeIds.has(r.id))

    if (request.preferQuick) {
      candidates = candidates.filter((r) => estimateCookingTime(r) <= prefs.quickDinnerMaxMinutes)
    }

    if (candidates.length === 0) {
      return null
    }

    const scored = candidates
      .map((r) => ({ recipe: r, ...scoreRecipe(r, prefs, pantry, isQuickDay && request.slot === 'dinner') }))
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)

    if (scored.length === 0) return null

    const chosen = scored[0]
    const dealState = deals.getState()
    const enabledStoreIds = dealState.stores.filter((s) => s.enabled).map((s) => s.id)
    const offers = deals.getOffers({ storeIds: enabledStoreIds })
    const matchedDeals: PlannedMealDto['matchedDeals'] = []
    for (const ing of chosen.recipe.ingredients) {
      const match = matchIngredientToOffer(ing, offers)
      if (match) {
        matchedDeals.push({
          ingredientText: ing,
          offerName: match.offer.productName,
          storeName: match.offer.storeName,
          discountPercent: match.offer.discountPercent
        })
      }
    }

    return {
      date: request.date,
      slot: request.slot,
      recipeId: chosen.recipe.id,
      recipeTitle: chosen.recipe.title,
      estimatedCostSek: null,
      dealSavingsSek: matchedDeals.length > 0 ? matchedDeals.length * 10 : null,
      matchedDeals,
      isQuickMeal: chosen.isQuick,
      selectionReason: chosen.reasons.join(', ') || 'Alternativt val'
    }
  }

  function aggregateShoppingList(recipeIds: string[]): GroupedShoppingList {
    const allRecipes = getAllRecipes()
    const pantry = getPantryItems()
    const dealState = deals.getState()
    const enabledStoreIds = dealState.stores.filter((s) => s.enabled).map((s) => s.id)
    const offers = deals.getOffers({ storeIds: enabledStoreIds })

    const itemMap = new Map<
      string,
      {
        name: string
        quantity: number
        unit: string | null
        aisle: SwedishAisle
        fromRecipes: string[]
        inPantry: boolean
        matchedDeal: AggregatedShoppingItem['matchedDeal']
      }
    >()

    for (const recipeId of recipeIds) {
      const recipe = allRecipes.find((r) => r.id === recipeId)
      if (!recipe) continue

      for (const ing of recipe.ingredients) {
        const parsed = parseIngredient(ing)
        const key = parsed.normalized
        const aisle = categorizeIngredient(ing)
        const inPantry = pantry.has(normalizeItemName(ing))
        const match = matchIngredientToOffer(ing, offers)

        const existing = itemMap.get(key)
        if (existing) {
          existing.quantity += parsed.quantity
          if (!existing.fromRecipes.includes(recipe.title)) {
            existing.fromRecipes.push(recipe.title)
          }
        } else {
          itemMap.set(key, {
            name: parsed.text.replace(/^\d+(?:[.,]\d+)?\s*(g|kg|ml|l|dl|cl|st|msk|tsk|förp|burk|påse)?\s*/i, '').trim() || ing,
            quantity: parsed.quantity,
            unit: parsed.unit,
            aisle,
            fromRecipes: [recipe.title],
            inPantry,
            matchedDeal: match
              ? {
                  storeName: match.offer.storeName,
                  priceText: match.offer.priceText,
                  discountPercent: match.offer.discountPercent
                }
              : null
          })
        }
      }
    }

    const items: AggregatedShoppingItem[] = [...itemMap.values()]
    const aisleOrder: SwedishAisle[] = [
      'frukt-gront',
      'mejeri',
      'kott-fisk',
      'brod',
      'torrvaror',
      'skafferi',
      'kryddor',
      'frys',
      'dryck',
      'ovrigt'
    ]

    const aisleLabels: Record<SwedishAisle, string> = {
      'frukt-gront': 'Frukt & Grönt',
      mejeri: 'Mejeri',
      'kott-fisk': 'Kött & Fisk',
      torrvaror: 'Torrvaror',
      frys: 'Frys',
      brod: 'Bröd',
      skafferi: 'Skafferi & Konserver',
      kryddor: 'Kryddor & Såser',
      dryck: 'Dryck',
      ovrigt: 'Övrigt'
    }

    const byAisle = aisleOrder
      .map((aisle) => ({
        aisle,
        label: aisleLabels[aisle],
        items: items.filter((i) => i.aisle === aisle && !i.inPantry).sort((a, b) => a.name.localeCompare(b.name, 'sv'))
      }))
      .filter((g) => g.items.length > 0)

    const totalItems = items.filter((i) => !i.inPantry).length
    const pantryExcluded = items.filter((i) => i.inPantry).length

    return {
      items,
      byAisle,
      totalItems,
      pantryExcluded,
      estimatedTotalSek: null
    }
  }

  return {
    getPreferences,
    setPreferences,
    setAiApiKey,
    getAiApiKey,
    generatePlan,
    swapMeal,
    aggregateShoppingList
  }
}

export type MealPlannerService = ReturnType<typeof createMealPlannerService>
