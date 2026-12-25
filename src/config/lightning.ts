/** Czechia with Slovakia and a margin, the part of the satellite's picture that is loaded. */
export const LIGHTNING_AREA = { latMin: 47.3, latMax: 52.1, lonMin: 10.5, lonMax: 23 }
/** Every picture holds the flashes of five minutes and is named by their start. */
export const LIGHTNING_PICTURE_MS = 5 * 60 * 1000

/** 'off' in localStorage once somebody has hidden the flashes. */
export const LIGHTNING_KEY = 'smirkpocasi:radar-lightning'

export type LightningPicture = { startMs: number; flashes: [lat: number, lon: number][] }
/**
 * The last hour. Pictures without a flash are left out; `newestMs` is the start of the last one that was looked at, and
 * `gaps` are the starts of those that could not be loaded, which is not the same as dark.
 */
export type Lightning = { newestMs: number; pictures: LightningPicture[]; gaps: number[] }
