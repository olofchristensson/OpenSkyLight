/**
 * Swedish Store Cart Export Service
 *
 * Provides modular store-export functionality:
 * 1. Copyable/shareable structured shopping list grouped by aisle (works for every store)
 * 2. First-class Willys integration via native TypeScript API client
 * 3. Optional pluggable adapters for Coop/ICA (future)
 *
 * Based on ErikHellman/willys-agent for the Willys API.
 *
 * IMPORTANT: Cart export ALWAYS requires explicit manual confirmation before
 * sending anything to an external store cart — never auto-ordering.
 */
import { clipboard, safeStorage } from 'electron'
import type { SettingsService } from './settingsService'
import type {
  GroupedShoppingList,
  StoreExportConfig,
  StoreCartPreview,
  WillysCartPreviewDto,
  WillysCartItemDto
} from '@shared/types'
import { AppError } from './errors'
import {
  WillysClient,
  searchAndMatchProducts,
  type WillysCart
} from './willysClient'
import { normalizeWillysImageUrl } from '@shared/groceries/willysUtils'

const STORE_CREDS_PREFIX = 'storeExport.'

function encryptSecret(plain: string): string {
  const available = (() => {
    try {
      return safeStorage?.isEncryptionAvailable() ?? false
    } catch {
      return false
    }
  })()
  const buf = available ? safeStorage.encryptString(plain) : Buffer.from(`plain:${plain}`, 'utf8')
  return buf.toString('base64')
}

function decryptSecret(b64: string): string {
  const buf = Buffer.from(b64, 'base64')
  const asString = buf.toString('utf8')
  if (asString.startsWith('plain:')) return asString.slice(6)
  return safeStorage.decryptString(buf)
}


