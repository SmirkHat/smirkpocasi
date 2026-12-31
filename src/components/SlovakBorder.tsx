import type { HomeFields } from '../utils/homeFields'
import { formatClock, formatDateTime } from '../utils/formatters'
import { IconAlertTriangleFilled } from './ui/icons'

const levels = { Extreme: '3. stupeň', Severe: '2. stupeň', Moderate: '1. stupeň' }
const hazards = {
  rain: 'Déšť', wind: 'Vítr', 'wind on mountains': 'Vítr na horách', thunderstorm: 'Bouřky',
  thunderstorms: 'Bouřky', 'snow/ice': 'Sníh nebo náledí', fog: 'Mlha', 'extreme high temperature': 'Vedro',
  'extreme low temperature': 'Mráz', flood: 'Povodeň', 'rain-flood': 'Povodeň z deště', avalanche: 'Laviny',
}

function hazard(event: string) {
  const name = event.toLowerCase().replace(/^(moderate|severe|extreme) /, '').replace(/ warning$/, '')
  return hazards[name] ?? event
}

export default function SlovakBorder({ report, now }: { report: HomeFields['slovakBorder']; now: number }) {
  if (!report) return null
  const { rain, warnings } = report
  const showRain = rain && now - Date.parse(rain.time) <= 20 * 60_000
  const relevant = warnings?.filter(w => Date.parse(w.expires) > now)
  return (
    <section aria-label="Slovensko u hranic" className="space-y-1 text-sm leading-relaxed">
      <h3 className="font-semibold">Slovensko u hranic · SHMÚ</h3>
      {relevant?.map(w => (
        <a key={w.id} className="flex items-start gap-2 rounded-sm hover:underline focus-visible:outline-2" href={'https://meteoalarm.org?geocode=EMMA_ID:' + w.district} target="_blank" rel="noreferrer">
          <IconAlertTriangleFilled aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong>{hazard(w.event)} · okres {w.area}</strong> · {levels[w.severity]}
            <span className="block tabular-nums">Od {formatDateTime(w.onset, 'Europe/Bratislava')} do {formatDateTime(w.expires, 'Europe/Bratislava')}</span>
          </span>
        </a>
      ))}
      {!warnings && <p>Slovenské výstrahy se nepodařilo načíst.</p>}
      {showRain ? (
        <p>{rain.name} ({rain.km || '< 1'} km) · {String(rain.mm).replace('.', ',')} mm za 5 minut do {formatClock(rain.time, 'Europe/Bratislava')}</p>
      ) : <p>Aktuální měření srážek není k dispozici.</p>}
      <details className="text-xs text-foreground/80">
        <summary className="cursor-pointer py-1">Zdroje a platnost pro Slovensko</summary>
        <p>Výstrahy platí jen pro uvedené slovenské okresy. Údaje mohou mít zpoždění.</p>
        <p>
          <a className="underline" href="https://opendata.shmu.sk/meteorology/precipitation/now/">SHMÚ</a> · součet minutových měření.
          {' '}<a className="underline" href="https://meteoalarm.org?region=SK">MeteoAlarm / EUMETNET</a> · výběr a překlad výstrah SHMÚ.
          {' '}Hranice podle SHMÚ a ČÚZK, RÚIAN (zjednodušeno).{' '}
          <a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
        </p>
      </details>
    </section>
  )
}
