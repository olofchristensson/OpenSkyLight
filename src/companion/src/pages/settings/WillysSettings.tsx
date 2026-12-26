import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, GhostButton, PrimaryButton, SectionLabel } from '../../components/ui'
import { rpc } from '../../api/client'
import type { StoreExportConfig } from '@shared/types'

export function WillysSettingsCard() {
  const queryClient = useQueryClient()
  const [personnummer, setPersonnummer] = useState('')
  const [password, setPassword] = useState('')
  const [testStatus, setTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle')
  const [testMessage, setTestMessage] = useState('')

  const { data: configs } = useQuery({
    queryKey: ['storeExportConfigs'],
    queryFn: () => rpc('storeExport:getConfigs', undefined)
  })

  const willysConfig = configs?.find((c: StoreExportConfig) => c.storeId === 'willys')
  const hasCredentials = willysConfig?.hasCredentials ?? false

  const saveCredentials = useMutation({
    mutationFn: async () => {
      await rpc('willys:setCredentials', { personnummer, password })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['storeExportConfigs'] })
      setPersonnummer('')
      setPassword('')
      setTestStatus('idle')
      setTestMessage('Inloggningsuppgifter sparade')
    }
  })

  const clearCredentials = useMutation({
    mutationFn: async () => {
      await rpc('willys:clearCredentials', undefined)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['storeExportConfigs'] })
      setTestStatus('idle')
      setTestMessage('')
    }
  })

  const testLogin = useMutation({
    mutationFn: async () => {
      setTestStatus('testing')
      const result = await rpc('willys:testLogin', undefined)
      return result
    },
    onSuccess: (result) => {
      if (result.success) {
        setTestStatus('success')
        setTestMessage(`Inloggad som ${result.name}`)
      } else {
        setTestStatus('error')
        setTestMessage(result.error ?? 'Inloggning misslyckades')
      }
    },
    onError: (err) => {
      setTestStatus('error')
      setTestMessage(err instanceof Error ? err.message : 'Okänt fel')
    }
  })

  const enableExport = useMutation({
    mutationFn: async (enabled: boolean) => {
      await rpc('storeExport:enable', { storeId: 'willys', enabled })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['storeExportConfigs'] })
    }
  })

  return (
    <Card>
      <div className="flex items-center gap-3 mb-4">
        <div
          className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-bold text-sm"
          style={{ backgroundColor: '#e3000b' }}
        >
          W
        </div>
        <div>
          <SectionLabel>Willys</SectionLabel>
          <p className="text-sm font-semibold text-ink-faint">
            Logga in med ditt Willys-konto för att lägga varor direkt i varukorgen
          </p>
        </div>
      </div>

      {hasCredentials ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between p-3 rounded-lg" style={{ backgroundColor: '#dcfce7' }}>
            <div className="flex items-center gap-2">
              <span style={{ color: '#16a34a' }}>✓</span>
              <span className="text-sm font-semibold" style={{ color: '#166534' }}>
                Inloggningsuppgifter sparade
              </span>
            </div>
            <GhostButton onClick={() => clearCredentials.mutate()}>Ta bort</GhostButton>
          </div>

          <div className="flex gap-2">
            <GhostButton onClick={() => testLogin.mutate()} disabled={testStatus === 'testing'}>
              {testStatus === 'testing' ? 'Testar...' : 'Testa inloggning'}
            </GhostButton>
            {willysConfig?.cartExportEnabled ? (
              <GhostButton onClick={() => enableExport.mutate(false)}>Inaktivera</GhostButton>
            ) : (
              <PrimaryButton onClick={() => enableExport.mutate(true)}>
                Aktivera varukorgsexport
              </PrimaryButton>
            )}
          </div>

          {testMessage && (
            <p
              className="text-sm font-semibold"
              style={{
                color:
                  testStatus === 'success'
                    ? '#16a34a'
                    : testStatus === 'error'
                      ? '#dc2626'
                      : '#6b7280'
              }}
            >
              {testMessage}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <label className="block text-sm font-bold text-ink-soft mb-1">Personnummer</label>
            <input
              type="text"
              placeholder="ÅÅÅÅMMDDXXXX"
              value={personnummer}
              onChange={(e) => setPersonnummer(e.target.value)}
              autoComplete="username"
              className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 text-base font-semibold outline-none placeholder:text-ink-faint focus:border-ember"
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-ink-soft mb-1">Lösenord</label>
            <input
              type="password"
              placeholder="Ditt Willys-lösenord"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 text-base font-semibold outline-none placeholder:text-ink-faint focus:border-ember"
            />
          </div>
          <PrimaryButton
            onClick={() => saveCredentials.mutate()}
            disabled={!personnummer || !password || saveCredentials.isPending}
          >
            {saveCredentials.isPending ? 'Sparar...' : 'Spara inloggningsuppgifter'}
          </PrimaryButton>
          <p className="text-xs font-semibold text-ink-faint">
            Dina uppgifter lagras säkert och krypterat lokalt på din enhet.
          </p>
        </div>
      )}
    </Card>
  )
}
