import type { airQualityMap } from '../../handlers/chmi-aqi'
import { AIR_MAP_PATH } from '@/lib/pageRequests'
import { useAnswer } from './useAnswer'

export type AirStation = Awaited<ReturnType<typeof airQualityMap>>[number]
type AirMap = { stations: AirStation[]; waqi: boolean }

/** The stations report once an hour, and the time of the measurement stands next to it. */
const MAX_AGE_MS = 3 * 60 * 60 * 1000
const REFRESH_MS = 10 * 60 * 1000

export const useAirMap = () => useAnswer<AirMap>(AIR_MAP_PATH, { keep: true, maxAgeMs: MAX_AGE_MS, refreshMs: REFRESH_MS })
