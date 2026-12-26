/**
 * Utility functions for Willys cart integration
 *
 * Handles Swedish unit parsing, package count calculation, and image URL normalization.
 */

const WILLYS_BASE_URL = 'https://www.willys.se'

/**
 * Swedish units that require strict word boundaries to avoid partial matches.
 * For example, "stora" should NOT match "st", "gula" should NOT match "g".
 */
const SWEDISH_UNITS = [
  'g', 'gram', 'kg', 'kilo',
  'ml', 'l', 'liter', 'dl', 'cl',
  'msk', 'matsked', 'matskedar',
  'tsk', 'tesked', 'teskedar',
  'krm', 'kryddmått',
  'st', 'styck', 'stycken',
  'förp', 'förpackning', 'förpackningar',
  'paket', 'pkt',
  'burk', 'burkar',
  'flaska', 'flaskor',
  'påse', 'påsar',
  'ask', 'askar',
  'tub', 'tuber',
  'knippe', 'klase', 'klasar',
  'port', 'portion', 'portioner',
  'kruka', 'krukor'
]

/**
 * Important Swedish modifiers that change the product category.
 * These should NOT be stripped when searching, as they're essential for correct matching.
 */
const IMPORTANT_MODIFIERS = [
  'krossade', 'krossad',
  'passerade', 'passerad',
  'rostad', 'rostade', 'rostat',
  'mjölig', 'mjöliga',
  'fast', 'fasta',
  'gräddfil', 'grädde',
  'rökt', 'rökta',
  'fryst', 'frysta', 'frosen', 'frosna',
  'inlagd', 'inlagda',
  'konserverad', 'konserverade'
]

/**
 * Unicode fraction map for common fractions.
 */
const UNICODE_FRACTIONS: Record<string, number> = {
  '½': 0.5,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '¼': 0.25,
  '¾': 0.75,
  '⅕': 0.2,
  '⅖': 0.4,
  '⅗': 0.6,
  '⅘': 0.8,
  '⅙': 1 / 6,
  '⅚': 5 / 6,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875
}

/**
 * Parse a fraction string like "1/2", "3/4", "1 1/2" or unicode fractions into a number.
 * Returns null if not a valid fraction.
 */
export function parseFraction(str: string): number | null {
  const trimmed = str.trim()
  if (!trimmed) return null

  // Check for unicode fractions first
  for (const [char, value] of Object.entries(UNICODE_FRACTIONS)) {
    if (trimmed === char) return value
    // Handle "1½" format
    const mixedMatch = trimmed.match(new RegExp(`^(\\d+)\\s*${char}$`))
    if (mixedMatch) {
      return parseInt(mixedMatch[1], 10) + value
    }
  }

  // Handle "1/2", "3/4" format
  const simpleFractionMatch = trimmed.match(/^(\d+)\s*\/\s*(\d+)$/)
  if (simpleFractionMatch) {
    const num = parseInt(simpleFractionMatch[1], 10)
    const denom = parseInt(simpleFractionMatch[2], 10)
    if (denom !== 0) return num / denom
    return null
  }

  // Handle "1 1/2", "2 3/4" mixed number format
  const mixedMatch = trimmed.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/)
  if (mixedMatch) {
    const whole = parseInt(mixedMatch[1], 10)
    const num = parseInt(mixedMatch[2], 10)
    const denom = parseInt(mixedMatch[3], 10)
    if (denom !== 0) return whole + num / denom
    return null
  }

  return null
}

/**
 * Parse a Swedish ingredient string into quantity, unit, and ingredient name.
 *
 * Handles formats like:
 * - "1/2 rödlök" -> { quantity: 0.5, unit: null, name: "rödlök" }
 * - "2 stora vitlöksklyftor" -> { quantity: 2, unit: null, name: "stora vitlöksklyftor" }
 * - "500 g krossade tomater" -> { quantity: 500, unit: "g", name: "krossade tomater" }
 * - "1 kruka dill (ca 1 dl hackad)" -> { quantity: 1, unit: "kruka", name: "dill" }
 * - "1/2 skalet av citron" -> { quantity: 0.5, unit: null, name: "citron" }
 */
