import { failureMessage, badAnswer } from '../utils/loadFailure'
import { apiUrl } from './apiBase'
import { takePrefetched } from './headPrefetch'
import { saveOrForget } from './saveOrForget'

export type Answer<T = unknown> = { data: T | null; receivedAt: number; loading: boolean; error: string | null }

export const NO_ANSWER: Answer<any> = { data: null, receivedAt: 0, loading: true, error: null }
/** Going between the pages asks for nothing again. */
const FRESH_MS = 60 * 1000
const TIMEOUT_MS = 20 * 1000
const MAX_ANSWERS = 40
const STORAGE_PREFIX = 'smirkpocasi:answer:'

const answers = new Map<string, Answer>()
const requests = new Map<string, Promise<void>>()
const listeners = new Set<() => void>()

function remember(path: string, answer: Answer) {
  answers.delete(path)
  answers.set(path, answer)
  if (answers.size > MAX_ANSWERS) answers.delete(answers.keys().next().value as string)
  listeners.forEach((listener) => listener())
}

function readStored(path: string): Answer | null {
  try {
    const { data, receivedAt } = JSON.parse(localStorage.getItem(STORAGE_PREFIX + path) ?? 'null') ?? {}
    return data && Number.isFinite(receivedAt) ? { data, receivedAt, loading: true, error: null } : null
  } catch {
    return null
  }
}

export function subscribeToAnswers(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** What is known right now, from this visit or the last one. The same object until something changes. */
export function readAnswer(path: string): Answer {
  const known = answers.get(path)
  if (known) return known
  const answer = readStored(path) ?? NO_ANSWER
  answers.set(path, answer)
  return answer
}

async function request(path: string, keep: boolean) {
  const url = apiUrl(path)
  try {
    const response = await (takePrefetched('page', url) ?? fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }))
    if (!response.ok) throw badAnswer(response)
    const data = await response.json()
    const receivedAt = Date.now()
    remember(path, { data, receivedAt, loading: false, error: null })
    if (keep) saveOrForget(STORAGE_PREFIX + path, { data, receivedAt })
  } catch (error) {
    remember(path, { ...readAnswer(path), loading: false, error: failureMessage(error) })
  }
}

/**
 * Asks for an answer unless there is a fresh one or a request on its way, so a page, a hover over its tab and a timer may
 * all call it. `keep` saves it for the next visit.
 */
export function loadAnswer(path: string, { keep = false, freshMs = FRESH_MS } = {}) {
  const pending = requests.get(path)
  if (pending) return pending
  const known = readAnswer(path)
  if (known.data !== null && Date.now() - known.receivedAt < freshMs) {
    if (known.loading) remember(path, { ...known, loading: false })
    return Promise.resolve()
  }
  if (!known.loading) remember(path, { ...known, loading: true })
  const started = request(path, keep).finally(() => requests.delete(path))
  requests.set(path, started)
  return started
}
