import { describe, it, expect } from 'vitest'
import {
  normalizeSwedishIngredient,
  extractSwedishKeywords,
  matchIngredientToOffer,
  scoreRecipeDeals,
  parseSwedishPostalCode,
  type GroceryOffer
} from '../../src/shared/groceries/swedishDeals'

describe('normalizeSwedishIngredient', () => {
  it('removes Swedish stop words and units', () => {
    expect(normalizeSwedishIngredient('ca 500 g kyckling')).toContain('kyckling')
    expect(normalizeSwedishIngredient('2 msk olivolja')).toContain('olja')
    expect(normalizeSwedishIngredient('salt och peppar efter smak')).toContain('salt')
    expect(normalizeSwedishIngredient('salt och peppar efter smak')).toContain('peppar')
    expect(normalizeSwedishIngredient('salt och peppar efter smak')).not.toContain('och')
    expect(normalizeSwedishIngredient('salt och peppar efter smak')).not.toContain('efter')
  })

  it('removes units and quantities', () => {
    expect(normalizeSwedishIngredient('400 ml kokosmjölk')).toContain('kokosmjölk')
    expect(normalizeSwedishIngredient('1 kg potatis')).toContain('potatis')
    expect(normalizeSwedishIngredient('3 st bananer')).toContain('banan')
    expect(normalizeSwedishIngredient('400 ml kokosmjölk')).not.toContain('400')
    expect(normalizeSwedishIngredient('400 ml kokosmjölk')).not.toContain('ml')
  })

  it('removes parenthetical content', () => {
    expect(normalizeSwedishIngredient('tomat (färska)')).toBe('tomat')
    expect(normalizeSwedishIngredient('lök (gärna rödlök)')).toBe('lök')
  })

  it('normalizes synonyms', () => {
    expect(normalizeSwedishIngredient('vitlöksklyftor')).toBe('vitlök')
    expect(normalizeSwedishIngredient('balsamvinäger')).toBe('vinäger')
    const laxResult = normalizeSwedishIngredient('rökt lax')
    expect(laxResult === 'lax' || laxResult.includes('lax') || laxResult.includes('fisk')).toBe(true)
  })

  it('handles compound Swedish words', () => {
    expect(normalizeSwedishIngredient('kycklingfilé')).toBe('kyckling')
    expect(normalizeSwedishIngredient('nötfärs')).toBe('nötkött')
  })
})

describe('extractSwedishKeywords', () => {
  it('extracts meaningful keywords', () => {
    const keywords = extractSwedishKeywords('500 g kycklingfilé, skivad')
    expect(keywords).toContain('kyckling')
    expect(keywords).not.toContain('500')
    expect(keywords).not.toContain('g')
  })

  it('limits keywords to 8', () => {
    const longIngredient = 'potatis morot lök vitlök paprika tomat gurka äpple citron banan apelsin'
    const keywords = extractSwedishKeywords(longIngredient)
    expect(keywords.length).toBeLessThanOrEqual(8)
  })

  it('removes duplicates', () => {
    const keywords = extractSwedishKeywords('tomat tomater tomaterna')
    expect(keywords.length).toBe(1)
    expect(keywords[0]).toBe('tomat')
  })
})

describe('matchIngredientToOffer', () => {
  const sampleOffers: GroceryOffer[] = [
    {
      id: '1',
      storeId: 'store1',
      storeKey: 'ica-1234',
      storeName: 'ICA Maxi',
      productName: 'Kycklingfilé',
      brand: 'Scan',
      volume: '900g',
      priceText: '79,90',
      comparisonPrice: '88,78/kg',
      regularPrice: '99,90',
      discountPercent: 20,
      condition: '',
      requiresMembership: false,
      origin: 'Sverige',
      category: 'Kött & Fågel',
      subCategory: 'Kyckling',
      validFrom: '2026-12-20',
      validTo: '2026-12-27',
      keywords: ['kyckling', 'filé', 'scan']
    },
    {
      id: '2',
      storeId: 'store2',
      storeKey: 'willys-5678',
      storeName: 'Willys',
      productName: 'Basmatiris',
      brand: 'Uncle Bens',
      volume: '1kg',
      priceText: '29,90',
      comparisonPrice: '29,90/kg',
      regularPrice: '39,90',
      discountPercent: 25,
      condition: '',
      requiresMembership: false,
      origin: null,
      category: 'Torrvaror',
      subCategory: 'Ris',
      validFrom: '2026-12-20',
      validTo: '2026-12-27',
      keywords: ['ris', 'basmati', 'uncle', 'bens']
    }
  ]

  it('matches ingredient to best offer', () => {
    const match = matchIngredientToOffer('500g kycklingfilé', sampleOffers)
    expect(match).not.toBeNull()
    expect(match?.offer.productName).toBe('Kycklingfilé')
    expect(match?.confidence).toBeGreaterThan(0.3)
  })

  it('matches rice variations', () => {
    const match = matchIngredientToOffer('1 dl basmatiris', sampleOffers)
    expect(match).not.toBeNull()
    expect(match?.offer.productName).toBe('Basmatiris')
  })

  it('returns null for no match', () => {
    const match = matchIngredientToOffer('färsk basilika', sampleOffers)
    expect(match).toBeNull()
  })
})

