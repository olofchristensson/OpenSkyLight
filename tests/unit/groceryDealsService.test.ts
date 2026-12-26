import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import * as schema from '../../src/main/db/schema'
import { createGroceryDealsService } from '../../src/main/services/groceryDealsService'
import type { SettingsService } from '../../src/main/services/settingsService'

function createTestDb() {
  const sqlite = new Database(':memory:')
  sqlite.exec(`
    CREATE TABLE swedish_stores (
      id TEXT PRIMARY KEY,
      store_key TEXT NOT NULL,
      name TEXT NOT NULL,
      chain TEXT NOT NULL,
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_synced_at TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX idx_swedish_stores_key ON swedish_stores(store_key);

    CREATE TABLE swedish_offers (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL REFERENCES swedish_stores(id) ON DELETE CASCADE,
      store_key TEXT NOT NULL,
      store_name TEXT NOT NULL,
      product_name TEXT NOT NULL,
      brand TEXT,
      volume TEXT,
      price_text TEXT NOT NULL,
      comparison_price TEXT,
      regular_price TEXT,
      discount_percent INTEGER,
      condition TEXT,
      requires_membership INTEGER NOT NULL DEFAULT 0,
      origin TEXT,
      category TEXT NOT NULL,
      sub_category TEXT,
      valid_from TEXT NOT NULL,
      valid_to TEXT NOT NULL,
      keywords TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );
    CREATE INDEX idx_swedish_offers_store ON swedish_offers(store_id);
    CREATE INDEX idx_swedish_offers_category ON swedish_offers(category);
    CREATE INDEX idx_swedish_offers_valid ON swedish_offers(valid_from, valid_to);

    CREATE TABLE settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
  return drizzle(sqlite, { schema })
}

function mockSettingsService(): SettingsService {
  const store: Record<string, string> = {}
  return {
    getRaw: (key: string) => store[key] ?? null,
    setRaw: (key: string, value: string) => {
      store[key] = value
    },
    deleteRaw: (key: string) => {
      delete store[key]
    },
    getAll: () => ({} as any),
    set: () => ({} as any)
  }
}

describe('groceryDealsService', () => {
  let db: ReturnType<typeof createTestDb>
  let settings: SettingsService
  let service: ReturnType<typeof createGroceryDealsService>
  const originalFetch = global.fetch

  beforeEach(() => {
    db = createTestDb()
    settings = mockSettingsService()
    service = createGroceryDealsService(db as any, settings)
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  describe('getSettings / setSettings', () => {
    it('returns default settings when none set', () => {
      const s = service.getSettings()
      expect(s.postalCode).toBeNull()
      expect(s.autoRefreshEnabled).toBe(true)
      expect(s.refreshHour).toBe(6)
    })

    it('updates settings', () => {
      service.setSettings({ postalCode: '262 51', autoRefreshEnabled: false })
      const s = service.getSettings()
      expect(s.postalCode).toBe('262 51')
      expect(s.autoRefreshEnabled).toBe(false)
    })
  })

  describe('listStores / addStore / removeStore', () => {
    it('lists no stores initially', () => {
      expect(service.listStores()).toHaveLength(0)
    })

    it('adds a store', () => {
      const store = service.addStore({
        storeKey: 'ica-12345',
        name: 'ICA Maxi Ängelholm',
        chain: 'ICA',
        lat: 56.24,
        lon: 12.86,
        offerCount: 150,
        distanceKm: 0.5
      })
      expect(store.id).toBeDefined()
      expect(store.name).toBe('ICA Maxi Ängelholm')
      expect(store.enabled).toBe(true)

      const stores = service.listStores()
      expect(stores).toHaveLength(1)
      expect(stores[0].storeKey).toBe('ica-12345')
    })

    it('re-enables a previously added store', () => {
      const store1 = service.addStore({
        storeKey: 'ica-12345',
        name: 'ICA Maxi',
        chain: 'ICA',
        lat: 56.24,
        lon: 12.86,
        offerCount: 150,
        distanceKm: 0.5
      })

      service.toggleStore(store1.id, false)
      expect(service.listStores()[0].enabled).toBe(false)

      const store2 = service.addStore({
        storeKey: 'ica-12345',
        name: 'ICA Maxi',
        chain: 'ICA',
        lat: 56.24,
        lon: 12.86,
        offerCount: 150,
        distanceKm: 0.5
      })

      expect(store2.id).toBe(store1.id)
      expect(service.listStores()[0].enabled).toBe(true)
    })

    it('removes a store', () => {
      const store = service.addStore({
        storeKey: 'willys-5678',
        name: 'Willys Ängelholm',
        chain: 'Willys',
        lat: 56.24,
        lon: 12.87,
        offerCount: 200,
        distanceKm: 1.0
      })

      service.removeStore(store.id)
      expect(service.listStores()).toHaveLength(0)
    })
  })

  describe('toggleStore', () => {
    it('toggles store enabled state', () => {
      const store = service.addStore({
        storeKey: 'coop-9999',
        name: 'Coop Extra',
        chain: 'Coop',
        lat: 56.25,
        lon: 12.85,
        offerCount: 100,
        distanceKm: 2.0
      })

      const disabled = service.toggleStore(store.id, false)
      expect(disabled.enabled).toBe(false)

      const enabled = service.toggleStore(store.id, true)
      expect(enabled.enabled).toBe(true)
    })

    it('throws for non-existent store', () => {
      expect(() => service.toggleStore('non-existent', true)).toThrow('Store not found')
    })
  })

  describe('getState', () => {
    it('returns empty state initially', () => {
      const state = service.getState()
      expect(state.stores).toHaveLength(0)
      expect(state.offerCount).toBe(0)
      expect(state.lastSyncedAt).toBeNull()
      expect(state.syncError).toBeNull()
    })

    it('returns state with stores', () => {
      service.addStore({
        storeKey: 'ica-12345',
        name: 'ICA Maxi',
        chain: 'ICA',
        lat: 56.24,
        lon: 12.86,
        offerCount: 150,
        distanceKm: 0.5
      })

      const state = service.getState()
      expect(state.stores).toHaveLength(1)
    })
  })

  describe('needsRefresh', () => {
    it('returns false with no stores', () => {
      expect(service.needsRefresh()).toBe(false)
    })

    it('returns true when store has never been synced', () => {
      service.addStore({
        storeKey: 'ica-12345',
        name: 'ICA Maxi',
        chain: 'ICA',
        lat: 56.24,
        lon: 12.86,
        offerCount: 150,
        distanceKm: 0.5
      })
      expect(service.needsRefresh()).toBe(true)
    })
  })

  describe('searchStores (mocked)', () => {
    it('searches stores near a postal code', async () => {
      global.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ lat: 56.24, lon: 12.86 })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve([
            { key: 'ica-1', name: 'ICA Maxi', chainName: 'ICA', offerCount: 150, dist: '0.5', lat: 56.24, lon: 12.86 },
            { key: 'willys-2', name: 'Willys', chainName: 'Willys', offerCount: 200, dist: '1.2', lat: 56.25, lon: 12.87 }
          ])
        })

      const results = await service.searchStores('262 51')
      expect(results).toHaveLength(2)
      expect(results[0].name).toBe('ICA Maxi')
      expect(results[0].distanceKm).toBe(0.5)
    })

    it('throws for invalid postal code', async () => {
      await expect(service.searchStores('abc')).rejects.toThrow('Swedish postal code')
    })
  })

  describe('getOffers / getCategories', () => {
    it('returns empty arrays with no offers', () => {
      expect(service.getOffers()).toHaveLength(0)
      expect(service.getCategories()).toHaveLength(0)
    })
  })

  describe('matchRecipes', () => {
    it('returns empty array with no recipes', () => {
      const matches = service.matchRecipes([])
      expect(matches).toHaveLength(0)
    })

    it('returns empty when no stores enabled', () => {
      const matches = service.matchRecipes([
        { id: 'r1', title: 'Test Recipe', ingredients: ['kyckling', 'ris'] }
      ])
      expect(matches).toHaveLength(0)
    })
  })
})
