import { and, eq, gte, lte } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { mealSlots, recipes } from '../db/schema'
import type { SettingsService } from '../services/settingsService'
import type { MealSlotKind, RecipesMode } from '@shared/types'
import { MEAL_SLOTS } from '@shared/types'
import { uuidv7 } from '@shared/uuid'
import { AppError } from '../services/errors'

const KEY_MEALIE_TOKEN = 'meals.mealieTokenEnc'
const KEY_PAPRIKA_EMAIL = 'meals.paprikaEmail'
const KEY_PAPRIKA_TOKEN = 'meals.paprikaTokenEnc'

const PAPRIKA_LOGIN_URL = 'https://www.paprikaapp.com/api/v2/account/login'
const PAPRIKA_MEALS_URL = 'https://www.paprikaapp.com/api/v2/sync/meals/'
const PAPRIKA_RECIPES_URL = 'https://www.paprikaapp.com/api/v2/sync/recipes/'
const PAPRIKA_USER_AGENT = 'Paprika Recipe Manager 3/3.0.0'

const PAPRIKA_TYPE_TO_SLOT: Record<number, MealSlotKind> = {
  0: 'breakfast',
  1: 'lunch',
  2: 'dinner',
  3: 'snack'
}

export interface MealSyncStatus {
  recipesMode: RecipesMode
  mealieConfigured: boolean
  mealieUrl: string | null
  paprikaEmail: string | null
  lastSyncedAt: string | null
  lastError: string | null
}

export interface MealSyncDeps {
  db: AppDb
  settings: SettingsService
  deviceTz: () => string
  encryptSecret: (plain: string) => string
  decryptSecret: (encrypted: string) => string | null
}