export interface ParsedSwedishIngredient {
  quantity: number
  unit: string | null
  name: string
  originalText: string
}

/**
 * Words to strip from ingredient names during parsing (adjectives, preparation terms).
 * These are stripped during parsing to get a cleaner ingredient name.
 */
const SWEDISH_SKIP_WORDS = [
  'ca', 'cirka', 'ungefär',
  'stor', 'stora', 'stort', 'liten', 'litet', 'små', 'medel', 'medelstora',
  'färsk', 'färska', 'färskt',
  'hackad', 'hackade', 'hackat', 'finhackad', 'finhackade', 'grovhackad', 'grovhackade',
  'strimlad', 'strimlade', 'strimlat',
  'skivad', 'skivade', 'skivat',
  'riven', 'rivna', 'rivet', 'finriven', 'finrivna', 'grovrivet', 'finskuren', 'finskurna',
  'mald', 'malen', 'malda', 'malt', 'nymalen',
  'hel', 'hela', 'helt',
  'delad', 'delade', 'delat',
  'valfri', 'valfritt', 'valfria',
  'god', 'goda', 'gott',
  'svensk', 'svenska', 'svenskt',
  'ekologisk', 'ekologiska', 'ekologiskt',
  'gul', 'gula', 'gult',
  'röd', 'röda', 'rött',
  'grön', 'gröna', 'grönt',
  'vit', 'vita', 'vitt'
]

