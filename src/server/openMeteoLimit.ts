import { createParallelLimit } from './parallelLimit'

// Open-Meteo answers 429 to bursts: 3-4 refusals per load with every model at once, about one at six parallel,
// none at four. Refused models fell out of the consensus and the failure stayed cached for 45 s.
export const openMeteoSlot = createParallelLimit(4)

/** Without its own timeout a hung request would keep its slot long after whoever asked for it gave up. */
export const OPEN_METEO_TIMEOUT_MS = 4500
