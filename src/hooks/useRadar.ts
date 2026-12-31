import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RADAR_SOURCES, type RadarSource } from '../config/radar'
import { estimateMotion, moveFrame } from '../utils/radarExtrapolate'
import {
  isCurrent,
  isForecast,
  latestObservationIndex,
  loadRadar,
  type LoadedRadar,
  type RadarFrame,
} from '../utils/radarFrames'
import type { FrameStatus } from '../utils/radarPainter'
import { whenIdle } from '../utils/whenIdle'

const MINUTE_MS = 60 * 1000
/** A list that loads while its pictures do not is no use; leave the source alone for a while. */
const BROKEN_SOURCE_MS = 10 * MINUTE_MS
const STEP_MS = 500
/** The eye needs a stop where the measurement ends and where the loop starts over. */
const HOLD_MS = 1500

function measuredPart(frames: RadarFrame[]) {
  return frames.filter((frame) => !isForecast(frame))
}

/** Until the new estimate is ready, the previous one stays: it is ten minutes older, not wrong. */
function keepEstimate(next: LoadedRadar, previous: LoadedRadar | null): LoadedRadar {
  if (previous?.source !== next.source || next.frames.some(isForecast)) return next
  const lastMs = next.frames.at(-1)?.timeMs ?? 0
  return { ...next, frames: [...next.frames, ...previous.frames.filter((frame) => frame.extrapolated && frame.timeMs > lastMs)] }
}

const sameFrames = (a: RadarFrame[], b: RadarFrame[]) => a.length === b.length && a.every((frame, index) => frame.id === b[index].id)

/** Loads the wanted radar, or the next one that works, and keeps it current while the page is visible. */
export function useRadarFrames(wanted: RadarSource, available: Record<RadarSource, boolean>, now: number) {
  const [radar, setRadar] = useState<LoadedRadar | null>(null)
  const [resolvedChoice, setResolvedChoice] = useState<RadarSource | null>(null)
  const [failed, setFailed] = useState(false)
  const [broken, setBroken] = useState<Partial<Record<RadarSource, number>>>({})
  const [attempt, setAttempt] = useState(0)
  const { chmi, opera } = available

  const sources = useMemo(
    () => [wanted, ...RADAR_SOURCES.filter((source) => source !== wanted)].filter(
      (source) => (source !== 'chmi' || chmi) && (source !== 'opera' || opera),
    ),
    [chmi, opera, wanted],
  )

  useEffect(() => {
    // Nobody sees a hidden page. The clock moves again the moment it comes back.
    if (document.visibilityState === 'hidden') return undefined
    let alive = true
    const usable = sources.filter((source) => Date.now() - (broken[source] ?? Number.NEGATIVE_INFINITY) > BROKEN_SOURCE_MS)
    void loadRadar(usable).then((next) => {
      if (!alive) return
      setResolvedChoice(wanted)
      setFailed(!next)
      setRadar((previous) => {
        // Without a connection the last pictures stay until they are too old to say anything about now.
        if (!next) return previous && usable.includes(previous.source) && isCurrent(previous.frames) ? previous : null
        const merged = keepEstimate(next, previous)
        return previous?.source === next.source && sameFrames(previous.frames, merged.frames) ? previous : merged
      })
    })
    return () => {
      alive = false
    }
  }, [attempt, broken, now, sources, wanted])

  const giveUpOn = useCallback((source: RadarSource) => setBroken((current) => ({ ...current, [source]: Date.now() })), [])
  const retry = useCallback(() => {
    setBroken({})
    setAttempt((count) => count + 1)
  }, [])

  useEffect(() => {
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [retry])

  return { radar, setRadar, failed, giveUpOn, retry, choosing: resolvedChoice !== wanted }
}

/** RainViewer sends no forecast, so the last picture is moved on. Waits until that picture is on the map. */
export function useRadarEstimate(
  radar: LoadedRadar | null,
  setRadar: (update: (current: LoadedRadar | null) => LoadedRadar | null) => void,
  pictureShown: boolean,
  { lat, lon }: { lat: number; lon: number },
) {
  const last = measuredPart(radar?.frames ?? []).at(-1)
  const lastId = last?.id
  const estimated = radar?.frames.some((frame) => frame.extrapolated && frame.id.startsWith(`${lastId}+`))
  const needed = radar?.source === 'rainviewer' && pictureShown && !estimated

  useEffect(() => {
    if (!needed) return undefined
    let alive = true
    whenIdle(async () => {
      if (!alive) return
      const motion = await estimateMotion(lat, lon).catch(() => null)
      if (!alive || !motion) return
      const estimate = moveFrame(last, motion)
      setRadar((current) => (current?.source === 'rainviewer' ? { ...current, frames: [...measuredPart(current.frames), ...estimate] } : current))
    })
    return () => {
      alive = false
    }
    // The estimate depends on the last picture and the place, not on every new frame list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId, lat, lon, needed, setRadar])
}

/** The next frame to play: skips what could not be loaded, and waits (null) for what is still on its way. */
export function nextPlayable(index: number, statuses: FrameStatus[]) {
  for (let step = 1; step < statuses.length; step += 1) {
    const next = (index + step) % statuses.length
    if (statuses[next] === 'ready') return next
    if (statuses[next] === 'loading') return null
  }
  return null
}

/** What the user looks at. The moment is remembered, not the position, so a refreshed list does not move the picture. */
export function useRadarPlayback(frames: RadarFrame[], statuses: FrameStatus[]) {
  const [selectedMs, setSelectedMs] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const shownAt = useRef(0)
  const observationIndex = latestObservationIndex(frames)
  const selectedIndex = selectedMs === null ? -1 : frames.findIndex((frame) => frame.timeMs === selectedMs)
  const index = selectedIndex === -1 ? observationIndex : selectedIndex

  const select = useCallback((next: number) => setSelectedMs(next === observationIndex ? null : frames[next]?.timeMs ?? null), [frames, observationIndex])

  useEffect(() => {
    shownAt.current = performance.now()
  }, [index])

  const next = playing ? nextPlayable(index, statuses) : null
  useEffect(() => {
    if (next === null) return undefined
    const pause = index === observationIndex || index === frames.length - 1 ? HOLD_MS : STEP_MS
    const timer = window.setTimeout(() => select(next), Math.max(0, pause - (performance.now() - shownAt.current)))
    return () => window.clearTimeout(timer)
  }, [frames.length, index, next, observationIndex, select])

  // Nobody watches a hidden tab, so it must not keep the phone busy either.
  useEffect(() => {
    if (!playing) return undefined
    const stopWhenHidden = () => {
      if (document.visibilityState === 'hidden') setPlaying(false)
    }
    document.addEventListener('visibilitychange', stopWhenHidden)
    return () => document.removeEventListener('visibilitychange', stopWhenHidden)
  }, [playing])

  return { index, observationIndex, playing, setPlaying, select }
}