export function parseSwedishIngredient(text: string): ParsedSwedishIngredient {
  let remaining = text.trim()
  const original = remaining
  let quantity = 1
  let unit: string | null = null

  // Remove parenthetical content first
  remaining = remaining.replace(/\s*\([^)]*\)\s*/g, ' ').trim()

  // Try to parse leading quantity (including fractions) FIRST
  // Check for unicode fractions at start
  for (const [char, value] of Object.entries(UNICODE_FRACTIONS)) {
    const unicodeMatch = remaining.match(new RegExp(`^(\\d+)?\\s*${char}\\s+`))
    if (unicodeMatch) {
      const whole = unicodeMatch[1] ? parseInt(unicodeMatch[1], 10) : 0
      quantity = whole + value
      remaining = remaining.slice(unicodeMatch[0].length).trim()
      break
    }
  }

  // Check for "1/2", "1 1/2" style fractions
  if (quantity === 1) {
    const fractionMatch = remaining.match(/^(\d+(?:\s+\d+)?)\s*\/\s*(\d+)\s+/)
    if (fractionMatch) {
      const parsed = parseFraction(fractionMatch[0].trim())
      if (parsed !== null) {
        quantity = parsed
        remaining = remaining.slice(fractionMatch[0].length).trim()
      }
    }
  }

  // Check for plain number at start
  if (quantity === 1) {
    const numMatch = remaining.match(/^([\d]+(?:[.,]\d+)?)\s+/)
    if (numMatch) {
      quantity = parseFloat(numMatch[1].replace(',', '.'))
      remaining = remaining.slice(numMatch[0].length).trim()
    }
  }

  // Handle "saften av X", "skalet av X", "rivet X" patterns
  // "1/2 skalet av citron" -> after removing "1/2", we have "skalet av citron" -> "citron"
  // "saften av 1/2 citron" -> remove "saften av", then parse "1/2 citron"
  const avPatternMatch = remaining.match(/^(saften|skalet)\s+av\s+/i)
  if (avPatternMatch) {
    remaining = remaining.slice(avPatternMatch[0].length).trim()

    // After removing "av" pattern, try to parse quantity again from remaining
    // This handles "saften av 1/2 citron" -> "1/2 citron" -> "citron"
    for (const [char, value] of Object.entries(UNICODE_FRACTIONS)) {
      const unicodeMatch = remaining.match(new RegExp(`^(\\d+)?\\s*${char}\\s+`))
      if (unicodeMatch) {
        quantity = (unicodeMatch[1] ? parseInt(unicodeMatch[1], 10) : 0) + value
        remaining = remaining.slice(unicodeMatch[0].length).trim()
        break
      }
    }
    if (quantity === 1) {
      const fractionMatch = remaining.match(/^(\d+(?:\s+\d+)?)\s*\/\s*(\d+)\s+/)
      if (fractionMatch) {
        const parsed = parseFraction(fractionMatch[0].trim())
        if (parsed !== null) {
          quantity = parsed
          remaining = remaining.slice(fractionMatch[0].length).trim()
        }
      }
    }
    if (quantity === 1) {
      const numMatch = remaining.match(/^([\d]+(?:[.,]\d+)?)\s+/)
      if (numMatch) {
        quantity = parseFloat(numMatch[1].replace(',', '.'))
        remaining = remaining.slice(numMatch[0].length).trim()
      }
    }
  }
  // Also handle "rivet citronskal" -> "citron"
  const rivetMatch = remaining.match(/^rivet\s+/i)
  if (rivetMatch) {
    remaining = remaining.slice(rivetMatch[0].length).trim()
  }

  // Check for unit after quantity - MUST be a complete word (strict boundary)
  const unitPattern = new RegExp(`^(${SWEDISH_UNITS.join('|')})(?:\\s+|$)`, 'i')
  const unitMatch = remaining.match(unitPattern)
  if (unitMatch) {
    unit = unitMatch[1].toLowerCase()
    remaining = remaining.slice(unitMatch[0].length).trim()
  }

  // Clean up trailing "skal" if present
  remaining = remaining.replace(/skal$/i, '').trim()

  // Handle "eller" alternatives - extract the last noun (most specific ingredient)
  // "färsk eller fryst dill" -> "dill"
  // "ris eller potatis" -> "potatis"
  const ellerMatch = remaining.match(/^(.+?)\s+eller\s+(.+)$/i)
  if (ellerMatch) {
    const after = ellerMatch[2].trim()
    // Get the last word from the "after" part as the ingredient
    const afterWords = after.split(/\s+/)
    remaining = afterWords[afterWords.length - 1]
  }

  // Strip skip words while preserving important modifiers
  const words = remaining.split(/\s+/)
  const filteredWords = words.filter((word) => {
    const lower = word.toLowerCase()
    // Keep important modifiers
    if (IMPORTANT_MODIFIERS.some(m => lower === m)) return true
    // Skip noise words
    if (SWEDISH_SKIP_WORDS.includes(lower)) return false
    return true
  })

  remaining = filteredWords.join(' ').trim()

  return {
    quantity,
    unit,
    name: remaining || original,
    originalText: original
  }
}

/**
 * Parse a Swedish volume/weight string into a normalized value.
 *
 * Handles formats like: "500g", "1 kg", "300 ml", "1l", "6-pack", "400 g",
 * "ca: 1kg", "ca: 160g", "10p", etc.
 * Returns { amount, unit } where unit is normalized to 'g', 'ml', or 'st'.
 */
