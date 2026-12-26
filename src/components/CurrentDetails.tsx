import type { ReactNode } from 'react';
import { IconArrowBigUpFilled } from '@/components/ui/icons';
import { Card, CardHeader, CardPanel, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { FieldSources, type FieldSourceEntry } from './FieldSources';
import {
  formatClock,
  formatDecimal,
  formatPercent,
  formatPrecipitation,
  formatPressure,
  formatRainAmount,
  formatTemperature,
  formatTime,
  formatUvIndex,
  formatVisibility,
  formatWind,
} from '../utils/formatters';
import type { DayRain } from '../utils/dayOutlook';
import { MIN_SHOWN_MM, fallenText, type Fallen } from '../utils/fallenRain';
import { firstAvailable, firstDailyValue } from '../utils/forecast';
import { formatDayMinutes, pragueMinutesInZone } from '../utils/weatherMath';

type FieldSourcesMap = Record<string, FieldSourceEntry[] | undefined> | null | undefined;

const WIND_FROM = ['ze severu', 'ze severovýchodu', 'z východu', 'z jihovýchodu', 'z jihu', 'z jihozápadu', 'ze západu', 'ze severozápadu'];

function windFrom(degrees) {
  const value = Number(degrees);
  if (degrees == null || !Number.isFinite(value)) return null;
  const normalized = ((value % 360) + 360) % 360;
  return { label: WIND_FROM[Math.round(normalized / 45) % 8], downwind: normalized + 180 };
}

function uvLevel(value) {
  if (value == null) return null;
  if (value < 3) return 'nízký';
  if (value < 6) return 'střední';
  if (value < 8) return 'vysoký';
  if (value < 11) return 'velmi vysoký';
  return 'extrémní';
}

function europeanAqiLabel(aqi) {
  if (aqi == null) return null;
  if (aqi <= 20) return 'Výborná';
  if (aqi <= 40) return 'Dobrá';
  if (aqi <= 60) return 'Ušlá';
  if (aqi <= 80) return 'Špatná';
  if (aqi <= 100) return 'Velmi špatná';
  return 'Extrémně špatná';
}

function measuredRain(currentRain) {
  if (!(Number(currentRain?.observedMm60) > 0)) return null;
  // Scaled up from a ten-minute gauge reading: a rate, not what fell over the last hour.
  return `právě naměřeno ${formatDecimal(currentRain.observedMm60)}\u00a0mm/h`;
}

function fallenCredit(today: DayRain['measured']) {
  return `měřil ČHMÚ radarem a srážkoměry${today?.mayBeSnow ? ', sníh přepočtený na vodu' : ''}`;
}

/**
 * The total is a forecast, except for the hours that somebody measured. Models may know nothing of the rain that the radar
 * and a gauge see, and "0,0 mm" would deny it.
 */
function rainTotal(total, currentRain) {
  const isRaining = currentRain?.state === 'raining' || currentRain?.state === 'probably-raining';
  return isRaining && total < 0.05 ? 'pod 0,1 mm' : formatPrecipitation(total);
}

/** Beyond the polar circle the sun may stay up or down all day; the same midnight twice would say neither. */
function sunWords(sunrise: number | null, sunset: number | null) {
  if (sunrise === null && sunset === null) return { value: '—' }
  if (sunrise !== null && sunset !== null) {
    if (sunrise === sunset) return { value: 'nevychází', note: 'polární noc' }
    if (sunset - sunrise >= 24 * 60) return { value: 'nezapadá', note: 'polární den' }
  }
  return { value: `${formatDayMinutes(sunrise) ?? '—'}–${formatDayMinutes(sunset) ?? '—'}`, note: 'východ a západ' }
}

function Detail({
  label,
  value,
  note = null,
  className,
  children = null,
}: {
  label: string
  value: ReactNode
  note?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">
        <span className="text-lg font-semibold tabular-nums">{value}</span>
        {note ? <span className="block text-sm text-muted-foreground">{note}</span> : null}
        {children}
      </dd>
    </div>
  );
}

const POLLEN_LABELS: Record<string, string> = {
  alder_pollen: 'olše',
  birch_pollen: 'bříza',
  grass_pollen: 'trávy',
  mugwort_pollen: 'pelyněk',
  olive_pollen: 'oliva',
  ragweed_pollen: 'ambrózie',
};

function formatPollen(pollen: Record<string, number> | null | undefined) {
  if (!pollen) return null;
  const active = Object.entries(pollen)
    .filter(([, value]) => Number.isFinite(value) && value > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([key, value]) => `${POLLEN_LABELS[key] ?? key} ${Math.round(value)}`);
  return active.length ? `Pyl: ${active.join(', ')} zrn/m³` : null;
}

function AirQualityDetail({ aqi }) {
  // The word is the class ČHMÚ reports. The number is ours: that class placed on the European scale and
  // averaged with the CAMS model, so it must not be called the European index itself.
  const label = aqi.label ?? europeanAqiLabel(aqi.aqi) ?? '—';
  const pollenText = formatPollen(aqi.pollen);
  const readings = [
    aqi.pm25 == null ? null : `PM2,5 ${formatDecimal(aqi.pm25)} µg/m³`,
    aqi.pm10 == null ? null : `PM10 ${formatDecimal(aqi.pm10)} µg/m³`,
    aqi.aqi == null ? null : `náš odhad na evropské stupnici EAQI ${aqi.aqi}`,
    pollenText,
  ].filter(Boolean);

  return (
    <Detail
      className="col-span-full border-t border-border pt-4"
      label="Kvalita ovzduší"
      value={label}
      note={readings.join(', ')}
    >
      <span className="block text-xs text-muted-foreground">
        {[aqi.attribution, aqi.updatedAt ? formatTime(aqi.updatedAt) : null].filter(Boolean).join(', ')}
      </span>
    </Detail>
  );
}

function SpaceWeatherDetail({ spaceWeather }: { spaceWeather: { kp: number; observedAt?: string } }) {
  const note =
    spaceWeather.kp >= 6
      ? 'Silná geomagnetická bouře — možná viditelná polární záře i v Česku'
      : spaceWeather.kp >= 5
        ? 'Geomagnetická bouře — šance na polární záři na severním obzoru'
        : 'Zvýšená geomagnetická aktivita';
  return (
    <Detail
      className="col-span-full border-t border-border pt-4"
      label="Polární záře"
      value={`Kp ${formatDecimal(spaceWeather.kp)}`}
      note={note}
    >
      <span className="block text-xs text-muted-foreground">NOAA SWPC</span>
    </Detail>
  );
}

const GRID_CLASS = 'grid grid-cols-2 gap-4 sm:grid-cols-4';

/** Everything measured or computed for this moment that the hero does not already say. */
export default function CurrentDetails({
  title = 'Právě teď podrobně',
  weather,
  consensusValues,
  currentRain = null,
  rainToday = null,
  rainLastDay = null,
  aqi = null,
  spaceWeather = null,
  fieldSources = null,
  sunrise = null,
  sunset = null,
  timeZone,
  now,
}: {
  title?: string
  weather?: any
  consensusValues?: any
  currentRain?: { state?: string; observedMm60?: number | null } | null
  rainToday?: DayRain | null
  rainLastDay?: Fallen | null
  aqi?: any
  spaceWeather?: { kp: number; observedAt?: string } | null
  fieldSources?: FieldSourcesMap
  sunrise?: number | null
  sunset?: number | null
  timeZone: string
  now: number
}) {
  const current = weather?.current;
  const daily = weather?.daily;
  const formatSunTime = (minutes) => (minutes == null ? '—' : formatDayMinutes(pragueMinutesInZone(minutes, timeZone, now)));

  const windSpeed = consensusValues?.windSpeed ?? current?.windspeed_10m;
  const windGust = consensusValues?.windGust ?? firstAvailable(current, ['windgusts_10m', 'wind_gusts_10m']);
  const wind = windFrom(consensusValues?.windDirection ?? current?.winddirection_10m);
  const humidity = consensusValues?.humidity ?? current?.relative_humidity_2m;
  const dewPoint = consensusValues?.dewPoint ?? current?.dew_point_2m;
  const measured = measuredRain(currentRain);
  const uvIndex = consensusValues?.uvIndex ?? current?.uv_index ?? firstDailyValue(daily, 'uv_index_max');
  const pressure = consensusValues?.pressure ?? current?.pressure_msl ?? current?.surface_pressure;
  const cloudCover = consensusValues?.cloudCover ?? current?.cloud_cover;
  const visibility = consensusValues?.visibility ?? current?.visibility;

  return (
    <Card>
      <CardHeader>
        <CardTitle render={<h2 />}>{title}</CardTitle>
      </CardHeader>
      <CardPanel>
        <dl className={GRID_CLASS}>
          <Detail
            label="Vítr"
            value={
              <>
                {formatWind(windSpeed)}
                {wind ? (
                  <IconArrowBigUpFilled className="mb-0.5 ml-1.5 inline size-4.5 text-primary transition-transform duration-(--t-slow) ease-(--ease-out)" style={{ transform: `rotate(${wind.downwind}deg)` }} aria-hidden="true" />
                ) : null}
              </>
            }
            note={
              <>
                {wind ? <span className="block">{wind.label}</span> : null}
                {windGust == null ? null : <span className="block">nárazy {formatWind(windGust)}</span>}
              </>
            }
          >
            <FieldSources label="Vítr" formatValue={formatWind} sources={fieldSources?.windSpeed} />
          </Detail>
          {rainToday ? (
            <Detail
              label="Srážky dnes"
              value={rainTotal(rainToday.total, currentRain)}
              note={
                <>
                  {measured ? <span className="block">{measured}</span> : null}
                  {!rainToday.measured && rainToday.past >= MIN_SHOWN_MM ? (
                    <span className="block">{formatPrecipitation(rainToday.past)} už je za námi</span>
                  ) : null}
                  {rainToday.measured ? <span className="block">{fallenText(rainToday.measured, timeZone)}</span> : null}
                  {rainToday.measured && !rainLastDay ? <span className="block text-xs">{fallenCredit(rainToday.measured)}</span> : null}
                </>
              }
            />
          ) : null}
          <Detail
            label="Vlhkost"
            value={formatPercent(humidity)}
            note={dewPoint == null ? null : `rosný bod ${formatTemperature(dewPoint)}`}
          >
            <FieldSources label="Vlhkost" formatValue={formatPercent} sources={fieldSources?.humidity} />
          </Detail>
          <Detail label="UV index" value={formatUvIndex(uvIndex)} note={uvLevel(uvIndex)}>
            <FieldSources label="UV index" formatValue={formatUvIndex} sources={fieldSources?.uvIndex} />
          </Detail>
          <Detail label="Slunce" {...sunWords(sunrise, sunset)}>
            {/* Both times come from the same one. */}
            <FieldSources label="Východ slunce" formatValue={formatSunTime} sources={fieldSources?.sunrise} />
          </Detail>
          <Detail label="Oblačnost" value={formatPercent(cloudCover)}>
            <FieldSources label="Oblačnost" formatValue={formatPercent} sources={fieldSources?.cloudCover} />
          </Detail>
          <Detail label="Viditelnost" value={formatVisibility(visibility)}>
            <FieldSources label="Viditelnost" formatValue={formatVisibility} sources={fieldSources?.visibility} />
          </Detail>
          <Detail label="Tlak" value={formatPressure(pressure)} note="u hladiny moře">
            <FieldSources label="Tlak" formatValue={formatPressure} sources={fieldSources?.pressure} />
          </Detail>
          {fieldSources?.precipitationProbability?.length ? (
            <Detail label="Pravděpodobnost srážek teď" value={formatPercent(consensusValues?.precipitationProbability)}>
              <FieldSources label="Pravděpodobnost srážek teď" formatValue={formatPercent} sources={fieldSources.precipitationProbability} />
            </Detail>
          ) : null}
          {rainLastDay ? (
            <Detail
              className="col-span-full border-t border-border pt-4"
              label="Srážky za posledních 24 hodin"
              value={rainLastDay.mm < MIN_SHOWN_MM ? 'téměř žádné' : `asi ${formatRainAmount(rainLastDay.mm)}`}
            >
              <span className="block text-xs text-muted-foreground">
                do {formatClock(new Date(rainLastDay.until), timeZone)} {fallenCredit(rainToday?.measured ?? null)}
              </span>
            </Detail>
          ) : null}
          {aqi ? <AirQualityDetail aqi={aqi} /> : null}
          {spaceWeather && spaceWeather.kp >= 4 ? <SpaceWeatherDetail spaceWeather={spaceWeather} /> : null}
        </dl>
      </CardPanel>
    </Card>
  );
}
