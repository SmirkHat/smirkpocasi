/** By then the server knows what the sources it did not wait for have to say. */
const FOLLOW_UP_MS = 2500
/** The server remembers a failed ČHMÚ for 45 s. Asking every five minutes would leave it out long after that. */
const CHMI_RETRY_MS = 60 * 1000
/** A phone says it is online a moment before anything gets through. Only two tries, so that pages do not press on a server in trouble. */
const FAILURE_RETRY_MS = [3 * 1000, 15 * 1000]

type Bundle = { partial?: boolean; stale?: boolean; stationsMissing?: boolean; warningsMissing?: boolean }

/**
 * When the page has to ask again before its regular refresh, or null. A follow-up replaces an answer that is known to
 * be incomplete, so it may wait on the server for the sources that are still on their way.
 */
export function nextRequest(bundle: Bundle, wasFollowUp: boolean) {
  if ((bundle.partial || bundle.stale) && !wasFollowUp) return { afterMs: FOLLOW_UP_MS, isFollowUp: true }
  if (bundle.stationsMissing || bundle.warningsMissing) return { afterMs: CHMI_RETRY_MS, isFollowUp: false }
  return null
}

/** How long to wait after a failed request, or null to leave it to the regular refresh. */
export const retryAfterFailure = (earlierFailures: number) => FAILURE_RETRY_MS[earlierFailures] ?? null