export function parseDisplayVolume(displayVolume: string | null | undefined): { amount: number; unit: 'g' | 'ml' | 'st' | null } | null {
  if (!displayVolume) return null

  // Strip common prefixes: "ca:", "ca ", "c:a", "cirka"
  let normalized = displayVolume.toLowerCase().trim()
  normalized = normalized.replace(/^(ca[:\s]?|c:?a\s*|cirka\s*)/i, '').trim()

  // Handle pack formats like "6-pack", "12-pack"
  const packMatch = normalized.match(/^(\d+)\s*[-x]?\s*pack$/i)
  if (packMatch) {
    return { amount: parseInt(packMatch[1], 10), unit: 'st' }
  }

  // Handle piece count formats like "10p", "6p" (common Willys format)
  const pMatch = normalized.match(/^(\d+)\s*p$/i)
  if (pMatch) {
    return { amount: parseInt(pMatch[1], 10), unit: 'st' }
  }

  // Handle piece formats like "4 st", "10st"
  const stMatch = normalized.match(/^([\d.,]+)\s*(st|styck|stycken)$/i)
  if (stMatch) {
    return { amount: parseSwedishNumber(stMatch[1]), unit: 'st' }
  }

  // Weight units: kg -> g, g stays as g
  const weightMatch = normalized.match(/^([\d.,]+)\s*(kg|g|gram)$/i)
  if (weightMatch) {
    const val = parseSwedishNumber(weightMatch[1])
    const unit = weightMatch[2].toLowerCase()
    return { amount: unit === 'kg' ? val * 1000 : val, unit: 'g' }
  }

  // Volume units: l -> ml, dl -> ml, cl -> ml, ml stays as ml
  const volumeMatch = normalized.match(/^([\d.,]+)\s*(l|liter|dl|cl|ml)$/i)
  if (volumeMatch) {
    const val = parseSwedishNumber(volumeMatch[1])
    const unit = volumeMatch[2].toLowerCase()
    switch (unit) {
      case 'l':
      case 'liter':
        return { amount: val * 1000, unit: 'ml' }
      case 'dl':
        return { amount: val * 100, unit: 'ml' }
      case 'cl':
        return { amount: val * 10, unit: 'ml' }
      default:
        return { amount: val, unit: 'ml' }
    }
  }

  // Handle compound formats like "500 g × 2" or "2 × 500g"
  const compoundMatch = normalized.match(/([\d.,]+)\s*(g|kg|ml|l|dl|cl)\s*[×x]\s*(\d+)/i)
  if (compoundMatch) {
    let amount = parseSwedishNumber(compoundMatch[1])
    const unit = compoundMatch[2].toLowerCase()
    const multiplier = parseInt(compoundMatch[3], 10)
    if (unit === 'kg') amount *= 1000
    else if (unit === 'l') amount *= 1000
    else if (unit === 'dl') amount *= 100
    else if (unit === 'cl') amount *= 10
    return { amount: amount * multiplier, unit: unit === 'g' || unit === 'kg' ? 'g' : 'ml' }
  }

  // Handle reversed compound: "2 × 500g"
  const compoundMatch2 = normalized.match(/(\d+)\s*[×x]\s*([\d.,]+)\s*(g|kg|ml|l|dl|cl)/i)
  if (compoundMatch2) {
    const multiplier = parseInt(compoundMatch2[1], 10)
    let amount = parseSwedishNumber(compoundMatch2[2])
    const unit = compoundMatch2[3].toLowerCase()
    if (unit === 'kg') amount *= 1000
    else if (unit === 'l') amount *= 1000
    else if (unit === 'dl') amount *= 100
    else if (unit === 'cl') amount *= 10
    return { amount: amount * multiplier, unit: unit === 'g' || unit === 'kg' ? 'g' : 'ml' }
  }

  return null
}

/**
 * Parse Swedish numbers that may use comma as decimal separator.
 */
function parseSwedishNumber(str: string): number {
  return parseFloat(str.replace(',', '.'))
}

/**
 * Parse an ingredient's quantity and unit into a normalized value.
 *
 * Swedish culinary units:
 * - msk (matsked) = 15 ml
 * - tsk (tesked) = 5 ml
 * - krm (kryddmått) = 1 ml
 * - dl = 100 ml
 * - cl = 10 ml
 */
