/**
 * Swedish grocery deals service using Matpriskollen API.
 * Provides store search, offer caching, and recipe-to-deal matching.
 */
import { and, eq, gte, inArray, lte } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { swedishOffers, swedishStores } from '../db/schema'
import { uuidv7 } from '@shared/uuid'
import { isoUtc } from '@shared/dates'
import {
  extractSwedishKeywords,
  scoreRecipeDeals,
  type DealsSettingsDto,
  type DealsStateDto,
  type GroceryOffer,
  type RecipeDealScore,
  type StoreSearchResult,
  type SwedishStore
} from '@shared/groceries/swedishDeals'
import type { SettingsService } from './settingsService'
import { AppError } from './errors'

const MATPRISKOLLEN_BASE = 'https://matpriskollen.se'
const TIMEOUT_MS = 15_000
const USER_AGENT = 'OpenSkyLight/1.0 (Family Calendar)'
const CACHE_TTL_HOURS = 6

interface MatpriskollenApiOffer {
  price?: string
  comprice?: string
  regular?: string
  displayedDiscount?: number | null
  condition?: string
  description?: string
  volume?: string
  requiresMembershipCard?: boolean
  validFrom?: number
  validTo?: number
  product?: {
    name?: string
    origin?: string | null
    brand?: { name?: string } | string | null
    mainCategory?: { name?: string } | null
    subCategory?: { name?: string } | null
  }
}

interface MatpriskollenNearbyStore {
  id: number
  key: string
  name: string
  chainName: string
  offerCount: number
  dist: string
  lat?: number
  lon?: number
}

function toDate(unixSeconds: number | null | undefined): string {
  if (!unixSeconds) return ''
  return new Date(unixSeconds * 1000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
}

async function fetchJson<T>(path: string): Promise<T> {
  const response = await fetch(`${MATPRISKOLLEN_BASE}${path}`, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  })
  if (!response.ok) {
    throw new AppError('API_ERROR', `Matpriskollen returned ${response.status}`)
  }
  return (await response.json()) as T
}

function mapApiOffer(o: MatpriskollenApiOffer, storeName: string, storeKey: string): Omit<GroceryOffer, 'id' | 'storeId'> {
  const p = o.product ?? {}
  const brand = typeof p.brand === 'string' ? p.brand : p.brand?.name
  const productName = (p.name || o.description || '').trim()

  const keywordSource = `${productName} ${brand ?? ''} ${p.subCategory?.name ?? ''}`
  const keywords = extractSwedishKeywords(keywordSource)

  return {
    storeKey,
    storeName,
    productName,
    brand: brand?.trim() || null,
    volume: (o.volume ?? '').trim(),
    priceText: (o.price ?? '').trim(),
    comparisonPrice: (o.comprice ?? '').trim(),
    regularPrice: (o.regular ?? '').trim(),
    discountPercent: o.displayedDiscount || null,
    condition: (o.condition ?? '').trim(),
    requiresMembership: !!o.requiresMembershipCard,
    origin: p.origin?.trim() || null,
    category: p.mainCategory?.name || 'Övrigt',
    subCategory: p.subCategory?.name || null,
    validFrom: toDate(o.validFrom),
    validTo: toDate(o.validTo),
    keywords
  }
}

