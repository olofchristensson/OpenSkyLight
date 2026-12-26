import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { openDatabase, type AppDb, type DbHandle } from '../../src/main/db/client'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createSettingsService } from '../../src/main/services/settingsService'
import { createGroceryDealsService } from '../../src/main/services/groceryDealsService'
import { createMealPlannerService } from '../../src/main/services/mealPlannerService'
import { recipes, pantryItems } from '../../src/main/db/schema'
import { uuidv7 } from '../../src/shared/uuid'
import { DateTime } from 'luxon'

describe('mealPlannerService', () => {
  let db: AppDb
  let handle: DbHandle
  let tempDir: string
  let settings: ReturnType<typeof createSettingsService>
  let deals: ReturnType<typeof createGroceryDealsService>
  let planner: ReturnType<typeof createMealPlannerService>

  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'osl-test-'))
    handle = openDatabase(join(tempDir, 'test.db'))
    db = handle.db

    addPhase3Tables(handle.sqlite)

    settings = createSettingsService(db)
    deals = createGroceryDealsService(db, settings)
    planner = createMealPlannerService(db, settings, deals)

    addTestRecipes(db)
    addTestPantryItems(db)
  })

  afterAll(() => {
    rmSync(tempDir, { recursive: true })
  })

  describe('preferences', () => {
    it('returns default preferences when none saved', () => {
      const prefs = planner.getPreferences()
      expect(prefs.adults).toBe(2)
      expect(prefs.children).toBe(3)
      expect(prefs.dietaryRestrictions).toEqual([])
      expect(prefs.quickWeekdayDinners).toEqual([0, 1, 2, 3, 4])
    })

    it('updates preferences with patch', () => {
      planner.setPreferences({ adults: 3, children: 2 })
      const prefs = planner.getPreferences()
      expect(prefs.adults).toBe(3)
      expect(prefs.children).toBe(2)
    })

    it('adds dietary restrictions', () => {
      planner.setPreferences({ dietaryRestrictions: ['gluten', 'nuts'] })
      const prefs = planner.getPreferences()
      expect(prefs.dietaryRestrictions).toEqual(['gluten', 'nuts'])
    })

    it('configures quick weeknight days', () => {
      planner.setPreferences({ quickWeekdayDinners: [0, 1, 2] })
      const prefs = planner.getPreferences()
      expect(prefs.quickWeekdayDinners).toEqual([0, 1, 2])
    })
  })

  describe('generatePlan', () => {
    beforeAll(() => {
      planner.setPreferences({
        adults: 2,
        children: 3,
        dietaryRestrictions: [],
        quickWeekdayDinners: [0, 1, 2, 3, 4]
      })
    })

    it('generates a weekly meal plan with dinners', async () => {
      const weekStart = DateTime.now().plus({ days: 1 }).startOf('week').toISODate()!
      const plan = await planner.generatePlan({
        weekStart,
        slots: ['dinner']
      })

      expect(plan.weekStart).toBe(weekStart)
      expect(plan.meals.length).toBeGreaterThan(0)
      expect(plan.meals.length).toBeLessThanOrEqual(7)
      expect(plan.aiGenerated).toBe(false)
    })

    it('excludes recipes with dietary restrictions', async () => {
      planner.setPreferences({ dietaryRestrictions: ['gluten'] })
      const weekStart = DateTime.now().plus({ days: 1 }).startOf('week').toISODate()!
      const plan = await planner.generatePlan({
        weekStart,
        slots: ['dinner']
      })

      for (const meal of plan.meals) {
        expect(meal.recipeTitle.toLowerCase()).not.toContain('pasta')
      }
      planner.setPreferences({ dietaryRestrictions: [] })
    })

    it('skips specified dates', async () => {
      const weekStart = DateTime.now().plus({ days: 1 }).startOf('week').toISODate()!
      const skipDate = DateTime.fromISO(weekStart).plus({ days: 2 }).toISODate()!
      const plan = await planner.generatePlan({
        weekStart,
        slots: ['dinner'],
        skipDates: [skipDate]
      })

      const skippedMeal = plan.meals.find((m) => m.date === skipDate)
      expect(skippedMeal).toBeUndefined()
    })

    it('returns empty plan when no recipes available', async () => {
      db.delete(recipes).run()
      const weekStart = DateTime.now().plus({ days: 1 }).startOf('week').toISODate()!
      const plan = await planner.generatePlan({
        weekStart,
        slots: ['dinner']
      })

      expect(plan.meals.length).toBe(0)
      expect(plan.warnings.length).toBeGreaterThan(0)

      addTestRecipes(db)
    })
  })

  describe('swapMeal', () => {
    it('returns an alternative recipe for a meal slot', () => {
      const alternative = planner.swapMeal({
        currentRecipeId: 'recipe-1',
        date: DateTime.now().toISODate()!,
        slot: 'dinner',
        excludeRecipeIds: ['recipe-1']
      })

      expect(alternative).not.toBeNull()
      if (alternative) {
        expect(alternative.recipeId).not.toBe('recipe-1')
        expect(alternative.slot).toBe('dinner')
      }
    })

    it('returns null when no alternatives available', () => {
      const allRecipeIds = db.select().from(recipes).all().map((r) => r.id)
      const alternative = planner.swapMeal({
        currentRecipeId: 'recipe-1',
        date: DateTime.now().toISODate()!,
        slot: 'dinner',
        excludeRecipeIds: allRecipeIds
      })

      expect(alternative).toBeNull()
    })
  })

  describe('aggregateShoppingList', () => {
    it('aggregates ingredients from multiple recipes', () => {
      const list = planner.aggregateShoppingList(['recipe-1', 'recipe-2'])

      expect(list.totalItems).toBeGreaterThan(0)
      expect(list.byAisle.length).toBeGreaterThan(0)
    })

    it('groups items by Swedish aisle', () => {
      const list = planner.aggregateShoppingList(['recipe-1', 'recipe-2'])

      const aisleNames = list.byAisle.map((g) => g.aisle)
      for (const aisle of aisleNames) {
        expect([
          'frukt-gront', 'mejeri', 'kott-fisk', 'torrvaror', 'frys',
          'brod', 'skafferi', 'kryddor', 'dryck', 'ovrigt'
        ]).toContain(aisle)
      }
    })

    it('excludes items in pantry', () => {
      const list = planner.aggregateShoppingList(['recipe-1'])

      expect(list.pantryExcluded).toBeGreaterThanOrEqual(0)
      const pantryExcludedItems = list.items.filter((i) => i.inPantry)
      expect(pantryExcludedItems.length).toBe(list.pantryExcluded)
    })

    it('deduplicates ingredients across recipes', () => {
      const list = planner.aggregateShoppingList(['recipe-1', 'recipe-2'])

      const names = list.items.map((i) => i.name.toLowerCase())
      const uniqueNames = new Set(names)
      expect(names.length).toBe(uniqueNames.size)
    })
  })
})