export function parseIngredientAmount(
  quantity: number,
  unit: string | null
): { amount: number; unit: 'g' | 'ml' | 'st' | null } | null {
  if (!quantity || quantity <= 0) return null

  const normalizedUnit = (unit ?? '').toLowerCase().trim()

  // No unit or count-based units
  if (!normalizedUnit || normalizedUnit === 'st' || normalizedUnit === 'styck' || normalizedUnit === 'stycken') {
    return { amount: quantity, unit: 'st' }
  }

  // Package-like units - treat as count
  if (['förp', 'förpackning', 'förpackningar', 'paket', 'burk', 'burkar', 'flaska', 'flaskor', 'påse', 'påsar', 'ask', 'askar', 'tub', 'tuber', 'knippe', 'klase', 'klasar'].includes(normalizedUnit)) {
    return { amount: quantity, unit: 'st' }
  }

  // Weight units
  if (normalizedUnit === 'g' || normalizedUnit === 'gram') {
    return { amount: quantity, unit: 'g' }
  }
  if (normalizedUnit === 'kg' || normalizedUnit === 'kilo') {
    return { amount: quantity * 1000, unit: 'g' }
  }

  // Volume units
  if (normalizedUnit === 'ml') {
    return { amount: quantity, unit: 'ml' }
  }
  if (normalizedUnit === 'l' || normalizedUnit === 'liter') {
    return { amount: quantity * 1000, unit: 'ml' }
  }
  if (normalizedUnit === 'dl') {
    return { amount: quantity * 100, unit: 'ml' }
  }
  if (normalizedUnit === 'cl') {
    return { amount: quantity * 10, unit: 'ml' }
  }
  if (normalizedUnit === 'msk' || normalizedUnit === 'matsked' || normalizedUnit === 'matskedar') {
    return { amount: quantity * 15, unit: 'ml' }
  }
  if (normalizedUnit === 'tsk' || normalizedUnit === 'tesked' || normalizedUnit === 'teskedar') {
    return { amount: quantity * 5, unit: 'ml' }
  }
  if (normalizedUnit === 'krm' || normalizedUnit === 'kryddmått') {
    return { amount: quantity * 1, unit: 'ml' }
  }

  // Fallback for unknown units
  return null
}

/**
 * Extract quantity and unit from an ingredient name like "1200 g nötfärs".
 * This is used when the item was stored with quantity in the name but unit was not separated.
 *
 * Returns the detected quantity and unit, or null if not found.
 */
export function extractQuantityFromName(ingredientName: string): { quantity: number; unit: string } | null {
  // Match patterns like "1200 g nötfärs", "500g krossade tomater", "900 g mjölig potatis"
  const match = ingredientName.match(/^(\d+)\s*(g|kg|ml|l|dl|cl)\b/i)
  if (match) {
    return {
      quantity: parseInt(match[1], 10),
      unit: match[2].toLowerCase()
    }
  }
  return null
}

/**
 * Compute the number of packages needed for an ingredient.
 *
 * Rules:
 * 1. Convert ingredient and product to common unit (g for weight, ml for volume)
 * 2. Compute Math.ceil(needed / packSize)
 * 3. Clamp result to [1, 20]
 * 4. When units are incompatible or unknown, default to 1 package
 * 5. If quantity > 20 with no unit, check if it might be grams (common recipe format)
 *
 * @param ingredientQuantity - The raw quantity from the recipe (e.g., 500 for "500g")
 * @param ingredientUnit - The unit from the recipe (e.g., "g", "ml", "msk", null)
 * @param productDisplayVolume - The product's display volume (e.g., "500g", "1 l", "6-pack", "ca: 1kg")
 * @param ingredientName - Optional: the ingredient name, used to extract unit if missing
 * @returns The number of packages to buy, clamped to [1, 20]
 */
