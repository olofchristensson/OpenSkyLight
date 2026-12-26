import { useState } from 'react'
import { DateTime } from 'luxon'
import type { StoreSearchResult, SwedishStore } from '@shared/types'
import { SWEDISH_CHAINS } from '@shared/types'
import { useDealsState, useDealsSettings, useDealsMutations } from '../../api/hooks'
import { Card, GhostButton, PrimaryButton, SectionLabel, TextInput, Toggle } from '../../components/ui'

function chainColor(chain: string): string {
  const found = SWEDISH_CHAINS.find((c) => c.name.toLowerCase() === chain.toLowerCase())
  return found?.color ?? '#6B7280'
}

function formatLastSynced(isoString: string | null): string {
  if (!isoString) return 'Aldrig synkad'
  const dt = DateTime.fromISO(isoString)
  const now = DateTime.now()
  const diff = now.diff(dt, ['hours', 'minutes'])
  if (diff.hours < 1) return `${Math.round(diff.minutes)} min sedan`
  if (diff.hours < 24) return `${Math.round(diff.hours)} tim sedan`
  return dt.toFormat('d LLL, HH:mm', { locale: 'sv' })
}

function StoreCard({ store, onToggle, onRemove }: { store: SwedishStore; onToggle: () => void; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-paper-deep/50 px-3 py-2">
      <div
        className="h-8 w-8 shrink-0 rounded-lg"
        style={{ backgroundColor: chainColor(store.chain) }}
      >
        <span className="flex h-full items-center justify-center text-xs font-black text-white">
          {store.chain.charAt(0)}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-bold">{store.name}</div>
        <div className="truncate text-xs font-semibold text-ink-faint">
          {store.chain} · {store.offerCount} erbjudanden · {formatLastSynced(store.lastSyncedAt)}
        </div>
      </div>
      <Toggle checked={store.enabled} onChange={onToggle} label="" />
      <button
        type="button"
        onClick={onRemove}
        className="pressable rounded-lg px-2 py-1 text-sm font-extrabold text-ink-faint"
        aria-label={`Ta bort ${store.name}`}
      >
        ✕
      </button>
    </div>
  )
}

function SearchResultCard({
  result,
  onAdd
}: {
  result: StoreSearchResult
  onAdd: () => void
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-paper-deep/50 px-3 py-2">
      <div
        className="h-8 w-8 shrink-0 rounded-lg"
        style={{ backgroundColor: chainColor(result.chain) }}
      >
        <span className="flex h-full items-center justify-center text-xs font-black text-white">
          {result.chain.charAt(0)}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-bold">{result.name}</div>
        <div className="truncate text-xs font-semibold text-ink-faint">
          {result.chain} · {result.distanceKm.toFixed(1)} km · {result.offerCount} erbjudanden
        </div>
      </div>
      <PrimaryButton onClick={onAdd}>Lägg till</PrimaryButton>
    </div>
  )
}

export function DealsCard() {
  const { data: dealsState } = useDealsState()
  const { data: settings } = useDealsSettings()
  const mutations = useDealsMutations()

  const [postalCode, setPostalCode] = useState('')
  const [searchResults, setSearchResults] = useState<StoreSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const handleSearch = async () => {
    const code = postalCode.trim()
    if (code.length < 5) {
      setSearchError('Ange ett giltigt postnummer (5 siffror)')
      return
    }
    setSearching(true)
    setSearchError(null)
    setSearchResults([])
    try {
      const results = await mutations.searchStores.mutateAsync({ postalCode: code, limit: 10 })
      setSearchResults(results)
      if (results.length === 0) {
        setSearchError('Inga butiker hittades nära det postnumret')
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Sökningen misslyckades')
    } finally {
      setSearching(false)
    }
  }

  const handleAddStore = async (result: StoreSearchResult) => {
    await mutations.addStore.mutateAsync(result)
    setSearchResults((prev) => prev.filter((r) => r.storeKey !== result.storeKey))
  }

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await mutations.refreshNow.mutateAsync(undefined)
    } finally {
      setRefreshing(false)
    }
  }

  const stores = dealsState?.stores ?? []
  const enabledStores = stores.filter((s) => s.enabled)

  return (
    <Card>
      <SectionLabel>Veckans fynd</SectionLabel>
      <p className="mb-3 text-sm font-semibold text-ink-faint">
        Hämta erbjudanden från svenska matbutiker via Matpriskollen och se vilka recept som matchar veckans deals.
      </p>

      {stores.length > 0 && (
        <>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-bold">
              {enabledStores.length} butik{enabledStores.length !== 1 ? 'er' : ''} aktiva · {dealsState?.offerCount ?? 0} erbjudanden
            </span>
            <GhostButton onClick={handleRefresh} disabled={refreshing || enabledStores.length === 0}>
              {refreshing ? 'Uppdaterar…' : 'Uppdatera'}
            </GhostButton>
          </div>
          {dealsState?.syncError && (
            <p className="mb-2 text-sm font-bold text-ember-deep">{dealsState.syncError}</p>
          )}
          <div className="mb-4 flex flex-col gap-2">
            {stores.map((store) => (
              <StoreCard
                key={store.id}
                store={store}
                onToggle={() => mutations.toggleStore.mutate({ storeId: store.id, enabled: !store.enabled })}
                onRemove={() => mutations.removeStore.mutate(store.id)}
              />
            ))}
          </div>
        </>
      )}

      <SectionLabel>Sök efter butiker</SectionLabel>
      <div className="flex items-center gap-2">
        <TextInput
          value={postalCode}
          onChange={setPostalCode}
          placeholder="Postnummer, t.ex. 262 51"
          inputMode="numeric"
        />
        <PrimaryButton onClick={handleSearch} disabled={searching}>
          {searching ? '…' : 'Sök'}
        </PrimaryButton>
      </div>
      {searchError && <p className="mt-2 text-sm font-bold text-ember-deep">{searchError}</p>}
      {searchResults.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {searchResults.map((result) => (
            <SearchResultCard
              key={result.storeKey}
              result={result}
              onAdd={() => handleAddStore(result)}
            />
          ))}
        </div>
      )}

      {settings && (
        <div className="mt-4">
          <Toggle
            checked={settings.autoRefreshEnabled}
            onChange={(enabled) => mutations.setSettings.mutate({ autoRefreshEnabled: enabled })}
            label="Uppdatera erbjudanden automatiskt"
            hint="Hämtar nya erbjudanden dagligen."
          />
        </div>
      )}
    </Card>
  )
}
