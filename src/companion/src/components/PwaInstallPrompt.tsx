import { useEffect, useState } from 'react'
import { Card, GhostButton, PrimaryButton, SectionLabel } from './ui'

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export function usePwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [isInstalled, setIsInstalled] = useState(false)
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem('pwa-install-dismissed') === 'true'
  )

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true

    if (isStandalone) {
      setIsInstalled(true)
      return
    }

    const handler = (e: Event) => {
      e.preventDefault()
      setDeferredPrompt(e as BeforeInstallPromptEvent)
    }

    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  const install = async () => {
    if (!deferredPrompt) return false
    await deferredPrompt.prompt()
    const { outcome } = await deferredPrompt.userChoice
    setDeferredPrompt(null)
    return outcome === 'accepted'
  }

  const dismiss = () => {
    setDismissed(true)
    localStorage.setItem('pwa-install-dismissed', 'true')
  }

  return {
    canInstall: deferredPrompt !== null && !isInstalled && !dismissed,
    isInstalled,
    install,
    dismiss,
    isIos: /iPad|iPhone|iPod/.test(navigator.userAgent) && !('MSStream' in window)
  }
}

export function PwaInstallBanner() {
  const { canInstall, install, dismiss, isIos, isInstalled } = usePwaInstallPrompt()
  const [showIosGuide, setShowIosGuide] = useState(false)

  if (isInstalled) return null

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true

  if (isStandalone) return null

  if (showIosGuide) {
    return (
      <Card className="animate-rise mb-4">
        <SectionLabel>Installera på iPhone/iPad</SectionLabel>
        <ol className="mt-2 list-decimal list-inside text-sm font-semibold text-ink space-y-2">
          <li>Tryck på <span className="font-bold">Dela</span>-knappen i Safari (den fyrkantiga ikonen med en pil uppåt)</li>
          <li>Scrolla ner och tryck på <span className="font-bold">"Lägg till på hemskärmen"</span></li>
          <li>Tryck på <span className="font-bold">"Lägg till"</span> uppe till höger</li>
        </ol>
        <div className="mt-3 flex gap-2">
          <GhostButton onClick={() => setShowIosGuide(false)}>Stäng</GhostButton>
        </div>
      </Card>
    )
  }

  if (isIos && !isInstalled) {
    return (
      <Card className="animate-rise mb-4">
        <div className="flex items-start gap-3">
          <span className="text-2xl">📱</span>
          <div className="flex-1">
            <div className="font-bold text-ink">Installera som app</div>
            <div className="text-sm font-semibold text-ink-faint">
              Få snabb åtkomst från din hemskärm
            </div>
          </div>
        </div>
        <div className="mt-3 flex gap-2">
          <GhostButton onClick={() => dismiss()}>Senare</GhostButton>
          <PrimaryButton onClick={() => setShowIosGuide(true)}>Visa hur</PrimaryButton>
        </div>
      </Card>
    )
  }

  if (!canInstall) return null

  return (
    <Card className="animate-rise mb-4">
      <div className="flex items-start gap-3">
        <span className="text-2xl">📱</span>
        <div className="flex-1">
          <div className="font-bold text-ink">Installera som app</div>
          <div className="text-sm font-semibold text-ink-faint">
            Öppna snabbare från din hemskärm
          </div>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <GhostButton onClick={dismiss}>Senare</GhostButton>
        <PrimaryButton
          onClick={async () => {
            const accepted = await install()
            if (!accepted) dismiss()
          }}
        >
          Installera
        </PrimaryButton>
      </div>
    </Card>
  )
}
