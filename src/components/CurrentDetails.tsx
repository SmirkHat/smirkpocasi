import type { ReactNode } from 'react';
import { IconArrowBigUpFilled } from '@/components/ui/icons';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { useReadingMotion } from './useReadingMotion';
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
import { formatDayMinutes, pragueMinutesInZone, toLocalDayMinutes } from '../utils/weatherMath';

type FieldSourcesMap = Record<string, FieldSourceEntry[] | undefined> | null | undefined;

const WIND_FROM = ['ze severu', 'ze severovýchodu', 'z východu', 'z jihovýchodu', 'z jihu', 'z jihozápadu', 'ze západu', 'ze severozápadu'];

function windFrom(degrees) {
  const value = Number(degrees);
  if (degrees == null || !Number.isFinite(value)) return null;
  const normalized = ((value % 360) + 360) % 360;
  return { label: WIND_FROM[Math.round(normalized / 45) % 8], downwind: normalized + 180 };
}

type Scale = readonly (readonly [limit: number, name: string])[];

/** The limits of UV are where the next step begins, those of air quality still belong to their step. */
const UV_SCALE: Scale = [[3, 'nízký'], [6, 'střední'], [8, 'vysoký'], [11, 'velmi vysoký'], [Infinity, 'extrémní']];
const AIR_SCALE: Scale = [[20, 'Výborná'], [40, 'Dobrá'], [60, 'Ušlá'], [80, 'Špatná'], [100, 'Velmi špatná'], [Infinity, 'Extrémně špatná']];

const uvStep = (value) => (value == null ? -1 : UV_SCALE.findIndex(([limit]) => value < limit));
const airStep = (value) => (value == null ? -1 : AIR_SCALE.findIndex(([limit]) => value <= limit));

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
  const mayBeWet = ['raining', 'probably-raining', 'maybe-raining'].includes(currentRain?.state);
  return mayBeWet && total < 0.05 ? 'pod 0,1 mm' : formatPrecipitation(total);
}

/** Beyond the polar circle the sun may stay up or down all day; the same midnight twice would say neither. */
function sunWords(sunrise: number | null, sunset: number | null, minutes: number) {
  if (sunrise === null && sunset === null) return { value: '—' }
  if (sunrise !== null && sunset !== null) {
    if (sunrise === sunset) return { value: 'nevychází', note: 'polární noc' }
    if (sunset - sunrise >= 24 * 60) return { value: 'nezapadá', note: 'polární den' }
  }
  let note = 'východ a západ'
  if (sunrise != null && sunset != null && sunset < 1440 && minutes < sunset) {
    const morning = minutes < sunrise
    const left = (morning ? sunrise : sunset) - minutes
    const hours = Math.floor(left / 60)
    const duration = [hours && `${hours} h`, left % 60 && `${left % 60} min`].filter(Boolean).join(' ')
    note = `${morning ? 'východ' : 'západ'} za ${duration}`
  }
  return { value: `${formatDayMinutes(sunrise) ?? '—'}–${formatDayMinutes(sunset) ?? '—'}`, note }
}

/** One cell of the grid. What stands in a row lines up: the labels, the values, their context, and the sources at the bottom. */
function Detail({
  label,
  value,
  note = null,
  aside = null,
  meter = null,
  className,
  children = null,
}: {
  label: string
  value: string
  note?: ReactNode
  aside?: ReactNode
  meter?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <div className={cn('relative flex min-w-0 flex-col bg-card px-4 py-3.5 sm:px-5 sm:py-4', className)}>
      <dt className="truncate text-sm text-muted-foreground">{label}</dt>
      <dd className="flex grow flex-col">
        <span ref={useReadingMotion(value)} className="text-lg font-semibold tabular-nums">{value}</span>
        {note ? <span className="-mr-2 text-sm text-pretty text-muted-foreground">{note}</span> : null}
        {meter}
        <div className="mt-auto">{children}</div>
        {aside}
      </dd>
    </div>
  );
}

const TRACK_CLASS = 'mt-2 mb-1 h-1';

