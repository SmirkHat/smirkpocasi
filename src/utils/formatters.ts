const decimalFormats = new Map<string, Intl.NumberFormat>();

/** Czech decimal comma. `trim` drops a trailing zero ("6 g/m³" rather than "6,0 g/m³"). */
export function formatDecimal(value, digits = 1, { trim = false } = {}) {
  const key = `${digits}${trim}`;
  let format = decimalFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat('cs-CZ', {
      minimumFractionDigits: trim ? 0 : digits,
      maximumFractionDigits: digits,
      useGrouping: false,
      signDisplay: 'negative',
    });
    decimalFormats.set(key, format);
  }
  return format.format(Number(value)).replace('-', '−');
}

/** "−5°": a real minus sign, which screen readers say aloud. */
export function formatDegrees(value) {
  if (value === null || value === undefined) return '—';
  const rounded = Math.round(value);
  return `${rounded < 0 ? '−' : ''}${Math.abs(rounded)}°`;
}

export function formatTemperature(value) {
  return value === null || value === undefined ? '—' : `${formatDegrees(value).slice(0, -1)} °C`;
}

export function formatWind(value) {
  return value === null || value === undefined ? '—' : `${Math.round(value)} km/h`;
}

export function formatPressure(value) {
  return value === null || value === undefined ? '—' : `${Math.round(value)} hPa`;
}

/** Rain of a spell or a day. Whole millimetres would make 2 mm of the 1,5 mm that the opened day shows. */
export function formatRainAmount(mm: number) {
  return `${formatDecimal(mm, mm < 9.95 ? 1 : 0, { trim: true })} mm`;
}

export function formatPrecipitation(value) {
  return value === null || value === undefined ? '—' : `${formatDecimal(value)} mm`;
}

export function formatPercent(value) {
  return value === null || value === undefined ? '—' : `${Math.round(value)} %`;
}

export function formatCloudCover(value) {
  return formatPercent(value);
}

export function formatUvIndex(value) {
  return value === null || value === undefined ? '—' : formatDecimal(value, 1, { trim: true });
}

export function formatVaporPressureDeficit(value) {
  return value === null || value === undefined ? '—' : `${formatDecimal(value, 2, { trim: true })} kPa`;
}

export function formatAbsoluteHumidity(value) {
  return value === null || value === undefined ? '—' : `${formatDecimal(value, 1, { trim: true })} g/m³`;
}

export function formatVisibility(value) {
  if (value === null || value === undefined) return '—';
  const meters = Number(value);
  if (!Number.isFinite(meters)) return '—';
  if (meters >= 10000) return `${Math.round(meters / 1000)} km`;
  if (meters >= 1000) return `${formatDecimal(meters / 1000, 1, { trim: true })} km`;
  return `${Math.round(meters)} m`;
}

export function formatWindDirection(value) {
  if (value === null || value === undefined) return '—';
  const degrees = Number(value);
  if (!Number.isFinite(degrees)) return '—';

  const directions = ['S', 'SV', 'V', 'JV', 'J', 'JZ', 'Z', 'SZ'];
  const normalized = ((degrees % 360) + 360) % 360;
  const direction = directions[Math.round(normalized / 45) % directions.length];
  return `${direction} ${Math.round(normalized)}°`;
}

/** Creating a formatter costs many times more than using it, and a chart formats every hour. */
function reusableFormat(options: Intl.DateTimeFormatOptions) {
  const formats = new Map<string | undefined, Intl.DateTimeFormat>();
  return (date: Date, timeZone?: string) => {
    let format = formats.get(timeZone);
    if (!format) {
      format = new Intl.DateTimeFormat('cs-CZ', { ...options, timeZone });
      formats.set(timeZone, format);
    }
    return format.format(date);
  };
}

