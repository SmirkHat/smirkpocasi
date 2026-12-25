export function numberOrNull(value) {
  // Number() makes 0 of an empty or blank text, which in coordinates is a place in the Atlantic.
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Magnus, hPa. Over water even below freezing, because that is how meteorological relative humidity is defined. */
function saturationVaporPressure(temperature) {
  return 6.1094 * Math.exp((17.625 * temperature) / (243.04 + temperature));
}

export function calculateDewPoint(temperature, humidity) {
  const temp = numberOrNull(temperature);
  const relativeHumidity = numberOrNull(humidity);
  if (temp === null || relativeHumidity === null || relativeHumidity <= 0) return null;

  const a = 17.625;
  const b = 243.04;
  const gamma = Math.log(relativeHumidity / 100) + (a * temp) / (b + temp);
  return (b * gamma) / (a - gamma);
}

export function calculateRelativeHumidity(temperature, dewPoint) {
  const temp = numberOrNull(temperature);
  const dew = numberOrNull(dewPoint);
  if (temp === null || dew === null) return null;

  return Math.min(100, (100 * saturationVaporPressure(dew)) / saturationVaporPressure(temp));
}

/**
 * Steadman's apparent temperature on its own. Switching to wind chill at 10 °C and 4.8 km/h made the
 * result jump by almost 2 °C at both edges, and it landed further from what the models report.
 */
export function calculateApparentTemperature(temperature, humidity, windSpeed) {
  const temp = numberOrNull(temperature);
  const relativeHumidity = numberOrNull(humidity);
  const wind = numberOrNull(windSpeed);
  if (temp === null || relativeHumidity === null || wind === null) return null;

  const vaporPressure = (relativeHumidity / 100) * saturationVaporPressure(temp);
  return temp + 0.33 * vaporPressure - 0.7 * (wind / 3.6) - 4;
}

/** hPa per °C at 1000 hPa. Surface pressure shifts the result by only 0.15 °C per 60 hPa, and we only know it reduced to sea level. */
const PSYCHROMETRIC_CONSTANT = 0.66;

/**
 * Solves the psychrometric equation. Stull's shortcut is off by up to 0.7 °C in ordinary weather
 * and can land outside the dew point to temperature range the wet bulb must stay in.
 */
export function calculateWetBulbTemperature(temperature, humidity) {
  const temp = numberOrNull(temperature);
  const relativeHumidity = numberOrNull(humidity);
  if (temp === null || relativeHumidity === null || relativeHumidity <= 0) return null;

  const humidityPercent = Math.min(relativeHumidity, 100);
  const vaporPressure = (humidityPercent / 100) * saturationVaporPressure(temp);
  let low = calculateDewPoint(temp, humidityPercent);
  let high = temp;
  for (let step = 0; step < 20; step += 1) {
    const middle = (low + high) / 2;
    if (saturationVaporPressure(middle) - PSYCHROMETRIC_CONSTANT * (temp - middle) > vaporPressure) high = middle;
    else low = middle;
  }
  return (low + high) / 2;
}

/** kPa */
export function calculateVaporPressureDeficit(temperature, humidity) {
  const temp = numberOrNull(temperature);
  const relativeHumidity = numberOrNull(humidity);
  if (temp === null || relativeHumidity === null || relativeHumidity < 0) return null;

  return (saturationVaporPressure(temp) / 10) * (1 - Math.min(relativeHumidity, 100) / 100);
}

/** Stations report the pressure at their own height, everything else in the app is reduced to sea level. */
export function seaLevelPressure(pressure, elevation, temperature) {
  const measured = numberOrNull(pressure);
  const height = numberOrNull(elevation);
  if (measured === null || height === null) return null;

  const drop = 0.0065 * height;
  return measured * (1 - drop / ((numberOrNull(temperature) ?? 10) + drop + 273.15)) ** -5.257;
}

/** g/m³ */
export function calculateAbsoluteHumidity(temperature, humidity) {
  const temp = numberOrNull(temperature);
  const relativeHumidity = numberOrNull(humidity);
  if (temp === null || relativeHumidity === null || relativeHumidity < 0) return null;

  const vaporPressure = saturationVaporPressure(temp) * (Math.min(relativeHumidity, 100) / 100);
  return (216.74 * vaporPressure) / (273.15 + temp);
}

const WMO_WEATHER_CODES = new Set([0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99]);

export function normalizeWmoWeatherCode(code) {
  const value = numberOrNull(code);
  return value !== null && WMO_WEATHER_CODES.has(value) ? value : null;
}

export function openWeatherMapCodeToWeatherCode(code) {
  const value = numberOrNull(code);
  if (value === null) return null;

  if (value >= 200 && value < 300) return 95;
  if (value >= 300 && value < 400) return value >= 314 ? 55 : value >= 302 ? 53 : 51;
  if (value === 511) return 66;
  if (value >= 500 && value < 600) {
    if (value >= 520) return value >= 522 ? 82 : value === 521 ? 81 : 80;
    if (value >= 502) return 65;
    return value === 501 ? 63 : 61;
  }
  if (value >= 600 && value < 700) {
    if ([611, 612, 613, 615, 616].includes(value)) return 66;
    if (value >= 620) return value >= 621 ? 86 : 85;
    if (value >= 602) return 75;
    return value === 601 ? 73 : 71;
  }
  if (value === 701 || value === 741) return 45;
  if (value === 800) return 0;
  if (value === 801) return 1;
  if (value === 802) return 2;
  if (value === 803 || value === 804) return 3;

  return null;
}

export function weatherApiCodeToWeatherCode(code) {
  const value = numberOrNull(code);
  if (value === null) return null;

  if (value === 1000) return 0;
  if (value === 1003) return 2;
  if (value === 1006 || value === 1009) return 3;
  if (value === 1030 || value === 1135) return 45;
  if (value === 1147) return 48;
  if (value === 1087 || value === 1273 || value === 1276) return 95;
  if (value === 1279 || value === 1282) return 96;
  if (value === 1066 || value === 1210 || value === 1213) return 71;
  if (value === 1216 || value === 1219) return 73;
  if (value === 1114 || value === 1117 || value === 1222 || value === 1225) return 75;
  if (value === 1237) return 77;
  if (value === 1255) return 85;
  if (value === 1258) return 86;
  if (value === 1069 || value === 1204) return 66;
  if (value === 1207) return 67;
  if (value === 1072 || value === 1168) return 56;
  if (value === 1171) return 57;
  if (value === 1150 || value === 1153) return 51;
  if (value === 1063 || value === 1180 || value === 1183) return 61;
  if (value === 1186 || value === 1189) return 63;
  if (value === 1192 || value === 1195) return 65;
  if (value === 1198) return 66;
  if (value === 1201) return 67;
  if (value === 1240) return 80;
  if (value === 1243) return 81;
  if (value === 1246) return 82;

  return null;
}

export function wttrCodeToWeatherCode(code) {
  const value = numberOrNull(code);
  if (value === null) return null;

  if (value === 113) return 0;
  if (value === 116) return 2;
  if (value === 119 || value === 122) return 3;
  if (value === 143 || value === 248) return 45;
  if (value === 260) return 48;
  if ([176, 263, 266, 293, 296].includes(value)) return 61;
  if ([299, 302, 305, 308].includes(value)) return value >= 305 ? 65 : 63;
  if ([179, 323, 326, 368].includes(value)) return 71;
  if ([329, 332, 371].includes(value)) return 73;
  if ([227, 230, 335, 338, 395].includes(value)) return 75;
  if ([182, 185, 281, 284, 311, 314, 317, 320, 350, 362, 365, 374, 377].includes(value)) return 66;
  if (value === 353) return 80;
  if (value === 356) return 81;
  if (value === 359) return 82;
  if (value === 386 || value === 389) return 95;
  if (value === 392) return 96;

  return null;
}

/** Weather Channel / weather.com classic iconCode → WMO. */
export function weatherComIconCodeToWeatherCode(code) {
  const value = numberOrNull(code);
  if (value === null) return null;

  const map = {
    0: 95,
    1: 95,
    2: 95,
    3: 95,
    4: 95,
    5: 67,
    6: 66,
    7: 67,
    8: 56,
    9: 51,
    10: 66,
    11: 80,
    12: 63,
    13: 71,
    14: 85,
    15: 73,
    16: 73,
    17: 96,
    18: 77,
    19: 3,
    20: 45,
    21: 45,
    22: 45,
    23: 1,
    24: 1,
    25: 0,
    26: 3,
    27: 2,
    28: 2,
    29: 1,
    30: 1,
    31: 0,
    32: 0,
    33: 1,
    34: 1,
    35: 96,
    36: 0,
    37: 95,
    38: 95,
    39: 80,
    40: 65,
    41: 85,
    42: 75,
    43: 75,
    45: 80,
    46: 85,
    47: 95,
  };

  return map[value] ?? null;
}

export function iconNameToWeatherCode(iconName) {
  const icon = String(iconName || '').toLowerCase();
  if (!icon) return null;

  if (icon.includes('thunder') || icon.includes('storm')) return 95;
  if (icon.includes('freezing') && icon.includes('fog')) return 48;
  if (icon.includes('fog') || icon.includes('mist')) return 45;
  if (icon.includes('heavy') && icon.includes('rain')) return 65;
  if (icon.includes('rain') || icon.includes('drizzle')) return icon.includes('showers') || icon.includes('shower') ? 80 : 61;
  if (icon.includes('sleet') || icon.includes('freezing')) return 66;
  if (icon.includes('heavy') && icon.includes('snow')) return 75;
  if (icon.includes('snow')) return icon.includes('showers') || icon.includes('shower') ? 85 : 71;
  if (icon.includes('overcast')) return 3;
  if (icon.includes('partly') || icon.includes('fair')) return 2;
  if (icon.includes('cloudy') || icon.includes('cloud')) return 3;
  if (icon.includes('clear') || icon.includes('sunny')) return 0;

  return null;
}

/** ČHMÚ sends one icon for every two forecast hours, while its numbers are hourly. */
const ALADIN_HOURS_PER_ICON = 2;

/**
 * The mirror of Aladin files rain two hours late, icons included, while temperature and wind are on time. Compared with
 * the GRIB files of the same runs: value i is the rain of the hour i-2, to 0.1 mm, in two December runs at eight
 * places. Part of it may be a time zone slip on their side, so it needs a new look once summer time starts. The handler
 * brings ČHMÚ's own answer, which is stamped in UTC, into the same shape.
 */
export const ALADIN_RAIN_LAG_HOURS = 2;

export function aladinIconAt(icons, hour) {
  return icons?.[Math.floor(hour / ALADIN_HOURS_PER_ICON)] ?? null;
}

/** ČHMÚ names: wi_day, wi_night_cloud, wi_cloud, wi_cloud_rain_light, wi_cloud_snow_medium. Plain "cloud" is overcast. */
export function aladinIconToWeatherCode(iconName) {
  if (iconName === 'wi_day' || iconName === 'wi_night') return 0;
  if (iconName === 'wi_day_cloud' || iconName === 'wi_night_cloud') return 2;
  if (iconName === 'wi_cloud_rain_medium') return 63;
  if (iconName === 'wi_cloud_snow_medium') return 73;
  return iconNameToWeatherCode(iconName);
}

const SUN_TZ = 'Europe/Prague';

let pragueOffsetFormat: Intl.DateTimeFormat | undefined;
const pragueTimeCache = new Map();

export function pragueOffsetMs(utcMs: number) {
  // Not at module scope: names of time zones take a phone over 100 ms to load, and the home page needs none.
  pragueOffsetFormat ??= new Intl.DateTimeFormat('en-US', { timeZone: SUN_TZ, timeZoneName: 'longOffset' });
  const zone = pragueOffsetFormat.formatToParts(utcMs).find((part) => part.type === 'timeZoneName')?.value;
  const match = String(zone).match(/([+-])(\d{2}):(\d{2})/);
  if (!match) return 0;
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return (match[1] === '-' ? -minutes : minutes) * 60 * 1000;
}

/**
 * Zoneless timestamps from our sources are Prague wall clock (we request that timezone), so reading
 * them in the browser's zone would shift them against absolute-time sources for anyone abroad.
 */
export function parsePragueTime(value) {
  const text = String(value).trim().replace(' ', 'T');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text) || /[zZ]|[+-]\d{2}:?\d{2}$/.test(text)) return new Date(text);

  let epoch = pragueTimeCache.get(text);
  if (epoch === undefined) {
    const asUtc = Date.parse(`${text.length === 16 ? `${text}:00` : text}Z`);
    epoch = asUtc - pragueOffsetMs(asUtc - pragueOffsetMs(asUtc));
    if (pragueTimeCache.size > 2000) pragueTimeCache.clear();
    pragueTimeCache.set(text, epoch);
  }
  return new Date(epoch);
}

