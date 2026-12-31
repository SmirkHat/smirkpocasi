import { IconCloudFilled, IconMapPinFilled } from '@/components/ui/icons'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTab } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { RADAR_SOURCES, RADAR_SOURCE_PURPOSES, type RadarSource } from '../config/radar'

/** At the bottom, next to the time: a thumb holding the phone does not reach the top of the map. */
export function RadarChoices({ source, available, onSourceChange, cloudsOn, onCloudsChange, placeName, onPlaceClick }: {
  source: RadarSource
  available: Record<RadarSource, boolean>
  onSourceChange: (source: RadarSource) => void
  cloudsOn: boolean
  onCloudsChange: (on: boolean) => void
  placeName: string
  onPlaceClick: () => void
}) {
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
      <Button
        variant="secondary"
        className={cn('px-2.5 text-sm sm:h-10 sm:px-3', cloudsOn && 'bg-foreground text-background hover:bg-foreground/90')}
        onClick={() => onCloudsChange(!cloudsOn)}
        aria-pressed={cloudsOn}
        title="Živá oblačnost z družice Meteosat (EUMETSAT, CC BY 4.0)"
      >
        <IconCloudFilled aria-hidden="true" />
        <span className="max-lg:sr-only">Satelit</span>
      </Button>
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
