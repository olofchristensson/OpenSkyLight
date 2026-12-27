import { useEffect, useMemo, useRef, useState } from 'react'
import type { GroceryOffer, PantryItemDto, ReceiptScanDto, ReceiptScanResultDto, ShoppingItemDto, RecipeDealScore, WillysCartPreviewDto } from '@shared/types'
import type { ParsedReceiptItem } from '@shared/groceries/receiptParse'
import { normalizeItemName, parseSpokenItem } from '@shared/groceries/normalize'
import { parseVoiceCommand, type VoiceCommand } from '@shared/groceries/voice'
import { frysSearchUrl } from '@shared/groceries/frys'
import { matchIngredientToOffer } from '@shared/groceries/swedishDeals'
import { SWEDISH_CHAINS } from '@shared/types'
import { useGroceries, useGroceriesMutations, useReceipts, useSettings, useDealsOffers, useDealsState, useDealsCategories, useMatchedRecipes, useStoreExportConfigs, useWillysMutations, useRecipes } from '../../api/hooks'
import { ipcInvoke } from '../../api/client'
import { useToasts } from '../../stores/toastStore'
import { useUi, type GroceriesTab } from '../../stores/uiStore'
import { BigButton, Dialog, FieldLabel, IconButton, SegmentedControl } from '../../components/ui'
import { OskInput } from '../../components/Osk'
import {
  CameraIcon,
  CheckIcon,
  MicIcon,
  MinusIcon,
  PencilIcon,
  PlusIcon,
  ReceiptIcon,
  SearchIcon,
  TrashIcon,
  XIcon,
  CartIcon,
  TagIcon
} from '../../components/icons'
import { createVoiceController } from '../../lib/voice'
import { local } from '../../lib/format'

function formatQty(q: number): string {
  return Number.isInteger(q) ? String(q) : String(Math.round(q * 100) / 100)
}

function itemLabel(name: string, quantity: number, unit: string | null): string {
  return `${formatQty(quantity)}${unit ? ` ${unit}` : ''} ${name}`.trim()
}

/** Downscale any image blob to a JPEG base64 payload (no data: prefix) for IPC/upload. */
async function imageBlobToBase64(blob: Blob, maxDim = 1800): Promise<string> {
  const bitmap = await createImageBitmap(blob)
  try {
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas unavailable')
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]
  } finally {
    bitmap.close()
  }
}

function CameraModal({ onCapture, onClose }: { onCapture: (base64: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [cameraError, setCameraError] = useState(false)

  useEffect(() => {
    let stream: MediaStream | null = null
    let cancelled = false
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop())
          return
        }
        stream = s
        if (videoRef.current) videoRef.current.srcObject = s
      })
      .catch(() => setCameraError(true))
    return () => {
      cancelled = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  const capture = (): void => {
    const video = videoRef.current
    if (!video || !video.videoWidth) return
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1800 / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    onCapture(canvas.toDataURL('image/jpeg', 0.85).split(',')[1])
  }

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0]
    if (!file) return
    onCapture(await imageBlobToBase64(file))
  }

  return (
    <Dialog open onClose={onClose} title="Scan receipt">
      <div className="flex flex-col gap-3">
        {cameraError ? (
          <p className="text-base font-semibold text-ink-soft">No camera on this device — pick a photo of the receipt instead.</p>
        ) : (
          <video ref={videoRef} autoPlay playsInline muted className="max-h-[45vh] w-full rounded-2xl bg-ink/80 object-contain" />
        )}
        <div className="flex gap-3">
          {!cameraError && (
            <BigButton onClick={capture} className="flex-1">
              <span className="flex items-center justify-center gap-2">
                <CameraIcon size={22} /> Capture
              </span>
            </BigButton>
          )}
          <label className="pressable flex min-h-14 flex-1 cursor-pointer items-center justify-center rounded-2xl bg-paper-deep px-6 text-lg font-bold text-ink hover:bg-line">
            <input type="file" accept="image/*" className="hidden" onChange={onFile} />
            Pick photo…
          </label>
        </div>
        <BigButton variant="ghost" onClick={onClose}>
          Cancel
        </BigButton>
      </div>
    </Dialog>
  )
}

