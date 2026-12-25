import { icons } from '../components/WeatherIcons';

const WEATHER_CODES = {
  0: ['Jasno', icons.clear],
  1: ['Převážně jasno', icons.mostlyClear],
  2: ['Polojasno', icons.partlyCloudy],
  3: ['Zataženo', icons.overcast],
  45: ['Mlha', icons.fog],
  48: ['Namrzající mlha', icons.fog],
  51: ['Slabé mrholení', icons.drizzleLight],
  53: ['Mrholení', icons.drizzle],
  55: ['Silné mrholení', icons.drizzle],
  56: ['Slabé namrzající mrholení', icons.freezing],
  57: ['Namrzající mrholení', icons.freezing],
  61: ['Slabý déšť', icons.rainLight],
  63: ['Déšť', icons.rain],
  65: ['Silný déšť', icons.rainHeavy],
  66: ['Slabý namrzající déšť', icons.freezing],
  67: ['Namrzající déšť', icons.freezing],
  71: ['Slabé sněžení', icons.snowLight],
  73: ['Sněžení', icons.snow],
  75: ['Silné sněžení', icons.snowHeavy],
  77: ['Sněhová zrna', icons.snowLight],
  80: ['Slabé přeháňky', icons.showers],
  81: ['Přeháňky', icons.showers],
  82: ['Silné přeháňky', icons.showersHeavy],
  85: ['Slabé sněhové přeháňky', icons.snowShowers],
  86: ['Sněhové přeháňky', icons.snowShowers],
  95: ['Bouřka', icons.storm],
  96: ['Bouřka s krupami', icons.hail],
  99: ['Silná bouřka s krupami', icons.hail]
};

/** Only the day icons that show a sun need a night version. */
const NIGHT_ICONS = new Map([
  [icons.clear, icons.clearNight],
  [icons.mostlyClear, icons.mostlyClearNight],
  [icons.partlyCloudy, icons.partlyCloudyNight],
  [icons.showers, icons.showersNight],
  [icons.showersHeavy, icons.showersHeavyNight],
  [icons.snowShowers, icons.snowShowersNight],
]);

export function getWeatherInfo(code, { night = false } = {}) {
  const [label, Icon] = WEATHER_CODES[code] || ['Neznámé počasí', icons.unknown];
  return { label, Icon: (night && NIGHT_ICONS.get(Icon)) || Icon };
}

/** Ice, downpours, heavy snow and storms: nothing to smirk at. */
const HARSH_CODES = new Set([48, 56, 57, 65, 66, 67, 75, 82, 86, 95, 96, 99]);

export function isCalmWeather(code) {
  return code in WEATHER_CODES && !HARSH_CODES.has(code);
}

/** Sunrise and sunset as `sunTimes` gives them, on the same clock as `hour`. */
export function isNightHour(hour, sunrise, sunset) {
  if (sunrise == null || sunset == null) return false;
  const middle = hour * 60 + 30;
  // Where the sun sets after midnight, the first hours of the day still belong to the evening before.
  const isStillUp = middle < sunset - 24 * 60;
  return !isStillUp && (middle < sunrise || middle > sunset);
}