export function createGroceryDealsService(db: AppDb, settings: SettingsService) {
  const now = (): string => isoUtc(DateTime.utc())

  function getSettings(): DealsSettingsDto {
    const postalCode = settings.getRaw('deals.postalCode') ?? null
    const autoRefresh = settings.getRaw('deals.autoRefresh') !== 'false'
    const refreshHour = parseInt(settings.getRaw('deals.refreshHour') ?? '6', 10) || 6
    return { postalCode, autoRefreshEnabled: autoRefresh, refreshHour }
  }

  function setSettings(patch: Partial<DealsSettingsDto>): DealsSettingsDto {
    if (patch.postalCode !== undefined) {
      if (patch.postalCode === null) {
        settings.deleteRaw('deals.postalCode')
      } else {
        settings.setRaw('deals.postalCode', patch.postalCode)
      }
    }
    if (patch.autoRefreshEnabled !== undefined) {
      settings.setRaw('deals.autoRefresh', String(patch.autoRefreshEnabled))
    }
    if (patch.refreshHour !== undefined) {
      settings.setRaw('deals.refreshHour', String(patch.refreshHour))
    }
    return getSettings()
  }

  async function geocodePostalCode(postalCode: string): Promise<{ lat: number; lon: number }> {
    const code = postalCode.replace(/\s/g, '')
    if (!/^[1-9]\d{4}$/.test(code)) {
      throw new AppError('INVALID_POSTAL', 'Must be a valid Swedish postal code (5 digits)')
    }
    const result = await fetchJson<{ lat?: number; lon?: number }>(
      `/api/geo/postal-code?postalCode=${encodeURIComponent(code)}`
    )
    if (typeof result.lat !== 'number' || typeof result.lon !== 'number') {
      throw new AppError('UNKNOWN_POSTAL', `Unknown postal code: ${postalCode}`)
    }
    return { lat: result.lat, lon: result.lon }
  }

  async function searchStores(postalCode: string, limit = 20): Promise<StoreSearchResult[]> {
    const { lat, lon } = await geocodePostalCode(postalCode)
    const stores = await fetchJson<MatpriskollenNearbyStore[]>(
      `/api/v1/stores?lat=${lat}&lon=${lon}&limit=${limit}`
    )
    return stores.slice(0, limit).map((s) => ({
      storeKey: s.key,
      name: s.name,
      chain: s.chainName,
      lat: s.lat ?? lat,
      lon: s.lon ?? lon,
      offerCount: s.offerCount,
      distanceKm: parseFloat(s.dist) || 0
    }))
  }

  function listStores(): SwedishStore[] {
    return db
      .select()
      .from(swedishStores)
      .all()
      .map((row) => ({
        id: row.id,
        storeKey: row.storeKey,
        name: row.name,
        chain: row.chain,
        lat: row.lat,
        lon: row.lon,
        offerCount: db.select().from(swedishOffers).where(eq(swedishOffers.storeId, row.id)).all().length,
        distanceKm: null,
        enabled: row.enabled,
        lastSyncedAt: row.lastSyncedAt
      }))
  }

  function addStore(result: StoreSearchResult): SwedishStore {
    const existing = db.select().from(swedishStores).where(eq(swedishStores.storeKey, result.storeKey)).get()
    if (existing) {
      db.update(swedishStores).set({ enabled: true }).where(eq(swedishStores.id, existing.id)).run()
      return {
        id: existing.id,
        storeKey: existing.storeKey,
        name: existing.name,
        chain: existing.chain,
        lat: existing.lat,
        lon: existing.lon,
        offerCount: result.offerCount,
        distanceKm: result.distanceKm,
        enabled: true,
        lastSyncedAt: existing.lastSyncedAt
      }
    }
    const id = uuidv7()
    db.insert(swedishStores)
      .values({
        id,
        storeKey: result.storeKey,
        name: result.name,
        chain: result.chain,
        lat: result.lat,
        lon: result.lon,
        enabled: true,
        createdAt: now()
      })
      .run()
    return {
      id,
      storeKey: result.storeKey,
      name: result.name,
      chain: result.chain,
      lat: result.lat,
      lon: result.lon,
      offerCount: result.offerCount,
      distanceKm: result.distanceKm,
      enabled: true,
      lastSyncedAt: null
    }
  }

  function removeStore(storeId: string): void {
    db.delete(swedishOffers).where(eq(swedishOffers.storeId, storeId)).run()
    db.delete(swedishStores).where(eq(swedishStores.id, storeId)).run()
  }

  function toggleStore(storeId: string, enabled: boolean): SwedishStore {
    const row = db.select().from(swedishStores).where(eq(swedishStores.id, storeId)).get()
    if (!row) throw new AppError('NOT_FOUND', 'Store not found')
    db.update(swedishStores).set({ enabled }).where(eq(swedishStores.id, storeId)).run()
    return {
      id: row.id,
      storeKey: row.storeKey,
      name: row.name,
      chain: row.chain,
      lat: row.lat,
      lon: row.lon,
      offerCount: db.select().from(swedishOffers).where(eq(swedishOffers.storeId, row.id)).all().length,
      distanceKm: null,
      enabled,
      lastSyncedAt: row.lastSyncedAt
    }
  }

  async function fetchStoreOffers(storeId: string, storeKey: string): Promise<number> {
    const storeRow = db.select().from(swedishStores).where(eq(swedishStores.id, storeId)).get()
    if (!storeRow) return 0

    try {
      const data = await fetchJson<{ offers?: MatpriskollenApiOffer[] }>(
        `/api/v1/stores/${encodeURIComponent(storeKey)}/offers`
      )
      const apiOffers = data.offers ?? []

      db.delete(swedishOffers).where(eq(swedishOffers.storeId, storeId)).run()

      const fetchedAt = now()
      for (const o of apiOffers) {
        const mapped = mapApiOffer(o, storeRow.name, storeKey)
        db.insert(swedishOffers)
          .values({
            id: uuidv7(),
            storeId,
            storeKey: mapped.storeKey,
            storeName: mapped.storeName,
            productName: mapped.productName,
            brand: mapped.brand,
            volume: mapped.volume,
            priceText: mapped.priceText,
            comparisonPrice: mapped.comparisonPrice,
            regularPrice: mapped.regularPrice,
            discountPercent: mapped.discountPercent,
            condition: mapped.condition,
            requiresMembership: mapped.requiresMembership,
            origin: mapped.origin,
            category: mapped.category,
            subCategory: mapped.subCategory,
            validFrom: mapped.validFrom,
            validTo: mapped.validTo,
            keywords: JSON.stringify(mapped.keywords),
            fetchedAt
          })
          .run()
      }

      db.update(swedishStores)
        .set({ lastSyncedAt: fetchedAt, lastError: null })
        .where(eq(swedishStores.id, storeId))
        .run()

      return apiOffers.length
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      db.update(swedishStores).set({ lastError: message }).where(eq(swedishStores.id, storeId)).run()
      throw err
    }
  }

  async function refreshAllStores(): Promise<{ refreshed: number; errors: string[] }> {
    const stores = db.select().from(swedishStores).where(eq(swedishStores.enabled, true)).all()
    let refreshed = 0
    const errors: string[] = []

    for (const store of stores) {
      try {
        await fetchStoreOffers(store.id, store.storeKey)
        refreshed++
      } catch (err) {
        errors.push(`${store.name}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    return { refreshed, errors }
  }

  function getOffers(options?: {
    storeIds?: string[]
    categories?: string[]
    search?: string
    validOnly?: boolean
  }): GroceryOffer[] {
    const today = DateTime.now().toISODate()!
    let query = db.select().from(swedishOffers)

    const conditions = []
    if (options?.storeIds?.length) {
      conditions.push(inArray(swedishOffers.storeId, options.storeIds))
    }
    if (options?.categories?.length) {
      conditions.push(inArray(swedishOffers.category, options.categories))
    }
    if (options?.validOnly !== false) {
      conditions.push(lte(swedishOffers.validFrom, today))
      conditions.push(gte(swedishOffers.validTo, today))
    }

    const rows = conditions.length ? query.where(and(...conditions)).all() : query.all()

    let offers: GroceryOffer[] = rows.map((row) => ({
      id: row.id,
      storeId: row.storeId,
      storeKey: row.storeKey,
      storeName: row.storeName,
      productName: row.productName,
      brand: row.brand,
      volume: row.volume ?? '',
      priceText: row.priceText,
      comparisonPrice: row.comparisonPrice ?? '',
      regularPrice: row.regularPrice ?? '',
      discountPercent: row.discountPercent,
      condition: row.condition ?? '',
      requiresMembership: row.requiresMembership,
      origin: row.origin,
      category: row.category,
      subCategory: row.subCategory,
      validFrom: row.validFrom,
      validTo: row.validTo,
      keywords: JSON.parse(row.keywords) as string[]
    }))

    if (options?.search) {
      const q = options.search.toLowerCase()
      offers = offers.filter(
        (o) =>
          o.productName.toLowerCase().includes(q) ||
          o.brand?.toLowerCase().includes(q) ||
          o.subCategory?.toLowerCase().includes(q)
      )
    }

    return offers
  }

  function getCategories(): { name: string; count: number }[] {
    const offers = getOffers()
    const counts = new Map<string, number>()
    for (const o of offers) {
      counts.set(o.category, (counts.get(o.category) ?? 0) + 1)
    }
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'sv'))
  }

  function matchRecipes(recipes: { id: string; title: string; ingredients: string[] }[]): RecipeDealScore[] {
    const enabledStoreIds = db
      .select({ id: swedishStores.id })
      .from(swedishStores)
      .where(eq(swedishStores.enabled, true))
      .all()
      .map((r) => r.id)

    const offers = getOffers({ storeIds: enabledStoreIds })

    return recipes
      .map((r) => scoreRecipeDeals(r.id, r.title, r.ingredients, offers))
      .filter((s) => s.matchedIngredients > 0)
      .sort((a, b) => b.coveragePercent - a.coveragePercent || b.estimatedSavingsPercent - a.estimatedSavingsPercent)
  }

  function getState(): DealsStateDto {
    const stores = listStores()
    const enabledStoreIds = stores.filter((s) => s.enabled).map((s) => s.id)
    const offerCount = enabledStoreIds.length
      ? db
          .select()
          .from(swedishOffers)
          .where(inArray(swedishOffers.storeId, enabledStoreIds))
          .all().length
      : 0

    const lastSyncedAt =
      stores
        .filter((s) => s.lastSyncedAt)
        .map((s) => s.lastSyncedAt!)
        .sort()
        .pop() ?? null

    const errors = db.select().from(swedishStores).all().filter((s) => s.lastError)
    const syncError = errors.length > 0 ? errors.map((s) => `${s.name}: ${s.lastError}`).join('; ') : null

    return { stores, lastSyncedAt, offerCount, syncError }
  }

  function needsRefresh(): boolean {
    const stores = db.select().from(swedishStores).where(eq(swedishStores.enabled, true)).all()
    if (stores.length === 0) return false

    const cutoff = DateTime.now().minus({ hours: CACHE_TTL_HOURS }).toISO()
    return stores.some((s) => !s.lastSyncedAt || s.lastSyncedAt < cutoff)
  }

  return {
    getSettings,
    setSettings,
    searchStores,
    listStores,
    addStore,
    removeStore,
    toggleStore,
    refreshAllStores,
    getOffers,
    getCategories,
    matchRecipes,
    getState,
    needsRefresh
  }
}

export type GroceryDealsService = ReturnType<typeof createGroceryDealsService>