function OrderTab({
  shopping,
  lowStock,
  storeBaseUrl,
  onScan,
  itemDeals,
  willysEnabled,
  onOpenWillys
}: {
  shopping: ShoppingItemDto[]
  lowStock: PantryItemDto[]
  storeBaseUrl: string
  onScan: () => void
  itemDeals: Map<string, GroceryOffer>
  willysEnabled: boolean
  onOpenWillys: () => void
}) {
  const mutations = useGroceriesMutations()
  const pushToast = useToasts((s) => s.push)
  const [text, setText] = useState('')

  const add = (): void => {
    const t = text.trim()
    if (!t) return
    const q = parseSpokenItem(t)
    mutations.shoppingAdd.mutate({ name: q.rest, quantity: q.quantity, unit: q.unit }, { onSuccess: () => setText('') })
  }

  const unchecked = shopping.filter((i) => !i.checked)
  const checked = shopping.filter((i) => i.checked)
  const copy = (format: 'text' | 'csv'): void => {
    mutations.copyList.mutate(format, {
      onSuccess: () => pushToast(`Copied ${unchecked.length} item${unchecked.length === 1 ? '' : 's'} as ${format.toUpperCase()}`)
    })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
      <div className="flex flex-wrap items-center gap-2">
        <BigButton
          onClick={() =>
            mutations.addLowStock.mutate(undefined, {
              onSuccess: (res) => pushToast(res.added > 0 ? `Added ${res.added} low-stock item${res.added === 1 ? '' : 's'} to the order` : 'Nothing low right now')
            })
          }
        >
          Add low stock{lowStock.length > 0 ? ` (${lowStock.length})` : ''}
        </BigButton>
        <BigButton variant="ghost" onClick={() => copy('text')}>
          Copy list
        </BigButton>
        <BigButton variant="ghost" onClick={() => copy('csv')}>
          Copy CSV
        </BigButton>
        <BigButton variant="ghost" onClick={() => mutations.openFrys.mutate(undefined)}>
          <span className="flex items-center gap-2">
            <SearchIcon size={20} /> Open store
          </span>
        </BigButton>
        <BigButton variant="ghost" onClick={onScan}>
          <span className="flex items-center gap-2">
            <ReceiptIcon size={20} /> Scan receipt
          </span>
        </BigButton>
        {willysEnabled && unchecked.length > 0 && (
          <BigButton variant="ghost" onClick={onOpenWillys}>
            <span className="flex items-center gap-2">
              <CartIcon size={20} /> Skicka till Willys
            </span>
          </BigButton>
        )}
        {checked.length > 0 && (
          <BigButton variant="ghost" onClick={() => mutations.shoppingClear.mutate(undefined)}>
            Clear {checked.length} done
          </BigButton>
        )}
      </div>

      {lowStock.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-ember-soft/60 px-3 py-2">
          <span className="text-sm font-extrabold text-ember-deep">LOW:</span>
          {lowStock.map((p) => (
            <span key={p.id} className="rounded-full bg-card px-2.5 py-1 text-sm font-bold text-ink-soft shadow-card">
              {p.name} ({formatQty(p.quantity)}
              {p.unit ? ` ${p.unit}` : ''})
            </span>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2">
        <OskInput value={text} onChange={setText} placeholder="Add to the order — e.g. “2 gallons milk”…" className="min-h-12 text-base" />
        <button
          type="button"
          onClick={add}
          disabled={!text.trim()}
          className="pressable flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ember text-white disabled:opacity-30"
          aria-label="Add to order"
        >
          <PlusIcon size={22} />
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        {unchecked.map((item) => (
          <ShoppingRow key={item.id} item={item} storeBaseUrl={storeBaseUrl} deal={itemDeals.get(item.id)} />
        ))}
        {unchecked.length === 0 && (
          <p className="px-1 py-3 text-base font-semibold text-ink-faint">
            The order is empty — add items above, by voice (“add eggs”), or from low stock.
          </p>
        )}
        {checked.map((item) => (
          <ShoppingRow key={item.id} item={item} storeBaseUrl={storeBaseUrl} deal={itemDeals.get(item.id)} />
        ))}
      </div>
    </div>
  )
}

function ShoppingRow({ item, storeBaseUrl, deal }: { item: ShoppingItemDto; storeBaseUrl: string; deal?: GroceryOffer }) {
  const mutations = useGroceriesMutations()
  return (
    <div className="group flex items-center gap-2.5 rounded-2xl bg-card px-3 py-2 shadow-card">
      <button
        type="button"
        onClick={() => mutations.shoppingToggle.mutate({ id: item.id })}
        className="pressable flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-[2.5px] border-ember"
        style={{ backgroundColor: item.checked ? '#F76B15' : 'transparent' }}
        aria-label={item.checked ? 'Uncheck' : 'Check'}
      >
        {item.checked && <CheckIcon size={20} className="text-white" />}
      </button>
      <span className={`min-w-0 flex-1 text-lg font-semibold ${item.checked ? 'text-ink-faint line-through' : ''}`}>
        {itemLabel(item.name, item.quantity, item.unit)}
        {item.note && <span className="ml-2 text-sm font-semibold text-ink-faint">({item.note})</span>}
      </span>
      {deal && (
        <span
          className="rounded-full bg-sage-deep/20 px-2.5 py-1 text-sm font-bold text-sage-deep"
          title={`${deal.productName} @ ${deal.storeName}: ${deal.priceText}${deal.discountPercent ? ` (-${deal.discountPercent}%)` : ''}`}
        >
          🏷 Fynd
        </span>
      )}
      <a
        href={frysSearchUrl(storeBaseUrl, item.name)}
        target="_blank"
        rel="noreferrer"
        className="pressable flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-paper-deep"
        aria-label={`Search ${item.name} on the store site`}
        title="Search on store site"
      >
        <SearchIcon size={20} />
      </a>
      <button
        type="button"
        onClick={() => mutations.shoppingRemove.mutate({ id: item.id })}
        className="pressable flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-faint opacity-0 transition-opacity group-hover:opacity-100 hover:bg-paper-deep"
        aria-label="Remove item"
      >
        <XIcon size={18} />
      </button>
    </div>
  )
}

function PantryTab({ pantry }: { pantry: PantryItemDto[] }) {
  const mutations = useGroceriesMutations()
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<PantryItemDto | null>(null)

  const add = (): void => {
    const t = text.trim()
    if (!t) return
    const q = parseSpokenItem(t)
    mutations.pantryAdd.mutate({ name: q.rest, quantity: q.quantity, unit: q.unit }, { onSuccess: () => setText('') })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      <div className="flex items-center gap-2">
        <OskInput value={text} onChange={setText} placeholder="Add to pantry — e.g. “a dozen eggs”…" className="min-h-12 text-base" />
        <button
          type="button"
          onClick={add}
          disabled={!text.trim()}
          className="pressable flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ember text-white disabled:opacity-30"
          aria-label="Add to pantry"
        >
          <PlusIcon size={22} />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 min-[1500px]:grid-cols-3">
        {pantry.map((p) => {
          const low = p.quantity <= p.minQuantity
          return (
            <div key={p.id} className={`flex flex-col gap-1.5 rounded-card bg-card p-3.5 shadow-card ${low ? 'ring-2 ring-ember-soft' : ''}`}>
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-lg font-bold">{p.name}</span>
                {low && (
                  <span className="shrink-0 rounded-full bg-ember-soft px-2 py-0.5 text-xs font-extrabold text-ember-deep">LOW</span>
                )}
                <IconButton label={`Edit ${p.name}`} onClick={() => setEditing(p)} className="h-9 w-9">
                  <PencilIcon size={17} />
                </IconButton>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => mutations.pantryAdjust.mutate({ id: p.id, delta: -1 })}
                  className="pressable flex h-10 w-10 items-center justify-center rounded-full bg-paper-deep text-ink hover:bg-line"
                  aria-label="Use one"
                >
                  <MinusIcon size={18} />
                </button>
                <span className="min-w-16 text-center text-xl font-extrabold tabular-nums">
                  {formatQty(p.quantity)}
                  {p.unit ? ` ${p.unit}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => mutations.pantryAdjust.mutate({ id: p.id, delta: 1 })}
                  className="pressable flex h-10 w-10 items-center justify-center rounded-full bg-paper-deep text-ink hover:bg-line"
                  aria-label="Add one"
                >
                  <PlusIcon size={18} />
                </button>
                {p.minQuantity > 0 && <span className="ml-1 text-sm font-bold text-ink-faint">min {formatQty(p.minQuantity)}</span>}
              </div>
              {p.category && <span className="text-sm font-semibold text-ink-faint">{p.category}</span>}
            </div>
          )
        })}
        {pantry.length === 0 && (
          <p className="col-span-full px-1 py-3 text-base font-semibold text-ink-faint">
            Pantry is empty — scan a receipt or add what you have.
          </p>
        )}
      </div>

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing ? `Edit ${editing.name}` : ''}>
        {editing && <PantryEditor item={editing} onClose={() => setEditing(null)} />}
      </Dialog>
    </div>
  )
}

function PantryEditor({ item, onClose }: { item: PantryItemDto; onClose: () => void }) {
  const mutations = useGroceriesMutations()
  const [name, setName] = useState(item.name)
  const [unit, setUnit] = useState(item.unit ?? '')
  const [category, setCategory] = useState(item.category ?? '')
  const [minQuantity, setMinQuantity] = useState(String(item.minQuantity))

  const save = (): void => {
    const min = Number(minQuantity)
    mutations.pantryUpdate.mutate(
      {
        id: item.id,
        name: name.trim(),
        unit: unit.trim() || null,
        category: category.trim() || null,
        minQuantity: Number.isFinite(min) ? Math.max(0, min) : 0
      },
      { onSuccess: onClose }
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <FieldLabel>Name</FieldLabel>
        <OskInput value={name} onChange={setName} autoFocus />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <FieldLabel>Unit</FieldLabel>
          <OskInput value={unit} onChange={setUnit} placeholder="e.g. lb, dozen" />
        </div>
        <div>
          <FieldLabel>Min (low-stock)</FieldLabel>
          <OskInput value={minQuantity} onChange={setMinQuantity} placeholder="0" />
        </div>
      </div>
      <div>
        <FieldLabel>Category</FieldLabel>
        <OskInput value={category} onChange={setCategory} placeholder="e.g. Dairy" />
      </div>
      <div className="mt-1 flex gap-3">
        <BigButton
          variant="danger"
          onClick={() => {
            mutations.pantryRemove.mutate({ id: item.id }, { onSuccess: onClose })
          }}
        >
          <span className="flex items-center gap-1.5">
            <TrashIcon size={18} /> Delete
          </span>
        </BigButton>
        <div className="flex-1" />
        <BigButton variant="ghost" onClick={onClose}>
          Cancel
        </BigButton>
        <BigButton onClick={save} disabled={!name.trim()}>
          Save
        </BigButton>
      </div>
    </div>
  )
}

interface EditableReceiptItem extends ParsedReceiptItem {
  included: boolean
}

function ReceiptReview({
  result,
  onApplied,
  onClose
}: {
  result: ReceiptScanResultDto
  onApplied: () => void
  onClose: () => void
}) {
  const mutations = useGroceriesMutations()
  const pushToast = useToasts((s) => s.push)
  const [items, setItems] = useState<EditableReceiptItem[]>(() => result.parsed.items.map((i) => ({ ...i, included: true })))

  const apply = (): void => {
    const selected = items.filter((i) => i.included && i.quantity > 0)
    mutations.applyReceipt.mutate(
      { scanId: result.scan.id, items: selected.map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit })) },
      {
        onSuccess: (res) => {
          pushToast(`Added ${res.updated} item${res.updated === 1 ? '' : 's'} to the pantry`)
          onApplied()
        }
      }
    )
  }

  return (
    <Dialog open onClose={onClose} title={result.parsed.store ? `Receipt — ${result.parsed.store}` : 'Receipt scan'}>
      <div className="flex flex-col gap-3">
        {result.parsed.total !== null && (
          <p className="text-base font-bold text-ink-soft">Total read: ${result.parsed.total.toFixed(2)}</p>
        )}
        <div className="flex max-h-[45vh] flex-col gap-1 overflow-y-auto">
          {items.map((item, idx) => (
            <div key={idx} className="flex items-center gap-2 rounded-xl bg-paper-deep/50 px-2 py-1.5">
              <button
                type="button"
                onClick={() => setItems((arr) => arr.map((it, i) => (i === idx ? { ...it, included: !it.included } : it)))}
                className="pressable flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-ember"
                style={{ backgroundColor: item.included ? '#F76B15' : 'transparent' }}
                aria-label={item.included ? 'Exclude item' : 'Include item'}
              >
                {item.included && <CheckIcon size={16} className="text-white" />}
              </button>
              <span className={`min-w-0 flex-1 truncate text-base font-semibold ${item.included ? '' : 'text-ink-faint line-through'}`}>
                {item.name}
              </span>
              <button
                type="button"
                className="pressable flex h-8 w-8 items-center justify-center rounded-full bg-card text-ink-soft"
                onClick={() => setItems((arr) => arr.map((it, i) => (i === idx ? { ...it, quantity: Math.max(0, it.quantity - 1) } : it)))}
                aria-label="One less"
              >
                <MinusIcon size={14} />
              </button>
              <span className="min-w-8 text-center text-base font-extrabold tabular-nums">
                {formatQty(item.quantity)}
                {item.unit ? ` ${item.unit}` : ''}
              </span>
              <button
                type="button"
                className="pressable flex h-8 w-8 items-center justify-center rounded-full bg-card text-ink-soft"
                onClick={() => setItems((arr) => arr.map((it, i) => (i === idx ? { ...it, quantity: it.quantity + 1 } : it)))}
                aria-label="One more"
              >
                <PlusIcon size={14} />
              </button>
              {item.price !== null && <span className="w-14 text-right text-sm font-bold text-ink-faint">${item.price.toFixed(2)}</span>}
            </div>
          ))}
          {items.length === 0 && <p className="py-2 text-base font-semibold text-ink-faint">No items recognized — check the photo and try again.</p>}
        </div>
        <div className="mt-1 flex gap-3">
          <div className="flex-1" />
          <BigButton variant="ghost" onClick={onClose}>
            Discard
          </BigButton>
          <BigButton onClick={apply} disabled={!items.some((i) => i.included)}>
            Add {items.filter((i) => i.included).length} to pantry
          </BigButton>
        </div>
      </div>
    </Dialog>
  )
}

function ReceiptsTab() {
  const { data: receipts = [] } = useReceipts()
  const mutations = useGroceriesMutations()
  const pushToast = useToasts((s) => s.push)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [pending, setPending] = useState<ReceiptScanResultDto | null>(null)
  const [viewing, setViewing] = useState<ReceiptScanResultDto | null>(null)
  const [viewingImage, setViewingImage] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)

  const scan = (base64: string): void => {
    setCameraOpen(false)
    setScanning(true)
    mutations.scanReceipt.mutate(base64, {
      onSuccess: (result) => {
        setPending(result)
        if (result.parsed.items.length === 0) pushToast('No items recognized — try a clearer photo')
      },
      onSettled: () => setScanning(false)
    })
  }

  const view = async (scan: ReceiptScanDto): Promise<void> => {
    try {
      const detail = await ipcInvoke('groceries:receiptDetail', { scanId: scan.id })
      setViewing({ scan: detail.scan, rawText: detail.rawText, parsed: detail.parsed })
      const img = await ipcInvoke('groceries:receiptImage', { scanId: scan.id })
      setViewingImage(img.dataUrl)
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not load scan')
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      <div className="flex items-center gap-2">
        <BigButton onClick={() => setCameraOpen(true)} disabled={scanning}>
          <span className="flex items-center gap-2">
            <CameraIcon size={20} /> {scanning ? 'Scanning…' : 'Scan receipt'}
          </span>
        </BigButton>
        <span className="text-sm font-semibold text-ink-faint">Photos stay on this device — OCR runs locally.</span>
      </div>
      {receipts.map((r) => (
        <button
          key={r.id}
          type="button"
          onClick={() => void view(r)}
          className="pressable flex items-center gap-3 rounded-2xl bg-card px-4 py-3 text-left shadow-card"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-paper-deep text-ink-soft">
            <ReceiptIcon size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-lg font-bold">{r.store ?? 'Receipt'}</span>
            <span className="block text-sm font-semibold text-ink-faint">
              {local(r.scannedAt).toFormat('LLL d, h:mm a')} · {r.itemCount} item{r.itemCount === 1 ? '' : 's'}
              {r.total !== null ? ` · $${r.total.toFixed(2)}` : ''}
            </span>
          </span>
          {r.applied && <span className="rounded-full bg-paper-deep px-2.5 py-1 text-xs font-extrabold text-ink-soft">IN PANTRY</span>}
        </button>
      ))}
      {receipts.length === 0 && (
        <p className="px-1 py-3 text-base font-semibold text-ink-faint">No receipts scanned yet — snap one after shopping to update the pantry.</p>
      )}

      {cameraOpen && <CameraModal onCapture={scan} onClose={() => setCameraOpen(false)} />}
      {pending && (
        <ReceiptReview
          result={pending}
          onApplied={() => setPending(null)}
          onClose={() => setPending(null)}
        />
      )}
      {viewing && (
        <Dialog open onClose={() => { setViewing(null); setViewingImage(null) }} title={viewing.parsed.store ? `Receipt — ${viewing.parsed.store}` : 'Receipt'}>
          <div className="flex flex-col gap-3">
            {viewingImage && <img src={viewingImage} alt="Receipt" className="max-h-[30vh] w-full rounded-2xl object-contain" />}
            <div className="flex max-h-[35vh] flex-col gap-1 overflow-y-auto">
              {viewing.parsed.items.map((item, idx) => (
                <div key={idx} className="flex items-center gap-2 rounded-xl bg-paper-deep/50 px-2 py-1.5 text-base font-semibold">
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                  <span className="font-extrabold tabular-nums">
                    {formatQty(item.quantity)}
                    {item.unit ? ` ${item.unit}` : ''}
                  </span>
                  {item.price !== null && <span className="w-14 text-right text-sm font-bold text-ink-faint">${item.price.toFixed(2)}</span>}
                </div>
              ))}
              {viewing.parsed.items.length === 0 && <p className="py-2 text-base font-semibold text-ink-faint">No items recognized.</p>}
            </div>
            <div className="mt-1 flex gap-3">
              {!viewing.scan.applied && (
                <BigButton
                  onClick={() => {
                    mutations.applyReceipt.mutate(
                      {
                        scanId: viewing.scan.id,
                        items: viewing.parsed.items.map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit }))
                      },
                      {
                        onSuccess: (res) => {
                          pushToast(`Added ${res.updated} items to the pantry`)
                          setViewing(null)
                          setViewingImage(null)
                        }
                      }
                    )
                  }}
                >
                  Add to pantry
                </BigButton>
              )}
              <div className="flex-1" />
              <BigButton variant="ghost" onClick={() => { setViewing(null); setViewingImage(null) }}>
                Close
              </BigButton>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}

function chainColor(chain: string): string {
  const found = SWEDISH_CHAINS.find((c) => c.name.toLowerCase() === chain.toLowerCase())
  return found?.color ?? '#6B7280'
}

function OfferCard({ offer }: { offer: GroceryOffer }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-line/60 bg-card px-3 py-2.5 shadow-card">
      <div
        className="mt-0.5 h-8 w-8 shrink-0 rounded-lg"
        style={{ backgroundColor: chainColor(offer.storeName.split(' ')[0] ?? '') }}
      >
        <span className="flex h-full items-center justify-center text-xs font-black text-white">
          {offer.storeName.charAt(0)}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-base font-bold leading-tight">
              {offer.brand ? `${offer.brand} ` : ''}{offer.productName}
            </div>
            {offer.volume && (
              <div className="text-sm font-semibold text-ink-faint">{offer.volume}</div>
            )}
          </div>
          <div className="text-right">
            <div className="text-base font-black text-ember">{offer.priceText}</div>
            {offer.discountPercent && (
              <div className="text-sm font-bold text-sage-deep">-{offer.discountPercent}%</div>
            )}
          </div>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-ink-faint">
          <span>{offer.storeName}</span>
          {offer.comparisonPrice && <span>jmf {offer.comparisonPrice}</span>}
          {offer.regularPrice && <span>ord. {offer.regularPrice}</span>}
        </div>
        {offer.condition && (
          <div className="mt-1 text-xs font-semibold text-amber-700">{offer.condition}</div>
        )}
      </div>
    </div>
  )
}

function MatchedRecipeCard({
  score,
  onAddToOrder
}: {
  score: RecipeDealScore
  onAddToOrder: () => void
}) {
  return (
    <div className="rounded-xl border border-line/60 bg-card px-4 py-3 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-lg font-bold">{score.recipeTitle}</div>
          <div className="mt-1 flex flex-wrap gap-2">
            <span className="rounded-full bg-sage-deep/20 px-2.5 py-0.5 text-xs font-bold text-sage-deep">
              {score.coveragePercent}% matchade
            </span>
            {score.estimatedSavingsPercent > 0 && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-700">
                ~{score.estimatedSavingsPercent}% rabatt
              </span>
            )}
            {score.bestStore && (
              <span className="rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-semibold text-ink-faint">
                {score.bestStore}
              </span>
            )}
          </div>
        </div>
        <BigButton variant="ghost" onClick={onAddToOrder}>
          <span className="flex items-center gap-1.5">
            <PlusIcon size={16} /> Lägg till
          </span>
        </BigButton>
      </div>
      {score.matches.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {score.matches.slice(0, 5).map((m, i) => (
            <span
              key={i}
              className="rounded-lg bg-paper-deep px-2 py-0.5 text-xs font-semibold"
              title={`${m.offer.productName} @ ${m.offer.storeName}: ${m.offer.priceText}`}
            >
              {m.ingredientText.slice(0, 20)}{m.ingredientText.length > 20 ? '…' : ''}
            </span>
          ))}
          {score.matches.length > 5 && (
            <span className="text-xs font-semibold text-ink-faint">
              +{score.matches.length - 5} till
            </span>
          )}
        </div>
      )}
    </div>
  )
}

function DealsTab() {
  const { data: dealsState } = useDealsState()
  const { data: categories = [] } = useDealsCategories()
  const { data: matchedRecipes = [] } = useMatchedRecipes()
  const { data: recipes = [] } = useRecipes()
  const groceriesMutations = useGroceriesMutations()
  const pushToast = useToasts((s) => s.push)

  const [viewMode, setViewMode] = useState<'deals' | 'recipes'>('deals')
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)
  const [selectedStore, setSelectedStore] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  const { data: offers = [] } = useDealsOffers({
    storeIds: selectedStore ? [selectedStore] : undefined,
    categories: selectedCategory ? [selectedCategory] : undefined,
    search: search.trim() || undefined
  })

  const stores = dealsState?.stores.filter((s) => s.enabled) ?? []

  const handleAddRecipeToOrder = (recipeId: string) => {
    const recipe = recipes.find((r) => r.id === recipeId)
    if (!recipe) return

    const ingredients = recipe.ingredients ?? []
    for (const ing of ingredients) {
      const parsed = parseSpokenItem(ing)
      groceriesMutations.shoppingAdd.mutate({
        name: parsed.rest,
        quantity: parsed.quantity,
        unit: parsed.unit
      })
    }
    pushToast(`Lade till ${ingredients.length} ingredienser från "${recipe.title}"`)
  }

  if (!dealsState || stores.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <TagIcon size={48} className="mb-3 text-ink-faint" />
        <h2 className="mb-2 text-xl font-bold">Inga butiker valda</h2>
        <p className="mb-4 text-base font-semibold text-ink-faint">
          Lägg till butiker i Inställningar → Meals för att se erbjudanden.
        </p>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setViewMode('deals')}
          className={`pressable flex-1 rounded-xl px-4 py-2.5 text-sm font-bold ${
            viewMode === 'deals' ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
          }`}
        >
          Veckans fynd ({dealsState.offerCount})
        </button>
        <button
          type="button"
          onClick={() => setViewMode('recipes')}
          className={`pressable flex-1 rounded-xl px-4 py-2.5 text-sm font-bold ${
            viewMode === 'recipes' ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
          }`}
        >
          Matchade recept ({matchedRecipes.length})
        </button>
      </div>

      {viewMode === 'deals' ? (
        <>
          <div className="flex flex-wrap gap-2">
            <select
              value={selectedStore ?? ''}
              onChange={(e) => setSelectedStore(e.target.value || null)}
              className="min-h-11 rounded-xl border border-line bg-card px-3 text-sm font-bold"
            >
              <option value="">Alla butiker</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={selectedCategory ?? ''}
              onChange={(e) => setSelectedCategory(e.target.value || null)}
              className="min-h-11 rounded-xl border border-line bg-card px-3 text-sm font-bold"
            >
              <option value="">Alla kategorier</option>
              {categories.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.count})
                </option>
              ))}
            </select>
          </div>
          <OskInput
            value={search}
            onChange={setSearch}
            placeholder="Sök erbjudanden…"
            className="min-h-12 text-base"
          />
          <div className="flex flex-col gap-2">
            {offers.length === 0 ? (
              <p className="py-4 text-center text-base font-semibold text-ink-faint">
                Inga erbjudanden matchar filtret
              </p>
            ) : (
              offers.slice(0, 50).map((offer) => (
                <OfferCard key={offer.id} offer={offer} />
              ))
            )}
            {offers.length > 50 && (
              <p className="text-center text-sm font-semibold text-ink-faint">
                Visar 50 av {offers.length} erbjudanden
              </p>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-3">
          {matchedRecipes.length === 0 ? (
            <p className="py-4 text-center text-base font-semibold text-ink-faint">
              Inga recept matchar veckans erbjudanden. Lägg till recept i Recipes för att se matchningar.
            </p>
          ) : (
            matchedRecipes.map((score) => (
              <MatchedRecipeCard
                key={score.recipeId}
                score={score}
                onAddToOrder={() => handleAddRecipeToOrder(score.recipeId)}
              />
            ))
          )}
        </div>
      )}
    </div>
  )
}

function formatSwedishPrice(amount: number): string {
  return new Intl.NumberFormat('sv-SE', {
    style: 'decimal',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount) + ' kr'
}

function WillysProductImage({ url, alt }: { url: string | null; alt: string }) {
  const [error, setError] = useState(false)

  if (!url || error) {
    return (
      <div className="flex h-10 w-10 items-center justify-center rounded bg-paper-deep text-ink-faint text-lg">
        🛒
      </div>
    )
  }

  return (
    <img
      src={url}
      alt={alt}
      className="h-10 w-10 object-contain"
      onError={() => setError(true)}
    />
  )
}

interface WillysItemWithCount {
  ingredientName: string
  quantity: number
  unit: string | null
  searchQuery: string
  selected: boolean
  packageCount: number
  currentPackageCount: number
  matchedProduct: {
    code: string
    name: string
    price: string
    priceValue: number
    displayVolume: string
    manufacturer: string
    imageUrl: string | null
    outOfStock: boolean
    savingsAmount: string | null
  } | null
  alternativeProducts?: Array<{
    code: string
    name: string
    price: string
    priceValue: number
    displayVolume: string
    manufacturer: string
    imageUrl: string | null
    outOfStock: boolean
    savingsAmount: string | null
  }>
}

function WillysCartPreviewModal({
  preview,
  onClose,
  onSuccess
}: {
  preview: WillysCartPreviewDto
  onClose: () => void
  onSuccess?: () => void
}) {
  const willysMutations = useWillysMutations()
  const pushToast = useToasts((s) => s.push)
  const [items, setItems] = useState<WillysItemWithCount[]>(() =>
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

  const adjustQuantity = (index: number, delta: number) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item
        const newCount = Math.min(Math.max(item.currentPackageCount + delta, 1), 99)
        return { ...item, currentPackageCount: newCount }
      })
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

  const handleAddToCart = async () => {
    setStatus('adding')
    try {
      const toAdd = selectedItems.map((item) => ({
        productCode: item.matchedProduct!.code,
        quantity: item.currentPackageCount
      }))
      const result = await willysMutations.addToCart.mutateAsync({ items: toAdd, confirmed: true })
      if (result.success) {
        setStatus('success')
        pushToast(`Lade till ${toAdd.length} varor i Willys-varukorgen`)
        onSuccess?.()
      } else {
        setStatus('error')
        setErrorMessage(result.errors.join(', ') || 'Något gick fel')
      }
    } catch (err) {
      setStatus('error')
      setErrorMessage(err instanceof Error ? err.message : 'Okänt fel')
    }
  }

  if (status === 'success') {
    return (
      <Dialog open onClose={onClose} title="Klart!">
        <div className="flex flex-col items-center gap-4 py-6 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-sage-deep/20 text-sage-deep">
            <CheckIcon size={32} />
          </div>
          <h2 className="text-xl font-semibold text-sage-deep">
            Tillagt i Willys-varukorgen!
          </h2>
          <p className="text-ink-soft">
            {selectedItems.length} varor har lagts till i din varukorg på willys.se
          </p>
          <BigButton onClick={onClose}>Stäng</BigButton>
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog open onClose={onClose} title="Willys-varukorg">
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-lg font-bold text-white"
            style={{ backgroundColor: '#e3000b' }}
          >
            W
          </div>
          <div>
            <span className="text-base font-bold">{selectedItems.length} av {items.length} varor valda</span>
            <p className="text-sm text-ink-faint">Uppskattat pris: {formatSwedishPrice(estimatedTotal)}</p>
          </div>
        </div>

        <div className="max-h-96 overflow-y-auto space-y-2">
          {items.map((item, index) => (
            <div
              key={index}
              className={`rounded-xl border p-3 ${item.selected && item.matchedProduct ? 'border-sage-deep/40 bg-sage-deep/5' : item.matchedProduct ? 'border-line bg-card' : 'border-ember-soft/60 bg-ember-soft/10'}`}
            >
              <div className="flex items-start gap-3">
                {item.matchedProduct && (
                  <button
                    type="button"
                    onClick={() => toggleItem(index)}
                    className={`pressable mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${item.selected ? 'border-ember bg-ember text-white' : 'border-line bg-transparent'}`}
                  >
                    {item.selected && <CheckIcon size={14} />}
                  </button>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{item.ingredientName}</p>
                  <p className="text-xs text-ink-faint">
                    Sökt: "{item.searchQuery}" • Recept: {item.quantity}{item.unit ? ` ${item.unit}` : ' st'}
                  </p>

                  {item.matchedProduct ? (
                    <div className="mt-2 rounded-lg bg-card p-2">
                      <div className="flex items-center gap-2">
                        <WillysProductImage
                          url={item.matchedProduct.imageUrl}
                          alt={item.matchedProduct.name}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{item.matchedProduct.name}</p>
                          <p className="text-xs text-ink-faint">{item.matchedProduct.manufacturer} • {item.matchedProduct.displayVolume}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold">{item.matchedProduct.price}</p>
                          {item.matchedProduct.savingsAmount && (
                            <p className="text-xs text-sage-deep">Spara {item.matchedProduct.savingsAmount}</p>
                          )}
                        </div>
                      </div>

                      <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
                        <span className="text-xs text-ink-faint">Antal paket:</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => adjustQuantity(index, -1)}
                            disabled={item.currentPackageCount <= 1}
                            className="pressable flex h-7 w-7 items-center justify-center rounded-full bg-paper-deep text-sm font-bold hover:bg-line disabled:opacity-30"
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
                            className="pressable flex h-7 w-7 items-center justify-center rounded-full bg-paper-deep text-sm font-bold hover:bg-line disabled:opacity-30"
                            aria-label="Öka antal"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 rounded-lg bg-ember-soft/30 p-2 text-sm text-ember-deep">
                      Ingen matchning hittades på Willys
                    </div>
                  )}

                  {item.alternativeProducts && item.alternativeProducts.length > 0 && (
                    <div className="mt-2 border-t border-line pt-2">
                      <p className="mb-1 text-xs text-ink-faint">Alternativ:</p>
                      <div className="flex flex-wrap gap-1">
                        {item.alternativeProducts.slice(0, 3).map((alt) => (
                          <button
                            key={alt.code}
                            type="button"
                            onClick={() => selectAlternative(index, alt.code)}
                            className="pressable truncate rounded-lg bg-paper-deep px-2 py-1 text-xs"
                            title={`${alt.name} - ${alt.price}`}
                          >
                            {alt.name.slice(0, 20)}... {alt.price}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {preview.unmatchedItems.length > 0 && (
          <div className="rounded-lg bg-ember-soft/30 p-3 text-sm text-ember-deep">
            <strong>{preview.unmatchedItems.length} varor</strong> kunde inte matchas
            automatiskt och ingår inte i varukorgen.
          </div>
        )}

        {status === 'error' && (
          <div className="rounded-lg bg-ember-soft/30 p-3 text-sm text-ember-deep">{errorMessage}</div>
        )}

        <div className="flex items-center justify-between border-t border-line pt-4">
          <div>
            <p className="text-xs text-ink-faint">Uppskattat pris:</p>
            <p className="text-lg font-bold">{formatSwedishPrice(estimatedTotal)}</p>
          </div>
          <div className="flex gap-2">
            <BigButton variant="ghost" onClick={onClose}>Avbryt</BigButton>
            <BigButton
              onClick={handleAddToCart}
              disabled={selectedItems.length === 0 || status === 'adding'}
            >
              {status === 'adding' ? 'Lägger till...' : `Lägg i Willys-varukorgen (${selectedItems.length})`}
            </BigButton>
          </div>
        </div>
      </div>
    </Dialog>
  )
}

function findDealForItem(itemName: string, offers: GroceryOffer[]): GroceryOffer | null {
  if (offers.length === 0) return null
  const match = matchIngredientToOffer(itemName, offers)
  return match?.offer ?? null
}

export function GroceriesView() {
  const { data: state } = useGroceries()
  const { data: settings } = useSettings()
  const { data: offers = [] } = useDealsOffers()
  const { data: storeConfigs } = useStoreExportConfigs()
  const mutations = useGroceriesMutations()
  const willysMutations = useWillysMutations()
  const pushToast = useToasts((s) => s.push)
  const groceriesTab = useUi((s) => s.groceriesTab)
  const clearGroceriesTab = useUi((s) => s.clearGroceriesTab)
  const [tab, setTab] = useState<GroceriesTab>('order')
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [willysPreview, setWillysPreview] = useState<WillysCartPreviewDto | null>(null)
  const [loadingWillys, setLoadingWillys] = useState(false)
  const voiceRef = useRef(createVoiceController())

  useEffect(() => {
    if (groceriesTab) {
      setTab(groceriesTab)
      clearGroceriesTab()
    }
  }, [groceriesTab, clearGroceriesTab])

  const pantry = state?.pantry ?? []
  const shopping = state?.shopping ?? []
  const lowStock = state?.lowStock ?? []
  const storeBaseUrl = settings?.groceries.storeBaseUrl ?? 'https://www.kroger.com'

  const willysConfig = storeConfigs?.find((c) => c.storeId === 'willys')
  const willysEnabled = willysConfig?.hasCredentials && willysConfig?.cartExportEnabled

  const itemDeals = useMemo(() => {
    const map = new Map<string, GroceryOffer>()
    if (offers.length === 0) return map
    for (const item of shopping) {
      const deal = findDealForItem(item.name, offers)
      if (deal) map.set(item.id, deal)
    }
    return map
  }, [shopping, offers])

  const handleOpenWillys = async (): Promise<void> => {
    const unchecked = shopping.filter((i) => !i.checked)
    if (unchecked.length === 0) return

    setLoadingWillys(true)
    try {
      const ingredients = unchecked.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        unit: item.unit
      }))
      const preview = await willysMutations.prepareCart.mutateAsync({ ingredients })
      setWillysPreview(preview)
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to prepare Willys cart')
    } finally {
      setLoadingWillys(false)
    }
  }

  const runCommand = (cmd: VoiceCommand): void => {
    switch (cmd.type) {
      case 'addToList':
        mutations.shoppingAdd.mutate({ name: cmd.item, quantity: cmd.quantity, unit: cmd.unit })
        pushToast(`Added ${itemLabel(cmd.item, cmd.quantity, cmd.unit)} to the order`)
        break
      case 'outOf': {
        const key = normalizeItemName(cmd.item)
        const existing = pantry.find((p) => normalizeItemName(p.name) === key)
        if (existing) mutations.pantryUpdate.mutate({ id: existing.id, quantity: 0 })
        else mutations.pantryAdd.mutate({ name: cmd.item, quantity: 0, minQuantity: 1 })
        mutations.shoppingAdd.mutate({ name: cmd.item, quantity: 1, note: 'out' })
        pushToast(`Marked "${cmd.item}" as out and added it to the order`)
        break
      }
      case 'used': {
        const key = normalizeItemName(cmd.item)
        const existing = pantry.find((p) => normalizeItemName(p.name) === key)
        if (existing) {
          mutations.pantryAdjust.mutate({ id: existing.id, delta: -cmd.quantity })
          pushToast(`Used ${itemLabel(cmd.item, cmd.quantity, cmd.unit)} — ${existing.name} now ${formatQty(Math.max(0, existing.quantity - cmd.quantity))}`)
        } else pushToast(`No "${cmd.item}" in the pantry to use`)
        break
      }
      case 'bought':
        mutations.pantryAdd.mutate({ name: cmd.item, quantity: cmd.quantity, unit: cmd.unit })
        pushToast(`Pantry +${itemLabel(cmd.item, cmd.quantity, cmd.unit)}`)
        break
      case 'lowStock':
        setTab('pantry')
        pushToast(lowStock.length > 0 ? `Low: ${lowStock.map((p) => p.name).join(', ')}` : 'Nothing is low')
        break
      case 'pantryQuery':
        pushToast(`${pantry.length} pantry item${pantry.length === 1 ? '' : 's'}, ${lowStock.length} low`)
        setTab('pantry')
        break
      case 'shoppingQuery': {
        const open = shopping.filter((i) => !i.checked)
        pushToast(open.length > 0 ? `Order: ${open.map((i) => i.name).join(', ')}` : 'The order is empty')
        setTab('order')
        break
      }
      case 'prepareFrys':
        setTab('order')
        mutations.copyList.mutate('text', {
          onSuccess: () => pushToast(`${shopping.filter((i) => !i.checked).length} items copied — tap 🔍 on any item to search the store site`)
        })
        break
      case 'clearList':
        mutations.shoppingClear.mutate(undefined)
        pushToast('Cleared the done items')
        break
      case 'scanReceipt':
        setTab('receipts')
        pushToast('Tap "Scan receipt" on the Receipts tab')
        break
      case 'unknown':
        pushToast(`Didn't catch that: "${cmd.text}"`)
        break
    }
  }

  const toggleListening = (): void => {
    const voice = voiceRef.current
    if (!voice.supported) {
      pushToast('Voice input is not available in this browser')
      return
    }
    if (voice.listening) {
      voice.stop()
      setListening(false)
      return
    }
    setTranscript('')
    voice.start((text, isFinal) => {
      setTranscript(text)
      if (isFinal) {
        setListening(false)
        setTranscript('')
        runCommand(parseVoiceCommand(text))
      }
    })
    setListening(true)
  }

  return (
    <div className="flex h-full flex-col gap-3 px-6 pb-6">
      <div className="flex items-center gap-2">
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { value: 'order', label: 'Order' },
            { value: 'pantry', label: 'Pantry' },
            { value: 'receipts', label: 'Receipts' },
            { value: 'fynd', label: 'Fynd' }
          ]}
        />
        <div className="flex-1" />
        {listening && transcript && (
          <span className="max-w-72 truncate rounded-full bg-paper-deep px-3 py-1.5 text-sm font-bold text-ink-soft">"{transcript}"</span>
        )}
        {loadingWillys && (
          <span className="text-sm font-semibold text-ink-faint">Söker produkter...</span>
        )}
        <IconButton
          label={listening ? 'Stop listening' : 'Voice command'}
          onClick={toggleListening}
          className={listening ? 'bg-ember text-white hover:bg-ember-deep' : ''}
        >
          <MicIcon size={24} />
        </IconButton>
      </div>

      {tab === 'order' && (
        <OrderTab
          shopping={shopping}
          lowStock={lowStock}
          storeBaseUrl={storeBaseUrl}
          onScan={() => setTab('receipts')}
          itemDeals={itemDeals}
          willysEnabled={!!willysEnabled}
          onOpenWillys={handleOpenWillys}
        />
      )}
      {tab === 'pantry' && <PantryTab pantry={pantry} />}
      {tab === 'receipts' && <ReceiptsTab />}
      {tab === 'fynd' && <DealsTab />}

      {willysPreview && (
        <WillysCartPreviewModal
          preview={willysPreview}
          onClose={() => setWillysPreview(null)}
          onSuccess={() => setWillysPreview(null)}
        />
      )}
    </div>
  )
}
