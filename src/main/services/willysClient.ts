/**
 * Native TypeScript Willys API Client
 *
 * Based on ErikHellman/willys-agent, implements direct communication with
 * willys.se/axfood/rest APIs for product search and cart management.
 *
 * No external CLI dependencies - runs directly in Node.js.
 */
import { randomBytes, pbkdf2Sync, createCipheriv } from 'node:crypto'
import { computePackageCount, cleanSearchQuery, scoreProductMatch, parseSwedishIngredient, extractQuantityFromName } from '@shared/groceries/willysUtils'

const WILLYS_BASE_URL = 'https://www.willys.se'
const DEFAULT_STORE_ID = '2110'
const REQUEST_TIMEOUT_MS = 15_000
const USER_AGENT = 'OpenSkyLight/1.0 (Family Calendar)'

export interface WillysCustomer {
  uid: string
  name: string
  firstName: string
  lastName: string
  email: string
  storeId: string
  homeStoreId: string
}

export interface WillysProduct {
  name: string
  code: string
  price: string
  priceValue: number
  priceUnit: string
  comparePrice: string
  comparePriceUnit: string
  displayVolume: string
  manufacturer: string
  image: { url: string } | null
  outOfStock: boolean
  online: boolean
  potentialPromotions: Array<{ description?: string }>
  savingsAmount: string | null
}

export interface WillysSearchResult {
  results: WillysProduct[]
  pagination: {
    pageSize: number
    currentPage: number
    numberOfPages: number
    totalNumberOfResults: number
  }
}

export interface WillysCartProduct {
  code: string
  name: string
  price: string
  priceValue: number
  quantity: number
  totalPrice: string
  manufacturer: string
  displayVolume: string
  comparePrice: string
  image: { url: string } | null
}

export interface WillysCart {
  products: WillysCartProduct[]
  totalPrice: string
  totalItems: number
  totalUnitCount: number
  totalDiscount: string
}

interface EncryptedCredential {
  key: string
  str: string
}

function encryptCredential(plaintext: string): EncryptedCredential {
  const iv = randomBytes(16)
  const salt = randomBytes(16)

  const key =
    Math.random().toString().substring(2, 10) + Math.random().toString().substring(2, 10)

  const derivedKey = pbkdf2Sync(key, salt, 1000, 16, 'sha1')

  const cipher = createCipheriv('aes-128-cbc', derivedKey, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])

  const combined = `${iv.toString('hex')}::${salt.toString('hex')}::${encrypted.toString('base64')}`
  const str = Buffer.from(combined).toString('base64')

  return { key, str }
}

export class WillysClient {
  private cookies = new Map<string, string>()
  private csrfToken: string | null = null
  private _storeId: string = DEFAULT_STORE_ID
  private loggedInCustomer: WillysCustomer | null = null

  constructor(storeId?: string) {
    if (storeId) this._storeId = storeId
  }

  get storeId(): string {
    return this._storeId
  }