/** The place on a scale; the name of the step always stands next to it in words. */
function ScaleMeter({ scale, step }: { scale: Scale; step: number }) {
  return (
    <div className={cn(TRACK_CLASS, 'flex gap-0.5')} aria-hidden="true">
      {scale.map(([, name], index) => (
        <div key={name} className={cn('grow rounded-full transition-colors duration-(--t-slow)', index <= step ? 'bg-foreground/75' : 'bg-foreground/12')} />
      ))}
    </div>
  );
}

const DAY_MINUTES = 24 * 60;
const ofDay = (minutes: number) => `${(minutes / DAY_MINUTES) * 100}%`;

/** From midnight to midnight: the hours with the sun up, and where in them it is now. */
function DaylightMeter({ sunrise, sunset, nowMinutes }: { sunrise: number | null; sunset: number | null; nowMinutes: number }) {
  const day = sunrise === null || sunset === null ? [] : [[sunrise, Math.min(sunset, DAY_MINUTES)], [0, sunset - DAY_MINUTES]].filter(([from, to]) => to > from);
  return (
    <div className={cn(TRACK_CLASS, 'relative rounded-full bg-foreground/12')} aria-hidden="true">
      {day.map(([from, to]) => (
        <div key={from} className="motion-fade absolute inset-y-0 rounded-full bg-foreground/75" style={{ left: ofDay(from), width: ofDay(to - from) }} />
      ))}
      <div className="absolute -inset-y-1 -ml-px w-0.5 rounded-full bg-foreground ring-2 ring-card" style={{ left: ofDay(nowMinutes) }} />
    </div>
  );
}

/** How much of the day's rain has fallen already. */
function FallenMeter({ share }: { share: number }) {
  return (
    <div className={cn(TRACK_CLASS, 'overflow-hidden rounded-full bg-foreground/12')} aria-hidden="true">
      <div className="h-full origin-left rounded-full bg-info transition-transform duration-(--t-slow) ease-(--ease-out)" style={{ transform: `scaleX(${Math.min(1, share)})` }} />
    </div>
  );
}