export function createMealSync(deps: MealSyncDeps) {
  const { db, settings } = deps
  let lastSyncedAt: string | null = null
  let lastError: string | null = null

  function getSecret(key: string): string | null {
    const stored = settings.getRaw(key)
    if (!stored) return null
    try {
      return deps.decryptSecret(stored)
    } catch {
      settings.deleteRaw(key)
      return null
    }
  }

  function setMealieToken(token: string | null): void {
    const trimmed = token?.trim() ?? ''
    if (!trimmed) {
      settings.deleteRaw(KEY_MEALIE_TOKEN)
    } else {
      settings.setRaw(KEY_MEALIE_TOKEN, deps.encryptSecret(trimmed))
    }
    lastError = null
  }

  function setMealieUrl(url: string | null): void {
    const trimmed = url?.trim() ?? ''
    const all = settings.getAll()
    settings.set({ ...all, mealieUrl: trimmed || '' } as never)
  }

  async function connectPaprika(input: { email: string; password: string }): Promise<{ email: string }> {
    const email = input.email.trim()
    const password = input.password
    if (!email || !password) {
      throw new AppError('INVALID_INPUT', 'Paprika email and password are required')
    }

    let token: string | null = null
    let lastMsg = 'Paprika sign-in failed'

    try {
      const body = new URLSearchParams({ email, password })
      const res = await fetch(PAPRIKA_LOGIN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': PAPRIKA_USER_AGENT
        },
        body: body.toString()
      })
      const json = (await res.json()) as { result?: { token?: string }; error?: { message?: string } }
      if (res.ok && json?.result?.token) {
        token = json.result.token
      }
      if (json?.error?.message) lastMsg = json.error.message
    } catch (err) {
      lastMsg = err instanceof Error ? err.message : lastMsg
    }

    if (!token) {
      throw new AppError('UNAUTHORIZED', lastMsg)
    }

    settings.setRaw(KEY_PAPRIKA_EMAIL, email)
    settings.setRaw(KEY_PAPRIKA_TOKEN, deps.encryptSecret(token))
    lastError = null
    return { email }
  }

  function disconnectPaprika(): void {
    settings.deleteRaw(KEY_PAPRIKA_EMAIL)
    settings.deleteRaw(KEY_PAPRIKA_TOKEN)
    lastError = null
  }

  function disconnectMealie(): void {
    settings.deleteRaw(KEY_MEALIE_TOKEN)
    lastError = null
  }

  function getStatus(): MealSyncStatus {
    const s = settings.getAll()
    return {
      recipesMode: s.recipesMode,
      mealieConfigured: getSecret(KEY_MEALIE_TOKEN) !== null,
      mealieUrl: s.mealieUrl || null,
      paprikaEmail: settings.getRaw(KEY_PAPRIKA_EMAIL) || null,
      lastSyncedAt,
      lastError
    }
  }

  function applyMealRange(
    start: string,
    end: string,
    incoming: Map<string, { names: string[]; recipeId?: string }[]>
  ): boolean {
    let changed = false
    db.transaction((tx) => {
      const existing = tx
        .select()
        .from(mealSlots)
        .where(and(gte(mealSlots.date, start), lte(mealSlots.date, end)))
        .all()
      const byKey = new Map(existing.map((r) => [`${r.date}|${r.slot}`, r]))
      const seen = new Set<string>()

      for (const [key, meals] of incoming.entries()) {
        seen.add(key)
        const text = meals.map((m) => m.names.join(', ')).join(', ')
        const recipeId = meals.find((m) => m.recipeId)?.recipeId ?? null
        const row = byKey.get(key)
        if (row) {
          if (row.freeText !== text || row.recipeId !== recipeId) {
            tx.update(mealSlots)
              .set({ freeText: text, recipeId })
              .where(eq(mealSlots.id, row.id))
              .run()
            changed = true
          }
        } else {
          const [date, slot] = key.split('|') as [string, MealSlotKind]
          tx.insert(mealSlots)
            .values({ id: uuidv7(), date, slot, freeText: text, recipeId, sortOrder: 0 })
            .run()
          changed = true
        }
      }

      for (const row of existing) {
        const key = `${row.date}|${row.slot}`
        if (!seen.has(key)) {
          tx.delete(mealSlots).where(eq(mealSlots.id, row.id)).run()
          changed = true
        }
      }
    })
    return changed
  }

  async function pullMealie(): Promise<boolean> {
    const token = getSecret(KEY_MEALIE_TOKEN)
    if (!token) return false

    const baseUrl = settings.getAll().mealieUrl.replace(/\/+$/, '')
    if (!baseUrl) {
      lastError = 'Mealie URL not configured'
      return false
    }

    const now = DateTime.now().setZone(deps.deviceTz())
    const start = now.minus({ days: 7 }).toISODate()!
    const end = now.plus({ days: 30 }).toISODate()!

    const res = await fetch(
      `${baseUrl}/api/households/mealplans?start_date=${start}&end_date=${end}&perPage=200`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    if (!res.ok) {
      if (res.status === 401) throw new AppError('UNAUTHORIZED', 'Mealie token expired — reconnect in Settings')
      throw new Error(`Mealie API returned HTTP ${res.status}`)
    }

    const json = (await res.json()) as {
      items?: { date?: string; entryType?: string; title?: string | null; recipe?: { name?: string | null; id?: string | null } | null }[]
    }
    const items = Array.isArray(json.items) ? json.items : []
    const grouped = new Map<string, { names: string[]; recipeId?: string }[]>()

    for (const item of items) {
      const date = item.date?.slice(0, 10)
      const slot = item.entryType?.toLowerCase() as MealSlotKind
      const title = (item.recipe?.name || item.title || '').trim()
      if (!date || !MEAL_SLOTS.includes(slot) || !title) continue

      const key = `${date}|${slot}`
      const arr = grouped.get(key) ?? []
      arr.push({ names: [title], recipeId: item.recipe?.id ?? undefined })
      grouped.set(key, arr)
    }

    const changed = applyMealRange(start, end, grouped)
    lastSyncedAt = DateTime.utc().toISO()!
    lastError = null
    return changed
  }

  async function pullPaprika(): Promise<boolean> {
    const token = getSecret(KEY_PAPRIKA_TOKEN)
    if (!token) return false

    const res = await fetch(PAPRIKA_MEALS_URL, {
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': PAPRIKA_USER_AGENT
      }
    })
    if (res.status === 401) {
      throw new AppError('UNAUTHORIZED', 'Paprika sign-in expired — reconnect in Settings')
    }
    if (!res.ok) throw new Error(`Paprika API returned HTTP ${res.status}`)

    const json = (await res.json()) as {
      result?: { date?: string; type?: number; name?: string | null }[]
    }
    const items = Array.isArray(json.result) ? json.result : []

    const now = DateTime.now().setZone(deps.deviceTz())
    const start = now.minus({ days: 7 }).toISODate()!
    const end = now.plus({ days: 30 }).toISODate()!
    const grouped = new Map<string, { names: string[]; recipeId?: string }[]>()

    for (const item of items) {
      const date = item.date?.slice(0, 10)
      const slot = typeof item.type === 'number' ? PAPRIKA_TYPE_TO_SLOT[item.type] : undefined
      const name = (item.name || '').trim()
      if (!date || date < start || date > end || !slot || !name) continue

      const key = `${date}|${slot}`
      const arr = grouped.get(key) ?? []
      arr.push({ names: [name] })
      grouped.set(key, arr)
    }

    const changed = applyMealRange(start, end, grouped)
    lastSyncedAt = DateTime.utc().toISO()!
    lastError = null
    return changed
  }

  async function pullPaprikaRecipes(): Promise<{ imported: number }> {
    const token = getSecret(KEY_PAPRIKA_TOKEN)
    if (!token) throw new AppError('NOT_CONFIGURED', 'Paprika is not connected')

    const res = await fetch(PAPRIKA_RECIPES_URL, {
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': PAPRIKA_USER_AGENT
      }
    })
    if (res.status === 401) {
      throw new AppError('UNAUTHORIZED', 'Paprika sign-in expired — reconnect in Settings')
    }
    if (!res.ok) throw new Error(`Paprika API returned HTTP ${res.status}`)

    const json = (await res.json()) as {
      result?: {
        name?: string | null
        ingredients?: string | null
        directions?: string | null
        categories?: string[] | null
      }[]
    }
    const items = Array.isArray(json.result) ? json.result : []

    let imported = 0
    db.transaction((tx) => {
      const existing = new Set(
        tx
          .select({ title: recipes.title })
          .from(recipes)
          .all()
          .map((r) => r.title.toLowerCase())
      )

      for (const item of items) {
        const title = (item.name || '').trim()
        if (!title || existing.has(title.toLowerCase())) continue

        const ingredients = (item.ingredients || '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
        const instructions = (item.directions || '').trim() || null
        const tags = Array.isArray(item.categories) ? item.categories.slice(0, 8) : []

        tx.insert(recipes)
          .values({
            id: uuidv7(),
            title,
            ingredients: JSON.stringify(ingredients),
            instructions,
            tags: JSON.stringify(tags),
            createdAt: DateTime.utc().toISO()!
          })
          .run()
        existing.add(title.toLowerCase())
        imported++
      }
    })

    return { imported }
  }

  async function pullActive(): Promise<boolean> {
    const mode = settings.getAll().recipesMode
    try {
      if (mode === 'paprika') return await pullPaprika()
      if (mode === 'mealie') return await pullMealie()
      return false
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Meal sync failed'
      return false
    }
  }

  async function syncNow(): Promise<{ changed: boolean }> {
    try {
      const changed = await pullActive()
      return { changed }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Meal sync failed'
      return { changed: false }
    }
  }

  return {
    setMealieToken,
    setMealieUrl,
    connectPaprika,
    disconnectPaprika,
    disconnectMealie,
    getStatus,
    pullActive,
    pullPaprikaRecipes,
    syncNow
  }
}

export type MealSync = ReturnType<typeof createMealSync>