/**
 * Open-Meteo stamps every hour of an answer with today's UTC offset, even hours past a clock change,
 * so reading them as wall clock would be an hour off for the week around it.
 */
export function parseOpenMeteoTime(value, utcOffsetSeconds) {
  if (!Number.isFinite(utcOffsetSeconds)) return parsePragueTime(value);
  // Open-Meteo shifts the hours by the whole hours of the offset only: in India (+5:30) its 00:00 is 19:00 UTC.
  const shiftedHours = Math.trunc(utcOffsetSeconds / 3600);
  return new Date(Date.parse(`${value}Z`) - shiftedHours * 3600 * 1000);
}

/** Clock minutes since local midnight (0–1439) in `timeZone`. */
export function toLocalDayMinutes(value, timeZone = SUN_TZ) {
  if (value == null || value === '') return null;

  if (typeof value === 'number' && Number.isFinite(value)) {
    // Already minutes-since-midnight (consensus field).
    if (value >= 0 && value < 24 * 60) return Math.round(value);
    const ms = value < 1e12 ? value * 1000 : value;
    return epochMsToLocalDayMinutes(ms, timeZone);
  }

  const str = String(value).trim();
  const ampm = str.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (ampm) {
    let hour = Number(ampm[1]);
    const minute = Number(ampm[2]);
    const ap = ampm[3].toUpperCase();
    if (ap === 'PM' && hour < 12) hour += 12;
    if (ap === 'AM' && hour === 12) hour = 0;
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    return hour * 60 + minute;
  }

  // Open-Meteo daily sunrise/sunset with timezone=Europe/Prague are civil-time
  // strings without an offset — read the clock fields directly.
  const isoCivil = str.match(/^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})(?::\d{2})?$/);
  if (isoCivil) {
    return Number(isoCivil[1]) * 60 + Number(isoCivil[2]);
  }

  const hm = str.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (hm && !str.includes('T') && !str.includes('-')) {
    const hour = Number(hm[1]);
    const minute = Number(hm[2]);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    return hour * 60 + minute;
  }

  const date = new Date(str);
  if (Number.isNaN(date.getTime())) return null;
  return epochMsToLocalDayMinutes(date.getTime(), timeZone);
}

