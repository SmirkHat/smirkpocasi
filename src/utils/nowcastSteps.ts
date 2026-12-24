import type { RainStep } from './rainOutlook'

const MINUTE_MS = 60_000

/** The ČHMÚ nowcast from the step in progress on. Its values are rates, a step carries an amount. */
export function aladinNowcastSteps(aladin: any, now: number): RainStep[] {
  const { moments, nowIdx, nowUtc, intervalMinutes } = aladin?.nowCasting ?? {}
  // Unlike forecastTimeIso, nowUtc really is UTC despite having no zone marker.
  const anchor = Date.parse(`${String(nowUtc ?? '').trim().replace(' ', 'T')}Z`)
  if (!Array.isArray(moments) || Number.isNaN(anchor)) return []

  const minutes = Number(intervalMinutes) || 10
  return moments
    .slice(Math.max(0, Number(nowIdx) || 0))
    .map((moment: any, index: number) => {
      const rate = moment?.rainAmountMillimetersPerHour
      return {
        time: new Date(anchor + index * minutes * MINUTE_MS),
        minutes,
        mm: typeof rate === 'number' && Number.isFinite(rate) ? (rate * minutes) / 60 : null,
        probability: null,
      }
    })
    .filter((step) => step.time.getTime() + minutes * MINUTE_MS > now)
}
