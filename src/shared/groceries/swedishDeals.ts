/**
 * Swedish grocery deal types and ingredient matching utilities.
 * Based on Matpriskollen API and deal-meals matching patterns.
 */

export interface SwedishStore {
  id: string
  storeKey: string
  name: string
  chain: string
  lat: number
  lon: number
  offerCount: number
  distanceKm: number | null
  enabled: boolean
  lastSyncedAt: string | null
}

export interface StoreSearchResult {
  storeKey: string
  name: string
  chain: string
  lat: number
  lon: number
  offerCount: number
  distanceKm: number
}

export interface GroceryOffer {
  id: string
  storeId: string
  storeKey: string
  storeName: string
  productName: string
  brand: string | null
  volume: string
  priceText: string
  comparisonPrice: string
  regularPrice: string
  discountPercent: number | null
  condition: string
  requiresMembership: boolean
  origin: string | null
  category: string
  subCategory: string | null
  validFrom: string
  validTo: string
  keywords: string[]
}

export interface DealMatch {
  ingredientText: string
  normalizedIngredient: string
  offer: GroceryOffer
  confidence: number
  matchReason: string
}

export interface RecipeDealScore {
  recipeId: string
  recipeTitle: string
  totalIngredients: number
  matchedIngredients: number
  coveragePercent: number
  estimatedSavingsPercent: number
  matches: DealMatch[]
  bestStore: string | null
}

export interface DealsStateDto {
  stores: SwedishStore[]
  lastSyncedAt: string | null
  offerCount: number
  syncError: string | null
}

export interface DealsSettingsDto {
  postalCode: string | null
  autoRefreshEnabled: boolean
  refreshHour: number
}

export const SWEDISH_CHAINS = [
  { id: 'ica', name: 'ICA', color: '#E3000F' },
  { id: 'willys', name: 'Willys', color: '#E31836' },
  { id: 'coop', name: 'Coop', color: '#00AA46' },
  { id: 'lidl', name: 'Lidl', color: '#0050AA' },
  { id: 'hemkop', name: 'Hemköp', color: '#00843D' },
  { id: 'citygross', name: 'City Gross', color: '#FF7F00' },
  { id: 'mathem', name: 'MatHem', color: '#E91E63' },
  { id: 'axfood', name: 'Axfood', color: '#1A237E' }
] as const

export type SwedishChainId = (typeof SWEDISH_CHAINS)[number]['id']

const SWEDISH_STOP_WORDS = new Set([
  'av', 'och', 'eller', 'med', 'utan', 'för', 'till', 'från', 'ca', 'cirka',
  'st', 'stycken', 'g', 'gram', 'kg', 'kilo', 'ml', 'liter', 'l', 'dl', 'cl',
  'msk', 'tsk', 'nypa', 'krm', 'efter', 'smak', 'valfri', 'färsk', 'färska',
  'torkad', 'torkade', 'hackad', 'hackade', 'riven', 'rivna', 'finrivet',
  'strimlade', 'skivad', 'skivade', 'krossad', 'krossade', 'hela', 'halverad'
])

const SWEDISH_UNITS_PATTERN = /^\s*(\d+[\d,./\s]*)\s*(g|gram|kg|kilo|dl|cl|ml|l|liter|msk|tsk|st|stycken?|port(?:ioner)?|förpackning(?:ar)?|burk(?:ar)?|påse?|paket)\b/i

const SWEDISH_PARENTHETICAL = /\([^)]*\)/g

const SWEDISH_SYNONYMS: Record<string, string[]> = {
  potatis: ['potatisar', 'potatisen', 'potato'],
  tomat: ['tomater', 'tomaterna', 'tomato'],
  lök: ['lökar', 'lökarna', 'rödlök', 'gullök', 'vitlök', 'purjolök', 'salladslök'],
  vitlök: ['vitlöksklyftor', 'vitlöksklyfta', 'vitlöksklyftorna'],
  paprika: ['paprikafrukter', 'paprikor'],
  gurka: ['gurkor', 'gurkorna'],
  morot: ['morötter', 'morötterna'],
  äpple: ['äpplen', 'äpplena'],
  citron: ['citroner', 'citronerna'],
  lime: ['limefrukter', 'limefrukt'],
  apelsin: ['apelsiner', 'apelsinerna'],
  banan: ['bananer', 'bananerna'],
  mjölk: ['mjölken', 'minimjölk', 'mellanmjölk', 'standardmjölk', 'lättmjölk', 'havremjölk', 'sojamjölk'],
  grädde: ['vispgrädde', 'matlagningsgrädde', 'créme fraiche', 'creme fraiche'],
  smör: ['smöret', 'margarin'],
  ost: ['osten', 'riven ost', 'cheddar', 'parmesan', 'mozzarella', 'fetaost', 'brie'],
  ägg: ['äggen', 'hönsägg'],
  kyckling: ['kycklingfilé', 'kycklingbröst', 'kycklinglår', 'kycklinglever'],
  nötkött: ['nötfärs', 'biff', 'entrecote', 'ryggbiff', 'högrev'],
  fläskkött: ['fläskfilé', 'fläskkotlett', 'bacon', 'skinka', 'kassler'],
  fisk: ['lax', 'torsk', 'sej', 'kolja', 'rödspätta', 'räkor', 'musslor'],
  lax: ['laxfilé', 'gravad lax', 'rökt lax'],
  bröd: ['brödet', 'frukostbröd', 'limpa', 'baguette', 'ciabatta'],
  ris: ['riset', 'basmatiris', 'jasminris', 'långkornigt ris'],
  pasta: ['pastan', 'spaghetti', 'penne', 'fusilli', 'farfalle', 'makaroner'],
  nudlar: ['nudlarna', 'risnudlar', 'glasnudlar', 'äggnudlar'],
  olja: ['olivolja', 'rapsolja', 'solrosolja', 'sesamolja', 'kokosolja'],
  socker: ['strösocker', 'florsocker', 'råsocker', 'farinsocker', 'vaniljsocker'],
  mjöl: ['vetemjöl', 'grahamsmjöl', 'rågmjöl', 'majsmjöl', 'mandelmjöl'],
  salt: ['havssalt', 'flingsalt', 'bordssalt'],
  peppar: ['svartpeppar', 'vitpeppar', 'cayennepeppar', 'pepparkvarn'],
  soja: ['sojasås', 'japansk soja', 'kinesisk soja', 'tamari'],
  vinäger: ['vitvinsvinäger', 'balsamvinäger', 'äppelcidervinäger', 'risvinäger']
}

