import type { borderReport } from '../../handlers/shmuBorder'

/**
 * How much the page knows. `older` is a forecast kept on the device, `first` what the server can say at once, `rough`
 * the same when nothing better came. `blank` is the short moment before any of them.
 */
export type HomeStage = 'blank' | 'older' | 'first' | 'rough' | 'ready' | 'offline' | 'failed'

/** The first answer is a complete one when somebody else has asked for the place in the last minutes. */
export function stageOfFirst(first: { quick?: boolean; stale?: boolean }): HomeStage {
  return first.quick === false && !first.stale ? 'ready' : 'first'
}

const emptyConsensus = {
  consensus: null,
  sources: [],
  divergence: 0,
  confidence: 'low',
  forecastSeries: [],
  currentRain: null,
  precipitationGroups: null,
}

/** The parts of an answer the page reads, each with what stands for a missing one. */
export function homeFields(bundle) {
  return {
    weather: bundle?.weather ?? null,
    warnings: (bundle?.warnings ?? []) as any[],
    warningsAttribution: bundle?.warningsAttribution ?? null,
    warningsMissing: Boolean(bundle?.warningsMissing),
    slovakBorder: (bundle?.slovakBorder ?? null) as ReturnType<typeof borderReport> | null,
    aqi: bundle?.aqi ?? null,
    consensus: bundle?.consensus ? { ...bundle.consensus, currentRain: bundle.consensus.currentRain ?? null } : emptyConsensus,
    forecast: bundle?.forecast ?? null,
    radarRain: bundle?.radarRain ?? null,
    fallenRain: bundle?.fallenRain ?? null,
    mountains: bundle?.mountains ?? null,
    writtenForecast: bundle?.writtenForecast ?? [],
    normalMaxima: bundle?.normalMaxima ?? null,
    yesterday: bundle?.yesterday ?? null,
    river: bundle?.river ?? null,
    spaceWeather: bundle?.spaceWeather ?? null,
    updatedAt: (bundle?.updatedAt ?? null) as string | null,
    clientMeta: bundle?.clientMeta ?? null,
  }
}

export type HomeFields = ReturnType<typeof homeFields>
