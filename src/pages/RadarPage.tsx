import { useEffect, useState } from 'react'
import { useHydrated } from '@tanstack/react-router'
import { AppPage } from '../components/AppChrome'
import RadarMap from '../components/RadarMap'
import { useWeatherStore } from '../store/weatherStore'

/** A little longer than the cross-fade between pages, --t-base in styles.css. */
const PAGE_CHANGE_MS = 230

/** Building the map blocks the page, so coming from another page it waits until the cross-fade is over. */
function useMapTurn() {
  const hydrated = useHydrated()
  const [cameFromPage] = useState(hydrated)
  const [fadeIsOver, setFadeIsOver] = useState(false)

  useEffect(() => {
    if (!cameFromPage) return undefined
    const timer = setTimeout(() => setFadeIsOver(true), PAGE_CHANGE_MS)
    return () => clearTimeout(timer)
  }, [cameFromPage])

  return hydrated && (!cameFromPage || fadeIsOver)
}

export default function RadarPage() {
  const location = useWeatherStore((state) => state.location)
  const canShowMap = useMapTurn()

  return (
    <AppPage fillViewport contentClassName="max-w-none">
      <h1 className="sr-only">Radar srážek</h1>
      <div className="flex min-h-0 flex-1 flex-col bg-map">
        {canShowMap ? <RadarMap location={location} fullscreen /> : null}
      </div>
    </AppPage>
  )
}
