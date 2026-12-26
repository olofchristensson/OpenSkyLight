import { describe, it, expect } from 'vitest'
import {
  parseDisplayVolume,
  parseIngredientAmount,
  computePackageCount,
  normalizeWillysImageUrl,
  cleanSearchQuery,
  formatSwedishPrice
} from '../../src/shared/groceries/willysUtils'

describe('parseDisplayVolume', () => {
  it('parses grams', () => {
    expect(parseDisplayVolume('500g')).toEqual({ amount: 500, unit: 'g' })
    expect(parseDisplayVolume('500 g')).toEqual({ amount: 500, unit: 'g' })
    expect(parseDisplayVolume('220g')).toEqual({ amount: 220, unit: 'g' })
    expect(parseDisplayVolume('400 g')).toEqual({ amount: 400, unit: 'g' })
    expect(parseDisplayVolume('100 gram')).toEqual({ amount: 100, unit: 'g' })
  })

  it('parses kilograms and converts to grams', () => {
    expect(parseDisplayVolume('1kg')).toEqual({ amount: 1000, unit: 'g' })
    expect(parseDisplayVolume('1 kg')).toEqual({ amount: 1000, unit: 'g' })
    expect(parseDisplayVolume('0,5 kg')).toEqual({ amount: 500, unit: 'g' })
    expect(parseDisplayVolume('2.5kg')).toEqual({ amount: 2500, unit: 'g' })
  })

  it('parses milliliters', () => {
    expect(parseDisplayVolume('300ml')).toEqual({ amount: 300, unit: 'ml' })
    expect(parseDisplayVolume('500 ml')).toEqual({ amount: 500, unit: 'ml' })
  })

  it('parses liters and converts to milliliters', () => {
    expect(parseDisplayVolume('1l')).toEqual({ amount: 1000, unit: 'ml' })
    expect(parseDisplayVolume('1 l')).toEqual({ amount: 1000, unit: 'ml' })
    expect(parseDisplayVolume('1 liter')).toEqual({ amount: 1000, unit: 'ml' })
    expect(parseDisplayVolume('0,5l')).toEqual({ amount: 500, unit: 'ml' })
  })

  it('parses deciliters and centiliters', () => {
    expect(parseDisplayVolume('3 dl')).toEqual({ amount: 300, unit: 'ml' })
    expect(parseDisplayVolume('33cl')).toEqual({ amount: 330, unit: 'ml' })
  })

  it('parses pack formats', () => {
    expect(parseDisplayVolume('6-pack')).toEqual({ amount: 6, unit: 'st' })
    expect(parseDisplayVolume('12-pack')).toEqual({ amount: 12, unit: 'st' })
    expect(parseDisplayVolume('4 pack')).toEqual({ amount: 4, unit: 'st' })
  })

  it('parses piece formats', () => {
    expect(parseDisplayVolume('4 st')).toEqual({ amount: 4, unit: 'st' })
    expect(parseDisplayVolume('10st')).toEqual({ amount: 10, unit: 'st' })
    expect(parseDisplayVolume('6 styck')).toEqual({ amount: 6, unit: 'st' })
  })

  it('handles Swedish decimal commas', () => {
    expect(parseDisplayVolume('1,5 kg')).toEqual({ amount: 1500, unit: 'g' })
    expect(parseDisplayVolume('0,33 l')).toEqual({ amount: 330, unit: 'ml' })
  })

  it('returns null for unparseable formats', () => {
    expect(parseDisplayVolume(null)).toBeNull()
    expect(parseDisplayVolume('')).toBeNull()
    expect(parseDisplayVolume('some text')).toBeNull()
  })
})