function epochMsToLocalDayMinutes(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  return hour * 60 + minute;
}

/** Format minutes-since-midnight as HH:MM. */
/** Minutes of the day in Prague, which the consensus uses for every place, on the clock of the place itself. */
export function pragueMinutesInZone(minutes: number, timeZone: string, now: number) {
  const shift = toLocalDayMinutes(now, timeZone)! - toLocalDayMinutes(now)!;
  return (minutes + shift + 2 * 24 * 60) % (24 * 60);
}

const DAY_MINUTES = 24 * 60;

function dayOf(value) {
  return typeof value === 'string' ? Date.parse(value.match(/^\d{4}-\d{2}-\d{2}(?=T)/)?.[0] ?? '') : NaN;
}

/**
 * Sunrise and sunset in minutes from the midnight before the sunrise. A sunset after the next midnight is more than a
 * day. When the sun does not set, Open-Meteo sends midnight and the next midnight; when it does not rise, the same
 * midnight twice. Without dates equal times could be either, so they are left out.
 */
export function sunTimes(sunriseValue, sunsetValue) {
  const sunrise = toLocalDayMinutes(sunriseValue);
  const sunset = toLocalDayMinutes(sunsetValue);
  if (sunrise === null || sunset === null) return { sunrise, sunset };
  const days = (dayOf(sunsetValue) - dayOf(sunriseValue)) / (DAY_MINUTES * 60 * 1000);
  if (Number.isFinite(days)) return { sunrise, sunset: sunset + days * DAY_MINUTES };
  if (sunrise === sunset) return { sunrise: null, sunset: null };
  return { sunrise, sunset: sunset < sunrise ? sunset + DAY_MINUTES : sunset };
}

