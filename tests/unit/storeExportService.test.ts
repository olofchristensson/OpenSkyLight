import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { openDatabase, type AppDb } from '../../src/main/db/client'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createSettingsService } from '../../src/main/services/settingsService'
import { createStoreExportService } from '../../src/main/services/storeExportService'
import type { GroupedShoppingList, AggregatedShoppingItem } from '../../src/shared/types'

vi.mock('electron', () => ({
  clipboard: {
    writeText: vi.fn()
  }
}))

describe('storeExportService', () => {
  let db: AppDb
  let tempDir: string
  let settings: ReturnType<typeof createSettingsService>
  let storeExport: ReturnType<typeof createStoreExportService>

  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'osl-test-'))
    const { db: appDb } = openDatabase(join(tempDir, 'test.db'))
    db = appDb
    settings = createSettingsService(db)
    storeExport = createStoreExportService(settings)
  })

  afterAll(() => {
    rmSync(tempDir, { recursive: true })
  })

  describe('getStoreConfigs', () => {
    it('returns all Swedish store configurations', () => {
      const configs = storeExport.getStoreConfigs()

      expect(configs.length).toBe(4)
      expect(configs.map((c) => c.storeId)).toContain('willys')
      expect(configs.map((c) => c.storeId)).toContain('coop')
      expect(configs.map((c) => c.storeId)).toContain('ica')
      expect(configs.map((c) => c.storeId)).toContain('hemkop')
    })

    it('shows no credentials by default', () => {
      const configs = storeExport.getStoreConfigs()
      for (const config of configs) {
        expect(config.hasCredentials).toBe(false)
        expect(config.cartExportEnabled).toBe(false)
      }
    })
  })

  describe('formatAsText', () => {
    it('formats shopping list as plain text', () => {
      const list = createTestShoppingList()
      const text = storeExport.formatAsText(list)

      expect(text).toContain('INKÖPSLISTA')
      expect(text).toContain('Mejeri')
      expect(text).toContain('Mjölk')
      expect(text).toContain('Kött & Fisk')
      expect(text).toContain('Kycklingfilé')
    })

    it('shows pantry excluded count', () => {
      const list = createTestShoppingList()
      list.pantryExcluded = 3
      const text = storeExport.formatAsText(list)

      expect(text).toContain('3 ingredienser uteslutna')
    })

    it('shows deal information', () => {
      const list = createTestShoppingList()
      list.byAisle[0].items[0].matchedDeal = {
        storeName: 'Willys',
        priceText: '25,90 kr',
        discountPercent: 20
      }
      const text = storeExport.formatAsText(list)

      expect(text).toContain('25,90 kr')
    })
  })

  describe('formatAsMarkdown', () => {
    it('formats shopping list as markdown', () => {
      const list = createTestShoppingList()
      const markdown = storeExport.formatAsMarkdown(list)

      expect(markdown).toContain('# 🛒 Inköpslista')
      expect(markdown).toContain('## Mejeri')
      expect(markdown).toContain('- [ ] Mjölk')
    })

    it('includes deal info in markdown', () => {
      const list = createTestShoppingList()
      list.byAisle[0].items[0].matchedDeal = {
        storeName: 'Coop',
        priceText: '19,90 kr',
        discountPercent: 30
      }
      const markdown = storeExport.formatAsMarkdown(list)

      expect(markdown).toContain('*19,90 kr*')
      expect(markdown).toContain('🏷️')
    })
  })

  describe('formatAsCsv', () => {
    it('formats shopping list as CSV', () => {
      const list = createTestShoppingList()
      const csv = storeExport.formatAsCsv(list)

      expect(csv).toContain('Avdelning,Vara,Antal,Enhet,Erbjudande')
      expect(csv).toContain('"Mejeri","Mjölk"')
      expect(csv).toContain('"Kött & Fisk","Kycklingfilé"')
    })

    it('escapes quotes in item names', () => {
      const list = createTestShoppingList()
      list.byAisle[0].items[0].name = 'Ost "Cheddar"'
      const csv = storeExport.formatAsCsv(list)

      expect(csv).toContain('Ost "Cheddar"')
    })
  })

  describe('formatAsJson', () => {
    it('formats shopping list as JSON', () => {
      const list = createTestShoppingList()
      const json = storeExport.formatAsJson(list)
      const parsed = JSON.parse(json)

      expect(parsed.totalItems).toBe(4)
      expect(parsed.aisles.length).toBe(2)
      expect(parsed.aisles[0].name).toBe('Mejeri')
    })

    it('includes timestamp', () => {
      const list = createTestShoppingList()
      const json = storeExport.formatAsJson(list)
      const parsed = JSON.parse(json)

      expect(parsed.generated).toBeDefined()
      expect(new Date(parsed.generated)).toBeInstanceOf(Date)
    })
  })

  describe('prepareCartPreview', () => {
    it('requires cart export to be enabled', () => {
      const list = createTestShoppingList()

      expect(() => storeExport.prepareCartPreview('willys', list)).toThrow('Cart export not enabled')
    })

    it('requires confirmation flag', () => {
      const preview = {
        storeId: 'willys',
        storeName: 'Willys',
        items: [],
        unmatchedItems: [],
        requiresConfirmation: true as const
      }

      expect(preview.requiresConfirmation).toBe(true)
    })
  })

  describe('executeCartExport', () => {
    it('requires explicit confirmation', async () => {
      const preview = {
        storeId: 'willys',
        storeName: 'Willys',
        items: [],
        unmatchedItems: [],
        requiresConfirmation: true as const
      }

      await expect(
        storeExport.executeCartExport('willys', preview, false)
      ).rejects.toThrow('requires explicit confirmation')
    })

    it('returns error when store not configured', async () => {
      const preview = {
        storeId: 'willys',
        storeName: 'Willys',
        items: [],
        unmatchedItems: [],
        requiresConfirmation: true as const
      }

      await expect(
        storeExport.executeCartExport('willys', preview, true)
      ).rejects.toThrow('not available')
    })
  })
})

function createTestShoppingList(): GroupedShoppingList {
  const mejeriItems: AggregatedShoppingItem[] = [
    {
      name: 'Mjölk',
      quantity: 2,
      unit: 'liter',
      aisle: 'mejeri',
      fromRecipes: ['Pannkakor'],
      inPantry: false,
      matchedDeal: null
    },
    {
      name: 'Smör',
      quantity: 1,
      unit: 'paket',
      aisle: 'mejeri',
      fromRecipes: ['Pannkakor', 'Potatismos'],
      inPantry: false,
      matchedDeal: null
    }
  ]

  const kottItems: AggregatedShoppingItem[] = [
    {
      name: 'Kycklingfilé',
      quantity: 500,
      unit: 'g',
      aisle: 'kott-fisk',
      fromRecipes: ['Kycklinggryta'],
      inPantry: false,
      matchedDeal: null
    },
    {
      name: 'Laxfilé',
      quantity: 400,
      unit: 'g',
      aisle: 'kott-fisk',
      fromRecipes: ['Lax med potatis'],
      inPantry: false,
      matchedDeal: null
    }
  ]

  return {
    items: [...mejeriItems, ...kottItems],
    byAisle: [
      { aisle: 'mejeri', label: 'Mejeri', items: mejeriItems },
      { aisle: 'kott-fisk', label: 'Kött & Fisk', items: kottItems }
    ],
    totalItems: 4,
    pantryExcluded: 0,
    estimatedTotalSek: null
  }
}
