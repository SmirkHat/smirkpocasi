import { useEffect, useRef, useState } from 'react'
import { IconCloudFilled, IconMapPinFilled } from '@/components/ui/icons'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTab } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { RADAR_SOURCES, RADAR_SOURCE_PURPOSES, SATELLITE_LAYERS, type RadarSource, type SatelliteLayerId } from '../config/radar'

/** At the bottom, next to the time: a thumb holding the phone does not reach the top of the map. */
export function RadarChoices({ source, available, onSourceChange, satelliteLayer, onSatelliteChange, placeName, onPlaceClick }: {
  source: RadarSource
  available: Record<RadarSource, boolean>
  onSourceChange: (source: RadarSource) => void
  satelliteLayer: SatelliteLayerId
  onSatelliteChange: (layer: SatelliteLayerId) => void
  placeName: string
  onPlaceClick: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const activeSatellite = SATELLITE_LAYERS.find((entry) => entry.id === satelliteLayer) ?? SATELLITE_LAYERS[0]
  const satelliteOn = activeSatellite.id !== 'off'

  useEffect(() => {
    if (!menuOpen) return
    const closeOnOutside = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [menuOpen])

  return (
    <div className="flex items-center gap-1.5">
      <Tabs value={source} onValueChange={(next: RadarSource) => available[next] && onSourceChange(next)}>
        <TabsList aria-label="Zdroj radaru">
          {RADAR_SOURCES.map((name) => (
            <TabsTab
              key={name}
              value={name}
              disabled={!available[name]}
              title={available[name] ? RADAR_SOURCE_PURPOSES[name].hint : name === 'opera' ? 'Místo je mimo evropskou radarovou mapu' : 'Radary ČHMÚ vidí jen Česko a nejbližší okolí'}
              className="px-1 text-sm max-[380px]:text-xs min-[410px]:px-1.5 data-disabled:pointer-events-auto data-disabled:cursor-not-allowed sm:h-9 sm:px-2 pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-top-[7px] pointer-coarse:after:-bottom-[3px]"
            >
              {RADAR_SOURCE_PURPOSES[name].label}
            </TabsTab>
          ))}
        </TabsList>
      </Tabs>
      <div ref={menuRef} className="relative">
        <Button
          variant="secondary"
          className={cn('px-2.5 text-sm sm:h-10 sm:px-3', satelliteOn && 'bg-foreground text-background hover:bg-foreground/90')}
          onClick={() => setMenuOpen((open) => !open)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          title="Družicové vrstvy Meteosat (EUMETSAT, CC BY 4.0)"
        >
          <IconCloudFilled aria-hidden="true" />
          <span className="max-lg:sr-only">{satelliteOn ? activeSatellite.label : 'Satelit'}</span>
        </Button>
        {menuOpen ? (
          <div
            role="menu"
            aria-label="Družicové vrstvy EUMETSAT"
            className="absolute right-0 bottom-full z-20 mb-2 min-w-44 rounded-lg border border-border bg-background p-1 shadow-lg"
          >
            {SATELLITE_LAYERS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="menuitemradio"
                aria-checked={entry.id === satelliteLayer}
                className={cn(
                  'flex w-full items-center rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-ring',
                  entry.id === satelliteLayer && 'bg-foreground/10 font-medium',
                )}
                onClick={() => {
                  onSatelliteChange(entry.id)
                  setMenuOpen(false)
                }}
              >
                {entry.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <Button
        variant="secondary"
        className="min-w-0 shrink gap-1 px-2 text-sm max-sm:flex-1 sm:h-10 sm:gap-1.5 sm:max-w-28 sm:px-3 lg:max-w-44"
        onClick={onPlaceClick}
        aria-haspopup="dialog"
        aria-label={`Změnit místo: ${placeName}`}
      >
        <IconMapPinFilled aria-hidden="true" />
        {/* Not where a letter or two would fit, nor between a phone and a tablet, where the slider needs the room more. */}
        <span className="truncate max-[350px]:hidden sm:max-md:hidden">{placeName}</span>
      </Button>
    </div>
  )
}
