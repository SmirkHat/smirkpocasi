import { formatHydroName, formatTemperature } from './formatters';
import { adaptAladinHourlyPrecip, adaptAladinNowcast } from './hourlyForecast';

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function adaptNowcastPrecip(aladin, limit = 10) {
  // Prefer 10-min nowcast moments; fall back to hourly PRECIPITATION_TOTAL.
  const fromMoments = adaptAladinNowcast(aladin, limit);
  if (fromMoments.length) return fromMoments;
  return adaptAladinHourlyPrecip(aladin, limit);
}

const DRY_BELOW_MM_PER_HOUR = 0.05;
const NOTABLE_TOTAL_MM = 1;

/** One sentence for the whole strip above it: judging only its first bars promised dry hours over a chart full of rain. */
export function nowcastSummary(rows) {
  if (!rows.length) return null;
  const firstWet = rows.find((row) => row.precip > DRY_BELOW_MM_PER_HOUR);
  if (!firstWet) return `Do ${rows.at(-1).label} nečekáme srážky.`;
  if (firstWet !== rows[0]) return `Srážky čekáme od ${firstWet.label}.`;

  const stepHours = rows.length > 1 ? (rows[1].time - rows[0].time) / 3_600_000 : 1;
  const totalMm = rows.reduce((sum, row) => sum + row.precip * stepHours, 0);
  return totalMm >= NOTABLE_TOTAL_MM ? 'Pozor, v nejbližší době bude pršet.' : 'Možné slabé přeháňky.';
}

export function adaptHydroLevels(profiles, limit = 5) {
  if (!Array.isArray(profiles) || !profiles.length) return [];

  return profiles.slice(0, limit).map((profile) => {
    const label = formatHydroName(profile.name);
    return {
      label,
      shortLabel: String(label || '').slice(0, 12),
      river: formatHydroName(profile.river || ''),
      height: finite(profile.height) ?? 0,
      floodLevel: Number(profile.floodLevel) || 0,
      flow: finite(profile.flow),
      waterTemperature: finite(profile.waterTemperature),
      spaPct: finite(profile.spaPct),
      spa1: finite(profile.spa1),
      spa2: finite(profile.spa2),
      spa3: finite(profile.spa3),
      dry: finite(profile.dry),
      trend: finite(profile.trend),
      history: Array.isArray(profile.history) ? profile.history : [],
      source: profile.source || '',
      country: profile.country || '',
    };
  });
}

/** Stations with a comparable fill % (SPA1 or DE MW reference). */
export function adaptHydroSpaFill(profiles, limit = 8) {
  return adaptHydroLevels(profiles, 40)
    .filter((row) => row.spaPct != null)
    .slice(0, limit);
}

export function adaptMeteostatDays(days) {
  if (!Array.isArray(days) || !days.length) return [];

  return days.map((day) => {
    const date = new Date(day.date);
    const tmin = finite(day.tmin);
    const tmax = finite(day.tmax);
    const tavg = finite(day.tavg);
    return {
      label: date.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' }),
      fullLabel: day.date,
      tmin,
      tmax,
      tavg,
      base: tmin,
      span: tmin != null && tmax != null ? tmax - tmin : null,
      precip: finite(day.prcp) ?? 0,
      displayMax: tmax != null ? formatTemperature(tmax) : '—',
      displayMin: tmin != null ? formatTemperature(tmin) : '—',
    };
  });
}