const timeFormat = reusableFormat({ hour: '2-digit', minute: '2-digit' });
const dayFormat = reusableFormat({ weekday: 'short', day: 'numeric', month: 'numeric' });
const dateTimeFormat = reusableFormat({ day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const dateTimeDetailedFormat = reusableFormat({
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export function formatTime(value, timeZone = undefined) {
  if (!value && value !== 0) return '—';
  // Consensus stores sunrise/sunset as minutes since midnight.
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 24 * 60) {
    const clamped = Math.round(value) % (24 * 60);
    const hour = Math.floor(clamped / 60);
    const minute = clamped % 60;
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }
  const date = parseDate(value);
  if (isNaN(date.getTime())) return String(value);
  return timeFormat(date, timeZone);
}

/** "8:05", the way a time is written in a sentence. */
export function formatClock(value, timeZone = undefined) {
  return formatTime(value, timeZone).replace(/^0/, '');
}

export function formatDay(value, timeZone = undefined) {
  if (!value) return '—';
  const date = parseDate(value);
  if (isNaN(date.getTime())) return String(value);
  return dayFormat(date, timeZone);
}

const fullDateFormat = reusableFormat({ day: 'numeric', month: 'numeric', year: 'numeric' });

export function formatFullDate(date: Date, timeZone?: string) {
  return fullDateFormat(date, timeZone);
}

const hourFormat = reusableFormat({ hour: '2-digit', hourCycle: 'h23' });

export function hourOfDay(date: Date, timeZone?: string) {
  return Number.parseInt(hourFormat(date, timeZone), 10);
}

/** "8:00", for hourly values where "08:00" would only add a zero to every label. */
export function formatHour(date: Date, timeZone?: string) {
  return `${hourOfDay(date, timeZone)}:00`;
}

function parseDate(value) {
  if (!value || value instanceof Date) return new Date(value);
  const str = String(value).trim();
  // ISO format
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return new Date(str);
  // Czech format: DD.MM.YYYY HH:MM or DD.MM.YYYY HH:MM:SS
  const czMatch = str.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (czMatch) {
    const [year, month, day, hour, minute, second] = [3, 2, 1, 4, 5, 6].map((group) => Number(czMatch[group] || 0));
    return new Date(year, month - 1, day, hour, minute, second);
  }
  return new Date(str);
}

export function formatDateTime(value, timeZone = undefined) {
  if (!value) return '—';
  const date = parseDate(value);
  if (isNaN(date.getTime())) return String(value);
  return dateTimeFormat(date, timeZone);
}

/** "před 45 minutami"; the clock time next to it is exact, so these may be round. */
export function formatAge(ageMs: number) {
  const minutes = Math.round(ageMs / 60_000);
  if (minutes < 2) return 'před chvílí';
  if (minutes < 90) return `před ${minutes} minutami`;
  return `před ${Math.round(minutes / 60)} hodinami`;
}

/** Full stamp with seconds — for data-freshness footers. */
export function formatDateTimeDetailed(value) {
  if (!value) return '—';
  const date = parseDate(value);
  if (isNaN(date.getTime())) return String(value);
  return dateTimeDetailedFormat(date);
}

/**
 * UI-only place label: drop trailing parentheticals like "Lípa (okres Zlín)".
 * Keep the full `location.name` in store/APIs for disambiguation.
 */
export function formatPlaceName(value) {
  if (value == null) return '';
  let text = String(value).trim();
  if (!text) return '';
  // Strip one or more trailing " (...)" groups; leave mid-string parens alone.
  let previous;
  do {
    previous = text;
    text = text.replace(/\s*\([^()]*\)\s*$/u, '').trim();
  } while (text !== previous);
  return text || String(value).trim();
}

export function formatFlow(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 100) return `${Math.round(n)}`;
  if (abs >= 10) return formatDecimal(n, 1);
  if (abs >= 1) return formatDecimal(n, 2);
  if (abs >= 0.01) return formatDecimal(n, 3);
  if (abs === 0) return '0';
  return formatDecimal(n, 4);
}

/** Title-case ALL-CAPS station names (e.g. PEGELONLINE); leave mixed case alone. "Praha - Nusle" gets a real dash. */
export function formatHydroName(value) {
  const text = String(value ?? '').trim().replaceAll(' - ', ' – ');
  if (!text) return '';

  const letters = text.replace(/[^\p{L}]/gu, '');
  if (!letters) return text;

  let upper = 0;
  for (const ch of letters) {
    if (ch === ch.toUpperCase() && ch !== ch.toLowerCase()) upper += 1;
  }
  if (upper / letters.length < 0.8) return text;

  return text
    .toLocaleLowerCase('de-DE')
    .split(/([^\p{L}]+)/u)
    .map((part) => {
      if (!part || !/\p{L}/u.test(part)) return part;
      return part.charAt(0).toLocaleUpperCase('de-DE') + part.slice(1);
    })
    .join('');
}
