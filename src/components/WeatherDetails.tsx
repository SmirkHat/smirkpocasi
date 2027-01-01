import type { WeatherDetails as Details } from '../../handlers/weatherDetails'
import { useWeatherDetails } from '../hooks/useWeatherDetails'
import type { TemperatureBand } from '../server/temperatureSpread'
import { formatClock, formatDateTime, formatDecimal } from '../utils/formatters'
import { ForeignAvalanche } from './ForeignAvalanche'
import { SoilMoistureCard } from './SoilMoistureCard'
import { UpperAir } from './UpperAir'

const section = 'space-y-2 border-t border-border px-4 py-4 text-sm sm:px-5'

function Band({ value, min, max }: { value?: TemperatureBand; min: number; max: number }) {
  if (!value) return <td className="text-center text-muted-foreground">—</td>
  const position = (n: number) => `${100 * (n - min) / (max - min)}%`
  return (
    <td className="px-1 py-2 text-center">
      <span className="text-balance">{formatDecimal(value.low, 1, { trim: true })} až {formatDecimal(value.high, 1, { trim: true })}°</span>
      <span className="sr-only">, medián {formatDecimal(value.median)} °C</span>
      <span aria-hidden="true" className="relative mt-1.5 block h-1 rounded-full bg-foreground/5">
        <span className="absolute inset-y-0 rounded-full bg-sky-400/65" style={{ left: position(value.low), right: position(min + max - value.high) }} />
        <span className="absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground" style={{ left: position(value.median) }} />
      </span>
    </td>
  )
}

export function SpreadTable({ spread, timeZone }: { spread: Details['spread']; timeZone: string }) {
  const values = spread.flatMap(row => [row.aifs, row.claef]).filter((v): v is TemperatureBand => !!v)
  if (!values.length) return null
  const min = Math.min(...values.map(v => v.low)) - 1
  const max = Math.max(...values.map(v => v.high)) + 1
  const global = spread.some(row => row.aifs)
  const local = spread.some(row => row.claef)
  return (
    <section className={section}>
      <h3 className="font-semibold">Rozpětí teplot</h3>
      <p className="text-pretty text-muted-foreground">Pruh ukazuje prostředních 80 % scénářů, tečka medián.</p>
      <table className="w-full table-fixed text-xs tabular-nums sm:text-sm">
        <thead className="text-center text-muted-foreground">
          <tr>
            <th className="w-[30%] pb-1 text-left font-medium">Čas</th>
            {global && <th className="pb-1 font-medium">AIFS</th>}
            {local && <th className="pb-1 font-medium">C-LAEF</th>}
          </tr>
        </thead>
        <tbody>
          {spread.map(row => (
            <tr key={row.time} className="border-t border-border">
              <th scope="row" className="text-left font-medium">{formatDateTime(new Date(row.time), timeZone)}</th>
              {global && <Band value={row.aifs} min={min} max={max} />}
              {local && <Band value={row.claef} min={min} max={max} />}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted-foreground">
        {global && <a className="underline" href="https://open-meteo.com/en/docs/ensemble-api">ECMWF AIFS přes Open-Meteo</a>}
        {global && local && ' · '}
        {local && <a className="underline" href="https://data.hub.geosphere.at/dataset/ensemble-v2-1h-1km">GeoSphere Austria C-LAEF</a>}
        {' · '}<a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
      </p>
    </section>
  )
}

function Rain({ rain, now, timeZone }: { rain: NonNullable<Details['rain']>; now: number; timeZone: string }) {
  const steps = rain.steps.filter(s => s.time > now)
  if (now - rain.time >= 20 * 60_000 || (!steps.length && rain.rate == null)) return null
  return (
    <section className={section}>
      <h3 className="font-semibold">Srážky podle IMGW · mm/h</h3>
      <dl className="flex flex-wrap gap-3 tabular-nums">
        {[rain, ...steps].map(row => row.rate != null && (
          <div key={row.time}>
            <dt className="text-xs text-muted-foreground">{formatClock(new Date(row.time), timeZone)}</dt>
            <dd className={row.rate > 0 ? 'font-medium text-sky-500' : undefined}>{formatDecimal(row.rate, 2, { trim: true })}</dd>
          </div>
        ))}
      </dl>
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">Radar v {formatClock(new Date(rain.time), timeZone)} a následná předpověď · IMGW-PIB</summary>
        <p>Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy. Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone.</p>
      </details>
    </section>
  )
}

function RoadWeatherCard({ road, timeZone }: { road: NonNullable<Details['road']>; timeZone: string }) {
  return (
    <section className={section}>
      <h3 className="font-semibold">Sjízdnost a dohlednost</h3>
      <p className="font-medium">{road.areaName}</p>
      {road.passability.map((line) => <p key={line} className="text-pretty">{line}</p>)}
      {road.annotation ? <p className="text-pretty text-muted-foreground">{road.annotation}</p> : null}
      {road.weather ? <p className="text-pretty text-muted-foreground">{road.weather}</p> : null}
      {road.temperature ? <p className="text-muted-foreground">{road.temperature}</p> : null}
      <p className="text-xs text-muted-foreground">
        Aktualizováno {formatDateTime(road.changedAt, timeZone)} ·{' '}
        <a className="underline" href="https://dopravniinfo.gov.cz/" rel="noreferrer" target="_blank">ŘSD ČR – NDIC</a>
        {' · '}<a className="underline" href="https://creativecommons.org/licenses/by-sa/4.0/" rel="noreferrer" target="_blank">CC BY-SA 4.0</a>
      </p>
    </section>
  )
}

function ImsSnowCard({ snowCover }: { snowCover: NonNullable<Details['snowCover']> }) {
  return (
    <section className={section}>
      <h3 className="font-semibold">Sněhová pokrývka · satelitní odhad</h3>
      <p>{snowCover.covered ? 'Souvislý sníh v okolí (mřížka ~24 km).' : 'Bez souvislého sněhu v okolí (mřížka ~24 km).'}</p>
      <p className="text-xs text-muted-foreground">
        Stav k {snowCover.date} ·{' '}
        <a className="underline" href="https://nsidc.org/data/g02156/versions/1" rel="noreferrer" target="_blank">NOAA / U.S. National Ice Center (IMS)</a>
      </p>
    </section>
  )
}

export default function WeatherDetails({ lat, lon, now, timeZone }: { lat: number; lon: number; now: number; timeZone: string }) {
  const { data, retry } = useWeatherDetails(lat, lon)
  if (data === undefined) return <p role="status" className={section}>Načítám místní údaje…</p>
  if (!data || (!data.soil && !data.profiles && !data.rain && !data.avalanche && !data.road && !data.snowCover && !data.spread.length)) {
    return <p className={section}>Další údaje pro toto místo teď chybí. <button type="button" className="underline" onClick={retry}>Zkusit znovu</button></p>
  }
  return (
    <>
      <ForeignAvalanche data={data.avalanche} now={now} />
      {data.road && <RoadWeatherCard road={data.road} timeZone={timeZone} />}
      {data.rain && <Rain rain={data.rain} timeZone={timeZone} now={now} />}
      <SoilMoistureCard soil={data.soil} />
      {data.snowCover && <ImsSnowCard snowCover={data.snowCover} />}
      <SpreadTable spread={data.spread} timeZone={timeZone} />
      <UpperAir data={data.profiles} />
    </>
  )
}
