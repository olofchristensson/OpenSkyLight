/**
 * Swedish Store Cart Export Service
 *
 * Provides modular store-export functionality:
 * 1. Copyable/shareable structured shopping list grouped by aisle (works for every store)
 * 2. Optional pluggable CLI/adapter hooks for Willys/Coop/ICA (requires explicit configuration)
 *
 * Inspired by ErikHellman/food-shopping-agent.
 *
 * IMPORTANT: Cart export ALWAYS requires explicit manual confirmation before
 * sending anything to an external store cart — never auto-ordering.
 */
import { clipboard, safeStorage } from 'electron'
import type { SettingsService } from './settingsService'
import type { GroupedShoppingList, StoreExportConfig, StoreCartPreview } from '@shared/types'
import { AppError } from './errors'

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

export interface StoreAdapter {
  id: string
  name: string
  chainColor: string
  searchProducts(query: string): Promise<{ code: string; name: string; price: string }[]>
  addToCart(productCode: string, quantity: number): Promise<void>
  clearCart(): Promise<void>
}


export function createStoreExportService(settings: SettingsService) {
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
        hasCredentials: !!getSecretValue(`${STORE_CREDS_PREFIX}willys.username`),
        cartExportEnabled: settings.getRaw('storeExport.willys.enabled') === 'true'
      },
      {
        storeId: 'coop',
        hasCredentials: !!getSecretValue(`${STORE_CREDS_PREFIX}coop.email`),
        cartExportEnabled: settings.getRaw('storeExport.coop.enabled') === 'true'
      },
      {
        storeId: 'ica',
        hasCredentials: !!getSecretValue(`${STORE_CREDS_PREFIX}ica.username`),
        cartExportEnabled: settings.getRaw('storeExport.ica.enabled') === 'true'
      },
      {
        storeId: 'hemkop',
        hasCredentials: !!getSecretValue(`${STORE_CREDS_PREFIX}hemkop.username`),
        cartExportEnabled: settings.getRaw('storeExport.hemkop.enabled') === 'true'
      }
    ]
  }

  function setStoreCredentials(
    storeId: string,
    credentials: { username?: string; password?: string; email?: string; storeCode?: string } | null
  ): void {
    const prefix = `${STORE_CREDS_PREFIX}${storeId}`
    if (credentials === null) {
      deleteSecretValue(`${prefix}.username`)
      deleteSecretValue(`${prefix}.password`)
      deleteSecretValue(`${prefix}.email`)
      deleteSecretValue(`${prefix}.storeCode`)
      settings.deleteRaw(`storeExport.${storeId}.enabled`)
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
    executeCartExport
  }
}

export type StoreExportService = ReturnType<typeof createStoreExportService>