describe('parseIngredientAmount', () => {
  it('parses grams', () => {
    expect(parseIngredientAmount(500, 'g')).toEqual({ amount: 500, unit: 'g' })
    expect(parseIngredientAmount(200, 'gram')).toEqual({ amount: 200, unit: 'g' })
  })

  it('parses kilograms and converts to grams', () => {
    expect(parseIngredientAmount(1, 'kg')).toEqual({ amount: 1000, unit: 'g' })
    expect(parseIngredientAmount(0.5, 'kilo')).toEqual({ amount: 500, unit: 'g' })
  })

  it('parses milliliters', () => {
    expect(parseIngredientAmount(300, 'ml')).toEqual({ amount: 300, unit: 'ml' })
  })

  it('parses liters and converts to milliliters', () => {
    expect(parseIngredientAmount(2, 'l')).toEqual({ amount: 2000, unit: 'ml' })
    expect(parseIngredientAmount(0.5, 'liter')).toEqual({ amount: 500, unit: 'ml' })
  })

  it('parses Swedish volume units', () => {
    expect(parseIngredientAmount(2, 'dl')).toEqual({ amount: 200, unit: 'ml' })
    expect(parseIngredientAmount(5, 'cl')).toEqual({ amount: 50, unit: 'ml' })
    expect(parseIngredientAmount(2, 'msk')).toEqual({ amount: 30, unit: 'ml' })
    expect(parseIngredientAmount(1, 'matsked')).toEqual({ amount: 15, unit: 'ml' })
    expect(parseIngredientAmount(2, 'tsk')).toEqual({ amount: 10, unit: 'ml' })
    expect(parseIngredientAmount(1, 'tesked')).toEqual({ amount: 5, unit: 'ml' })
    expect(parseIngredientAmount(2, 'krm')).toEqual({ amount: 2, unit: 'ml' })
  })

  it('parses count units as st', () => {
    expect(parseIngredientAmount(3, 'st')).toEqual({ amount: 3, unit: 'st' })
    expect(parseIngredientAmount(2, 'styck')).toEqual({ amount: 2, unit: 'st' })
    expect(parseIngredientAmount(4, null)).toEqual({ amount: 4, unit: 'st' })
    expect(parseIngredientAmount(5, '')).toEqual({ amount: 5, unit: 'st' })
  })

  it('parses package-like units as st', () => {
    expect(parseIngredientAmount(2, 'förp')).toEqual({ amount: 2, unit: 'st' })
    expect(parseIngredientAmount(1, 'paket')).toEqual({ amount: 1, unit: 'st' })
    expect(parseIngredientAmount(2, 'burk')).toEqual({ amount: 2, unit: 'st' })
    expect(parseIngredientAmount(1, 'flaska')).toEqual({ amount: 1, unit: 'st' })
  })

  it('returns null for invalid quantities', () => {
    expect(parseIngredientAmount(0, 'g')).toBeNull()
    expect(parseIngredientAmount(-1, 'ml')).toBeNull()
  })
})

describe('computePackageCount', () => {
  describe('weight-based calculations', () => {
    it('calculates exact match: 500g vs 500g = 1', () => {
      expect(computePackageCount(500, 'g', '500g')).toBe(1)
      expect(computePackageCount(500, 'g', '500 g')).toBe(1)
    })

    it('calculates larger needed amount: 800g vs 500g = 2', () => {
      expect(computePackageCount(800, 'g', '500g')).toBe(2)
    })

    it('calculates smaller needed amount: 200g vs 500g = 1', () => {
      expect(computePackageCount(200, 'g', '500g')).toBe(1)
    })

    it('handles kg to g conversion: 1kg vs 500g = 2', () => {
      expect(computePackageCount(1, 'kg', '500g')).toBe(2)
    })

    it('handles g to kg conversion: 1500g vs 1kg = 2', () => {
      expect(computePackageCount(1500, 'g', '1kg')).toBe(2)
    })
  })

  describe('volume-based calculations', () => {
    it('calculates dl vs ml: 2dl vs 300ml = 1', () => {
      expect(computePackageCount(2, 'dl', '300ml')).toBe(1)
    })

    it('calculates msk vs g: 2 msk senap vs 220g = 1 (incompatible, defaults)', () => {
      expect(computePackageCount(2, 'msk', '220g')).toBe(1)
    })

    it('calculates msk vs ml: 3 msk vs 100ml = 1', () => {
      expect(computePackageCount(3, 'msk', '100ml')).toBe(1)
    })

    it('calculates liter vs ml: 2l vs 500ml = 4', () => {
      expect(computePackageCount(2, 'l', '500ml')).toBe(4)
    })
  })

  describe('count-based calculations', () => {
    it('calculates pieces: 3 st vs 4 st = 1', () => {
      expect(computePackageCount(3, 'st', '4 st')).toBe(1)
    })

    it('calculates pieces: 8 st vs 6-pack = 2', () => {
      expect(computePackageCount(8, 'st', '6-pack')).toBe(2)
    })

    it('handles no unit as count: 3 (no unit) = 3 (up to 20)', () => {
      expect(computePackageCount(3, null, null)).toBe(3)
    })
  })

  describe('edge cases and clamping', () => {
    it('never returns more than 20 packages', () => {
      expect(computePackageCount(5000, 'g', '100g')).toBe(20)
    })

    it('never returns less than 1 package', () => {
      expect(computePackageCount(10, 'g', '1000g')).toBe(1)
    })

    it('handles unknown unit with large quantity: 500 (unknown) = 1', () => {
      expect(computePackageCount(500, 'xyz', '500g')).toBe(1)
    })

    it('handles missing product volume: defaults to 1', () => {
      expect(computePackageCount(500, 'g', null)).toBe(1)
      expect(computePackageCount(500, 'g', '')).toBe(1)
    })

    it('handles incompatible units: weight vs count = 1', () => {
      expect(computePackageCount(500, 'g', '6-pack')).toBe(1)
    })
  })

  describe('real-world scenarios from the bug', () => {
    it('sardeller recipe (500g) vs Zeta 80g = 7 (not 500!)', () => {
      expect(computePackageCount(500, 'g', '80g')).toBe(7)
    })

    it('senap recipe (2 msk) vs Slotts 220g = 1 (incompatible units)', () => {
      expect(computePackageCount(2, 'msk', '220g')).toBe(1)
    })

    it('köttfärs recipe (500g) vs 500g pack = 1', () => {
      expect(computePackageCount(500, 'g', '500g')).toBe(1)
    })

    it('mjölk recipe (5 dl) vs 1l carton = 1', () => {
      expect(computePackageCount(5, 'dl', '1l')).toBe(1)
    })

    it('mjölk recipe (3 l) vs 1l carton = 3', () => {
      expect(computePackageCount(3, 'l', '1l')).toBe(3)
    })
  })
})

