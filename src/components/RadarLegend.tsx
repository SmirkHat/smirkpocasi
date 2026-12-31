import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { BASEMAP } from '../config/basemap'
import type { RadarSource } from '../config/radar'
import { SMIRKHAT_RAINVIEWER_COLOR_SCHEME } from '../config/rainviewer'

/** The colours the map is painted with, so that the legend cannot drift away from them. */
function legendColors(stops: number[][], fromDbz: number, toDbz: number) {
  return stops
    .filter(([dbz]) => dbz >= fromDbz && dbz <= toDbz)
    .map(([, red, green, blue]) => `rgb(${red} ${green} ${blue})`)
}

const RAIN_COLORS = legendColors(SMIRKHAT_RAINVIEWER_COLOR_SCHEME.stops, 5, 64)
const SNOW_COLORS = legendColors(SMIRKHAT_RAINVIEWER_COLOR_SCHEME.snowStops, 5, 45)

function Swatches({ colors, className }: { colors: string[]; className: string }) {
  return (
    <span aria-hidden="true" className={cn('flex h-2 overflow-hidden rounded-xs', className)}>
      {colors.map((color) => <span key={color} className="flex-1" style={{ backgroundColor: color }} />)}
    </span>
  )
}

function LegendItem({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cn('flex items-center gap-1 leading-4 whitespace-nowrap', className)}>{children}</span>
}

export function RadarLegend({ source, snow, className }: { source: RadarSource; snow: boolean; className?: string }) {
  return (
    <div role="group" aria-label="Legenda radaru" className={className}>
      <LegendItem>
        slabé
        <Swatches colors={RAIN_COLORS} className="w-24" />
        silné
      </LegendItem>
      {source === 'chmi' ? <LegendItem>i srážky ve výšce</LegendItem> : null}
      {source === 'opera' ? <LegendItem>max. za 10 min</LegendItem> : null}
      {source === 'chmi' || source === 'opera' ? null : (
        // It comes and goes from one picture to the next, so its place is kept or the slider would move.
        <LegendItem className={snow ? undefined : 'invisible'}>
          sníh
          <Swatches colors={SNOW_COLORS} className="w-5" />
        </LegendItem>
      )}
    </div>
  )
}

/** Apart from the rest: on a phone the legend shares its two lines with the lightning, and a third would move the slider. */
export function RangeLegend({ source }: { source: RadarSource }) {
  if (source === 'librewxr') return null
  return (
    <LegendItem>
      <span aria-hidden="true" className="size-2 rounded-xs bg-slate-400/40" />
      {source === 'opera' ? 'bez dat' : 'mimo dosah'}
    </LegendItem>
  )
}

function CreditLink({ href, title, children }: { href: string; title?: string; children: ReactNode }) {
  return (
    <a className="rounded-sm py-1 leading-4 whitespace-nowrap underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" href={href} rel="noreferrer" target="_blank" title={title}>
      {children}
    </a>
  )
}

export function RadarCredits({ source, className }: { source: RadarSource; className?: string }) {
  return (
    // A little tighter, so that all of it is one line on a phone 360 pixels wide.
    <div className={cn('max-sm:tracking-[-0.015em]', className)}>
      {source === 'chmi' ? <span className="py-1 leading-4">Radar ČHMÚ</span> : null}
      {source === 'opera' ? (
        <>
          <CreditLink href="https://api.meteogate.eu/eu-eumetnet-weather-radar" title="OPERA CIRRUS přes MeteoGate, přepočteno a vyhlazeno">
            EUMETNET OPERA / Météo-France
          </CreditLink>
          <CreditLink href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</CreditLink>
          <span>upraveno, část odrazů dopočtena</span>
        </>
      ) : null}
      {source === 'rainviewer' ? <CreditLink href="https://www.rainviewer.com/">Radar RainViewer</CreditLink> : null}
      {source === 'librewxr' ? (
        <>
          <CreditLink href="https://librewxr.net/">Radar LibreWXR (librewxr.net)</CreditLink>
          <CreditLink href="https://github.com/JoshuaKimsey/LibreWXR#data-sources" title="EUMETNET OPERA, DPC, NOAA, ECMWF, DMI, DWD a další">
            zdroje dat
          </CreditLink>
        </>
      ) : null}
      <CreditLink href="https://www.openstreetmap.org/copyright">© OpenStreetMap</CreditLink>
      {BASEMAP.isCarto ? <CreditLink href="https://carto.com/attributions">© CARTO</CreditLink> : null}
    </div>
  )
}

/** In the words of EUMETSAT's data policy. */
export function SatelliteCredit({ timeMs, className }: { timeMs: number; className?: string }) {
  return (
    <p lang="en" className={cn('max-sm:tracking-[-0.015em]', className)}>
      <CreditLink href="https://user.eumetsat.int/data-access/eumetview">
        Contains modified EUMETSAT Meteosat data {new Date(timeMs).getUTCFullYear()}
      </CreditLink>
      , <CreditLink href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</CreditLink>
    </p>
  )
}