export function createStoreExportService(settings: SettingsService) {
  let willysClient: WillysClient | null = null

  function getSecretValue(key: string): string | null {
    const encrypted = settings.getRaw(key)
    if (!encrypted) return null
    try {
      return decryptSecret(encrypted)
    } catch {
      return null
    }
  }

  function setSecretValue(key: string, value: string): void {
    const encrypted = encryptSecret(value)
    settings.setRaw(key, encrypted)
  }

  function deleteSecretValue(key: string): void {
    settings.deleteRaw(key)
  }

  function getStoreConfigs(): StoreExportConfig[] {
    return [
      {
        storeId: 'willys',
        storeName: 'Willys',
        chainColor: '#e3000b',
        hasCredentials: !!(
          getSecretValue(`${STORE_CREDS_PREFIX}willys.personnummer`) &&
          getSecretValue(`${STORE_CREDS_PREFIX}willys.password`)
        ),
        cartExportEnabled: settings.getRaw('storeExport.willys.enabled') === 'true',
        supportsDirectCart: true
      },
      {
        storeId: 'coop',
        storeName: 'Coop',
        chainColor: '#00a651',
        hasCredentials: !!getSecretValue(`${STORE_CREDS_PREFIX}coop.email`),
        cartExportEnabled: settings.getRaw('storeExport.coop.enabled') === 'true',
        supportsDirectCart: false
      },
      {
        storeId: 'ica',
        storeName: 'ICA',
        chainColor: '#e3000b',
        hasCredentials: !!getSecretValue(`${STORE_CREDS_PREFIX}ica.username`),
        cartExportEnabled: settings.getRaw('storeExport.ica.enabled') === 'true',
        supportsDirectCart: false
      },
      {
        storeId: 'hemkop',
        storeName: 'Hemköp',
        chainColor: '#ffd200',
        hasCredentials: !!getSecretValue(`${STORE_CREDS_PREFIX}hemkop.username`),
        cartExportEnabled: settings.getRaw('storeExport.hemkop.enabled') === 'true',
        supportsDirectCart: false
      }
    ]
  }

  function setWillysCredentials(personnummer: string, password: string): void {
    setSecretValue(`${STORE_CREDS_PREFIX}willys.personnummer`, personnummer)
    setSecretValue(`${STORE_CREDS_PREFIX}willys.password`, password)
    willysClient = null
  }

  function clearWillysCredentials(): void {
    deleteSecretValue(`${STORE_CREDS_PREFIX}willys.personnummer`)
    deleteSecretValue(`${STORE_CREDS_PREFIX}willys.password`)
    settings.deleteRaw('storeExport.willys.enabled')
    willysClient = null
  }

  function getWillysCredentials(): { personnummer: string; password: string } | null {
    const personnummer = getSecretValue(`${STORE_CREDS_PREFIX}willys.personnummer`)
    const password = getSecretValue(`${STORE_CREDS_PREFIX}willys.password`)
    if (!personnummer || !password) return null
    return { personnummer, password }
  }

  async function testWillysLogin(): Promise<{ success: boolean; name?: string; error?: string }> {
    const creds = getWillysCredentials()
    if (!creds) {
      return { success: false, error: 'Inga inloggningsuppgifter sparade' }
    }

    try {
      const testClient = new WillysClient()
      const customer = await testClient.login(creds.personnummer, creds.password)
      await testClient.logout()
      return { success: true, name: `${customer.firstName} ${customer.lastName}` }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Okänt fel'
      return { success: false, error: message }
    }
  }

  async function getWillysClient(): Promise<WillysClient> {
    if (willysClient?.isLoggedIn()) {
      return willysClient
    }

    const creds = getWillysCredentials()
    if (!creds) {
      throw new AppError('NO_CREDENTIALS', 'Willys-inloggning krävs')
    }

    willysClient = new WillysClient()
    await willysClient.login(creds.personnummer, creds.password)
    return willysClient
  }

  function setStoreCredentials(
    storeId: string,
    credentials: { username?: string; password?: string; email?: string; storeCode?: string } | null
  ): void {
    const prefix = `${STORE_CREDS_PREFIX}${storeId}`
    if (credentials === null) {
      if (storeId === 'willys') {
        clearWillysCredentials()
        return
      }
      deleteSecretValue(`${prefix}.username`)
      deleteSecretValue(`${prefix}.password`)
      deleteSecretValue(`${prefix}.email`)
      deleteSecretValue(`${prefix}.storeCode`)
      settings.deleteRaw(`storeExport.${storeId}.enabled`)
      return
    }
    if (storeId === 'willys' && credentials.username && credentials.password) {
      setWillysCredentials(credentials.username, credentials.password)
      return
    }
    if (credentials.username) setSecretValue(`${prefix}.username`, credentials.username)
    if (credentials.password) setSecretValue(`${prefix}.password`, credentials.password)
    if (credentials.email) setSecretValue(`${prefix}.email`, credentials.email)
    if (credentials.storeCode) setSecretValue(`${prefix}.storeCode`, credentials.storeCode)
  }

  function enableStoreExport(storeId: string, enabled: boolean): void {
    const configs = getStoreConfigs()
    const config = configs.find((c) => c.storeId === storeId)
    if (!config) throw new AppError('NOT_FOUND', `Unknown store: ${storeId}`)
    if (enabled && !config.hasCredentials) {
      throw new AppError('NO_CREDENTIALS', `Configure credentials for ${storeId} first`)
    }
    settings.setRaw(`storeExport.${storeId}.enabled`, String(enabled))
  }

  async function prepareWillysCartPreview(
    ingredients: Array<{ name: string; quantity: number; unit: string | null }>
  ): Promise<WillysCartPreviewDto> {
    const client = await getWillysClient()
    const preview = await searchAndMatchProducts(client, ingredients)

    const items: WillysCartItemDto[] = preview.items.map((item) => ({
      ingredientName: item.ingredientName,
      quantity: item.quantity,
      unit: item.unit,
      searchQuery: item.searchQuery,
      selected: item.selected,
      packageCount: item.packageCount,
      matchedProduct: item.matchedProduct
        ? {
            code: item.matchedProduct.code,
            name: item.matchedProduct.name,
            price: item.matchedProduct.price,
            priceValue: item.matchedProduct.priceValue,
            displayVolume: item.matchedProduct.displayVolume,
            manufacturer: item.matchedProduct.manufacturer,
            imageUrl: normalizeWillysImageUrl(item.matchedProduct.image?.url),
            outOfStock: item.matchedProduct.outOfStock,
            savingsAmount: item.matchedProduct.savingsAmount
          }
        : null,
      alternativeProducts: item.alternativeProducts?.map((p) => ({
        code: p.code,
        name: p.name,
        price: p.price,
        priceValue: p.priceValue,
        displayVolume: p.displayVolume,
        manufacturer: p.manufacturer,
        imageUrl: normalizeWillysImageUrl(p.image?.url),
        outOfStock: p.outOfStock,
        savingsAmount: p.savingsAmount
      }))
    }))

    return {
      items,
      unmatchedItems: preview.unmatchedItems,
      estimatedTotal: preview.estimatedTotal,
      totalItems: preview.totalItems,
      requiresConfirmation: true
    }
  }

  async function addToWillysCart(
    items: Array<{ productCode: string; quantity: number }>,
    confirmed: boolean
  ): Promise<{ success: boolean; cart: WillysCart | null; errors: string[] }> {
    if (!confirmed) {
      throw new AppError('NOT_CONFIRMED', 'Explicit confirmation required')
    }

    const errors: string[] = []
    try {
      const client = await getWillysClient()
      const cart = await client.addToCart(
        items.map((i) => ({ code: i.productCode, qty: i.quantity }))
      )
      return { success: true, cart, errors }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Okänt fel'
      errors.push(message)
      return { success: false, cart: null, errors }
    }
  }

  async function getWillysCart(): Promise<WillysCart> {
    const client = await getWillysClient()
    return client.getCart()
  }

  async function clearWillysCart(): Promise<void> {
    const client = await getWillysClient()
    await client.clearCart()
  }

  function formatAsText(list: GroupedShoppingList): string {
    const lines: string[] = []
    lines.push('🛒 INKÖPSLISTA')
    lines.push('=' .repeat(40))
    lines.push('')

    for (const group of list.byAisle) {
      lines.push(`📍 ${group.label}`)
      lines.push('-'.repeat(30))
      for (const item of group.items) {
        const qty = item.quantity > 1 ? `${item.quantity}${item.unit ? ' ' + item.unit : 'x'}` : ''
        const deal = item.matchedDeal ? ` 🏷️ ${item.matchedDeal.priceText}` : ''
        lines.push(`  □ ${item.name}${qty ? ' (' + qty + ')' : ''}${deal}`)
      }
      lines.push('')
    }

    if (list.pantryExcluded > 0) {
      lines.push(`ℹ️ ${list.pantryExcluded} ingredienser uteslutna (finns hemma)`)
    }
    lines.push('')
    lines.push(`Totalt: ${list.totalItems} varor`)

    return lines.join('\n')
  }

  function formatAsMarkdown(list: GroupedShoppingList): string {
    const lines: string[] = []
    lines.push('# 🛒 Inköpslista')
    lines.push('')

    for (const group of list.byAisle) {
      lines.push(`## ${group.label}`)
      for (const item of group.items) {
        const qty = item.quantity > 1 ? ` (${item.quantity}${item.unit ? ' ' + item.unit : ''})` : ''
        const deal = item.matchedDeal ? ` — *${item.matchedDeal.priceText}* 🏷️` : ''
        lines.push(`- [ ] ${item.name}${qty}${deal}`)
      }
      lines.push('')
    }

    if (list.pantryExcluded > 0) {
      lines.push(`> ${list.pantryExcluded} ingredienser uteslutna (finns hemma)`)
      lines.push('')
    }

    lines.push(`**Totalt:** ${list.totalItems} varor`)

    return lines.join('\n')
  }

  function formatAsCsv(list: GroupedShoppingList): string {
    const lines: string[] = []
    lines.push('Avdelning,Vara,Antal,Enhet,Erbjudande')

    for (const group of list.byAisle) {
      for (const item of group.items) {
        const deal = item.matchedDeal ? `${item.matchedDeal.priceText} @ ${item.matchedDeal.storeName}` : ''
        lines.push(`"${group.label}","${item.name}",${item.quantity},"${item.unit ?? ''}","${deal}"`)
      }
    }

    return lines.join('\n')
  }

  function formatAsJson(list: GroupedShoppingList): string {
    const output = {
      generated: new Date().toISOString(),
      totalItems: list.totalItems,
      pantryExcluded: list.pantryExcluded,
      aisles: list.byAisle.map((g) => ({
        name: g.label,
        items: g.items.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unit: i.unit,
          deal: i.matchedDeal
        }))
      }))
    }
    return JSON.stringify(output, null, 2)
  }

  function copyToClipboard(list: GroupedShoppingList, format: 'text' | 'markdown' | 'csv' | 'json'): string {
    let text: string
    switch (format) {
      case 'markdown':
        text = formatAsMarkdown(list)
        break
      case 'csv':
        text = formatAsCsv(list)
        break
      case 'json':
        text = formatAsJson(list)
        break
      default:
        text = formatAsText(list)
    }
    clipboard.writeText(text)
    return text
  }

  function prepareCartPreview(storeId: string, list: GroupedShoppingList): StoreCartPreview {
    const configs = getStoreConfigs()
    const config = configs.find((c) => c.storeId === storeId)
    if (!config) throw new AppError('NOT_FOUND', `Unknown store: ${storeId}`)
    if (!config.cartExportEnabled) {
      throw new AppError('NOT_ENABLED', `Cart export not enabled for ${storeId}`)
    }

    const storeNames: Record<string, string> = {
      willys: 'Willys',
      coop: 'Coop',
      ica: 'ICA',
      hemkop: 'Hemköp'
    }

    const items: StoreCartPreview['items'] = []
    const unmatchedItems: string[] = []

    for (const group of list.byAisle) {
      for (const item of group.items) {
        const searchQuery = item.name.split(' ').slice(0, 3).join(' ')
        items.push({
          name: item.name,
          quantity: Math.ceil(item.quantity),
          searchQuery
        })
      }
    }

    return {
      storeId,
      storeName: storeNames[storeId] ?? storeId,
      items,
      unmatchedItems,
      requiresConfirmation: true
    }
  }

  async function executeCartExport(
    storeId: string,
    _preview: StoreCartPreview,
    confirmed: boolean
  ): Promise<{ success: boolean; added: number; errors: string[] }> {
    if (!confirmed) {
      throw new AppError('NOT_CONFIRMED', 'Cart export requires explicit confirmation')
    }

    const configs = getStoreConfigs()
    const config = configs.find((c) => c.storeId === storeId)
    if (!config || !config.cartExportEnabled || !config.hasCredentials) {
      throw new AppError('NOT_AVAILABLE', `Cart export not available for ${storeId}`)
    }

    return {
      success: false,
      added: 0,
      errors: [
        'Store CLI integration not implemented yet.',
        'Please use the copyable shopping list instead.',
        'Configure CLI tools (willys-cli, coop-cli, hemkop) separately and run them manually.'
      ]
    }
  }

  return {
    getStoreConfigs,
    setStoreCredentials,
    enableStoreExport,
    formatAsText,
    formatAsMarkdown,
    formatAsCsv,
    formatAsJson,
    copyToClipboard,
    prepareCartPreview,
    executeCartExport,
    setWillysCredentials,
    clearWillysCredentials,
    testWillysLogin,
    prepareWillysCartPreview,
    addToWillysCart,
    getWillysCart,
    clearWillysCart
  }
}

export type StoreExportService = ReturnType<typeof createStoreExportService>
