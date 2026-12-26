import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { runMigrations } from '../../src/main/db/migrations'
import * as schema from '../../src/main/db/schema'
import { createGroceryDealsService } from '../../src/main/services/groceryDealsService'
import { createMealPlannerService } from '../../src/main/services/mealPlannerService'
import { createSettingsService } from '../../src/main/services/settingsService'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { uuidv7 } from '../../src/shared/uuid'
import { DateTime } from 'luxon'

describe('database migrations', () => {
  describe('migration 015 — swedish stores and offers', () => {
    let tempDir: string
    let dbPath: string

    beforeEach(() => {
      tempDir = mkdtempSync(join(tmpdir(), 'osl-migration-test-'))
      dbPath = join(tempDir, 'test.db')
    })

    afterEach(() => {
      rmSync(tempDir, { recursive: true })
    })

    it('creates swedish_stores and swedish_offers tables from scratch', () => {
      const sqlite = new Database(dbPath)
      runMigrations(sqlite)

      const version = sqlite.pragma('user_version', { simple: true }) as number
      expect(version).toBeGreaterThanOrEqual(15)

      const stores = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='swedish_stores'").get()
      expect(stores).not.toBeNull()

      const offers = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='swedish_offers'").get()
      expect(offers).not.toBeNull()

      const storesIndex = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_swedish_stores_key'").get()
      expect(storesIndex).not.toBeNull()

      const offersStoreIndex = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_swedish_offers_store'").get()
      expect(offersStoreIndex).not.toBeNull()

      const offersCategoryIndex = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_swedish_offers_category'").get()
      expect(offersCategoryIndex).not.toBeNull()

      const offersValidIndex = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_swedish_offers_valid'").get()
      expect(offersValidIndex).not.toBeNull()

      sqlite.close()
    })

    it('migrates a v14 database to v15 without errors', () => {
      const sqlite = new Database(dbPath)

      sqlite.exec(`
        CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'child', avatar_path TEXT, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, deleted_at TEXT);
        CREATE TABLE calendars (id TEXT PRIMARY KEY, provider TEXT NOT NULL DEFAULT 'local', name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#0091FF', read_only INTEGER NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 1, deleted_at TEXT);
        CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE lists (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#0091FF', kind TEXT NOT NULL DEFAULT 'custom', sort_order INTEGER NOT NULL DEFAULT 0, deleted_at TEXT);
        CREATE TABLE list_items (id TEXT PRIMARY KEY, list_id TEXT NOT NULL REFERENCES lists(id), text TEXT NOT NULL, checked INTEGER NOT NULL DEFAULT 0, checked_at TEXT, person_id TEXT REFERENCES people(id), sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
        PRAGMA user_version = 14;
      `)

      runMigrations(sqlite)

      const version = sqlite.pragma('user_version', { simple: true }) as number
      expect(version).toBe(16)

      const stores = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='swedish_stores'").get()
      expect(stores).not.toBeNull()

      const sections = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='list_sections'").get()
      expect(sections).not.toBeNull()

      sqlite.close()
    })

    it('allows groceryDealsService.addStore after migration', () => {
      const sqlite = new Database(dbPath)
      runMigrations(sqlite)

      const db = drizzle(sqlite, { schema }) as any
      const settings = createSettingsService(db)
      const deals = createGroceryDealsService(db, settings)

      const store = deals.addStore({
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

      const stores = deals.listStores()
      expect(stores).toHaveLength(1)

      sqlite.close()
    })

    it('allows saving offers after migration', () => {
      const sqlite = new Database(dbPath)
      runMigrations(sqlite)

      const db = drizzle(sqlite, { schema }) as any
      const settings = createSettingsService(db)
      const deals = createGroceryDealsService(db, settings)

      const store = deals.addStore({
        storeKey: 'willys-5678',
        name: 'Willys Ängelholm',
        chain: 'Willys',
        lat: 56.24,
        lon: 12.87,
        offerCount: 200,
        distanceKm: 1.0
      })

      const now = DateTime.utc().toISO()
      sqlite.prepare(`
        INSERT INTO swedish_offers (id, store_id, store_key, store_name, product_name, brand, volume, price_text, comparison_price, regular_price, discount_percent, condition, requires_membership, origin, category, sub_category, valid_from, valid_to, keywords, fetched_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv7(),
        store.id,
        'willys-5678',
        'Willys Ängelholm',
        'Kycklingfilé',
        'Kronfågel',
        '700g',
        '79 kr',
        '113 kr/kg',
        '99 kr',
        20,
        null,
        0,
        'Sverige',
        'Kött & Fisk',
        'Kyckling',
        '2024-01-01',
        '2024-01-07',
        JSON.stringify(['kyckling', 'filé', 'kronfågel']),
        now
      )

      const offers = deals.getOffers({ validOnly: false })
      expect(offers).toHaveLength(1)
      expect(offers[0].productName).toBe('Kycklingfilé')

      sqlite.close()
    })

    it('allows meal planner to aggregate shopping list after migration', () => {
      const sqlite = new Database(dbPath)
      runMigrations(sqlite)

      const db = drizzle(sqlite, { schema }) as any
      const settings = createSettingsService(db)
      const deals = createGroceryDealsService(db, settings)
      const planner = createMealPlannerService(db, settings, deals)

      const now = DateTime.utc().toISO()
      sqlite.prepare(`
        INSERT INTO recipes (id, title, ingredients, instructions, tags, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        'recipe-test',
        'Test Recipe',
        JSON.stringify(['500g kycklingfilé', '2 st morötter', '1 gul lök']),
        'Cook it.',
        JSON.stringify(['test']),
        now
      )

      const list = planner.aggregateShoppingList(['recipe-test'])
      expect(list.totalItems).toBeGreaterThan(0)
      expect(list.items.length).toBeGreaterThan(0)

      sqlite.close()
    })
  })
})
