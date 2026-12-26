import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createMealSync, type MealSyncDeps } from '../../src/main/sync/mealSync'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { runMigrations } from '../../src/main/db/migrations'
import * as schema from '../../src/main/db/schema'
import type { AppDb } from '../../src/main/db/client'
import type { SettingsService } from '../../src/main/services/settingsService'

function createTestDb(): AppDb {
  const sqlite = new Database(':memory:')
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
})
