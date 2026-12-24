import { calculateDewPoint, metersPerSecondToKmh, seaLevelPressure } from '../../utils/weatherMath.ts';

export function normalizeCHMI(data) {
  const current = data?.current || {};
  const temperature = current.temperature ?? null;
  const humidity = current.humidity ?? null;
  
  return {
    temperature,
    apparentTemperature: null, // CHMI doesn't provide apparent temp in this 10m feed
    precipitation: current.precipitation,
    precipitationIntervalMinutes: 10,
    // Rain may come from a closer gauge than the rest, and that gauge can lag behind.
    precipitationObservedAt: current.precipitationTime ?? null,
    precipitationDistanceKm: current.precipitationDistance ?? null,
    observedAt: current.time ?? null,
    stationName: data?.station?.name ?? null,
    stationId: data?.station?.id ?? data?.station?.wsi ?? null,
    distanceKm: data?.station?.distance ?? null,
    elevation: data?.station?.elevation ?? null,
    dewPoint: calculateDewPoint(temperature, humidity),
    windSpeed: metersPerSecondToKmh(current.windSpeed),
    windDirection: current.windDirection,
    windGust: metersPerSecondToKmh(current.windGust),
    humidity: current.humidity,
    pressure: seaLevelPressure(current.pressure, data?.station?.elevation, temperature),
    cloudCover: null,
    visibility: null,
    uvIndex: null,
    weatherCode: null, // No weather codes in raw station measurements
    stations: (data?.nearby ?? []).map((station) => ({
      stationId: station.id,
      stationName: station.name,
      distanceKm: station.distance,
      elevation: station.elevation,
      observedAt: station.time,
      temperature: station.temperature,
      dewPoint: calculateDewPoint(station.temperature, station.humidity),
      humidity: station.humidity,
    })),
    raw: data
  };
}