export function computePackageCount(
  ingredientQuantity: number,
  ingredientUnit: string | null,
  productDisplayVolume: string | null | undefined,
  ingredientName?: string
): number {
  const MIN_PACKAGES = 1
  const MAX_PACKAGES = 20

  let effectiveQuantity = ingredientQuantity
  let effectiveUnit = ingredientUnit

  // If unit is missing but we have a large quantity, try to extract from ingredient name
  // This handles cases like "1200 g nötfärs" stored with quantity=1200, unit=null
  if (!effectiveUnit && effectiveQuantity > MAX_PACKAGES && ingredientName) {
    const extracted = extractQuantityFromName(ingredientName)
    if (extracted) {
      effectiveQuantity = extracted.quantity
      effectiveUnit = extracted.unit
    }
  }

  // If we still have no unit and quantity > MAX_PACKAGES, heuristically assume grams
  // (common for recipe items like "500 g flour" stored as quantity=500)
  if (!effectiveUnit && effectiveQuantity > MAX_PACKAGES) {
    // Check if this looks like a weight (100-5000g is typical recipe range)
    if (effectiveQuantity >= 50 && effectiveQuantity <= 5000) {
      effectiveUnit = 'g'
    } else {
      // Unreasonable quantity with no unit - return 1 to avoid crazy numbers
      return MIN_PACKAGES
    }
  }

  // Parse ingredient amount
  const ingredient = parseIngredientAmount(effectiveQuantity, effectiveUnit)
  if (!ingredient) {
    // Unknown unit with large quantity - default to 1
    if (effectiveQuantity > MAX_PACKAGES) {
      return MIN_PACKAGES
    }
    // Small count-like quantity
    return Math.min(Math.max(Math.round(effectiveQuantity), MIN_PACKAGES), MAX_PACKAGES)
  }

  // Parse product volume
  const product = parseDisplayVolume(productDisplayVolume)
  if (!product || product.amount <= 0) {
    // Can't parse product size - use safe default
    if (ingredient.unit === 'st') {
      return Math.min(Math.max(Math.round(ingredient.amount), MIN_PACKAGES), MAX_PACKAGES)
    }
    return MIN_PACKAGES
  }

  // If both are count-based
  if (ingredient.unit === 'st' && product.unit === 'st') {
    const needed = Math.ceil(ingredient.amount / product.amount)
    return Math.min(Math.max(needed, MIN_PACKAGES), MAX_PACKAGES)
  }

  // If units match (both g or both ml)
  if (ingredient.unit === product.unit) {
    const needed = Math.ceil(ingredient.amount / product.amount)
    return Math.min(Math.max(needed, MIN_PACKAGES), MAX_PACKAGES)
  }

  // Units are incompatible (e.g., ingredient is weight, product is count or vice versa)
  // Default to 1 package as a safe fallback
  return MIN_PACKAGES
}

/**
 * Normalize a Willys image URL.
 *
 * Willys often returns relative URLs (like "/medias/...") or protocol-relative URLs.
 * This function ensures we have a proper absolute URL.
 */
