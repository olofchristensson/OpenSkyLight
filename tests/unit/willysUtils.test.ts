import { describe, it, expect } from 'vitest'
import {
  parseDisplayVolume,
  parseIngredientAmount,
  computePackageCount,
  normalizeWillysImageUrl,
  cleanSearchQuery,
  formatSwedishPrice,
  parseFraction,
  parseSwedishIngredient,
  hasImportantModifier,
  scoreProductMatch,
  extractQuantityFromName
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

  describe('handles Willys "ca:" prefix (critical bug fix)', () => {
    it('parses "ca: 1kg" correctly', () => {
      expect(parseDisplayVolume('ca: 1kg')).toEqual({ amount: 1000, unit: 'g' })
    })

    it('parses "ca: 160g" correctly', () => {
      expect(parseDisplayVolume('ca: 160g')).toEqual({ amount: 160, unit: 'g' })
    })

    it('parses "ca: 300g" correctly', () => {
      expect(parseDisplayVolume('ca: 300g')).toEqual({ amount: 300, unit: 'g' })
    })

    it('parses "ca: 125g" correctly', () => {
      expect(parseDisplayVolume('ca: 125g')).toEqual({ amount: 125, unit: 'g' })
    })

    it('parses "ca 500ml" correctly (without colon)', () => {
      expect(parseDisplayVolume('ca 500ml')).toEqual({ amount: 500, unit: 'ml' })
    })

    it('parses "cirka 1 kg" correctly', () => {
      expect(parseDisplayVolume('cirka 1 kg')).toEqual({ amount: 1000, unit: 'g' })
    })
  })

  describe('handles Willys piece count format', () => {
    it('parses "10p" correctly', () => {
      expect(parseDisplayVolume('10p')).toEqual({ amount: 10, unit: 'st' })
    })

    it('parses "6p" correctly', () => {
      expect(parseDisplayVolume('6p')).toEqual({ amount: 6, unit: 'st' })
    })

    it('parses "12p" correctly', () => {
      expect(parseDisplayVolume('12p')).toEqual({ amount: 12, unit: 'st' })
    })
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

  describe('handles Willys "ca:" prefix in product volume', () => {
    it('1200g nötfärs vs "ca: 1kg" = 2', () => {
      expect(computePackageCount(1200, 'g', 'ca: 1kg')).toBe(2)
    })

    it('500g krossade tomater vs "ca: 400g" = 2', () => {
      expect(computePackageCount(500, 'g', 'ca: 400g')).toBe(2)
    })

    it('900g mjölig potatis vs "ca: 1kg" = 1', () => {
      expect(computePackageCount(900, 'g', 'ca: 1kg')).toBe(1)
    })

    it('250g broccoli vs "ca: 300g" = 1', () => {
      expect(computePackageCount(250, 'g', 'ca: 300g')).toBe(1)
    })
  })

  describe('handles large quantity with missing unit (critical bug fix)', () => {
    it('1200 (no unit) vs "ca: 1kg" - heuristically assumes grams = 2', () => {
      expect(computePackageCount(1200, null, 'ca: 1kg')).toBe(2)
    })

    it('900 (no unit) vs "ca: 1kg" - heuristically assumes grams = 1', () => {
      expect(computePackageCount(900, null, 'ca: 1kg')).toBe(1)
    })

    it('500 (no unit) vs "400g" - heuristically assumes grams = 2', () => {
      expect(computePackageCount(500, null, '400g')).toBe(2)
    })

    it('250 (no unit) vs "ca: 300g" - heuristically assumes grams = 1', () => {
      expect(computePackageCount(250, null, 'ca: 300g')).toBe(1)
    })

    it('extracts unit from ingredient name when missing', () => {
      expect(computePackageCount(1200, null, 'ca: 1kg', '1200 g nötfärs')).toBe(2)
    })

    it('extracts unit from ingredient name: 900 g mjölig potatis', () => {
      expect(computePackageCount(900, null, 'ca: 1kg', '900 g mjölig potatis')).toBe(1)
    })

    it('extracts unit from ingredient name: 500 g krossade tomater', () => {
      expect(computePackageCount(500, null, '400g', '500 g krossade tomater')).toBe(2)
    })

    it('never returns absurd values like Antal: 1200 or Antal: 900', () => {
      // Even without ingredient name, large quantities should not become package counts
      expect(computePackageCount(1200, null, 'ca: 1kg')).toBeLessThanOrEqual(20)
      expect(computePackageCount(900, null, 'ca: 1kg')).toBeLessThanOrEqual(20)
      expect(computePackageCount(500, null, '400g')).toBeLessThanOrEqual(20)
    })
  })
})

describe('extractQuantityFromName', () => {
  it('extracts from "1200 g nötfärs"', () => {
    expect(extractQuantityFromName('1200 g nötfärs')).toEqual({ quantity: 1200, unit: 'g' })
  })

  it('extracts from "900 g mjölig potatis"', () => {
    expect(extractQuantityFromName('900 g mjölig potatis')).toEqual({ quantity: 900, unit: 'g' })
  })

  it('extracts from "500 g krossade tomater"', () => {
    expect(extractQuantityFromName('500 g krossade tomater')).toEqual({ quantity: 500, unit: 'g' })
  })

  it('extracts from "250g broccoli" (no space)', () => {
    expect(extractQuantityFromName('250g broccoli')).toEqual({ quantity: 250, unit: 'g' })
  })

  it('extracts from "2 kg potatis"', () => {
    expect(extractQuantityFromName('2 kg potatis')).toEqual({ quantity: 2, unit: 'kg' })
  })

  it('extracts from "500 ml grädde"', () => {
    expect(extractQuantityFromName('500 ml grädde')).toEqual({ quantity: 500, unit: 'ml' })
  })

  it('returns null for "tomater"', () => {
    expect(extractQuantityFromName('tomater')).toBeNull()
  })

  it('returns null for "färsk dill"', () => {
    expect(extractQuantityFromName('färsk dill')).toBeNull()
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

  it('limits to 3 words after filtering', () => {
    // 'ekologisk' and 'svensk' are filtered out as noise words, leaving 'rapsolja kall pressad extra'
    // Then we take first 3 words: 'rapsolja kall pressad'
    expect(cleanSearchQuery('ekologisk svensk rapsolja kall pressad extra')).toBe('rapsolja kall pressad')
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

describe('parseFraction', () => {
  it('parses simple fractions like 1/2, 1/4, 3/4', () => {
    expect(parseFraction('1/2')).toBe(0.5)
    expect(parseFraction('1/4')).toBe(0.25)
    expect(parseFraction('3/4')).toBe(0.75)
    expect(parseFraction('2/3')).toBeCloseTo(0.667, 2)
  })

  it('parses mixed numbers like 1 1/2, 2 3/4', () => {
    expect(parseFraction('1 1/2')).toBe(1.5)
    expect(parseFraction('2 3/4')).toBe(2.75)
    expect(parseFraction('3 1/4')).toBe(3.25)
  })

  it('parses unicode fractions ½, ¼, ¾', () => {
    expect(parseFraction('½')).toBe(0.5)
    expect(parseFraction('¼')).toBe(0.25)
    expect(parseFraction('¾')).toBe(0.75)
    expect(parseFraction('⅓')).toBeCloseTo(0.333, 2)
    expect(parseFraction('⅔')).toBeCloseTo(0.667, 2)
  })

  it('parses unicode mixed numbers like 1½, 2¾', () => {
    expect(parseFraction('1½')).toBe(1.5)
    expect(parseFraction('2¾')).toBe(2.75)
    expect(parseFraction('3¼')).toBe(3.25)
  })

  it('handles whitespace', () => {
    expect(parseFraction(' 1/2 ')).toBe(0.5)
    expect(parseFraction('1 / 2')).toBe(0.5)
  })

  it('returns null for invalid fractions', () => {
    expect(parseFraction('')).toBeNull()
    expect(parseFraction('abc')).toBeNull()
    expect(parseFraction('1/0')).toBeNull()
  })
})

describe('parseSwedishIngredient', () => {
  describe('handles fractions correctly (bug fix: 1/2 rödlök)', () => {
    it('parses "1/2 rödlök" correctly', () => {
      const result = parseSwedishIngredient('1/2 rödlök')
      expect(result.quantity).toBe(0.5)
      expect(result.unit).toBeNull()
      expect(result.name).toBe('rödlök')
    })

    it('parses "1/2 skalet av citron" correctly', () => {
      const result = parseSwedishIngredient('1/2 skalet av citron')
      expect(result.quantity).toBe(0.5)
      expect(result.name).toBe('citron')
    })

    it('parses "½ citron" correctly', () => {
      const result = parseSwedishIngredient('½ citron')
      expect(result.quantity).toBe(0.5)
      expect(result.name).toBe('citron')
    })

    it('parses "1 1/2 dl grädde" correctly', () => {
      const result = parseSwedishIngredient('1 1/2 dl grädde')
      expect(result.quantity).toBe(1.5)
      expect(result.unit).toBe('dl')
      expect(result.name).toBe('grädde')
    })
  })

  describe('handles unit word boundaries (bug fix: stora → st)', () => {
    it('parses "2 stora vitlöksklyftor" without matching st from stora', () => {
      const result = parseSwedishIngredient('2 stora vitlöksklyftor')
      expect(result.quantity).toBe(2)
      expect(result.unit).toBeNull()
      expect(result.name).toBe('vitlöksklyftor')
    })

    it('parses "2 st vitlök" correctly with st unit', () => {
      const result = parseSwedishIngredient('2 st vitlök')
      expect(result.quantity).toBe(2)
      expect(result.unit).toBe('st')
      expect(result.name).toBe('vitlök')
    })

    it('parses "3 gula lökar" without matching g from gula', () => {
      const result = parseSwedishIngredient('3 gula lökar')
      expect(result.quantity).toBe(3)
      expect(result.unit).toBeNull()
      expect(result.name).toBe('lökar')
    })
  })

  describe('handles Swedish qualifiers and alternatives', () => {
    it('parses "färsk eller fryst dill" extracting dill', () => {
      const result = parseSwedishIngredient('färsk eller fryst dill')
      expect(result.name).toBe('dill')
    })

    it('parses "20 g färsk eller fryst dill" correctly', () => {
      const result = parseSwedishIngredient('20 g färsk eller fryst dill')
      expect(result.quantity).toBe(20)
      expect(result.unit).toBe('g')
      expect(result.name).toBe('dill')
    })

    it('parses "1 kruka dill (ca 1 dl hackad)" stripping parenthetical', () => {
      const result = parseSwedishIngredient('1 kruka dill (ca 1 dl hackad)')
      expect(result.quantity).toBe(1)
      expect(result.unit).toBe('kruka')
      expect(result.name).toBe('dill')
    })

    it('parses "saften av 1/2 citron" extracting citron', () => {
      const result = parseSwedishIngredient('saften av 1/2 citron')
      expect(result.name).toBe('citron')
    })
  })

  describe('real Swedish recipe ingredients from screenshots', () => {
    it('parses "500 g krossade tomater"', () => {
      const result = parseSwedishIngredient('500 g krossade tomater')
      expect(result.quantity).toBe(500)
      expect(result.unit).toBe('g')
      expect(result.name).toBe('krossade tomater')
    })

    it('parses "900 g mjölig potatis"', () => {
      const result = parseSwedishIngredient('900 g mjölig potatis')
      expect(result.quantity).toBe(900)
      expect(result.unit).toBe('g')
      expect(result.name).toBe('mjölig potatis')
    })

    it('parses "1 msk paprikapulver"', () => {
      const result = parseSwedishIngredient('1 msk paprikapulver')
      expect(result.quantity).toBe(1)
      expect(result.unit).toBe('msk')
      expect(result.name).toBe('paprikapulver')
    })

    it('parses "4 port ris eller potatis"', () => {
      const result = parseSwedishIngredient('4 port ris eller potatis')
      expect(result.quantity).toBe(4)
      expect(result.unit).toBe('port')
      expect(result.name).toBe('potatis')
    })

    it('parses "3 msk finskuren gräslök (eller persilja valfritt)"', () => {
      const result = parseSwedishIngredient('3 msk finskuren gräslök (eller persilja valfritt)')
      expect(result.quantity).toBe(3)
      expect(result.unit).toBe('msk')
      expect(result.name).toBe('gräslök')
    })
  })
})

describe('cleanSearchQuery - with real bug cases', () => {
  it('properly cleans "1/2 rödlök" without leaving /2 prefix', () => {
    expect(cleanSearchQuery('1/2 rödlök')).toBe('rödlök')
  })

  it('properly cleans "1/2 skalet av citron" to "citron"', () => {
    expect(cleanSearchQuery('1/2 skalet av citron')).toBe('citron')
  })

  it('properly cleans "2 stora vitlöksklyftor" without mangling stora', () => {
    const result = cleanSearchQuery('2 stora vitlöksklyftor')
    expect(result).toBe('vitlöksklyftor')
    expect(result).not.toContain('ora')
  })

  it('preserves "krossade" in "500 g krossade tomater"', () => {
    expect(cleanSearchQuery('500 g krossade tomater')).toBe('krossade tomater')
  })

  it('preserves "mjölig" in "900 g mjölig potatis"', () => {
    expect(cleanSearchQuery('900 g mjölig potatis')).toBe('mjölig potatis')
  })

  it('properly handles "färsk eller fryst dill"', () => {
    expect(cleanSearchQuery('färsk eller fryst dill')).toBe('dill')
  })
})

describe('hasImportantModifier', () => {
  it('detects krossade tomater', () => {
    expect(hasImportantModifier('krossade tomater')).toBe('krossade')
    expect(hasImportantModifier('500 g krossade tomater')).toBe('krossade')
  })

  it('detects rostad lök', () => {
    expect(hasImportantModifier('rostad lök')).toBe('rostad')
  })

  it('detects mjölig potatis', () => {
    expect(hasImportantModifier('mjölig potatis')).toBe('mjölig')
  })

  it('detects fryst/frysta', () => {
    expect(hasImportantModifier('fryst dill')).toBe('fryst')
    expect(hasImportantModifier('frysta ärtor')).toBe('frysta')
  })

  it('returns null for plain ingredients', () => {
    expect(hasImportantModifier('tomater')).toBeNull()
    expect(hasImportantModifier('potatis')).toBeNull()
    expect(hasImportantModifier('lök')).toBeNull()
  })
})

describe('scoreProductMatch', () => {
  it('scores exact phrase matches high', () => {
    const score = scoreProductMatch('krossade tomater', 'Krossade Tomater Mutti')
    expect(score).toBeGreaterThanOrEqual(50)
  })

  it('penalizes fresh produce when looking for canned', () => {
    const freshScore = scoreProductMatch('krossade tomater', 'Tomat Runda Klass 1')
    const cannedScore = scoreProductMatch('krossade tomater', 'Krossade Tomater Mutti')
    expect(cannedScore).toBeGreaterThan(freshScore)
  })

  it('penalizes missing important modifiers', () => {
    const withModifier = scoreProductMatch('rostad lök', 'Rostad Lök')
    const withoutModifier = scoreProductMatch('rostad lök', 'Lök Gul Klass 1')
    expect(withModifier).toBeGreaterThan(withoutModifier)
  })

  it('handles plain ingredients without penalty', () => {
    const score = scoreProductMatch('vitlök', 'Vitlök 3-pack')
    expect(score).toBeGreaterThan(0)
  })

  it('scores multi-word matches higher than single word', () => {
    const multiWord = scoreProductMatch('mjölig potatis', 'Potatis Mjölig')
    const singleWord = scoreProductMatch('mjölig potatis', 'Potatis Fast Klass 1')
    expect(multiWord).toBeGreaterThan(singleWord)
  })
})
