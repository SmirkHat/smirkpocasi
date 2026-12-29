import { useEffect, useState, type ReactNode } from 'react'
import { IconWifi, IconWifiOff, IconXFilled } from '@/components/ui/icons'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useOnlineStatus } from '@/hooks/useOnlineStatus'

/** Over the page, above the bottom bar of a phone and in the corner of a wider screen, so that nothing under it moves. */
function NetworkNotice({ children }: { children: ReactNode }) {
  return (
    <div className="motion-rise fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 overflow-hidden rounded-2xl border border-border bg-popover sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-96">
      {children}
    </div>
  )
}

/** Speaks up when the device loses the network and when it is back. Stays quiet while online. */
export function NetworkBanner() {
  const online = useOnlineStatus()
  const [wasOffline, setWasOffline] = useState(false)
  const [showBack, setShowBack] = useState(false)
  const [isDismissed, setIsDismissed] = useState(false)

  useEffect(() => {
    if (!online) {
      setWasOffline(true)
      setShowBack(false)
      setIsDismissed(false)
      return undefined
    }
    if (!wasOffline) return undefined
    setShowBack(true)
    const id = window.setTimeout(() => setShowBack(false), 2500)
    return () => window.clearTimeout(id)
  }, [online, wasOffline])

  if (!online) {
    if (isDismissed) return null
    return (
      <NetworkNotice>
        <Alert variant="warning" className="pr-12">
          <IconWifiOff stroke={2.25} aria-hidden="true" />
          <AlertTitle>Bez připojení k internetu</AlertTitle>
          <AlertDescription>Ukazujeme poslední uložená data.</AlertDescription>
        </Alert>
        <Button variant="ghost" size="icon-sm" className="absolute top-2 right-2" aria-label="Zavřít" onClick={() => setIsDismissed(true)}>
          <IconXFilled aria-hidden="true" />
        </Button>
      </NetworkNotice>
    )
  }

  if (showBack) {
    return (
      <NetworkNotice>
        <Alert variant="success">
          <IconWifi stroke={2.25} aria-hidden="true" />
          <AlertTitle>Připojení je zpět</AlertTitle>
          <AlertDescription>Data se zase aktualizují.</AlertDescription>
        </Alert>
      </NetworkNotice>
    )
  }

  return null
}
