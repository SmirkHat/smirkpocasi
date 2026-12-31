import { useRiverOutlook } from '../hooks/useRiverOutlook'
import { formatDateTime, formatFlow } from '../utils/formatters'
import { DEFAULT_TIME_ZONE } from '../utils/hourlyForecast'

export function RiverOutlook({ stationId, now }: { stationId: string; now: number }) {
  const outlook = useRiverOutlook(stationId)
  if (!outlook) return <p role="status" className="text-xs text-muted-foreground">Načítám výhled průtoku…</p>
  const points = outlook.filter(point => point.time > now)
  if (!points.length) return null
  return (
    <section className="motion-panel space-y-2 border-t border-border pt-3">
      <h4 className="font-semibold">Výhled průtoku · m³/s</h4>
      <table className="w-full text-right text-xs tabular-nums sm:text-sm">
        <thead className="text-muted-foreground">
          <tr>
            <th className="text-left font-medium">Čas</th>
            <th className="font-medium">Medián</th>
            <th className="font-medium">Středních 50 %</th>
          </tr>
        </thead>
        <tbody>
          {points.map(({ time, low, median, high }) => (
            <tr key={time}>
              <th scope="row" className="py-1 text-left font-normal">{formatDateTime(new Date(time), DEFAULT_TIME_ZONE)}</th>
              <td className="font-medium">{formatFlow(median)}</td>
              <td className="text-muted-foreground">{formatFlow(low)}–{formatFlow(high)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted-foreground">Provoz přehrad může průtok změnit. Při povodních sleduj výstrahy ČHMÚ.</p>
      <p className="text-xs text-muted-foreground">Výběr z dat <a href="https://geoglows.ecmwf.int/" className="underline">GEOGLOWS ECMWF Streamflow Service</a> · <a href="https://creativecommons.org/licenses/by/4.0/" className="underline">CC BY 4.0</a></p>
    </section>
  )
}
