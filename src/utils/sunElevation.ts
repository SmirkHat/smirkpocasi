const DAY_MS = 86_400_000;
const J2000 = Date.UTC(2000, 0, 1, 12);
const sin = (degrees: number) => Math.sin((degrees * Math.PI) / 180);
const cos = (degrees: number) => Math.cos((degrees * Math.PI) / 180);
const toDegrees = (radians: number) => (radians * 180) / Math.PI;

/** Height of the sun over the horizon in degrees, good to about half a degree: enough to dim a photo at dusk. */
export function sunElevation(time: number, lat: number, lon: number) {
  const day = (time - J2000) / DAY_MS;
  const anomaly = 357.53 + 0.9856003 * day;
  const longitude = 280.46 + 0.9856474 * day + 1.915 * sin(anomaly) + 0.02 * sin(2 * anomaly);
  const declination = toDegrees(Math.asin(sin(23.44) * sin(longitude)));
  const rightAscension = toDegrees(Math.atan2(cos(23.44) * sin(longitude), cos(longitude)));
  const hourAngle = 280.46 + 360.9856474 * day + lon - rightAscension;
  return toDegrees(Math.asin(sin(lat) * sin(declination) + cos(lat) * cos(declination) * cos(hourAngle)));
}

/** The top of the sun touches the horizon: half its width and the bend of light in the air. */
const HORIZON = -0.833;
const HALF_DAY_MS = DAY_MS / 2;
/** Halving twelve hours this many times leaves less than a second. */
const HALVINGS = 16;

/** The moment between a time without the sun and one with it. */
function horizonCrossing(below: number, above: number, lat: number, lon: number) {
  for (let step = 0; step < HALVINGS; step += 1) {
    const middle = (below + above) / 2;
    if (sunElevation(middle, lat, lon) > HORIZON) above = middle;
    else below = middle;
  }
  return above;
}

/** Sunrise and sunset around a noon, in epoch ms. Only for places where the sun rises and sets every day. */
export function sunriseAndSunset(noon: number, lat: number, lon: number) {
  return {
    sunrise: horizonCrossing(noon - HALF_DAY_MS, noon, lat, lon),
    sunset: horizonCrossing(noon + HALF_DAY_MS, noon, lat, lon),
  };
}
