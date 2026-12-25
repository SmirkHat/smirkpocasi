const HOUR_MS = 60 * 60 * 1000;

/**
 * Until when a provider's "now" may pass for the present. It can be hours old: kept in a cache to save a small quota, or
 * sent by a service that no longer renews it. Takes epoch seconds or a date text; null when the time is not known.
 */
export function currentUntil(measuredAt: number | string | null | undefined, hours = 1): number | null {
  const time = typeof measuredAt === 'number' ? measuredAt * 1000 : Date.parse(measuredAt ?? '');
  return Number.isFinite(time) ? time + hours * HOUR_MS : null;
}
