import { formatHydroName, formatTemperature } from './formatters';

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function adaptHydroLevels(profiles, limit = 5) {
  if (!Array.isArray(profiles) || !profiles.length) return [];

  return profiles.slice(0, limit).map((profile) => {
    const label = formatHydroName(profile.name);
    return {
      label,
      // "Praha - Nusle" and its neighbours differ only in the part after the town.
      shortLabel: String(label || '').split(' - ').at(-1).slice(0, 14),
      river: formatHydroName(profile.river || ''),
      height: finite(profile.height) ?? 0,
      floodLevel: finite(profile.floodLevel),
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
