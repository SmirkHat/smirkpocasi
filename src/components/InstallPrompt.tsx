import { useEffect, useState } from 'react'
import { IconDownloadFilled } from '@/components/ui/icons'
import { Button } from '@/components/ui/button'
import { hapticLight, hapticMedium } from '@/utils/haptics'

const DISMISS_KEY = 'smirkpocasi:install-dismissed'
const DISMISS_MS = 1000 * 60 * 60 * 24 * 30 // 30 days

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function isStandalone() {
  if (typeof window === 'undefined') return true
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    // iOS Safari
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
  )
}

function isDismissedRecently() {
  try {
    const raw = localStorage.getItem(DISMISS_KEY)
    if (!raw) return false
    const at = Number(raw)
    if (!Number.isFinite(at)) return false
    return Date.now() - at < DISMISS_MS
  } catch {
    return false
  }
}

/**
 * Chrome/Edge install affordance. Shows once until dismissed; hidden in standalone. It comes seconds after the page,
 * so it stands at the end of it: anywhere above, it would push down what somebody is reading.
 */
export function InstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (isStandalone() || isDismissedRecently()) return undefined

    const onPrompt = (event: Event) => {
      event.preventDefault()
      setDeferred(event as BeforeInstallPromptEvent)
      // Delay so it doesn't fight first-paint / permission dialogs.
      window.setTimeout(() => setVisible(true), 4000)
    }

    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  if (!visible || !deferred) return null

  async function install() {
    hapticMedium()
    await deferred.prompt()
    const choice = await deferred.userChoice
    setVisible(false)
    setDeferred(null)
    if (choice.outcome === 'dismissed') {
      try {
        localStorage.setItem(DISMISS_KEY, String(Date.now()))
      } catch {
        // ignore
      }
    }
  }

  function dismiss() {
    hapticLight()
    setVisible(false)
    setDeferred(null)
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()))
    } catch {
      // ignore
    }
  }

  return (
    <div className="motion-rise mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-card p-4 sm:mb-6 sm:p-5">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-background">
        <img src="/logo.svg" alt="" width={36} height={22} className="h-5.5 w-auto" decoding="async" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="leading-tight font-semibold">Přidat na plochu</p>
        <p className="mt-1 text-sm text-pretty text-muted-foreground">
          SmirkPočasí jako aplikace: rychlejší start a celá obrazovka bez prohlížeče.
        </p>
      </div>
      <div className="flex gap-2 max-sm:w-full max-sm:*:flex-1">
        <Button type="button" variant="secondary" onClick={dismiss}>
          Teď ne
        </Button>
        <Button type="button" onClick={() => void install()}>
          <IconDownloadFilled aria-hidden="true" />
          Nainstalovat
        </Button>
      </div>
    </div>
  )
}
