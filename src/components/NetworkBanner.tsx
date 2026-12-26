import { useEffect, useState } from 'react'
import { IconWifi, IconWifiOff } from '@/components/ui/icons'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useOnlineStatus } from '@/hooks/useOnlineStatus'

/**
 * Sticky strip when the device loses network. Stays quiet while online.
 */
export function NetworkBanner() {
  const online = useOnlineStatus()
  const [wasOffline, setWasOffline] = useState(false)
  const [showBack, setShowBack] = useState(false)

  useEffect(() => {
    if (!online) {
      setWasOffline(true)
      setShowBack(false)
      return undefined
    }
    if (!wasOffline) return undefined
    setShowBack(true)
    const id = window.setTimeout(() => setShowBack(false), 2500)
    return () => window.clearTimeout(id)
  }, [online, wasOffline])

  if (!online) {
    return (
      <div className="motion-panel mx-auto w-full max-w-6xl px-4 pt-3 sm:px-6 lg:px-8">
        <Alert variant="warning">
          <IconWifiOff stroke={2.25} aria-hidden="true" />
          <AlertTitle>Bez připojení k internetu</AlertTitle>
          <AlertDescription>Zobrazena jsou poslední uložená data. Po obnovení připojení se načtou nová.</AlertDescription>
        </Alert>
      </div>
    )
  }

  if (showBack) {
    return (
      <div className="motion-panel mx-auto w-full max-w-6xl px-4 pt-3 sm:px-6 lg:px-8">
        <Alert variant="success">
          <IconWifi stroke={2.25} aria-hidden="true" />
          <AlertTitle>Připojení je zpět</AlertTitle>
          <AlertDescription>Data se zase aktualizují.</AlertDescription>
        </Alert>
      </div>
    )
  }

  return null
}