describe('normalizeWillysImageUrl', () => {
  it('returns null for null/empty input', () => {
    expect(normalizeWillysImageUrl(null)).toBeNull()
    expect(normalizeWillysImageUrl(undefined)).toBeNull()
    expect(normalizeWillysImageUrl('')).toBeNull()
    expect(normalizeWillysImageUrl('   ')).toBeNull()
  })

  it('keeps absolute https URLs unchanged', () => {
    expect(normalizeWillysImageUrl('https://example.com/image.jpg')).toBe('https://example.com/image.jpg')
  })

  it('upgrades http to https', () => {
    expect(normalizeWillysImageUrl('http://example.com/image.jpg')).toBe('https://example.com/image.jpg')
  })

  it('handles protocol-relative URLs', () => {
    expect(normalizeWillysImageUrl('//example.com/image.jpg')).toBe('https://example.com/image.jpg')
  })

  it('prepends Willys base URL to relative URLs starting with /', () => {
    expect(normalizeWillysImageUrl('/medias/product123.jpg')).toBe('https://www.willys.se/medias/product123.jpg')
  })

  it('prepends Willys base URL to relative URLs not starting with /', () => {
    expect(normalizeWillysImageUrl('medias/product123.jpg')).toBe('https://www.willys.se/medias/product123.jpg')
  })
})

describe('cleanSearchQuery', () => {
  it('removes quantity prefixes', () => {
    expect(cleanSearchQuery('500 g mjöl')).toBe('mjöl')
    expect(cleanSearchQuery('2 msk senap')).toBe('senap')
  })

  it('removes inline units', () => {
    expect(cleanSearchQuery('mjöl 500g vetemjöl')).toBe('mjöl vetemjöl')
  })

  it('removes parenthetical notes', () => {
    expect(cleanSearchQuery('tomater (krossade)')).toBe('tomater')
    expect(cleanSearchQuery('grädde (vispgrädde)')).toBe('grädde')
  })

  it('removes common recipe prefixes', () => {
    expect(cleanSearchQuery('färsk basilika')).toBe('basilika')
    expect(cleanSearchQuery('hackad lök')).toBe('lök')
    expect(cleanSearchQuery('riven ost')).toBe('ost')
  })

  it('limits to 3 words', () => {
    expect(cleanSearchQuery('ekologisk svensk rapsolja kall pressad extra')).toBe('ekologisk svensk rapsolja')
  })

  it('handles Swedish characters', () => {
    expect(cleanSearchQuery('köttfärs')).toBe('köttfärs')
    expect(cleanSearchQuery('gräddfil')).toBe('gräddfil')
  })
})

describe('formatSwedishPrice', () => {
  it('formats small amounts', () => {
    expect(formatSwedishPrice(13.50)).toBe('13,50 kr')
    expect(formatSwedishPrice(32.90)).toBe('32,90 kr')
  })

  it('formats large amounts with space separator', () => {
    const result = formatSwedishPrice(1245.50)
    expect(result).toMatch(/1\s?245,50 kr/)
  })

  it('formats whole numbers with decimals', () => {
    expect(formatSwedishPrice(100)).toBe('100,00 kr')
  })

  it('formats zero', () => {
    expect(formatSwedishPrice(0)).toBe('0,00 kr')
  })
})