/** North is up. The arrow flies with the wind; the ring waits for it, so that nothing moves when it comes. */
function WindDial({ downwind }: { downwind: number | null }) {
  return (
    <div className="absolute inset-y-0 right-4 my-auto size-14 text-muted-foreground sm:right-5" aria-hidden="true">
      <svg viewBox="0 0 56 56" className="size-full" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="28" cy="28" r="27.25" className="text-input" stroke="currentColor" />
        <path d="M28 4v4M52 28h-4M28 52v-4M4 28h4" strokeLinecap="round" />
      </svg>
      {downwind === null ? null : (
        <IconArrowBigUpFilled className="motion-fade absolute inset-0 m-auto size-6 text-foreground transition-transform duration-(--t-slow) ease-(--ease-out)" style={{ transform: `rotate(${downwind}deg)` }} />
      )}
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
  return active.length ? `Model pylu · ${active.join(', ')} zrn/m³` : null;
}

function AirQualityDetail({ aqi, className }) {
  // The word is the class ČHMÚ reports. The number is ours: that class placed on the European scale and
  // averaged with the CAMS model, so it must not be called the European index itself.
  const step = airStep(aqi.aqi);
  const pollenText = formatPollen(aqi.pollen);
  const readings = [
    [
      aqi.pm25 == null ? null : `PM2,5\u00a0${formatDecimal(aqi.pm25)}\u00a0µg/m³`,
      aqi.pm10 == null ? null : `PM10\u00a0${formatDecimal(aqi.pm10)}\u00a0µg/m³`,
    ].filter(Boolean).join(', '),
    aqi.aqi == null ? null : `náš odhad na evropské stupnici EAQI ${aqi.aqi}`,
    aqi.dust > 0 ? `Minerální prach · ${formatDecimal(aqi.dust)} µg/m³ (CAMS)` : null,
    aqi.wildfirePm10 > 0 ? `PM10 z požárů · ${formatDecimal(aqi.wildfirePm10)} µg/m³ (CAMS)` : null,
    pollenText,
  ].filter(Boolean);

  return (
    <Detail
      className={className}
      label="Kvalita ovzduší"
      value={aqi.label ?? AIR_SCALE[step]?.[1] ?? '—'}
      note={readings.map((reading) => <span key={reading} className="block">{reading}</span>)}
      meter={step < 0 ? null : <ScaleMeter scale={AIR_SCALE} step={step} />}
    >
      <Credit>{[aqi.attribution, aqi.updatedAt ? formatTime(aqi.updatedAt) : null].filter(Boolean).join(', ')}</Credit>
    </Detail>
  );
}

function SpaceWeatherDetail({ spaceWeather, className }: { spaceWeather: { kp: number; observedAt?: string }; className: string }) {
  const note =
    spaceWeather.kp >= 7
      ? 'Za tmy a jasna může být záře vidět i v Česku. Podívej se nízko nad severní obzor.'
      : spaceWeather.kp >= 5
        ? 'Geomagnetická bouře. V Česku bývá záře při této aktivitě pouhým okem vidět jen výjimečně.'
        : 'Zvýšená geomagnetická aktivita. V Česku je viditelnost záře málo pravděpodobná.';
  return (
    <Detail className={className} label="Polární záře" value={`Kp ${formatDecimal(spaceWeather.kp)}`} note={note}>
      <Credit>NOAA SWPC</Credit>
    </Detail>
  );
}

/** Who measured it, on the line where other cells have their sources. */
function Credit({ children }: { children: ReactNode }) {
  return <span className="block pt-2 text-xs text-pretty text-muted-foreground">{children}</span>;
}

/** `lists` is null when they are switched off, and undefined while they are on their way: then their line is kept free. */
function Sources({ lists, field, label, formatValue }: { lists: FieldSourcesMap; field: string; label: string; formatValue: (value: number) => string }) {
  // The button is taller than its text; without the margin the last line would hang above the padding of the cell.
  const lineClass = 'mt-0.5 -mb-1.5';
  if (lists === undefined) return <div className={cn(lineClass, 'h-8')} />;
  return <FieldSources label={label} formatValue={formatValue} sources={lists?.[field]} className={lineClass} />;
}

/** Everything measured or computed for this moment that the hero does not already say. */
export default function CurrentDetails({
  title = 'Aktuální podmínky',
  weather,
  consensusValues,
  currentRain = null,
  rainToday = null,
  rainLastDay = null,
  aqi = null,
  spaceWeather = null,
  fieldSources,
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
  const minutes = toLocalDayMinutes(now, timeZone) ?? 0;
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
  const hasProbability = fieldSources === undefined || Boolean(fieldSources?.precipitationProbability?.length);

  const fallen = rainToday?.measured?.mm ?? rainToday?.past ?? 0;
  const saysFallen = rainToday != null && rainToday.total >= MIN_SHOWN_MM && (rainToday.measured != null || rainToday.past >= MIN_SHOWN_MM);

  const kpAge = now - Date.parse(spaceWeather?.observedAt ?? '');
  const hasAurora = spaceWeather != null && spaceWeather.kp >= 4 && kpAge >= 0 && kpAge < 6 * 3_600_000;
  const wideCells = [rainLastDay && 'rain', aqi && 'air', hasAurora && 'aurora'].filter(Boolean);
  /** Two of them make a row on a wide screen, and the odd one takes it all. */
  const wideClass = (cell: string) => (wideCells.length % 2 && cell === wideCells.at(-1) ? 'col-span-2 sm:col-span-4' : 'col-span-2');

  return (
    <Card>
      <CardHeader>
        <CardTitle render={<h2 />}>{title}</CardTitle>
      </CardHeader>
      {/*
        The hairlines are the ground seen between the cells, so every row has to be full. Every cell is therefore there
        from the start, with a dash until its value comes, and only the last one shares its place with one that may be missing.
      */}
      <dl className="grid grow grid-cols-2 gap-px overflow-hidden rounded-b-2xl border-t border-border bg-border sm:grid-cols-4">
        <Detail
          className="col-span-2"
          label="Vítr"
          value={formatWind(windSpeed)}
          note={
            <>
              {wind ? <span className="block">{wind.label}</span> : null}
              {windGust == null ? null : <span className="block">nárazy {formatWind(windGust)}</span>}
            </>
          }
          aside={<WindDial downwind={wind?.downwind ?? null} />}
        >
          <Sources lists={fieldSources} field="windSpeed" label="Vítr" formatValue={formatWind} />
        </Detail>
        <Detail
          className="sm:col-span-2"
          label="Srážky dnes"
          value={rainToday ? rainTotal(rainToday.total, currentRain) : '—'}
          note={
            rainToday ? (
              <>
                {measured ? <span className="block">{measured}</span> : null}
                {!rainToday.measured && rainToday.past >= MIN_SHOWN_MM ? (
                  <span className="block">{formatPrecipitation(rainToday.past)} už je za námi</span>
                ) : null}
                {rainToday.measured ? <span className="block">{fallenText(rainToday.measured, timeZone)}</span> : null}
              </>
            ) : null
          }
          meter={saysFallen ? <FallenMeter share={fallen / rainToday.total} /> : null}
        >
          {rainToday?.measured && !rainLastDay ? <Credit>{fallenCredit(rainToday.measured)}</Credit> : null}
        </Detail>
        <Detail
          label="Vlhkost"
          value={formatPercent(humidity)}
          note={dewPoint == null ? null : `rosný bod ${formatTemperature(dewPoint)}`}
        >
          <Sources lists={fieldSources} field="humidity" label="Vlhkost" formatValue={formatPercent} />
        </Detail>
        <Detail
          label="UV index"
          value={formatUvIndex(uvIndex)}
          note={UV_SCALE[uvStep(uvIndex)]?.[1]}
          meter={<ScaleMeter scale={UV_SCALE} step={uvStep(uvIndex)} />}
        >
          <Sources lists={fieldSources} field="uvIndex" label="UV index" formatValue={formatUvIndex} />
        </Detail>
        <Detail
          className="sm:col-span-2"
          label="Slunce"
          {...sunWords(sunrise, sunset, minutes)}
          meter={<DaylightMeter sunrise={sunrise} sunset={sunset} nowMinutes={minutes} />}
        >
          {/* Both times come from the same one. */}
          <Sources lists={fieldSources} field="sunrise" label="Východ slunce" formatValue={formatSunTime} />
        </Detail>
        <Detail label="Oblačnost" value={formatPercent(cloudCover)}>
          <Sources lists={fieldSources} field="cloudCover" label="Oblačnost" formatValue={formatPercent} />
        </Detail>
        <Detail label="Viditelnost" value={formatVisibility(visibility)} note="u země">
          <Sources lists={fieldSources} field="visibility" label="Viditelnost" formatValue={formatVisibility} />
        </Detail>
        <Detail className={hasProbability ? undefined : 'col-span-2'} label="Tlak" value={formatPressure(pressure)} note="u hladiny moře">
          <Sources lists={fieldSources} field="pressure" label="Tlak" formatValue={formatPressure} />
        </Detail>
        {hasProbability ? (
          <Detail label="Srážky teď" value={formatPercent(consensusValues?.precipitationProbability)} note={'pravdě\u00adpodobnost'}>
            <Sources lists={fieldSources} field="precipitationProbability" label="Pravděpodobnost srážek teď" formatValue={formatPercent} />
          </Detail>
        ) : null}
        {rainLastDay ? (
          <Detail
            className={wideClass('rain')}
            label="Srážky za posledních 24 hodin"
            value={rainLastDay.mm < MIN_SHOWN_MM ? 'téměř žádné' : `asi ${formatRainAmount(rainLastDay.mm)}`}
          >
            <Credit>
              do {formatClock(new Date(rainLastDay.until), timeZone)} {fallenCredit(rainToday?.measured ?? null)}
            </Credit>
          </Detail>
        ) : null}
        {aqi ? <AirQualityDetail aqi={aqi} className={wideClass('air')} /> : null}
        {hasAurora ? <SpaceWeatherDetail spaceWeather={spaceWeather} className={wideClass('aurora')} /> : null}
      </dl>
    </Card>
  );
}
