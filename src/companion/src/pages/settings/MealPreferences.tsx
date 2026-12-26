import { useState } from 'react'
import type { MealPreferencesDto, WeekdayIndex } from '@shared/types'
import { useMealPreferences, useMealPlannerMutations } from '../../api/hooks'
import { Card, GhostButton, PrimaryButton, SectionLabel, TextInput } from '../../components/ui'

const WEEKDAY_LABELS: Record<WeekdayIndex, string> = {
  0: 'Mån',
  1: 'Tis',
  2: 'Ons',
  3: 'Tor',
  4: 'Fre',
  5: 'Lör',
  6: 'Sön'
}

const COMMON_ALLERGIES = [
  'Gluten',
  'Laktos',
  'Nötter',
  'Ägg',
  'Skaldjur',
  'Soja',
  'Fisk'
]

export function MealPreferencesCard() {
  const { data: prefs } = useMealPreferences()
  const mutations = useMealPlannerMutations()

  const [adults, setAdults] = useState<string>('')
  const [children, setChildren] = useState<string>('')
  const [budget, setBudget] = useState<string>('')
  const [maxMinutes, setMaxMinutes] = useState<string>('')
  const [newRestriction, setNewRestriction] = useState('')

  const [aiUrl, setAiUrl] = useState('')
  const [aiModel, setAiModel] = useState('')
  const [aiKey, setAiKey] = useState('')
  const [aiSaving, setAiSaving] = useState(false)
  const [aiNote, setAiNote] = useState<string | null>(null)

  const handleSaveFamily = () => {
    const patch: Partial<MealPreferencesDto> = {}
    if (adults) patch.adults = parseInt(adults, 10) || 2
    if (children) patch.children = parseInt(children, 10) || 0
    if (budget) patch.weeklyBudgetSek = parseInt(budget, 10) || null
    if (maxMinutes) patch.quickDinnerMaxMinutes = parseInt(maxMinutes, 10) || 30
    mutations.setPreferences.mutate(patch)
    setAdults('')
    setChildren('')
    setBudget('')
    setMaxMinutes('')
  }

  const toggleQuickDay = (day: WeekdayIndex) => {
    if (!prefs) return
    const current = prefs.quickWeekdayDinners
    const updated = current.includes(day)
      ? current.filter((d) => d !== day)
      : [...current, day].sort()
    mutations.setPreferences.mutate({ quickWeekdayDinners: updated as WeekdayIndex[] })
  }

  const toggleRestriction = (restriction: string) => {
    if (!prefs) return
    const current = prefs.dietaryRestrictions
    const lower = restriction.toLowerCase()
    const updated = current.map((r) => r.toLowerCase()).includes(lower)
      ? current.filter((r) => r.toLowerCase() !== lower)
      : [...current, restriction]
    mutations.setPreferences.mutate({ dietaryRestrictions: updated })
  }

  const addCustomRestriction = () => {
    if (!prefs || !newRestriction.trim()) return
    const restriction = newRestriction.trim()
    if (!prefs.dietaryRestrictions.map((r) => r.toLowerCase()).includes(restriction.toLowerCase())) {
      mutations.setPreferences.mutate({
        dietaryRestrictions: [...prefs.dietaryRestrictions, restriction]
      })
    }
    setNewRestriction('')
  }

  const handleSaveAiConfig = async () => {
    if (!aiUrl.trim() || !aiModel.trim() || !aiKey.trim()) {
      setAiNote('Fyll i alla fält')
      return
    }
    setAiSaving(true)
    setAiNote(null)
    try {
      await mutations.setAiConfig.mutateAsync({
        endpointUrl: aiUrl.trim(),
        model: aiModel.trim(),
        apiKey: aiKey.trim()
      })
      setAiNote('Sparat!')
      setAiKey('')
    } catch (err) {
      setAiNote(err instanceof Error ? err.message : 'Misslyckades')
    } finally {
      setAiSaving(false)
    }
  }

  const handleClearAiConfig = async () => {
    await mutations.clearAiConfig.mutateAsync(undefined)
    setAiUrl('')
    setAiModel('')
    setAiKey('')
    setAiNote('Borttaget')
  }

  if (!prefs) return null

  return (
    <>
      <Card>
        <SectionLabel>Familjestorlek</SectionLabel>
        <p className="mb-3 text-sm font-semibold text-ink-faint">
          Antal vuxna och barn påverkar hur mycket av varje rätt som behövs.
        </p>
        <div className="flex flex-wrap gap-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold">Vuxna:</span>
            <TextInput
              value={adults || String(prefs.adults)}
              onChange={setAdults}
              placeholder={String(prefs.adults)}
              inputMode="numeric"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold">Barn:</span>
            <TextInput
              value={children || String(prefs.children)}
              onChange={setChildren}
              placeholder={String(prefs.children)}
              inputMode="numeric"
            />
          </div>
        </div>
        <div className="mt-3">
          <PrimaryButton onClick={handleSaveFamily}>Spara</PrimaryButton>
        </div>
      </Card>

      <Card>
        <SectionLabel>Allergier & restriktioner</SectionLabel>
        <p className="mb-3 text-sm font-semibold text-ink-faint">
          Recept som innehåller dessa ingredienser utesluts från veckomenyförslag.
        </p>
        <div className="flex flex-wrap gap-2">
          {COMMON_ALLERGIES.map((allergy) => {
            const active = prefs.dietaryRestrictions.map((r) => r.toLowerCase()).includes(allergy.toLowerCase())
            return (
              <button
                key={allergy}
                type="button"
                onClick={() => toggleRestriction(allergy)}
                className={`pressable rounded-full px-3 py-1 text-sm font-bold ${
                  active ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
                }`}
              >
                {active && '✓ '}{allergy}
              </button>
            )
          })}
        </div>
        <div className="mt-3 flex gap-2">
          <TextInput
            value={newRestriction}
            onChange={setNewRestriction}
            placeholder="Annan allergi..."
          />
          <GhostButton onClick={addCustomRestriction}>Lägg till</GhostButton>
        </div>
        {prefs.dietaryRestrictions.filter(
          (r) => !COMMON_ALLERGIES.map((a) => a.toLowerCase()).includes(r.toLowerCase())
        ).length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {prefs.dietaryRestrictions
              .filter((r) => !COMMON_ALLERGIES.map((a) => a.toLowerCase()).includes(r.toLowerCase()))
              .map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => toggleRestriction(r)}
                  className="pressable rounded-full bg-ember px-2 py-0.5 text-xs font-bold text-white"
                >
                  ✓ {r} ✕
                </button>
              ))}
          </div>
        )}
      </Card>

      <Card>
        <SectionLabel>Snabbmiddagar</SectionLabel>
        <p className="mb-3 text-sm font-semibold text-ink-faint">
          Vilka dagar föredrar ni snabba middagar (max {prefs.quickDinnerMaxMinutes} min)?
        </p>
        <div className="flex flex-wrap gap-2">
          {([0, 1, 2, 3, 4, 5, 6] as WeekdayIndex[]).map((day) => {
            const active = prefs.quickWeekdayDinners.includes(day)
            return (
              <button
                key={day}
                type="button"
                onClick={() => toggleQuickDay(day)}
                className={`pressable rounded-lg px-3 py-2 text-sm font-bold ${
                  active ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
                }`}
              >
                {WEEKDAY_LABELS[day]}
              </button>
            )
          })}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <span className="text-sm font-bold">Max tillagningstid:</span>
          <TextInput
            value={maxMinutes || String(prefs.quickDinnerMaxMinutes)}
            onChange={setMaxMinutes}
            placeholder="30"
            inputMode="numeric"
          />
          <span className="text-sm font-semibold text-ink-faint">minuter</span>
        </div>
      </Card>

      <Card>
        <SectionLabel>Veckobudget (valfritt)</SectionLabel>
        <p className="mb-3 text-sm font-semibold text-ink-faint">
          Sätt en ungefärlig budget för veckans matinköp.
        </p>
        <div className="flex items-center gap-2">
          <TextInput
            value={budget || (prefs.weeklyBudgetSek ? String(prefs.weeklyBudgetSek) : '')}
            onChange={setBudget}
            placeholder="Ingen gräns"
            inputMode="numeric"
          />
          <span className="text-sm font-semibold text-ink-faint">kr/vecka</span>
        </div>
      </Card>

      <Card>
        <SectionLabel>AI-assisterad planering (valfritt)</SectionLabel>
        <p className="mb-3 text-sm font-semibold text-ink-faint">
          Konfigurera en LLM API (OpenAI, Anthropic, xAI, etc.) för kreativa menyförslag.
          Planeringen fungerar utan AI — detta är helt valfritt.
        </p>
        {prefs.aiConfig?.hasApiKey ? (
          <div className="rounded-lg bg-paper-deep/60 p-3">
            <p className="text-sm font-bold">
              ✓ AI konfigurerad: {prefs.aiConfig.model} @ {prefs.aiConfig.endpointUrl}
            </p>
            <div className="mt-2">
              <GhostButton onClick={handleClearAiConfig}>Ta bort AI-konfiguration</GhostButton>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <TextInput
                value={aiUrl}
                onChange={setAiUrl}
                placeholder="https://api.openai.com/v1"
              />
              <TextInput
                value={aiModel}
                onChange={setAiModel}
                placeholder="gpt-4o-mini"
              />
              <TextInput
                value={aiKey}
                onChange={setAiKey}
                placeholder="API-nyckel"
              />
            </div>
            <div className="mt-2 flex items-center gap-2">
              <PrimaryButton onClick={handleSaveAiConfig} disabled={aiSaving}>
                {aiSaving ? 'Sparar...' : 'Spara AI-konfiguration'}
              </PrimaryButton>
              {aiNote && <span className="text-sm font-bold text-ember-deep">{aiNote}</span>}
            </div>
          </>
        )}
      </Card>
    </>
  )
}