  private async request(path: string, options: RequestInit = {}): Promise<Response> {
    const url = path.startsWith('http') ? path : `${WILLYS_BASE_URL}${path}`

    const headers = new Headers(options.headers)
    headers.set('Accept', 'application/json')
    headers.set('User-Agent', USER_AGENT)

    if (this.cookies.size > 0) {
      const cookieStr = Array.from(this.cookies.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ')
      headers.set('Cookie', cookieStr)
    }

    if (options.method && options.method !== 'GET' && this.csrfToken) {
      headers.set('X-CSRF-TOKEN', this.csrfToken)
    }

    const response = await fetch(url, {
      ...options,
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })

    this.parseCookies(response)
    return response
  }

  private parseCookies(response: Response): void {
    const setCookieHeaders = response.headers.getSetCookie?.() ?? []
    for (const header of setCookieHeaders) {
      const parts = header.split(';')[0]
      const eqIdx = parts.indexOf('=')
      if (eqIdx > 0) {
        const name = parts.substring(0, eqIdx).trim()
        const value = parts.substring(eqIdx + 1).trim()
        this.cookies.set(name, value)
      }
    }
  }

  async getCsrfToken(): Promise<string> {
    if (!this.cookies.has('JSESSIONID')) {
      await this.request('/api/config')
    }

    const response = await this.request('/axfood/rest/csrf-token')
    if (!response.ok) {
      throw new Error(`Failed to get CSRF token: ${response.status}`)
    }
    const token = (await response.json()) as string
    this.csrfToken = token
    return token
  }

  async login(personnummer: string, password: string): Promise<WillysCustomer> {
    await this.getCsrfToken()

    const encryptedUsername = encryptCredential(personnummer)
    const encryptedPassword = encryptCredential(password)

    const body = {
      j_username: encryptedUsername.str,
      j_username_key: encryptedUsername.key,
      j_password: encryptedPassword.str,
      j_password_key: encryptedPassword.key,
      j_remember_me: true
    }

    const response = await this.request('/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })

    if (response.status >= 400) {
      const text = await response.text()
      throw new Error(`Login failed: ${response.status} - ${text.substring(0, 200)}`)
    }

    const location = response.headers.get('location')
    if (location) {
      await this.request(location)
    }

    await this.getCsrfToken()

    this.loggedInCustomer = await this.getCustomer()
    return this.loggedInCustomer
  }

  async logout(): Promise<void> {
    await this.request('/logout')
    this.csrfToken = null
    this.loggedInCustomer = null
    this.cookies.clear()
  }

  async getCustomer(): Promise<WillysCustomer> {
    const response = await this.request('/axfood/rest/customer')
    if (!response.ok) {
      throw new Error(`Failed to get customer: ${response.status}`)
    }
    return response.json() as Promise<WillysCustomer>
  }

  isLoggedIn(): boolean {
    return this.loggedInCustomer !== null
  }

  getLoggedInCustomer(): WillysCustomer | null {
    return this.loggedInCustomer
  }

  async search(query: string, page = 0, size = 30): Promise<WillysSearchResult> {
    const params = new URLSearchParams({
      q: query,
      size: size.toString(),
      page: page.toString()
    })
    const response = await this.request(`/search/clean?${params}`)
    if (!response.ok) {
      throw new Error(`Search failed: ${response.status}`)
    }
    return response.json() as Promise<WillysSearchResult>
  }

  async getCart(): Promise<WillysCart> {
    const response = await this.request('/axfood/rest/cart')
    if (!response.ok) {
      throw new Error(`Failed to get cart: ${response.status}`)
    }
    return response.json() as Promise<WillysCart>
  }

  async addToCart(products: Array<{ code: string; qty: number }>): Promise<WillysCart> {
    if (!this.csrfToken) {
      await this.getCsrfToken()
    }

    const body = {
      products: products.map((p) => ({
        productCodePost: p.code,
        qty: p.qty,
        pickUnit: 'pieces',
        hideDiscountToolTip: false,
        noReplacementFlag: false
      }))
    }

    const response = await this.request('/axfood/rest/cart/addProducts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })

    if (!response.ok) {
      const text = await response.text()
      throw new Error(`Add to cart failed: ${response.status} - ${text.substring(0, 200)}`)
    }

    return this.getCart()
  }

  async removeFromCart(productCode: string): Promise<WillysCart> {
    return this.addToCart([{ code: productCode, qty: 0 }])
  }

  async clearCart(): Promise<void> {
    if (!this.csrfToken) {
      await this.getCsrfToken()
    }

    const response = await this.request('/axfood/rest/cart', {
      method: 'DELETE'
    })

    if (!response.ok) {
      throw new Error(`Clear cart failed: ${response.status}`)
    }
  }
}

export interface WillysCartPreviewItem {
  ingredientName: string
  quantity: number
  unit: string | null
  matchedProduct: WillysProduct | null
  searchQuery: string
  selected: boolean
  alternativeProducts?: WillysProduct[]
  /** Calculated number of packages to buy based on ingredient amount vs product size */
  packageCount: number
}

export interface WillysCartPreview {
  items: WillysCartPreviewItem[]
  unmatchedItems: string[]
  estimatedTotal: number
  totalItems: number
}

export async function searchAndMatchProducts(
  client: WillysClient,
  ingredients: Array<{ name: string; quantity: number; unit: string | null }>
): Promise<WillysCartPreview> {
  const items: WillysCartPreviewItem[] = []
  const unmatchedItems: string[] = []
  let estimatedTotal = 0

  for (const ingredient of ingredients) {
    // Parse the ingredient to extract quantity and clean name
    const parsed = parseSwedishIngredient(ingredient.name)

    // Use parsed quantity if the passed quantity is default (1)
    const effectiveQuantity = ingredient.quantity === 1 && parsed.quantity !== 1
      ? parsed.quantity
      : ingredient.quantity
    const effectiveUnit = ingredient.unit ?? parsed.unit

    const searchQuery = cleanSearchQuery(ingredient.name)

    try {
      // Search with more results to find the best match
      const result = await client.search(searchQuery, 0, 10)

      if (result.results.length > 0) {
        // Score all results and sort by score descending
        const scoredResults = result.results.map((product) => ({
          product,
          score: scoreProductMatch(ingredient.name, product.name)
        })).sort((a, b) => b.score - a.score)

        const bestMatch = scoredResults[0].product
        const alternatives = scoredResults.slice(1, 4).map(s => s.product)

        const packageCount = computePackageCount(
          effectiveQuantity,
          effectiveUnit,
          bestMatch.displayVolume,
          ingredient.name
        )

        items.push({
          ingredientName: ingredient.name,
          quantity: effectiveQuantity,
          unit: effectiveUnit,
          matchedProduct: bestMatch,
          searchQuery,
          selected: true,
          alternativeProducts: alternatives,
          packageCount
        })

        estimatedTotal += bestMatch.priceValue * packageCount
      } else {
        items.push({
          ingredientName: ingredient.name,
          quantity: effectiveQuantity,
          unit: effectiveUnit,
          matchedProduct: null,
          searchQuery,
          selected: false,
          packageCount: 1
        })
        unmatchedItems.push(ingredient.name)
      }
    } catch {
      items.push({
        ingredientName: ingredient.name,
        quantity: effectiveQuantity,
        unit: effectiveUnit,
        matchedProduct: null,
        searchQuery,
        selected: false,
        packageCount: 1
      })
      unmatchedItems.push(ingredient.name)
    }
  }

  return {
    items,
    unmatchedItems,
    estimatedTotal,
    totalItems: items.filter((i) => i.selected && i.matchedProduct).length
  }
}

export type WillysClientService = ReturnType<typeof createWillysClientService>

export function createWillysClientService() {
  let client: WillysClient | null = null

  return {
    getClient(): WillysClient {
      if (!client) {
        client = new WillysClient()
      }
      return client
    },

    resetClient(): void {
      client = null
    },

    async testConnection(personnummer: string, password: string): Promise<WillysCustomer> {
      const testClient = new WillysClient()
      return testClient.login(personnummer, password)
    }
  }
}
