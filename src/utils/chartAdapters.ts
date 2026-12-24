import { formatTemperature } from './formatters';

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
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
