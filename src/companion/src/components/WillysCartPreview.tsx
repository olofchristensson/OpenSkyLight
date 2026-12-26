import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, GhostButton, PrimaryButton, SectionLabel } from './ui'
import { rpc } from '../api/client'
import type { WillysCartPreviewDto, WillysCartItemDto } from '@shared/types'

interface WillysCartPreviewProps {
  preview: WillysCartPreviewDto
  onClose: () => void
  onSuccess?: () => void
}

export function WillysCartPreview({ preview, onClose, onSuccess }: WillysCartPreviewProps) {
  const queryClient = useQueryClient()
  const [items, setItems] = useState<WillysCartItemDto[]>(preview.items)
  const [status, setStatus] = useState<'preview' | 'adding' | 'success' | 'error'>('preview')
  const [errorMessage, setErrorMessage] = useState('')

  const selectedItems = items.filter((i) => i.selected && i.matchedProduct)
  const estimatedTotal = selectedItems.reduce((sum, i) => {
    if (i.matchedProduct) {
      return sum + i.matchedProduct.priceValue * Math.ceil(i.quantity)
    }
    return sum
  }, 0)

  const toggleItem = (index: number) => {
    setItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, selected: !item.selected } : item))
    )
  }

  const selectAlternative = (itemIndex: number, productCode: string) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== itemIndex) return item
        const alt = item.alternativeProducts?.find((p) => p.code === productCode)
        if (!alt) return item
        return {
          ...item,
          matchedProduct: alt,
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
        quantity: Math.ceil(item.quantity)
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
                        Sökt: "{item.searchQuery}" • Antal: {Math.ceil(item.quantity)}
                      </p>
                    </div>
                  </div>

                  {item.matchedProduct ? (
                    <div className="mt-2 p-2 bg-white rounded border border-gray-100">
                      <div className="flex items-center gap-2">
                        {item.matchedProduct.imageUrl && (
                          <img
                            src={item.matchedProduct.imageUrl}
                            alt=""
                            className="w-10 h-10 object-contain"
                          />
                        )}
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
            <p className="text-xl font-bold">{estimatedTotal.toFixed(2)} kr</p>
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
