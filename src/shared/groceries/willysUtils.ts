/**
 * Utility functions for Willys cart integration
 *
 * Handles Swedish unit parsing, package count calculation, and image URL normalization.
 */

const WILLYS_BASE_URL = 'https://www.willys.se'

/**
 * Parse a Swedish volume/weight string into a normalized value.
 *
 * Handles formats like: "500g", "1 kg", "300 ml", "1l", "6-pack", "400 g", etc.
 * Returns { amount, unit } where unit is normalized to 'g', 'ml', or 'st'.
 */
export function parseDisplayVolume(displayVolume: string | null | undefined): { amount: number; unit: 'g' | 'ml' | 'st' | null } | null {
  if (!displayVolume) return null

  const normalized = displayVolume.toLowerCase().trim()

  // Handle pack formats like "6-pack", "12-pack"
  const packMatch = normalized.match(/^(\d+)\s*[-x]?\s*pack$/i)
  if (packMatch) {
    return { amount: parseInt(packMatch[1], 10), unit: 'st' }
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
 * Compute the number of packages needed for an ingredient.
 *
 * Rules:
 * 1. Convert ingredient and product to common unit (g for weight, ml for volume)
 * 2. Compute Math.ceil(needed / packSize)
 * 3. Clamp result to [1, 20]
 * 4. When units are incompatible or unknown, default to 1 package
 *
 * @param ingredientQuantity - The raw quantity from the recipe (e.g., 500 for "500g")
 * @param ingredientUnit - The unit from the recipe (e.g., "g", "ml", "msk", null)
 * @param productDisplayVolume - The product's display volume (e.g., "500g", "1 l", "6-pack")
 * @returns The number of packages to buy, clamped to [1, 20]
 */
export function computePackageCount(
  ingredientQuantity: number,
  ingredientUnit: string | null,
  productDisplayVolume: string | null | undefined
): number {
  const MIN_PACKAGES = 1
  const MAX_PACKAGES = 20

  // Parse ingredient amount
  const ingredient = parseIngredientAmount(ingredientQuantity, ingredientUnit)
  if (!ingredient) {
    // Unknown unit with large quantity - default to 1
    if (ingredientQuantity > MAX_PACKAGES) {
      return MIN_PACKAGES
    }
    // Small count-like quantity
    return Math.min(Math.max(Math.round(ingredientQuantity), MIN_PACKAGES), MAX_PACKAGES)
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
 * Removes quantities, units, parenthetical notes, and other noise
 * that could hurt search relevance.
 */
export function cleanSearchQuery(ingredientName: string): string {
  let cleaned = ingredientName.toLowerCase()

  // Remove parenthetical notes first: "tomater (krossade)" -> "tomater"
  cleaned = cleaned.replace(/\([^)]*\)/g, '')

  // Remove quantities at the start: "500 g mjöl" -> "g mjöl"
  cleaned = cleaned.replace(/^[\d.,]+\s*/, '')

  // Split into words and filter
  const words = cleaned.split(/\s+/).filter((word) => {
    if (word.length < 2) return false

    // Skip standalone units
    const units = ['g', 'kg', 'ml', 'l', 'dl', 'cl', 'msk', 'tsk', 'krm', 'st', 'styck', 'stycken', 'förp', 'paket', 'burk', 'flaska', 'påse']
    if (units.includes(word)) return false

    // Skip units with number prefix (like "500g")
    if (/^\d+(?:g|kg|ml|l|dl|cl|msk|tsk|krm|st)$/i.test(word)) return false

    // Skip common recipe prefixes/suffixes
    const skipWords = ['ca', 'cirka', 'ungefär', 'färsk', 'färska', 'torkad', 'torkade', 'hackad', 'hackade', 'strimlad', 'strimlade', 'skivad', 'skivade', 'riven', 'rivna', 'finriven', 'grovhackad', 'mald', 'malen', 'malda', 'hel', 'hela', 'delad', 'delade']
    if (skipWords.includes(word)) return false

    return true
  })

  // Take only first 3 meaningful words to avoid overly specific searches
  return words.slice(0, 3).join(' ')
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