function addTestRecipes(db: AppDb): void {
  const now = DateTime.utc().toISO()
  db.insert(recipes)
    .values([
      {
        id: 'recipe-1',
        title: 'Kycklinggryta med grönsaker',
        ingredients: JSON.stringify([
          '500g kycklingfilé',
          '2 st morötter',
          '1 gul lök',
          '400ml kokosmjölk',
          '2 msk curry'
        ]),
        instructions: 'Stek kycklingen, tillsätt grönsaker och kokosmjölk.',
        tags: JSON.stringify(['familjevänlig', 'snabb']),
        createdAt: now
      },
      {
        id: 'recipe-2',
        title: 'Pasta med köttfärssås',
        ingredients: JSON.stringify([
          '400g köttfärs',
          '400g pasta',
          '1 burk krossade tomater',
          '1 gul lök',
          '2 vitlöksklyftor'
        ]),
        instructions: 'Koka pastan, stek köttfärsen, blanda ihop.',
        tags: JSON.stringify(['barnvänlig']),
        createdAt: now
      },
      {
        id: 'recipe-3',
        title: 'Laxfilé med potatismos',
        ingredients: JSON.stringify([
          '400g laxfilé',
          '1kg potatis',
          '1dl grädde',
          '50g smör',
          'Salt och peppar'
        ]),
        instructions: 'Stek laxen, koka och mosa potatisen.',
        tags: JSON.stringify(['fisk', 'middag']),
        createdAt: now
      },
      {
        id: 'recipe-4',
        title: 'Vegetarisk curry',
        ingredients: JSON.stringify([
          '1 burk kikärtor',
          '400ml kokosmjölk',
          '2 st paprika',
          '1 gul lök',
          '2 msk curry'
        ]),
        instructions: 'Fräs grönsakerna, tillsätt kikärtor och kokosmjölk.',
        tags: JSON.stringify(['vegetariskt', 'snabb']),
        createdAt: now
      }
    ])
    .run()
}

function addTestPantryItems(db: AppDb): void {
  const now = DateTime.utc().toISO()
  db.insert(pantryItems)
    .values([
      {
        id: uuidv7(),
        name: 'Salt',
        nameKey: 'salt',
        quantity: 1,
        minQuantity: 0,
        source: 'manual',
        updatedAt: now,
        createdAt: now
      },
      {
        id: uuidv7(),
        name: 'Peppar',
        nameKey: 'peppar',
        quantity: 1,
        minQuantity: 0,
        source: 'manual',
        updatedAt: now,
        createdAt: now
      },
      {
        id: uuidv7(),
        name: 'Olivolja',
        nameKey: 'olivolja',
        quantity: 1,
        minQuantity: 0,
        source: 'manual',
        updatedAt: now,
        createdAt: now
      }
    ])
    .run()
}

function addPhase3Tables(sqlite: import('better-sqlite3').Database): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS swedish_stores (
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
    CREATE INDEX IF NOT EXISTS idx_swedish_stores_key ON swedish_stores(store_key);

    CREATE TABLE IF NOT EXISTS swedish_offers (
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
      category TEXT NOT NULL DEFAULT '',
      sub_category TEXT,
      valid_from TEXT NOT NULL DEFAULT '',
      valid_to TEXT NOT NULL DEFAULT '',
      keywords TEXT NOT NULL DEFAULT '[]',
      fetched_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_swedish_offers_store ON swedish_offers(store_id);
    CREATE INDEX IF NOT EXISTS idx_swedish_offers_category ON swedish_offers(category);
    CREATE INDEX IF NOT EXISTS idx_swedish_offers_valid ON swedish_offers(valid_from, valid_to);
  `)
}
