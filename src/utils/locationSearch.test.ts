import { describe, expect, it } from 'vitest'
import {
  dedupeRemotePlaces,
  favoriteSubtitle,
  filterSavedPlaces,
  findMatchRange,
  placeSubtitle,
  savedPlaceLabel,
} from './locationSearch'

describe('locationSearch helpers', () => {
  it('drops bare "obec" from subtitles while keeping meaningful labels', () => {
    expect(placeSubtitle({ label: 'obec', subtitle: 'Plzeňský kraj, Česko' })).toBe('Plzeňský kraj, Česko')
    expect(placeSubtitle({ label: 'obec', subtitle: null })).toBe('')
    expect(placeSubtitle({ label: 'vrchol', subtitle: 'Královéhradecký kraj, Česko' })).toBe(
      'vrchol · Královéhradecký kraj, Česko',
    )
    expect(savedPlaceLabel({ label: 'obec', subtitle: 'Plzeňský kraj, Česko' })).toBe('Plzeňský kraj, Česko')
    expect(savedPlaceLabel({ label: 'obec', subtitle: null })).toBeUndefined()
  })

  it('cleans saved favorite subtitles and shows coords only for duplicate names', () => {
    const unique = [
      { name: 'Sušice (okres Klatovy)', label: 'obec', fullName: 'Sušice (okres Klatovy), Plzeňský kraj, Česko', lat: 49.23, lon: 13.52 },
      { name: 'Praha', lat: 50.0755, lon: 14.4378 },
      { name: 'Egypt', lat: 27, lon: 30 },
    ]
    expect(favoriteSubtitle(unique[0], unique)).toBe('Plzeňský kraj, Česko')
    expect(favoriteSubtitle(unique[1], unique)).toBe('')
    expect(favoriteSubtitle(unique[2], unique)).toBe('')

    const duplicates = [
      { name: 'Sušice', lat: 49.23, lon: 13.52 },
      { name: 'Sušice (okres Přerov)', lat: 49.49, lon: 17.55 },
    ]
    expect(favoriteSubtitle(duplicates[0], duplicates)).toBe('49,23°, 13,52°')
    expect(favoriteSubtitle(duplicates[1], duplicates)).toBe('49,49°, 17,55°')
  })

  it('filters saved places diacritic-insensitively with prefix matches first', () => {
    const places = [
      { name: 'Česká Lípa', fullName: 'Česká Lípa, Liberecký kraj' },
      { name: 'Sušice (okres Klatovy)', label: 'obec', fullName: 'Sušice (okres Klatovy), Plzeňský kraj' },
      { name: 'Klatovy', fullName: 'Klatovy, Plzeňský kraj' },
    ]
    expect(filterSavedPlaces(places, 'sus').map((p) => p.name)).toEqual(['Sušice (okres Klatovy)'])
    expect(filterSavedPlaces(places, 'klatovy').map((p) => p.name)).toEqual(['Klatovy', 'Sušice (okres Klatovy)'])
  })

  it('ranks an exact name before a longer prefix and combines town and district fragments', () => {
    const places = [
      { name: 'Mosty u Jablunkova', label: 'Frýdek-Místek' },
      { name: 'Most', label: 'Ústecký kraj' },
      { name: 'Sušice', label: 'okres Přerov' },
      { name: 'Sušice', label: 'okres Klatovy' },
    ]
    expect(filterSavedPlaces(places, 'most')).toEqual([places[1], places[0]])
    expect(filterSavedPlaces(places, 'sus, klat')).toEqual([places[3]])
    expect(filterSavedPlaces(places, 'prerov susice')).toEqual([places[2]])
    expect(filterSavedPlaces(places, ', ')).toEqual([])
  })

  it('deduplicates remote suggestions that match a shown favorite nearby', () => {
    const saved = [{ name: 'Sušice', lat: 49.231, lon: 13.516 }]
    const remote = [
      { name: 'Sušice (okres Klatovy)', lat: 49.232, lon: 13.517 },
      { name: 'Sušice (okres Přerov)', lat: 49.488, lon: 17.553 },
    ]
    expect(dedupeRemotePlaces(remote, saved).map((p) => p.name)).toEqual(['Sušice (okres Přerov)'])
  })

  it('finds original accented character ranges when typing without diacritics', () => {
    expect(findMatchRange('Sušice', 'sus')).toEqual([0, 3])
    expect(findMatchRange('Český Krumlov', 'krum')).toEqual([6, 10])
    expect(findMatchRange('Gdańsk', 'gdansk')).toEqual([0, 6])
    expect(findMatchRange('Praha', 'brno')).toBeNull()
  })
})
