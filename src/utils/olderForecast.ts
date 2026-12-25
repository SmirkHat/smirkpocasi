import type { ForecastDay, HourlyPoint } from './hourlyForecast'
import { bundleAge } from './homeBundles'

const HOUR_MS = 60 * 60 * 1000
/** How long a forecast may stand in for a new one, with its time next to it. The errors below were measured up to here. */
export const OLDER_MAX_AGE_MS = 12 * HOUR_MS

/** The moment it is now by the server's clock, because the device's may be wrong. */
export function momentOf(bundle, now = Date.now()) {
  return Date.parse(bundle.updatedAt) + bundleAge(bundle, now)
}

/**
 * What the hourly forecast says for a moment between two full hours, or null outside of it. Over nine fortnights at 123
 * hidden stations this was 0.5 °C from a fresh "now" when the forecast was three hours old and 0.6 °C after twelve.
 * The "now" of back then, kept for three hours, was 1.9 °C off, and 3.4 °C after six.
 */
export function temperatureAt(hours: Pick<HourlyPoint, 'time' | 'temperature'>[], moment: number) {
  const after = hours.findIndex((hour) => hour.time.getTime() > moment)
  const [from, to] = [hours[after - 1], hours[after]]
  if (from?.temperature == null || to?.temperature == null || to.time.getTime() - from.time.getTime() !== HOUR_MS) return null
  return from.temperature + ((moment - from.time.getTime()) / HOUR_MS) * (to.temperature - from.temperature)
}

/** The strip starts with the hour in progress, and that has to show the same number as the hero above it. */
export function withTemperatureAt(days: ForecastDay[], moment: number, temperature: number): ForecastDay[] {
  const isInProgress = (hour: HourlyPoint) => hour.time.getTime() <= moment && moment < hour.time.getTime() + HOUR_MS
  return days.map((day) =>
    day.hours.some(isInProgress)
      ? { ...day, hours: day.hours.map((hour) => (isInProgress(hour) ? { ...hour, temperature } : hour)) }
      : day,
  )
}