export function formatDayMinutes(value) {
  const mins = numberOrNull(value);
  if (mins === null) return null;
  const clamped = ((Math.round(mins) % (24 * 60)) + 24 * 60) % (24 * 60);
  const hour = Math.floor(clamped / 60);
  const minute = clamped % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** Yr.no / MET Norway symbol_code → WMO. */
export function symbolCodeToWeatherCode(symbolCode) {
  const symbol = String(symbolCode || '').replace(/_(day|night|polartwilight)$/u, '');
  if (!symbol) return null;

  if (symbol.includes('thunder')) return 95;
  if (symbol.includes('fog')) return 45;
  if (symbol.includes('heavyrainshowers')) return 82;
  if (symbol.includes('lightrainshowers')) return 80;
  if (symbol.includes('rainshowers')) return 81;
  if (symbol.includes('heavysnowshowers')) return 86;
  if (symbol.includes('snowshowers')) return 85;
  if (symbol.includes('heavysleet')) return 67;
  if (symbol.includes('sleet')) return 66;
  if (symbol.includes('heavyrain')) return 65;
  if (symbol.includes('lightrain')) return 61;
  if (symbol.includes('rain')) return 63;
  if (symbol.includes('heavysnow')) return 75;
  if (symbol.includes('lightsnow')) return 71;
  if (symbol.includes('snow')) return 73;
  if (symbol.includes('cloudy')) return symbol.includes('partly') ? 2 : 3;
  if (symbol.includes('fair')) return 1;
  if (symbol.includes('clearsky')) return 0;

  return null;
}

export function inferWeatherCode({ temperature, dewPoint, precipitation, cloudCover, fogArea, humidity, visibility }) {
  const temp = numberOrNull(temperature);
  const dew = numberOrNull(dewPoint);
  const rain = numberOrNull(precipitation);
  const clouds = numberOrNull(cloudCover);
  const fog = numberOrNull(fogArea);
  const relativeHumidity = numberOrNull(humidity);
  const visibleMeters = numberOrNull(visibility);

  if (visibleMeters !== null && visibleMeters < 1000) return temp !== null && temp <= 0 ? 48 : 45;
  if (fog !== null && fog >= 30) return temp !== null && temp <= 0 ? 48 : 45;
  if (temp !== null && dew !== null && relativeHumidity !== null && relativeHumidity >= 95 && temp - dew <= 1.5) {
    return temp <= 0 ? 48 : 45;
  }

  if (rain !== null && rain > 0) {
    const snowLikely = temp !== null && (temp <= 1 || (temp <= 2 && dew !== null && dew <= 0));
    if (snowLikely) {
      if (rain >= 4) return 75;
      if (rain >= 1) return 73;
      return 71;
    }
    if (rain >= 4) return 65;
    if (rain >= 1) return 63;
    return 61;
  }

  if (clouds !== null) {
    if (clouds <= 15) return 0;
    if (clouds <= 35) return 1;
    if (clouds <= 75) return 2;
    return 3;
  }

  return null;
}

export function fractionToPercent(value) {
  const number = numberOrNull(value);
  if (number === null) return null;
  return number >= 0 && number <= 1 ? number * 100 : number;
}

export function kilometersToMeters(value) {
  const number = numberOrNull(value);
  return number === null ? null : number * 1000;
}

export function knotsToKmh(value) {
  const number = numberOrNull(value);
  return number === null ? null : number * 1.852;
}

export function metersPerSecondToKmh(value) {
  const number = numberOrNull(value);
  return number === null ? null : number * 3.6;
}
