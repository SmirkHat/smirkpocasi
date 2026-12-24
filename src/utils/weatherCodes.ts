import {
  WiCloud,
  WiDayCloudy,
  WiDayFog,
  WiDayRain,
  WiDayShowers,
  WiDaySunny,
  WiNightAltCloudy,
  WiNightAltRain,
  WiNightAltShowers,
  WiNightClear,
  WiNightFog,
  WiRain,
  WiRainMix,
  WiSnow,
  WiStormShowers,
  WiThermometer
} from 'react-icons/wi';

const WEATHER_CODES = {
  0: ['Jasno', WiDaySunny],
  1: ['Převážně jasno', WiDaySunny],
  2: ['Polojasno', WiDayCloudy],
  3: ['Zataženo', WiCloud],
  45: ['Mlha', WiDayFog],
  48: ['Namrzající mlha', WiDayFog],
  51: ['Slabé mrholení', WiDayShowers],
  53: ['Mrholení', WiDayShowers],
  55: ['Silné mrholení', WiRain],
  56: ['Slabé namrzající mrholení', WiRainMix],
  57: ['Namrzající mrholení', WiRainMix],
  61: ['Slabý déšť', WiDayRain],
  63: ['Déšť', WiRain],
  65: ['Silný déšť', WiRain],
  66: ['Slabý namrzající déšť', WiRainMix],
  67: ['Namrzající déšť', WiRainMix],
  71: ['Slabé sněžení', WiSnow],
  73: ['Sněžení', WiSnow],
  75: ['Silné sněžení', WiSnow],
  77: ['Sněhová zrna', WiSnow],
  80: ['Slabé přeháňky', WiDayShowers],
  81: ['Přeháňky', WiDayShowers],
  82: ['Silné přeháňky', WiStormShowers],
  85: ['Slabé sněhové přeháňky', WiSnow],
  86: ['Sněhové přeháňky', WiSnow],
  95: ['Bouřka', WiStormShowers],
  96: ['Bouřka s krupami', WiStormShowers],
  99: ['Silná bouřka s krupami', WiStormShowers]
};

/** Only the day icons that show a sun need a night version. */
const NIGHT_ICONS = new Map([
  [WiDaySunny, WiNightClear],
  [WiDayCloudy, WiNightAltCloudy],
  [WiDayFog, WiNightFog],
  [WiDayShowers, WiNightAltShowers],
  [WiDayRain, WiNightAltRain],
]);

export function getWeatherInfo(code, { night = false } = {}) {
  const [label, Icon] = WEATHER_CODES[code] || ['Neznámé počasí', WiThermometer];
  return { label, Icon: (night && NIGHT_ICONS.get(Icon)) || Icon };
}

/** Sunrise and sunset are minutes since midnight in Prague, as the consensus stores them. */
export function isNightHour(hour, sunrise, sunset) {
  if (sunrise == null || sunset == null) return false;
  const middle = hour * 60 + 30;
  return middle < sunrise || middle > sunset;
}
