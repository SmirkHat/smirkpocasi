import type { UpperAirData } from '@/server/upperAir'
import { formatDateTime, formatDecimal, formatWind, formatWindDirection } from '@/utils/formatters'

export function UpperAir({ data }: { data: UpperAirData | null }) {
  if (!data) return null
  const { wind, sounding } = data
  return (
    <section className="space-y-3 border-t border-border px-4 py-4 text-sm sm:px-5">
      <h3 className="font-semibold">Počasí ve výšce</h3>
      <div className="grid gap-x-10 gap-y-4 sm:grid-cols-2">
        {wind && (
          <table className="text-right tabular-nums">
            <caption className="pb-2 text-left">
              <strong className="font-medium">Vítr · {wind.station}</strong>
              <span className="block text-xs text-muted-foreground">
                {wind.distanceKm} km od místa · {formatDateTime(new Date(wind.time), 'Europe/Prague')}
              </span>
            </caption>
            <thead className="text-xs text-muted-foreground">
              <tr><th className="text-left">m n. m.</th><th>Rychlost</th><th>Odkud fouká</th></tr>
            </thead>
            <tbody>
              {wind.levels.map(row => (
                <tr key={row.height} className="border-t border-border">
                  <td className="py-1 text-left">{row.height}</td>
                  <td>{formatWind(row.speed)}</td>
                  <td>{row.speed ? formatWindDirection(row.direction) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {sounding && (
          <table className="text-right tabular-nums">
            <caption className="pb-2 text-left">
              <strong className="font-medium">Radiosonda · {sounding.station}</strong>
              <span className="block text-xs text-muted-foreground">
                {sounding.distanceKm} km od místa · start {formatDateTime(new Date(sounding.time), 'Europe/Prague')}
              </span>
            </caption>
            <thead className="text-xs text-muted-foreground">
              <tr><th className="text-left">Výška (gpm)</th><th>Teplota</th><th>Vlhkost</th></tr>
            </thead>
            <tbody>
              {sounding.levels.map(row => (
                <tr key={row.height} className="border-t border-border">
                  <td className="py-1 text-left">{row.height}</td>
                  <td>{formatDecimal(row.temperature)} °C</td>
                  <td>{row.humidity} %</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {sounding && 'Výška sondy je v geopotenciálních metrech (gpm), přibližně v metrech nad mořem. '}
        Výběr měření <a className="underline" href="https://opendata.chmi.cz/meteorology/weather/">ČHMÚ</a>
        {' · '}<a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
      </p>
    </section>
  )
}