export function normalizeWillysImageUrl(url: string | null | undefined): string | null {
  if (!url) return null

  const trimmed = url.trim()
  if (!trimmed) return null

  // Already absolute with https
  if (trimmed.startsWith('https://')) {
    return trimmed
  }

  // Already absolute with http - upgrade to https
  if (trimmed.startsWith('http://')) {
    return trimmed.replace('http://', 'https://')
  }

  // Protocol-relative URL
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`
  }

  // Relative URL starting with /
  if (trimmed.startsWith('/')) {
    return `${WILLYS_BASE_URL}${trimmed}`
  }

  // Relative URL not starting with /
  return `${WILLYS_BASE_URL}/${trimmed}`
}

/**
 * Clean up an ingredient name for Willys search.
 *
 * Uses parseSwedishIngredient to properly extract the ingredient name,
 * then applies additional cleanup while preserving important modifiers
 * that change the product category (like "krossade" for tomatoes).
 */
export function cleanSearchQuery(ingredientName: string): string {
  // First, properly parse the ingredient to extract the name
  const parsed = parseSwedishIngredient(ingredientName)
  let cleaned = parsed.name.toLowerCase()

  // Split into words and filter
  const words = cleaned.split(/\s+/).filter((word) => {
    if (word.length < 2) return false

    // Skip standalone units
    if (SWEDISH_UNITS.includes(word)) return false

    // Skip units with number prefix (like "500g")
    if (/^\d+(?:g|kg|ml|l|dl|cl|msk|tsk|krm|st)$/i.test(word)) return false

    // Skip fractions that might have been left over
    if (/^[\d/]+$/.test(word)) return false

    // Skip common recipe noise words (but NOT important modifiers!)
    const skipWords = [
      'ca', 'cirka', 'ungefär',
      'hackad', 'hackade', 'hackat', 'finhackad', 'finhackade', 'grovhackad', 'grovhackade',
      'strimlad', 'strimlade', 'strimlat',
      'skivad', 'skivade', 'skivat',
      'riven', 'rivna', 'rivet', 'finriven', 'finrivna', 'grovrivet',
      'mald', 'malen', 'malda', 'malt', 'nymalen',
      'hel', 'hela', 'helt',
      'delad', 'delade', 'delat',
      'stor', 'stora', 'stort',
      'liten', 'litet', 'små',
      'medel', 'medelstora',
      'valfri', 'valfritt', 'valfria'
    ]
    if (skipWords.includes(word)) return false

    return true
  })

  // Take only first 3 meaningful words to avoid overly specific searches
  return words.slice(0, 3).join(' ')
}

/**
 * Check if an ingredient name contains important modifiers that should affect product matching.
 * Returns the longest matching modifier to avoid partial matches (e.g., "frysta" before "fryst").
 */
export function hasImportantModifier(ingredientName: string): string | null {
  const lower = ingredientName.toLowerCase()
  // Sort modifiers by length descending to match longer variants first
  const sortedModifiers = [...IMPORTANT_MODIFIERS].sort((a, b) => b.length - a.length)
  for (const mod of sortedModifiers) {
    if (lower.includes(mod)) return mod
  }
  return null
}

/**
 * Score how well a Willys product matches an ingredient search.
 *
 * Returns a score from 0 to 100, with higher being better.
 * Considers:
 * - Exact phrase matches (highest)
 * - All words present (high)
 * - Important modifier matches (boost)
 * - Single word fallback matches (low)
 */
export function scoreProductMatch(
  ingredient: string,
  productName: string,
  productCategory?: string
): number {
  const ingredientLower = ingredient.toLowerCase()
  const productLower = productName.toLowerCase()
  const categoryLower = (productCategory ?? '').toLowerCase()

  // Parse to get clean search terms
  const parsed = parseSwedishIngredient(ingredient)
  const cleanedIngredient = parsed.name.toLowerCase()
  const ingredientWords = cleanedIngredient.split(/\s+/).filter(w => w.length >= 2)

  if (ingredientWords.length === 0) return 0

  let score = 0

  // Exact phrase match in product name
  if (productLower.includes(cleanedIngredient)) {
    score += 50
  }

  // Check how many ingredient words appear in product
  let matchedWords = 0
  for (const word of ingredientWords) {
    if (productLower.includes(word) || categoryLower.includes(word)) {
      matchedWords++
    }
  }
  const wordMatchRatio = matchedWords / ingredientWords.length
  score += wordMatchRatio * 30

  // Important modifier boost - if ingredient has "krossade tomater", product should too
  const modifier = hasImportantModifier(ingredientLower)
  if (modifier) {
    if (productLower.includes(modifier) || categoryLower.includes(modifier)) {
      score += 20
    } else {
      // Penalty for missing important modifier
      score -= 30
    }
  }

  // Penalty for fresh produce when looking for canned/processed
  const processedKeywords = ['krossade', 'passerade', 'konserv', 'burk', 'torkade', 'fryst', 'frysta']
  const freshKeywords = ['färsk', 'runda', 'klass 1', 'klass i']
  const wantsProcessed = processedKeywords.some(k => ingredientLower.includes(k))
  const isFreshProduct = freshKeywords.some(k => productLower.includes(k))

  if (wantsProcessed && isFreshProduct) {
    score -= 40
  }

  return Math.max(0, Math.min(100, score))
}

/**
 * Format a number as Swedish currency.
 *
 * Uses sv-SE locale for proper formatting: "1 245,50 kr"
 */
export function formatSwedishPrice(amount: number): string {
  return new Intl.NumberFormat('sv-SE', {
    style: 'decimal',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount) + ' kr'
}
