import { calculateDewPoint, metersPerSecondToKmh, seaLevelPressure } from '../../utils/weatherMath.ts';

/** Shared normalizer for station payloads. National services measure wind in m/s, personal stations in km/h. */
export function normalizeNeighborStation(data) {
  const current = data?.current || {};
  const temperature = current.temperature ?? null;
  const humidity = current.humidity ?? null;

  return {
    temperature,
    apparentTemperature: null,
    precipitation: current.precipitation ?? null,
    precipitationIntervalMinutes: data?.station?.precipitationIntervalMinutes ?? null,
    observedAt: current.time ?? null,
    stationName: data?.station?.name ?? null,
    stationId: data?.station?.id ?? null,
    distanceKm: data?.station?.distance ?? null,
    elevation: data?.station?.altitude ?? null,
    dewPoint: calculateDewPoint(temperature, humidity),
    windSpeed: current.windSpeedKmh ?? metersPerSecondToKmh(current.windSpeed),
    windDirection: current.windDirection ?? null,
    windGust: current.windGustKmh ?? metersPerSecondToKmh(current.windGust),
    humidity,
    pressure:
      current.pressure ?? seaLevelPressure(current.stationPressure, data?.station?.altitude, temperature),
    cloudCover: null,
    visibility: null,
    uvIndex: null,
    weatherCode: null,
    attribution: data?.attribution ?? null,
    stations: (data?.nearby ?? []).map((station) => ({
      stationId: station.id,
      stationName: station.name,
      distanceKm: station.distance,
      elevation: station.altitude,
      observedAt: station.time,
      temperature: station.temperature,
      dewPoint: calculateDewPoint(station.temperature, station.humidity),
      humidity: station.humidity,
    })),
    raw: data,
  };
}
