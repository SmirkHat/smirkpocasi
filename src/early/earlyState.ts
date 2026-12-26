import { earlyAnswer, firstAnswerUrl, homeUrl } from '../lib/homeRequests'
import { readShowHourlyCalculations } from '../lib/showFieldSources'
import { HOME_CACHE_KEY, INSTANT_MAX_AGE_MS, pickBundle, withClientMeta } from '../utils/homeBundles'
import { stageOfFirst, type HomeStage } from '../utils/homeFields'
import { networkEstimate } from '../utils/locationPolicy'
import { OLDER_MAX_AGE_MS } from '../utils/olderForecast'

function storedBundle() {
  try {
    return JSON.parse(localStorage.getItem(HOME_CACHE_KEY) as string)
  } catch {
    return null
  }
}

function answerTo(kind: 'home' | 'first', url: string) {
  const answer = earlyAnswer(kind, url)
  return answer?.body?.consensus ? withClientMeta(answer.body, answer.headers, answer.receivedAt) : null
}

/** The same order as in useHomeBundle: the answer, a copy from the last minutes, a forecast from the last hours, the first answer. */
function bestKnown(place): { stage: HomeStage; bundle: any } {
  const answer = answerTo('home', homeUrl(place, readShowHourlyCalculations()))
  if (answer) return { stage: 'ready', bundle: answer }
  const stored = storedBundle()
  const recent = pickBundle([stored], place, INSTANT_MAX_AGE_MS)
  if (recent) return { stage: 'ready', bundle: recent }
  const older = pickBundle([stored], place, OLDER_MAX_AGE_MS)
  if (older) return { stage: 'older', bundle: older }
  const first = answerTo('first', firstAnswerUrl(place))
  return first ? { stage: stageOfFirst(first), bundle: first } : { stage: 'blank', bundle: null }
}

/** What is known at this moment, before the app runs: from the head script's requests and from storage. */
export function earlyState() {
  const found = window.__earlyPlace
  if (!found) return { place: null, stage: 'blank' as const, bundle: null }
  // The network knows only an approximate place, and the app names it the same way.
  const place = found.accuracy === 'ip' ? networkEstimate(found, found.name, found.source) : found
  return { place, ...bestKnown(place) }
}