function buildSynonymMap(): Map<string, string> {
  const map = new Map<string, string>()
  for (const [canonical, variants] of Object.entries(SWEDISH_SYNONYMS)) {
    for (const variant of variants) {
      map.set(variant.toLowerCase(), canonical)
    }
  }
  return map
}

const SYNONYM_MAP = buildSynonymMap()

export function normalizeSwedishIngredient(text: string): string {
  let normalized = text.toLowerCase().trim()
  normalized = normalized.replace(SWEDISH_UNITS_PATTERN, ' ')
  normalized = normalized.replace(SWEDISH_PARENTHETICAL, ' ')
  normalized = normalized.replace(/[,;:'"!?]/g, ' ')
  const words = normalized.split(/\s+/).filter(Boolean)
  const filtered = words.filter((w) => !SWEDISH_STOP_WORDS.has(w))
  const mapped = filtered.map((w) => SYNONYM_MAP.get(w) ?? w)
  return mapped.join(' ').trim()
}

export function extractSwedishKeywords(text: string): string[] {
  const normalized = normalizeSwedishIngredient(text)
  const words = normalized.split(/\s+/).filter((w) => w.length >= 2)
  const unique = [...new Set(words)]
  return unique.slice(0, 8)
}

export function matchIngredientToOffer(
  ingredientText: string,
  offers: GroceryOffer[]
): DealMatch | null {
  const normalizedIng = normalizeSwedishIngredient(ingredientText)
  const keywords = extractSwedishKeywords(ingredientText)

  if (keywords.length === 0) return null

  let bestMatch: DealMatch | null = null
  let bestScore = 0

  for (const offer of offers) {
    const offerKeywords = offer.keywords
    const offerText = `${offer.productName} ${offer.brand ?? ''} ${offer.subCategory ?? ''}`.toLowerCase()

    let matchedKeywords = 0
    const reasons: string[] = []

    for (const kw of keywords) {
      if (offerKeywords.includes(kw)) {
        matchedKeywords++
        reasons.push(`keyword:${kw}`)
      } else if (offerText.includes(kw)) {
        matchedKeywords += 0.5
        reasons.push(`text:${kw}`)
      }
    }

    if (matchedKeywords === 0) continue

    const coverage = matchedKeywords / keywords.length
    const confidence = Math.min(1, coverage * (offer.discountPercent ? 1.2 : 1))

    if (confidence > bestScore) {
      bestScore = confidence
      bestMatch = {
        ingredientText,
        normalizedIngredient: normalizedIng,
        offer,
        confidence,
        matchReason: reasons.join(', ')
      }
    }
  }

  return bestScore >= 0.3 ? bestMatch : null
}

export function scoreRecipeDeals(
  recipeId: string,
  recipeTitle: string,
  ingredients: string[],
  offers: GroceryOffer[]
): RecipeDealScore {
  const matches: DealMatch[] = []
  const storeMatches = new Map<string, number>()

  for (const ing of ingredients) {
    const match = matchIngredientToOffer(ing, offers)
    if (match) {
      matches.push(match)
      const storeName = match.offer.storeName
      storeMatches.set(storeName, (storeMatches.get(storeName) ?? 0) + 1)
    }
  }

  const totalIngredients = ingredients.length
  const matchedIngredients = matches.length
  const coveragePercent = totalIngredients > 0 ? (matchedIngredients / totalIngredients) * 100 : 0

  const totalDiscount = matches.reduce((sum, m) => sum + (m.offer.discountPercent ?? 0), 0)
  const estimatedSavingsPercent = matches.length > 0 ? totalDiscount / matches.length : 0

  let bestStore: string | null = null
  let bestStoreCount = 0
  for (const [store, count] of storeMatches.entries()) {
    if (count > bestStoreCount) {
      bestStoreCount = count
      bestStore = store
    }
  }

  return {
    recipeId,
    recipeTitle,
    totalIngredients,
    matchedIngredients,
    coveragePercent: Math.round(coveragePercent),
    estimatedSavingsPercent: Math.round(estimatedSavingsPercent),
    matches,
    bestStore
  }
}

export function formatSwedishPrice(priceText: string): string {
  return priceText.replace('.', ',')
}

export function parseSwedishPostalCode(input: string): string | null {
  const cleaned = input.replace(/\s/g, '')
  if (/^[1-9]\d{4}$/.test(cleaned)) {
    return cleaned.slice(0, 3) + ' ' + cleaned.slice(3)
  }
  if (/^[1-9]\d{2}\s?\d{2}$/.test(input.trim())) {
    return input.trim()
  }
  return null
}
