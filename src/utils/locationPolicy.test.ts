import { describe, expect, it } from 'vitest'
import {
  canKeepPlaceName,
  decidePublish,
  distanceMeters,
  guessLocationFromLanguage,
  guessLocationFromTimezone,
  guessWeakLocation,
  isAutoLocation,
  needsPlaceName,
  networkEstimate,
  withPlaceName,
} from './locationPolicy'

const BRNO = { lat: 49.1951, lon: 16.6068 }
const NEARBY = { lat: 49.1951, lon: 16.6168 } // ~730 m east
const PRAHA = { lat: 50.0755, lon: 14.4378 }

describe('decidePublish', () => {
  it('moves from an IP estimate to a GPS fix that disagrees with it', () => {
    expect(decidePublish({ ...BRNO, source: 'geojs' }, { ...NEARBY, source: 'gps', accuracyMeters: 20 })).toBe('move')
  })

  it('keeps the coordinates when GPS only confirms the estimate', () => {
    expect(decidePublish({ ...BRNO, source: 'geojs' }, { ...BRNO, source: 'gps', accuracyMeters: 20 })).toBe('refine')
  })

  it('never lets an IP estimate replace GPS', () => {
    expect(decidePublish({ ...BRNO, source: 'gps' }, { ...PRAHA, source: 'geojs' })).toBe('ignore')
  })

  it('never overrides a place picked by hand', () => {
    expect(decidePublish({ ...BRNO, source: 'favorite' }, { ...PRAHA, source: 'gps', accuracyMeters: 5 })).toBe('ignore')
    expect(decidePublish({ ...BRNO }, { ...PRAHA, source: 'gps', accuracyMeters: 5 })).toBe('ignore')
  })

  it('does not treat a move inside the GPS uncertainty as a move', () => {
    const precise = { ...BRNO, source: 'gps', accuracyMeters: 15 }
    expect(decidePublish(precise, { ...NEARBY, source: 'gps', accuracyMeters: 3000 })).toBe('ignore')
    expect(decidePublish(precise, { ...NEARBY, source: 'gps', accuracyMeters: 30 })).toBe('move')
  })

  it('records a better reading of the same spot', () => {
    expect(decidePublish({ ...BRNO, source: 'gps', accuracyMeters: 900 }, { ...BRNO, source: 'gps', accuracyMeters: 30 })).toBe('refine')
  })

  it('ignores small day-to-day jumps of the IP estimate', () => {
    expect(decidePublish({ ...BRNO, source: 'geojs' }, { ...NEARBY, source: 'cloudflare' })).toBe('ignore')
    expect(decidePublish({ ...BRNO, source: 'geojs' }, { ...PRAHA, source: 'cloudflare' })).toBe('move')
  })

  it('prefers a city estimate over a capital guessed from the country', () => {
    expect(decidePublish({ ...PRAHA, source: 'cloudflare-country' }, { ...BRNO, source: 'geojs' })).toBe('move')
    expect(decidePublish({ ...BRNO, source: 'geojs' }, { ...PRAHA, source: 'cloudflare-country' })).toBe('ignore')
  })
})

describe('the name of a network estimate', () => {
  const estimate = networkEstimate(PRAHA, 'Prague', 'geojs')
  const praha = { name: 'Praha', label: 'Staré Město' }

  it('keeps the English city out of the heading, but lets the photo start with it', () => {
    expect(estimate).toMatchObject({ name: 'Moje poloha', fullName: 'Prague', pendingName: false })
    expect(networkEstimate(PRAHA, 'Přibližná poloha', 'vercel')).toMatchObject({ fullName: undefined, pendingName: true })
    expect(needsPlaceName(estimate)).toBe(true)
  })

  it('becomes the Czech one, without the district and without a new photo', () => {
    const named = withPlaceName(estimate, praha)
    expect(named).toMatchObject({ name: 'Praha', label: undefined, fullName: 'Prague' })
    expect(needsPlaceName(named)).toBe(false)
  })

  it('stays English when nobody answers, and is looked up again the next time', () => {
    const failed = withPlaceName(estimate, null)
    expect(failed.name).toBe('Prague')
    expect(needsPlaceName(failed)).toBe(true)
    expect(withPlaceName(failed, praha)).toMatchObject({ name: 'Praha', fullName: 'Prague' })
  })

  it('replaces what an older version saved', () => {
    const saved = { ...PRAHA, name: 'Prague', label: 'Czechia', source: 'cloudflare' }
    expect(needsPlaceName(saved)).toBe(true)
    expect(withPlaceName(saved, praha)).toMatchObject({ name: 'Praha', fullName: 'Prague' })
    const unnamed = { ...saved, name: 'Přibližná poloha' }
    expect(withPlaceName(unnamed, praha)).toMatchObject({ name: 'Praha', fullName: 'Praha' })
    expect(withPlaceName(unnamed, null).name).toBe('Moje poloha')
  })

  it('leaves GPS, a guessed capital and a place picked by hand as they were', () => {
    const gps = { ...PRAHA, name: 'Moje poloha', source: 'gps', pendingName: true }
    expect(needsPlaceName(gps)).toBe(true)
    expect(withPlaceName(gps, praha)).toEqual({ ...gps, ...praha, pendingName: false })
    expect(withPlaceName(gps, null).name).toBe('Moje poloha')
    expect(needsPlaceName({ ...gps, name: 'Praha' })).toBe(false)
    expect(needsPlaceName({ ...PRAHA, name: 'Praha', source: 'timezone' })).toBe(false)
    expect(needsPlaceName({ ...PRAHA, name: 'Moje poloha', source: 'favorite' })).toBe(false)
  })
})

describe('location helpers', () => {
  it('measures distance', () => {
    expect(distanceMeters(BRNO, PRAHA) / 1000).toBeCloseTo(185, -1)
  })

  it('keeps a known name only nearby, and never the default city', () => {
    expect(canKeepPlaceName({ ...BRNO, source: 'geojs' }, NEARBY)).toBe(true)
    expect(canKeepPlaceName({ ...BRNO, source: 'geojs' }, PRAHA)).toBe(false)
    expect(canKeepPlaceName({ ...BRNO, source: 'default' }, NEARBY)).toBe(false)
  })

  it('guesses a place only from known time zones', () => {
    expect(guessLocationFromTimezone('Europe/Bratislava')?.name).toBe('Bratislava')
    expect(guessLocationFromTimezone('America/New_York')).toBeNull()
    expect(guessLocationFromTimezone(undefined)).toBeNull()
  })

  it('falls back from the UI language when the time zone is unknown', () => {
    expect(guessLocationFromLanguage('cs-CZ')?.name).toBe('Praha')
    expect(guessLocationFromLanguage('sk')?.source).toBe('language')
    expect(guessLocationFromLanguage('en-US')).toBeNull()
    expect(guessWeakLocation('UTC', 'cs-CZ')?.name).toBe('Praha')
    expect(guessWeakLocation('Europe/Prague', 'sk')?.source).toBe('timezone')
  })

  it('counts every automatic source as replaceable, and anything else as manual', () => {
    for (const source of ['gps', 'default', 'geojs', 'timezone', 'language', 'cloudflare-country']) {
      expect(isAutoLocation({ source })).toBe(true)
    }
    for (const source of ['favorite', 'nominatim', 'photon', undefined]) {
      expect(isAutoLocation({ source })).toBe(false)
    }
  })
})
