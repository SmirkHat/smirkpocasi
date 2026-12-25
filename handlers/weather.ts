import { OPEN_METEO_TIMEOUT_MS, openMeteoSlot } from '../src/server/openMeteoLimit';
import { isDaytime } from '../src/utils/dayOutlook';
import { REQUESTED_FORECAST_DAYS, hoursFromTheirStart } from '../src/utils/forecastSeries';

const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';

/**
 * The first requested day is over. It leaves the hours and days, which everyone reads as starting today, and only
 * its lowest and highest hour stay, and the highest one while people are out.
 */
function splitOffYesterday({ hourly, daily }) {
  const dayOf = (time) => String(time).slice(0, 10);
  const days = [...new Set((hourly?.time ?? []).map(dayOf))];
  if (days.length <= REQUESTED_FORECAST_DAYS) return { hourly, daily, yesterday: null };

  const firstRow = hourly.time.findIndex((time) => dayOf(time) !== days[0]);
  const from = (block, row) => Object.fromEntries(Object.entries<any>(block ?? {}).map(([key, values]) => [key, values.slice(row)]));
  const temperatures = hourly.temperature_2m.slice(0, firstRow).filter((value) => value != null);
  const whilePeopleAreOut = hourly.temperature_2m.filter((value, row) => row < firstRow && value != null && isDaytime(Number(hourly.time[row].slice(11, 13))));
  return {
    hourly: from(hourly, firstRow),
    daily: from(daily, 1),
    yesterday: whilePeopleAreOut.length
      ? { date: days[0], tempMin: Math.min(...temperatures), tempMax: Math.max(...temperatures), daytimeMax: Math.max(...whilePeopleAreOut) }
      : null,
  };
}

export default async function handler(req, res) {
  const { lat, lon } = req.query;

  if (!lat || !lon) {
    res.status(400).json({ error: 'Chybí lat nebo lon.' });
    return;
  }

  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    current: 'temperature_2m,apparent_temperature,dew_point_2m,precipitation,weathercode,windspeed_10m,winddirection_10m,windgusts_10m,relative_humidity_2m,pressure_msl,surface_pressure,cloud_cover,visibility,uv_index',
    hourly: 'temperature_2m,precipitation,precipitation_probability,weathercode,windspeed_10m,winddirection_10m',
    daily: 'weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,sunrise,sunset,uv_index_max',
    // The place's own zone: its midnight splits the days on the page and its clock dates the sunrise.
    timezone: req.query.timezone || 'auto',
    forecast_days: String(REQUESTED_FORECAST_DAYS),
    past_days: '1',
  });

  try {
    // Urgent: only this answer knows the time zone, and the page waits less long for it than for the models.
    const { response, data } = await openMeteoSlot(async () => {
      const response = await fetch(`${OPEN_METEO_URL}?${params}`, { signal: AbortSignal.timeout(OPEN_METEO_TIMEOUT_MS) });
      return { response, data: await response.json() };
    }, true);

    if (!response.ok) {
      res.status(response.status).json(data);
      return;
    }

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    const { hourly, daily: requestedDays, yesterday } = splitOffYesterday(data);
    const daily = Object.fromEntries(
      Object.entries<any>(requestedDays ?? {}).map(([key, values]) => [key, values.slice(0, REQUESTED_FORECAST_DAYS - 1)]),
    );
    res.status(200).json({ ...data, hourly: hoursFromTheirStart(hourly), daily, yesterday, fetchedAt: new Date().toISOString() });
  } catch (error) {
    res.status(502).json({ error: 'Open-Meteo je nedostupné.', detail: error.message });
  }
}
