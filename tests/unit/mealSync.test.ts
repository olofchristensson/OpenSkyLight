import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createMealSync, type MealSyncDeps } from '../../src/main/sync/mealSync'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { runMigrations } from '../../src/main/db/migrations'
import * as schema from '../../src/main/db/schema'
import type { AppDb } from '../../src/main/db/client'
import type { SettingsService } from '../../src/main/services/settingsService'

function createTestDb(foreignKeys = true): AppDb {
  const sqlite = new Database(':memory:')
  if (foreignKeys) {
    sqlite.pragma('foreign_keys = ON')
  }
  runMigrations(sqlite)
  const db = drizzle(sqlite, { schema })
  return db as AppDb
}

function createMockSettings(): SettingsService & { raw: Map<string, string> } {
  const raw = new Map<string, string>()
  return {
    raw,
    getAll: () =>
      ({
        recipesMode: 'local',
        mealieUrl: ''
      }) as never,
    set: vi.fn(),
    getRaw: (key: string) => raw.get(key) ?? null,
    setRaw: (key: string, value: string) => {
      raw.set(key, value)
    },
    deleteRaw: (key: string) => {
      raw.delete(key)
    }
  }
}

describe('MealSync', () => {
  let db: AppDb
  let settings: ReturnType<typeof createMockSettings>
  let mealSync: ReturnType<typeof createMealSync>
  let deps: MealSyncDeps

  beforeEach(() => {
    db = createTestDb()
    settings = createMockSettings()
    deps = {
      db,
      settings,
      deviceTz: () => 'America/Los_Angeles',
      encryptSecret: (plain) => Buffer.from(`plain:${plain}`, 'utf8').toString('base64'),
      decryptSecret: (encoded) => {
        const buf = Buffer.from(encoded, 'base64')
        const asString = buf.toString('utf8')
        if (asString.startsWith('plain:')) return asString.slice(6)
        return null
      }
    }
    mealSync = createMealSync(deps)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('getStatus', () => {
    it('returns default status when nothing is configured', () => {
      const status = mealSync.getStatus()
      expect(status.recipesMode).toBe('local')
      expect(status.mealieConfigured).toBe(false)
      expect(status.mealieUrl).toBe(null)
      expect(status.paprikaEmail).toBe(null)
      expect(status.lastSyncedAt).toBe(null)
      expect(status.lastError).toBe(null)
    })

    it('shows Mealie as configured when token is set', () => {
      mealSync.setMealieToken('my-mealie-token')
      const status = mealSync.getStatus()
      expect(status.mealieConfigured).toBe(true)
    })

    it('shows Paprika email when connected', () => {
      settings.setRaw('meals.paprikaEmail', 'test@example.com')
      const status = mealSync.getStatus()
      expect(status.paprikaEmail).toBe('test@example.com')
    })
  })

  describe('setMealieToken', () => {
    it('stores encrypted token', () => {
      mealSync.setMealieToken('test-token-123')
      const stored = settings.raw.get('meals.mealieTokenEnc')
      expect(stored).toBeTruthy()
      expect(deps.decryptSecret(stored!)).toBe('test-token-123')
    })

    it('removes token when null is passed', () => {
      mealSync.setMealieToken('test-token')
      expect(settings.raw.has('meals.mealieTokenEnc')).toBe(true)
      mealSync.setMealieToken(null)
      expect(settings.raw.has('meals.mealieTokenEnc')).toBe(false)
    })

    it('removes token when empty string is passed', () => {
      mealSync.setMealieToken('test-token')
      mealSync.setMealieToken('')
      expect(settings.raw.has('meals.mealieTokenEnc')).toBe(false)
    })
  })

  describe('disconnectMealie', () => {
    it('clears the token and error', () => {
      mealSync.setMealieToken('test-token')
      expect(mealSync.getStatus().mealieConfigured).toBe(true)
      mealSync.disconnectMealie()
      expect(mealSync.getStatus().mealieConfigured).toBe(false)
    })
  })

  describe('disconnectPaprika', () => {
    it('clears email and token', () => {
      settings.setRaw('meals.paprikaEmail', 'test@example.com')
      settings.setRaw('meals.paprikaTokenEnc', deps.encryptSecret('token'))
      mealSync.disconnectPaprika()
      expect(settings.raw.has('meals.paprikaEmail')).toBe(false)
      expect(settings.raw.has('meals.paprikaTokenEnc')).toBe(false)
    })
  })

  describe('connectPaprika', () => {
    it('rejects empty credentials', async () => {
      await expect(mealSync.connectPaprika({ email: '', password: 'pass' })).rejects.toThrow(
        'Paprika email and password are required'
      )
      await expect(mealSync.connectPaprika({ email: 'test@example.com', password: '' })).rejects.toThrow(
        'Paprika email and password are required'
      )
    })

    it('calls Paprika API and stores token on success', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ result: { token: 'paprika-token-abc' } })
      })
      vi.stubGlobal('fetch', mockFetch)

      const result = await mealSync.connectPaprika({
        email: 'test@example.com',
        password: 'secret123'
      })

      expect(result.email).toBe('test@example.com')
      expect(settings.raw.get('meals.paprikaEmail')).toBe('test@example.com')
      expect(deps.decryptSecret(settings.raw.get('meals.paprikaTokenEnc')!)).toBe('paprika-token-abc')
      expect(mockFetch).toHaveBeenCalledWith(
        'https://www.paprikaapp.com/api/v2/account/login',
        expect.objectContaining({ method: 'POST' })
      )
    })

    it('throws on failed login', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: false,
          json: async () => ({ error: { message: 'Invalid credentials' } })
        })
      )

      await expect(
        mealSync.connectPaprika({ email: 'test@example.com', password: 'wrong' })
      ).rejects.toThrow('Invalid credentials')
    })
  })

  describe('pullActive', () => {
    it('returns false when recipesMode is local', async () => {
      const result = await mealSync.pullActive()
      expect(result).toBe(false)
    })

    it('returns false when mealie mode but no token', async () => {
      settings.getAll = () => ({ recipesMode: 'mealie', mealieUrl: 'http://mealie.local' }) as never
      mealSync = createMealSync(deps)
      const result = await mealSync.pullActive()
      expect(result).toBe(false)
    })

    it('returns false when paprika mode but no token', async () => {
      settings.getAll = () => ({ recipesMode: 'paprika', mealieUrl: '' }) as never
      mealSync = createMealSync(deps)
      const result = await mealSync.pullActive()
      expect(result).toBe(false)
    })
  })

  describe('syncNow', () => {
    it('handles errors gracefully', async () => {
      settings.getAll = () => ({ recipesMode: 'mealie', mealieUrl: 'http://mealie.local' }) as never
      mealSync = createMealSync(deps)
      mealSync.setMealieToken('test-token')

      vi.stubGlobal(
        'fetch',
        vi.fn().mockRejectedValue(new Error('Network error'))
      )

      const result = await mealSync.syncNow()
      expect(result.changed).toBe(false)
      expect(mealSync.getStatus().lastError).toBe('Network error')
    })
  })

  describe('pullPaprikaRecipes', () => {
    it('throws when not connected', async () => {
      await expect(mealSync.pullPaprikaRecipes()).rejects.toThrow('Paprika is not connected')
    })

    it('imports recipes from Paprika', async () => {
      settings.setRaw('meals.paprikaTokenEnc', deps.encryptSecret('token'))

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            result: [
              {
                name: 'Chocolate Cake',
                ingredients: 'flour\nsugar\ncocoa',
                directions: 'Mix and bake',
                categories: ['Dessert', 'Baking']
              },
              {
                name: 'Pasta Carbonara',
                ingredients: 'pasta\neggs\nbacon',
                directions: 'Cook pasta, mix with sauce',
                categories: ['Italian', 'Main']
              }
            ]
          })
        })
      )

      const result = await mealSync.pullPaprikaRecipes()
      expect(result.imported).toBe(2)

      const recipes = db.select().from(schema.recipes).all()
      expect(recipes).toHaveLength(2)
      expect(recipes.map((r) => r.title).sort()).toEqual(['Chocolate Cake', 'Pasta Carbonara'])
    })

    it('skips duplicate recipes', async () => {
      db.insert(schema.recipes)
        .values({
          id: 'existing-id',
          title: 'Chocolate Cake',
          createdAt: new Date().toISOString()
        })
        .run()

      settings.setRaw('meals.paprikaTokenEnc', deps.encryptSecret('token'))

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            result: [
              { name: 'Chocolate Cake', ingredients: '', directions: '' },
              { name: 'New Recipe', ingredients: '', directions: '' }
            ]
          })
        })
      )

      const result = await mealSync.pullPaprikaRecipes()
      expect(result.imported).toBe(1)

      const recipes = db.select().from(schema.recipes).all()
      expect(recipes).toHaveLength(2)
    })
  })

  describe('pullMealieRecipes', () => {
    it('throws when not connected', async () => {
      await expect(mealSync.pullMealieRecipes()).rejects.toThrow('Mealie is not connected')
    })

    it('throws when URL not configured', async () => {
      mealSync.setMealieToken('test-token')
      await expect(mealSync.pullMealieRecipes()).rejects.toThrow('Mealie URL not configured')
    })

    it('imports recipes from Mealie with display ingredients', async () => {
      settings.getAll = () => ({ recipesMode: 'mealie', mealieUrl: 'http://mealie.local' }) as never
      mealSync = createMealSync(deps)
      mealSync.setMealieToken('test-token')

      const mockFetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            items: [
              { slug: 'pasta-alfredo', name: 'Pasta Alfredo' },
              { slug: 'chicken-soup', name: 'Chicken Soup' }
            ],
            total_pages: 1
          })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            name: 'Pasta Alfredo',
            slug: 'pasta-alfredo',
            recipeIngredient: [
              { display: '1 lb pasta' },
              { display: '2 cups cream' }
            ],
            recipeInstructions: [
              { text: 'Boil pasta' },
              { text: 'Add cream' }
            ],
            recipeCategory: [{ name: 'Italian' }],
            tags: [{ name: 'Quick' }]
          })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            name: 'Chicken Soup',
            slug: 'chicken-soup',
            recipeIngredient: [
              { quantity: 1, unit: { name: 'lb' }, food: { name: 'chicken' } },
              { quantity: 4, unit: { name: 'cups' }, food: { name: 'broth' }, note: 'low sodium' }
            ],
            recipeInstructions: [{ text: 'Simmer all ingredients' }],
            recipeCategory: [],
            tags: [{ name: 'Comfort Food' }]
          })
        })
      vi.stubGlobal('fetch', mockFetch)

      const result = await mealSync.pullMealieRecipes()
      expect(result.imported).toBe(2)
      expect(result.updated).toBe(0)

      const recipes = db.select().from(schema.recipes).all()
      expect(recipes).toHaveLength(2)

      const pasta = recipes.find((r) => r.title === 'Pasta Alfredo')!
      expect(JSON.parse(pasta.ingredients!)).toEqual(['1 lb pasta', '2 cups cream'])
      expect(pasta.instructions).toBe('Boil pasta\nAdd cream')
      expect(JSON.parse(pasta.tags!)).toEqual(['Italian', 'Quick'])

      const soup = recipes.find((r) => r.title === 'Chicken Soup')!
      expect(JSON.parse(soup.ingredients!)).toEqual(['1 lb chicken', '4 cups broth (low sodium)'])
    })

    it('updates existing recipes on re-import', async () => {
      db.insert(schema.recipes)
        .values({
          id: 'existing-pasta',
          title: 'Pasta Alfredo',
          ingredients: '["old ingredient"]',
          createdAt: new Date().toISOString()
        })
        .run()

      settings.getAll = () => ({ recipesMode: 'mealie', mealieUrl: 'http://mealie.local' }) as never
      mealSync = createMealSync(deps)
      mealSync.setMealieToken('test-token')

      const mockFetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            items: [{ slug: 'pasta-alfredo', name: 'Pasta Alfredo' }],
            total_pages: 1
          })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            name: 'Pasta Alfredo',
            recipeIngredient: [{ display: 'new ingredient' }],
            recipeInstructions: [{ text: 'New instructions' }]
          })
        })
      vi.stubGlobal('fetch', mockFetch)

      const result = await mealSync.pullMealieRecipes()
      expect(result.imported).toBe(0)
      expect(result.updated).toBe(1)

      const recipes = db.select().from(schema.recipes).all()
      expect(recipes).toHaveLength(1)
      expect(JSON.parse(recipes[0].ingredients!)).toEqual(['new ingredient'])
    })

    it('handles pagination correctly', async () => {
      settings.getAll = () => ({ recipesMode: 'mealie', mealieUrl: 'http://mealie.local' }) as never
      mealSync = createMealSync(deps)
      mealSync.setMealieToken('test-token')

      const mockFetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            items: [{ slug: 'recipe-1', name: 'Recipe 1' }],
            total_pages: 2
          })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            items: [{ slug: 'recipe-2', name: 'Recipe 2' }],
            total_pages: 2
          })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ name: 'Recipe 1', recipeIngredient: [], recipeInstructions: [] })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ name: 'Recipe 2', recipeIngredient: [], recipeInstructions: [] })
        })
      vi.stubGlobal('fetch', mockFetch)

      const result = await mealSync.pullMealieRecipes()
      expect(result.imported).toBe(2)
      expect(mockFetch).toHaveBeenCalledTimes(4)
    })
  })

  describe('pullMealie with foreign keys', () => {
    it('links meal plan entries to local recipes by title', async () => {
      db.insert(schema.recipes)
        .values({
          id: 'local-pasta-id',
          title: 'Pasta Alfredo',
          createdAt: new Date().toISOString()
        })
        .run()

      settings.getAll = () => ({ recipesMode: 'mealie', mealieUrl: 'http://mealie.local' }) as never
      mealSync = createMealSync(deps)
      mealSync.setMealieToken('test-token')

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            items: [
              {
                date: '2026-12-27',
                entryType: 'dinner',
                recipe: { name: 'Pasta Alfredo', id: 'mealie-external-uuid' }
              }
            ]
          })
        })
      )

      const result = await mealSync.pullActive()
      expect(result).toBe(true)

      const slots = db.select().from(schema.mealSlots).all()
      expect(slots).toHaveLength(1)
      expect(slots[0].freeText).toBe('Pasta Alfredo')
      expect(slots[0].recipeId).toBe('local-pasta-id')
    })

    it('falls back to null recipeId when recipe not found locally', async () => {
      settings.getAll = () => ({ recipesMode: 'mealie', mealieUrl: 'http://mealie.local' }) as never
      mealSync = createMealSync(deps)
      mealSync.setMealieToken('test-token')

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            items: [
              {
                date: '2026-12-27',
                entryType: 'dinner',
                recipe: { name: 'Unknown Recipe', id: 'mealie-unknown-uuid' }
              }
            ]
          })
        })
      )

      const result = await mealSync.pullActive()
      expect(result).toBe(true)

      const slots = db.select().from(schema.mealSlots).all()
      expect(slots).toHaveLength(1)
      expect(slots[0].freeText).toBe('Unknown Recipe')
      expect(slots[0].recipeId).toBeNull()
    })

    it('does not violate foreign key constraint with strict FK enforcement', async () => {
      const strictDb = createTestDb(true)
      const strictDeps: MealSyncDeps = {
        ...deps,
        db: strictDb
      }
      const strictMealSync = createMealSync(strictDeps)

      strictDeps.settings.getAll = () => ({ recipesMode: 'mealie', mealieUrl: 'http://mealie.local' }) as never
      strictMealSync.setMealieToken('test-token')

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            items: [
              {
                date: '2026-12-27',
                entryType: 'dinner',
                recipe: { name: 'Recipe Not In Local DB', id: 'external-mealie-uuid-12345' }
              }
            ]
          })
        })
      )

      await expect(strictMealSync.pullActive()).resolves.toBe(true)

      const slots = strictDb.select().from(schema.mealSlots).all()
      expect(slots).toHaveLength(1)
      expect(slots[0].recipeId).toBeNull()
    })

    it('links correctly when recipe is imported first then meal synced', async () => {
      const strictDb = createTestDb(true)
      const strictSettings = createMockSettings()
      strictSettings.getAll = () => ({ recipesMode: 'mealie', mealieUrl: 'http://mealie.local' }) as never
      const strictDeps: MealSyncDeps = {
        db: strictDb,
        settings: strictSettings,
        deviceTz: () => 'America/Los_Angeles',
        encryptSecret: deps.encryptSecret,
        decryptSecret: deps.decryptSecret
      }
      const strictMealSync = createMealSync(strictDeps)
      strictMealSync.setMealieToken('test-token')

      const mockFetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            items: [{ slug: 'pasta-alfredo', name: 'Pasta Alfredo' }],
            total_pages: 1
          })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            name: 'Pasta Alfredo',
            recipeIngredient: [{ display: '1 lb pasta' }],
            recipeInstructions: [{ text: 'Cook it' }]
          })
        })
      vi.stubGlobal('fetch', mockFetch)

      const importResult = await strictMealSync.pullMealieRecipes()
      expect(importResult.imported).toBe(1)

      const recipes = strictDb.select().from(schema.recipes).all()
      expect(recipes).toHaveLength(1)
      const localRecipeId = recipes[0].id

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            items: [
              {
                date: '2026-12-27',
                entryType: 'dinner',
                recipe: { name: 'Pasta Alfredo', id: 'mealie-external-id' }
              }
            ]
          })
        })
      )

      const syncResult = await strictMealSync.pullActive()
      expect(syncResult).toBe(true)

      const slots = strictDb.select().from(schema.mealSlots).all()
      expect(slots).toHaveLength(1)
      expect(slots[0].freeText).toBe('Pasta Alfredo')
      expect(slots[0].recipeId).toBe(localRecipeId)
    })

    it('handles case-insensitive recipe title matching', async () => {
      db.insert(schema.recipes)
        .values({
          id: 'local-pasta',
          title: 'PASTA ALFREDO',
          createdAt: new Date().toISOString()
        })
        .run()

      settings.getAll = () => ({ recipesMode: 'mealie', mealieUrl: 'http://mealie.local' }) as never
      mealSync = createMealSync(deps)
      mealSync.setMealieToken('test-token')

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            items: [
              {
                date: '2026-12-27',
                entryType: 'dinner',
                recipe: { name: 'pasta alfredo', id: 'mealie-id' }
              }
            ]
          })
        })
      )

      await mealSync.pullActive()

      const slots = db.select().from(schema.mealSlots).all()
      expect(slots[0].recipeId).toBe('local-pasta')
    })
  })
})
