import { useState, useCallback } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, GhostButton, PrimaryButton, SectionLabel } from './ui'
import { rpc } from '../api/client'
import type { WillysCartPreviewDto, WillysCartItemDto } from '@shared/types'

interface WillysCartPreviewProps {
  preview: WillysCartPreviewDto
  onClose: () => void
  onSuccess?: () => void
}

function formatSwedishPrice(amount: number): string {
  return new Intl.NumberFormat('sv-SE', {
    style: 'decimal',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount) + ' kr'
}

function parseDisplayVolume(displayVolume: string | null | undefined): { amount: number; unit: 'g' | 'ml' | 'st' | null } | null {
  if (!displayVolume) return null

  // Strip common prefixes: "ca:", "ca ", "c:a", "cirka"
  let normalized = displayVolume.toLowerCase().trim()
  normalized = normalized.replace(/^(ca[:\s]?|c:?a\s*|cirka\s*)/i, '').trim()

  const packMatch = normalized.match(/^(\d+)\s*[-x]?\s*pack$/i)
  if (packMatch) return { amount: parseInt(packMatch[1], 10), unit: 'st' }

  // Handle piece count formats like "10p", "6p" (common Willys format)
  const pMatch = normalized.match(/^(\d+)\s*p$/i)
  if (pMatch) return { amount: parseInt(pMatch[1], 10), unit: 'st' }

  const stMatch = normalized.match(/^([\d.,]+)\s*(st|styck|stycken)$/i)
  if (stMatch) return { amount: parseFloat(stMatch[1].replace(',', '.')), unit: 'st' }

  const weightMatch = normalized.match(/^([\d.,]+)\s*(kg|g|gram)$/i)
  if (weightMatch) {
    const val = parseFloat(weightMatch[1].replace(',', '.'))
    const unit = weightMatch[2].toLowerCase()
    return { amount: unit === 'kg' ? val * 1000 : val, unit: 'g' }
  }

  const volumeMatch = normalized.match(/^([\d.,]+)\s*(l|liter|dl|cl|ml)$/i)
  if (volumeMatch) {
    const val = parseFloat(volumeMatch[1].replace(',', '.'))
    const unit = volumeMatch[2].toLowerCase()
    switch (unit) {
      case 'l':
      case 'liter':
        return { amount: val * 1000, unit: 'ml' }
      case 'dl':
        return { amount: val * 100, unit: 'ml' }
      case 'cl':
        return { amount: val * 10, unit: 'ml' }
      default:
        return { amount: val, unit: 'ml' }
    }
  }

  return null
}

function parseIngredientAmount(quantity: number, unit: string | null): { amount: number; unit: 'g' | 'ml' | 'st' | null } | null {
  if (!quantity || quantity <= 0) return null
  const normalizedUnit = (unit ?? '').toLowerCase().trim()

  if (!normalizedUnit || normalizedUnit === 'st' || normalizedUnit === 'styck' || normalizedUnit === 'stycken') {
    return { amount: quantity, unit: 'st' }
  }

  if (['förp', 'förpackning', 'förpackningar', 'paket', 'burk', 'burkar', 'flaska', 'flaskor', 'påse', 'påsar'].includes(normalizedUnit)) {
    return { amount: quantity, unit: 'st' }
  }

  if (normalizedUnit === 'g' || normalizedUnit === 'gram') return { amount: quantity, unit: 'g' }
  if (normalizedUnit === 'kg' || normalizedUnit === 'kilo') return { amount: quantity * 1000, unit: 'g' }
  if (normalizedUnit === 'ml') return { amount: quantity, unit: 'ml' }
  if (normalizedUnit === 'l' || normalizedUnit === 'liter') return { amount: quantity * 1000, unit: 'ml' }
  if (normalizedUnit === 'dl') return { amount: quantity * 100, unit: 'ml' }
  if (normalizedUnit === 'cl') return { amount: quantity * 10, unit: 'ml' }
  if (normalizedUnit === 'msk' || normalizedUnit === 'matsked') return { amount: quantity * 15, unit: 'ml' }
  if (normalizedUnit === 'tsk' || normalizedUnit === 'tesked') return { amount: quantity * 5, unit: 'ml' }
  if (normalizedUnit === 'krm') return { amount: quantity * 1, unit: 'ml' }

  return null
}

function computePackageCount(quantity: number, unit: string | null, productDisplayVolume: string | null | undefined): number {
  const MIN_PACKAGES = 1
  const MAX_PACKAGES = 20

  const ingredient = parseIngredientAmount(quantity, unit)
  if (!ingredient) {
    if (quantity > MAX_PACKAGES) return MIN_PACKAGES
    return Math.min(Math.max(Math.round(quantity), MIN_PACKAGES), MAX_PACKAGES)
  }

  const product = parseDisplayVolume(productDisplayVolume)
  if (!product || product.amount <= 0) {
    if (ingredient.unit === 'st') {
      return Math.min(Math.max(Math.round(ingredient.amount), MIN_PACKAGES), MAX_PACKAGES)
    }
    return MIN_PACKAGES
  }

  if (ingredient.unit === 'st' && product.unit === 'st') {
    const needed = Math.ceil(ingredient.amount / product.amount)
    return Math.min(Math.max(needed, MIN_PACKAGES), MAX_PACKAGES)
  }

  if (ingredient.unit === product.unit) {
    const needed = Math.ceil(ingredient.amount / product.amount)
    return Math.min(Math.max(needed, MIN_PACKAGES), MAX_PACKAGES)
  }

  return MIN_PACKAGES
}

function ProductImage({ url, alt }: { url: string | null; alt: string }) {
  const [error, setError] = useState(false)

  if (!url || error) {
    return (
      <div className="w-10 h-10 flex items-center justify-center bg-gray-100 rounded text-gray-400 text-lg">
        🛒
      </div>
    )
  }

  return (
    <img
      src={url}
      alt={alt}
      className="w-10 h-10 object-contain"
      onError={() => setError(true)}
    />
  )
}

interface ItemWithPackageCount extends WillysCartItemDto {
  currentPackageCount: number
}

export function WillysCartPreview({ preview, onClose, onSuccess }: WillysCartPreviewProps) {
  const queryClient = useQueryClient()
  const [items, setItems] = useState<ItemWithPackageCount[]>(() =>
    preview.items.map((item) => ({
      ...item,
      currentPackageCount: item.packageCount
    }))
  )
  const [status, setStatus] = useState<'preview' | 'adding' | 'success' | 'error'>('preview')
  const [errorMessage, setErrorMessage] = useState('')

  const selectedItems = items.filter((i) => i.selected && i.matchedProduct)
  const estimatedTotal = selectedItems.reduce((sum, i) => {
    if (i.matchedProduct) {
      return sum + i.matchedProduct.priceValue * i.currentPackageCount
    }
    return sum
  }, 0)

  const toggleItem = (index: number) => {
    setItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, selected: !item.selected } : item))
    )
  }

  const adjustQuantity = useCallback((index: number, delta: number) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item
        const newCount = Math.min(Math.max(item.currentPackageCount + delta, 1), 99)
        return { ...item, currentPackageCount: newCount }
      })
    )
  }, [])

  const selectAlternative = (itemIndex: number, productCode: string) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== itemIndex) return item
        const alt = item.alternativeProducts?.find((p) => p.code === productCode)
        if (!alt) return item

        const newPackageCount = computePackageCount(
          item.quantity,
          item.unit,
          alt.displayVolume
        )

        return {
          ...item,
          matchedProduct: alt,
          currentPackageCount: newPackageCount,
          alternativeProducts: [
            ...(item.matchedProduct ? [item.matchedProduct] : []),
            ...(item.alternativeProducts?.filter((p) => p.code !== productCode) ?? [])
          ]
        }
      })
    )
  }

  const addToCart = useMutation({
    mutationFn: async () => {
      setStatus('adding')
      const toAdd = selectedItems.map((item) => ({
        productCode: item.matchedProduct!.code,
        quantity: item.currentPackageCount
      }))
      return rpc('willys:addToCart', { items: toAdd, confirmed: true })
    },
    onSuccess: (result) => {
      if (result.success) {
        setStatus('success')
        queryClient.invalidateQueries({ queryKey: ['willysCart'] })
        onSuccess?.()
      } else {
        setStatus('error')
        setErrorMessage(result.errors.join(', ') || 'Något gick fel')
      }
    },
    onError: (err) => {
      setStatus('error')
      setErrorMessage(err instanceof Error ? err.message : 'Okänt fel')
    }
  })

  if (status === 'success') {
    return (
      <Card>
        <div className="p-6 text-center space-y-4">
          <div className="text-4xl">✓</div>
          <h2 className="text-xl font-semibold text-green-600">
            Tillagt i Willys-varukorgen!
          </h2>
          <p className="text-gray-600">
            {selectedItems.length} varor har lagts till i din varukorg på willys.se
          </p>
          <PrimaryButton onClick={onClose}>Stäng</PrimaryButton>
        </div>
      </Card>
    )
  }

  return (
    <Card>
      <div className="p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-bold"
              style={{ backgroundColor: '#e3000b' }}
            >
              W
            </div>
            <div>
              <SectionLabel>Willys-varukorg</SectionLabel>
              <p className="text-sm text-gray-500">
                {selectedItems.length} av {items.length} varor valda
              </p>
              <p className="text-xs text-gray-400">
                Uppskattat pris: {formatSwedishPrice(estimatedTotal)}
              </p>
            </div>
          </div>
          <GhostButton onClick={onClose}>✕</GhostButton>
        </div>

        <div className="max-h-96 overflow-y-auto space-y-2">
          {items.map((item, index) => (
            <div
              key={index}
              className={`p-3 rounded-lg border ${item.selected && item.matchedProduct ? 'border-green-200 bg-green-50' : item.matchedProduct ? 'border-gray-200 bg-gray-50' : 'border-orange-200 bg-orange-50'}`}
            >
              <div className="flex items-start gap-3">
                {item.matchedProduct && (
                  <input
                    type="checkbox"
                    checked={item.selected}
                    onChange={() => toggleItem(index)}
                    className="mt-1"
                  />
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium text-sm truncate">{item.ingredientName}</p>
                      <p className="text-xs text-gray-500">
                        Recept: {item.quantity}{item.unit ? ` ${item.unit}` : ' st'}
                      </p>
                    </div>
                  </div>

                  {item.matchedProduct ? (
                    <div className="mt-2 p-2 bg-white rounded border border-gray-100">
                      <div className="flex items-center gap-2">
                        <ProductImage
                          url={item.matchedProduct.imageUrl}
                          alt={item.matchedProduct.name}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">
                            {item.matchedProduct.name}
                          </p>
                          <p className="text-xs text-gray-500">
                            {item.matchedProduct.manufacturer} • {item.matchedProduct.displayVolume}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold text-sm">{item.matchedProduct.price}</p>
                          {item.matchedProduct.savingsAmount && (
                            <p className="text-xs text-green-600">
                              Spara {item.matchedProduct.savingsAmount}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2">
                        <span className="text-xs text-gray-500">Antal paket:</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => adjustQuantity(index, -1)}
                            disabled={item.currentPackageCount <= 1}
                            className="w-7 h-7 rounded-full bg-gray-100 hover:bg-gray-200 disabled:opacity-30 flex items-center justify-center text-sm font-bold"
                            aria-label="Minska antal"
                          >
                            −
                          </button>
                          <span className="min-w-[2rem] text-center font-semibold text-sm">
                            {item.currentPackageCount}
                          </span>
                          <button
                            type="button"
                            onClick={() => adjustQuantity(index, 1)}
                            disabled={item.currentPackageCount >= 99}
                            className="w-7 h-7 rounded-full bg-gray-100 hover:bg-gray-200 disabled:opacity-30 flex items-center justify-center text-sm font-bold"
                            aria-label="Öka antal"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      {item.alternativeProducts && item.alternativeProducts.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-gray-100">
                          <p className="text-xs text-gray-500 mb-1">Alternativ:</p>
                          <div className="flex flex-wrap gap-1">
                            {item.alternativeProducts.slice(0, 3).map((alt) => (
                              <button
                                key={alt.code}
                                onClick={() => selectAlternative(index, alt.code)}
                                className="text-xs px-2 py-1 bg-gray-100 hover:bg-gray-200 rounded truncate max-w-[150px]"
                                title={`${alt.name} - ${alt.price}`}
                              >
                                {alt.name.slice(0, 20)}... {alt.price}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-2 p-2 bg-orange-100 rounded text-sm text-orange-800">
                      Ingen matchning hittades på Willys
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {preview.unmatchedItems.length > 0 && (
          <div className="p-3 bg-orange-50 rounded-lg">
            <p className="text-sm text-orange-800">
              <strong>{preview.unmatchedItems.length} varor</strong> kunde inte matchas
              automatiskt och ingår inte i varukorgen.
            </p>
          </div>
        )}

        <div className="flex items-center justify-between pt-4 border-t">
          <div>
            <p className="text-sm text-gray-500">Uppskattat pris:</p>
            <p className="text-xl font-bold">{formatSwedishPrice(estimatedTotal)}</p>
          </div>
          <div className="flex gap-2">
            <GhostButton onClick={onClose}>Avbryt</GhostButton>
            <PrimaryButton
              onClick={() => addToCart.mutate()}
              disabled={selectedItems.length === 0 || status === 'adding'}
            >
              {status === 'adding' ? 'Lägger till...' : `Lägg i Willys-varukorgen (${selectedItems.length})`}
            </PrimaryButton>
          </div>
        </div>

        {status === 'error' && (
          <div className="p-3 bg-red-50 rounded-lg text-sm text-red-800">{errorMessage}</div>
        )}
      </div>
    </Card>
  )
}
