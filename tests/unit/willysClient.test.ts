import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { WillysClient, searchAndMatchProducts } from '../../src/main/services/willysClient'

const mockFetch = vi.fn()
global.fetch = mockFetch

describe('WillysClient', () => {
  let client: WillysClient

  beforeEach(() => {
    client = new WillysClient()
    mockFetch.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('getCsrfToken', () => {
    it('fetches CSRF token from Willys API', async () => {
      mockFetch
        .mockResolvedValueOnce(createMockResponse({}, { 'set-cookie': ['JSESSIONID=abc123'] }))
        .mockResolvedValueOnce(createMockResponse('"csrf-token-value"'))

      const token = await client.getCsrfToken()

      expect(token).toBe('csrf-token-value')
      expect(mockFetch).toHaveBeenCalledTimes(2)
      expect(mockFetch.mock.calls[0][0]).toBe('https://www.willys.se/api/config')
      expect(mockFetch.mock.calls[1][0]).toBe('https://www.willys.se/axfood/rest/csrf-token')
    })
  })

  describe('login', () => {
    it('authenticates with encrypted credentials', async () => {
      mockFetch
        .mockResolvedValueOnce(createMockResponse({}, { 'set-cookie': ['JSESSIONID=abc123'] }))
        .mockResolvedValueOnce(createMockResponse('"csrf-token"'))
        .mockResolvedValueOnce(createMockResponse({}, {}, 200))
        .mockResolvedValueOnce(createMockResponse('"new-csrf-token"'))
        .mockResolvedValueOnce(
          createMockResponse({
            uid: 'user123',
            name: 'Test User',
            firstName: 'Test',
            lastName: 'User',
            email: 'test@example.com',
            storeId: '2110',
            homeStoreId: '2110'
          })
        )

      const customer = await client.login('198001011234', 'password123')

      expect(customer.firstName).toBe('Test')
      expect(customer.lastName).toBe('User')
      expect(client.isLoggedIn()).toBe(true)
    })

    it('throws on login failure', async () => {
      mockFetch
        .mockResolvedValueOnce(createMockResponse({}, { 'set-cookie': ['JSESSIONID=abc123'] }))
        .mockResolvedValueOnce(createMockResponse('"csrf-token"'))
        .mockResolvedValueOnce(createMockResponse('Invalid credentials', {}, 401))

      await expect(client.login('198001011234', 'wrongpassword')).rejects.toThrow('Login failed')
    })
  })

  describe('search', () => {
    it('searches for products by query', async () => {
      mockFetch.mockResolvedValueOnce(
        createMockResponse({
          results: [
            {
              name: 'Mjölk 3%',
              code: 'PROD001',
              price: '15,90 kr',
              priceValue: 15.9,
              priceUnit: '/st',
              comparePrice: '15,90 kr/l',
              comparePriceUnit: '/l',
              displayVolume: '1 l',
              manufacturer: 'Arla',
              image: { url: 'https://example.com/milk.jpg' },
              outOfStock: false,
              online: true,
              potentialPromotions: [],
              savingsAmount: null
            }
          ],
          pagination: {
            pageSize: 30,
            currentPage: 0,
            numberOfPages: 1,
            totalNumberOfResults: 1
          }
        })
      )

      const result = await client.search('mjölk')

      expect(result.results).toHaveLength(1)
      expect(result.results[0].name).toBe('Mjölk 3%')
      expect(result.results[0].code).toBe('PROD001')
      expect(mockFetch).toHaveBeenCalledWith(
        'https://www.willys.se/search/clean?q=mj%C3%B6lk&size=30&page=0',
        expect.any(Object)
      )
    })
  })

  describe('addToCart', () => {
    it('adds products to cart', async () => {
      mockFetch
        .mockResolvedValueOnce(createMockResponse({}, { 'set-cookie': ['JSESSIONID=abc123'] }))
        .mockResolvedValueOnce(createMockResponse('"csrf-token"'))
        .mockResolvedValueOnce(createMockResponse({}))
        .mockResolvedValueOnce(
          createMockResponse({
            products: [{ code: 'PROD001', name: 'Mjölk', quantity: 2, totalPrice: '31,80 kr' }],
            totalPrice: '31,80 kr',
            totalItems: 1,
            totalUnitCount: 2,
            totalDiscount: '0 kr'
          })
        )

      const cart = await client.addToCart([{ code: 'PROD001', qty: 2 }])

      expect(cart.totalItems).toBe(1)
      expect(cart.totalPrice).toBe('31,80 kr')
      expect(cart.products[0].code).toBe('PROD001')
    })

    it('sends correct request body format', async () => {
      mockFetch
        .mockResolvedValueOnce(createMockResponse({}, { 'set-cookie': ['JSESSIONID=abc123'] }))
        .mockResolvedValueOnce(createMockResponse('"csrf-token"'))
        .mockResolvedValueOnce(createMockResponse({}))
        .mockResolvedValueOnce(createMockResponse({ products: [], totalPrice: '0 kr', totalItems: 0, totalUnitCount: 0, totalDiscount: '0 kr' }))

      await client.addToCart([{ code: 'ABC123', qty: 3 }])

      const addCall = mockFetch.mock.calls[2]
      const body = JSON.parse(addCall[1].body)
      expect(body.products[0]).toEqual({
        productCodePost: 'ABC123',
        qty: 3,
        pickUnit: 'pieces',
        hideDiscountToolTip: false,
        noReplacementFlag: false
      })
    })
  })

  describe('getCart', () => {
    it('retrieves current cart', async () => {
      mockFetch.mockResolvedValueOnce(
        createMockResponse({
          products: [
            { code: 'PROD001', name: 'Test Product', quantity: 1, totalPrice: '10 kr' }
          ],
          totalPrice: '10 kr',
          totalItems: 1,
          totalUnitCount: 1,
          totalDiscount: '0 kr'
        })
      )

      const cart = await client.getCart()

      expect(cart.totalItems).toBe(1)
      expect(cart.products[0].name).toBe('Test Product')
    })
  })

  describe('clearCart', () => {
    it('clears the cart with DELETE request', async () => {
      mockFetch
        .mockResolvedValueOnce(createMockResponse({}, { 'set-cookie': ['JSESSIONID=abc123'] }))
        .mockResolvedValueOnce(createMockResponse('"csrf-token"'))
        .mockResolvedValueOnce(createMockResponse({}, {}, 200))

      await client.clearCart()

      const deleteCall = mockFetch.mock.calls[2]
      expect(deleteCall[0]).toBe('https://www.willys.se/axfood/rest/cart')
      expect(deleteCall[1].method).toBe('DELETE')
    })
  })
})

describe('searchAndMatchProducts', () => {
  let client: WillysClient

  beforeEach(() => {
    client = new WillysClient()
    mockFetch.mockReset()
  })

  it('matches ingredients to Willys products', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('q=mj%C3%B6lk')) {
        return Promise.resolve(
          createMockResponse({
            results: [
              {
                name: 'Mjölk 3%',
                code: 'MILK001',
                price: '15,90 kr',
                priceValue: 15.9,
                displayVolume: '1 l',
                manufacturer: 'Arla',
                image: null,
                outOfStock: false,
                potentialPromotions: [],
                savingsAmount: null
              }
            ],
            pagination: { pageSize: 5, currentPage: 0, numberOfPages: 1, totalNumberOfResults: 1 }
          })
        )
      }
      if (url.includes('q=sm%C3%B6r')) {
        return Promise.resolve(
          createMockResponse({
            results: [
              {
                name: 'Smör Normalsaltat',
                code: 'BUTTER001',
                price: '45,90 kr',
                priceValue: 45.9,
                displayVolume: '500 g',
                manufacturer: 'Bregott',
                image: null,
                outOfStock: false,
                potentialPromotions: [],
                savingsAmount: null
              }
            ],
            pagination: { pageSize: 5, currentPage: 0, numberOfPages: 1, totalNumberOfResults: 1 }
          })
        )
      }
      return Promise.resolve(createMockResponse({ results: [], pagination: { totalNumberOfResults: 0 } }))
    })

    const preview = await searchAndMatchProducts(client, [
      { name: 'Mjölk', quantity: 2, unit: 'l' },
      { name: 'Smör', quantity: 1, unit: 'paket' }
    ])

    expect(preview.items).toHaveLength(2)
    expect(preview.items[0].matchedProduct?.code).toBe('MILK001')
    expect(preview.items[1].matchedProduct?.code).toBe('BUTTER001')
    expect(preview.unmatchedItems).toHaveLength(0)
    expect(preview.totalItems).toBe(2)
  })

  it('handles unmatched ingredients', async () => {
    mockFetch.mockResolvedValue(
      createMockResponse({
        results: [],
        pagination: { pageSize: 5, currentPage: 0, numberOfPages: 0, totalNumberOfResults: 0 }
      })
    )

    const preview = await searchAndMatchProducts(client, [
      { name: 'Exotic Ingredient', quantity: 1, unit: null }
    ])

    expect(preview.items[0].matchedProduct).toBeNull()
    expect(preview.items[0].selected).toBe(false)
    expect(preview.unmatchedItems).toContain('Exotic Ingredient')
  })

  it('provides alternative products', async () => {
    mockFetch.mockResolvedValue(
      createMockResponse({
        results: [
          { name: 'Mjölk 3%', code: 'MILK001', price: '15,90 kr', priceValue: 15.9, displayVolume: '1 l', manufacturer: 'Arla', image: null, outOfStock: false, potentialPromotions: [], savingsAmount: null },
          { name: 'Mjölk Eko 3%', code: 'MILK002', price: '22,90 kr', priceValue: 22.9, displayVolume: '1 l', manufacturer: 'Arla', image: null, outOfStock: false, potentialPromotions: [], savingsAmount: null },
          { name: 'Lättmjölk 0.5%', code: 'MILK003', price: '14,90 kr', priceValue: 14.9, displayVolume: '1 l', manufacturer: 'Arla', image: null, outOfStock: false, potentialPromotions: [], savingsAmount: null }
        ],
        pagination: { pageSize: 5, currentPage: 0, numberOfPages: 1, totalNumberOfResults: 3 }
      })
    )

    const preview = await searchAndMatchProducts(client, [{ name: 'Mjölk', quantity: 1, unit: 'l' }])

    expect(preview.items[0].matchedProduct?.code).toBe('MILK001')
    expect(preview.items[0].alternativeProducts).toHaveLength(2)
    expect(preview.items[0].alternativeProducts?.[0].code).toBe('MILK002')
  })

  it('calculates estimated total using package count', async () => {
    mockFetch.mockResolvedValue(
      createMockResponse({
        results: [
          { name: 'Mjölk', code: 'MILK001', price: '15,90 kr', priceValue: 15.9, displayVolume: '1 l', manufacturer: 'Arla', image: null, outOfStock: false, potentialPromotions: [], savingsAmount: null }
        ],
        pagination: { pageSize: 5, currentPage: 0, numberOfPages: 1, totalNumberOfResults: 1 }
      })
    )

    const preview = await searchAndMatchProducts(client, [
      { name: 'Mjölk', quantity: 3, unit: 'l' }
    ])

    expect(preview.items[0].packageCount).toBe(3)
    expect(preview.estimatedTotal).toBe(15.9 * 3)
  })

  it('computes package count based on ingredient vs product size', async () => {
    mockFetch.mockResolvedValue(
      createMockResponse({
        results: [
          { name: 'Köttfärs', code: 'BEEF001', price: '89,90 kr', priceValue: 89.9, displayVolume: '500 g', manufacturer: 'Scan', image: null, outOfStock: false, potentialPromotions: [], savingsAmount: null }
        ],
        pagination: { pageSize: 5, currentPage: 0, numberOfPages: 1, totalNumberOfResults: 1 }
      })
    )

    const preview = await searchAndMatchProducts(client, [
      { name: 'köttfärs', quantity: 800, unit: 'g' }
    ])

    expect(preview.items[0].packageCount).toBe(2)
    expect(preview.estimatedTotal).toBe(89.9 * 2)
  })

  it('defaults package count to 1 for incompatible units', async () => {
    mockFetch.mockResolvedValue(
      createMockResponse({
        results: [
          { name: 'Senap', code: 'MUSTARD001', price: '13,50 kr', priceValue: 13.5, displayVolume: '220 g', manufacturer: 'Slotts', image: null, outOfStock: false, potentialPromotions: [], savingsAmount: null }
        ],
        pagination: { pageSize: 5, currentPage: 0, numberOfPages: 1, totalNumberOfResults: 1 }
      })
    )

    const preview = await searchAndMatchProducts(client, [
      { name: 'senap', quantity: 2, unit: 'msk' }
    ])

    expect(preview.items[0].packageCount).toBe(1)
    expect(preview.estimatedTotal).toBe(13.5)
  })

  it('clamps package count to prevent absurd totals', async () => {
    mockFetch.mockResolvedValue(
      createMockResponse({
        results: [
          { name: 'Sardeller', code: 'FISH001', price: '32,90 kr', priceValue: 32.9, displayVolume: '80 g', manufacturer: 'Zeta', image: null, outOfStock: false, potentialPromotions: [], savingsAmount: null }
        ],
        pagination: { pageSize: 5, currentPage: 0, numberOfPages: 1, totalNumberOfResults: 1 }
      })
    )

    const preview = await searchAndMatchProducts(client, [
      { name: 'sardeller', quantity: 500, unit: 'g' }
    ])

    expect(preview.items[0].packageCount).toBe(7)
    expect(preview.estimatedTotal).toBeLessThan(300)
  })
})

function createMockResponse(
  body: unknown,
  headers: Record<string, string | string[]> = {},
  status = 200
): Response {
  const headersMap = new Map<string, string>()
  for (const [key, value] of Object.entries(headers)) {
    if (Array.isArray(value)) {
      headersMap.set(key.toLowerCase(), value[0])
    } else {
      headersMap.set(key.toLowerCase(), value)
    }
  }

  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => headersMap.get(name.toLowerCase()) ?? null,
      getSetCookie: () => {
        const cookies = headers['set-cookie']
        return Array.isArray(cookies) ? cookies : cookies ? [cookies] : []
      }
    },
    json: () => Promise.resolve(typeof body === 'string' ? JSON.parse(body) : body),
    text: () => Promise.resolve(typeof body === 'string' ? body : JSON.stringify(body))
  } as unknown as Response
}
