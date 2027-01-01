import { useEffect, useState } from 'react'
import { apiUrl } from '@/lib/apiBase'
import { badAnswer, failureMessage } from '../utils/loadFailure'

export type GeocodeSuggestion = {
  id?: string
  name: string
  lat: number
  lon: number
  label?: string | null
  subtitle?: string | null
  fullName?: string | null
  source?: string | null
  population?: number
}

type SearchAnswer = {
  query: string
  results: GeocodeSuggestion[]
  error?: string
}

const EMPTY: GeocodeSuggestion[] = []

export function usePlaceSearch(query: string, open: boolean) {
  const [answer, setAnswer] = useState<SearchAnswer | null>(null)
  const searching = query.length >= 2
  // During the debounce, Enter must never open a result from the previous query.
  const current = answer?.query === query ? answer : null

  useEffect(() => {
    if (!searching) {
      setAnswer(null)
      return
    }

    if (!open) return

    const controller = new AbortController()
    const { signal } = controller
    const timeout = window.setTimeout(async () => {
      try {
        const response = await fetch(apiUrl(`/api/geocode?q=${encodeURIComponent(query)}`), { signal })
        if (!response.ok) throw badAnswer(response)
        const items = await response.json()
        if (!signal.aborted) setAnswer({ query, results: Array.isArray(items) ? items : EMPTY })
      } catch (error) {
        if (!signal.aborted) setAnswer({ query, results: EMPTY, error: failureMessage(error) })
      }
    }, 150)

    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [open, query, searching])

  return { searching, loading: searching && !current, results: current?.results ?? EMPTY, error: current?.error }
}