describe('scoreRecipeDeals', () => {
  const sampleOffers: GroceryOffer[] = [
    {
      id: '1',
      storeId: 'store1',
      storeKey: 'ica-1234',
      storeName: 'ICA Maxi',
      productName: 'Kycklingfilé',
      brand: 'Scan',
      volume: '900g',
      priceText: '79,90',
      comparisonPrice: '',
      regularPrice: '99,90',
      discountPercent: 20,
      condition: '',
      requiresMembership: false,
      origin: 'Sverige',
      category: 'Kött & Fågel',
      subCategory: 'Kyckling',
      validFrom: '2026-12-20',
      validTo: '2026-12-27',
      keywords: ['kyckling', 'filé', 'scan']
    },
    {
      id: '2',
      storeId: 'store1',
      storeKey: 'ica-1234',
      storeName: 'ICA Maxi',
      productName: 'Paprika röd',
      brand: null,
      volume: '3-pack',
      priceText: '15,90',
      comparisonPrice: '',
      regularPrice: '24,90',
      discountPercent: 36,
      condition: '',
      requiresMembership: false,
      origin: 'Spanien',
      category: 'Grönsaker',
      subCategory: 'Paprika',
      validFrom: '2026-12-20',
      validTo: '2026-12-27',
      keywords: ['paprika', 'röd']
    }
  ]

  it('calculates recipe coverage', () => {
    const score = scoreRecipeDeals(
      'recipe1',
      'Kycklingwok',
      ['500g kyckling', 'röd paprika', 'sojasås', 'färsk ingefära'],
      sampleOffers
    )
    expect(score.totalIngredients).toBe(4)
    expect(score.matchedIngredients).toBe(2)
    expect(score.coveragePercent).toBe(50)
  })

  it('identifies best store', () => {
    const score = scoreRecipeDeals(
      'recipe1',
      'Kycklingwok',
      ['500g kyckling', 'röd paprika'],
      sampleOffers
    )
    expect(score.bestStore).toBe('ICA Maxi')
  })

  it('calculates estimated savings', () => {
    const score = scoreRecipeDeals(
      'recipe1',
      'Kycklingwok',
      ['500g kyckling', 'röd paprika'],
      sampleOffers
    )
    expect(score.estimatedSavingsPercent).toBeGreaterThan(0)
  })
})

describe('parseSwedishPostalCode', () => {
  it('parses valid 5-digit codes', () => {
    expect(parseSwedishPostalCode('26251')).toBe('262 51')
    expect(parseSwedishPostalCode('11646')).toBe('116 46')
    expect(parseSwedishPostalCode('12345')).toBe('123 45')
  })

  it('handles spaced postal codes', () => {
    expect(parseSwedishPostalCode('262 51')).toBe('262 51')
    expect(parseSwedishPostalCode('116 46')).toBe('116 46')
  })

  it('rejects invalid codes', () => {
    expect(parseSwedishPostalCode('02625')).toBeNull()
    expect(parseSwedishPostalCode('0262')).toBeNull()
    expect(parseSwedishPostalCode('abc')).toBeNull()
    expect(parseSwedishPostalCode('123')).toBeNull()
    expect(parseSwedishPostalCode('123456')).toBeNull()
  })
})
