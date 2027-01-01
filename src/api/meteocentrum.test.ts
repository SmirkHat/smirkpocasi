import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  decodeEntities,
  distanceKm,
  meteocentrumUrls,
  nearestPlace,
  parseDays,
  parseForecastPage,
  parseHours,
  parseMeteogramPage,
  parseNumber,
  parseObservationPage,
  parseSearchCoordinate,
  parseSeries,
  readJsonObject,
  searchPlaces,
  wallTimeToEpoch,
  windDirectionFromIcon,
  zoneOffsetMinutes,
} from './meteocentrum'

// A page recorded from https://www.meteocentrum.cz/predpoved-pocasi/praha on 31 December 2026, cut to the parts the
// parser reads. Its markup is theirs; the numbers below were on the page.
const PAGE = readFileSync(new URL('../../handlers/fixtures/meteocentrum-praha.html', import.meta.url), 'utf8')
const METEOGRAM = readFileSync(new URL('../../handlers/fixtures/meteocentrum-meteogram-praha.html', import.meta.url), 'utf8')
const NOW = Date.parse('2026-12-31T14:00:00+01:00')
const forecast = parseForecastPage(PAGE, { slug: 'praha', now: NOW })

describe('reading the forecast page', () => {
  it('names the place and the region above it', () => {
    expect(forecast.place).toMatchObject({
      name: 'Praha',
      slug: 'praha',
      region: 'Hlavní město Praha',
      country: 'Česko',
      timezone: 'Europe/Prague',
    })
  })

  it('says when the forecast was last written, in Prague time', () => {
    expect(forecast.updated.text).toBe('dnes v 14:00')
    expect(forecast.updated.at).toBe(Date.parse('2026-12-31T14:00:00+01:00'))
  })

  it('takes the reading the page calls the present', () => {
    expect(forecast.current).toMatchObject({
      temperature: 8,
      condition: 'Zataženo',
      iconNumber: 7,
      time: '2026-12-31T14:09:00+01:00',
    })
    expect(forecast.current.at).toBe(Date.parse('2026-12-31T14:09:00+01:00'))
  })

  it('splits the next hour into sixty minutes of rain', () => {
    expect(forecast.nowcast.summary).toBe('Nejbližší hodinu neočekáváme srážky.')
    expect(forecast.nowcast.minutes).toHaveLength(60)
    expect(forecast.nowcast.minutes[0]).toEqual({ time: '14:09', at: Date.parse('2026-12-31T14:09:00+01:00'), level: 0 })
    expect(forecast.nowcast.minutes[10].time).toBe('14:19')
  })

  it('lists six days with their ranges and the day shown', () => {
    expect(forecast.days).toHaveLength(6)
    expect(forecast.days[0]).toMatchObject({
      slug: 'dnes',
      date: '2026-12-31',
      label: 'Dnes',
      shortDate: '31.12',
      temperatureMax: 9,
      temperatureMin: 4,
      selected: true,
    })
    expect(forecast.days[1]).toMatchObject({ slug: 'zitra', date: '2027-01-01', label: 'Zítra' })
    expect(forecast.days[1].text).toBe('Zataženo, odpoledne polojasno. Teploty 3/6 °C. Vítr z JZ.')
  })

  it('reads every hour of the day shown, with what the detail row adds', () => {
    expect(forecast.hours).toHaveLength(10)
    expect(forecast.hours[0]).toEqual({
      time: '14:00',
      at: Date.parse('2026-12-31T14:00:00+01:00'),
      iconNumber: 7,
      condition: 'Zataženo',
      temperature: 8,
      apparentTemperature: 5,
      precipitation: 0,
      precipitationUnit: 'mm',
      precipitationProbability: 19,
      windSpeed: 18,
      windUnit: 'km/h',
      windGust: 32,
      windDirection: 225,
      cloudCover: 95,
      uvIndex: 0,
      pressure: 1000,
      humidity: 87,
      groundTemperature: 8,
      rainSpot: ['.......', '.......', '......#', '....##.', '.###.##', '..#.#..', '#######'],
    })
    expect(forecast.hours[2]).toMatchObject({ time: '16:00', humidity: 74, cloudCover: 97, temperature: 7 })
  })

  it('takes six and a half days of hourly series from the chart script', () => {
    expect(forecast.series.start).toBe(1798722000000)
    expect(forecast.series.timezone).toBe('Europe/Prague')
    expect(forecast.series.temperature).toHaveLength(161)
    expect(forecast.series.temperature.slice(0, 3)).toEqual([8, 7.8, 7])
    expect(forecast.series.wind.slice(0, 2)).toEqual([16.6, 16.2])
    expect(forecast.series.windUnit).toBe('km/h')
  })

  it('keeps the day text, the meteorologist and the sky', () => {
    expect(forecast.summary.text).toBe('Zataženo. Teploty 4/9 °C.')
    expect(forecast.summary.comment).toMatch(/^Ve čtvrtek se teplotní výhled jeví jako spolehlivý/)
    expect(forecast.summary.author).toBe('Jakub Kohoutek')
    expect(forecast.sun).toEqual({ sunrise: '08:00', sunset: '16:09' })
    expect(forecast.bio).toBe('1 - Očekáváme vliv slabého frontálního systému.')
    expect(forecast.prophecy).toBe('O Silvestru papeži, snížek si již poleží.')
  })

  it('carries the warning and the places around', () => {
    expect(forecast.alerts).toHaveLength(1)
    expect(forecast.alerts[0].title).toBe('Silný vítr')
    expect(forecast.alerts[0].text).toContain('Platí od 1. 1. (20:00) do 2. 1. (13:00)')
    expect(forecast.nearby.stations.map((station) => station.name)).toEqual([
      'Praha-Libus',
      'Praha-Kbely',
      'Hloubětín',
      'Praha / Ruzyne',
    ])
    expect(forecast.nearby.stations[0].temperature).toBe(8)
    expect(forecast.nearby.places.map((place) => place.slug)).toContain('smichov-3065743')
    expect(forecast.radarUrl).toBe('https://www.meteocentrum.cz/radar?source-placeid=praha')
  })

  it('stamps the hours of another day with that day', () => {
    // The same page with the second tab selected, which is what /predpoved-pocasi/praha/zitra answers.
    const later = PAGE.replace(
      'class="weather-tab weather-tab--active" role="tab" title="Počasí Dnes"',
      'class="weather-tab" role="tab" title="Počasí Dnes"',
    ).replace(
      'class="weather-tab" role="tab" title="Počasí Zítra"',
      'class="weather-tab weather-tab--active" role="tab" title="Počasí Zítra"',
    )
    const page = parseForecastPage(later, { slug: 'praha', now: NOW })
    expect(page.days.find((day) => day.selected)?.date).toBe('2027-01-01')
    expect(new Date(page.hours[0].at as number).toISOString().slice(0, 10)).toBe('2027-01-01')
    expect(page.hours[0].time).toBe('14:00')
  })

  it('gives up quietly on a page that is not a forecast', () => {
    const empty = parseForecastPage('<html><body>Nic tu není</body></html>', { slug: 'nikde', now: NOW })
    expect(empty.hours).toEqual([])
    expect(empty.days).toEqual([])
    expect(empty.current.temperature).toBeNull()
  })
})

describe('reading the meteogram page', () => {
  const meteo = parseMeteogramPage(METEOGRAM)

  it('takes the payload its chart is drawn from', () => {
    expect(meteo).not.toBeNull()
    expect(meteo).toMatchObject({ lat: '50.08804N', lon: '14.42076E', elevation: 202, timezone: 'UTC', units: 'metric' })
    expect(meteo?.hourly.data).toHaveLength(3)
  })

  it('gives every hour the fields Meteosource names', () => {
    expect(meteo?.hourly.data[0]).toMatchObject({
      date: '2026-12-31T13:00:00',
      icon: 7,
      summary: 'Zataženo',
      temperature: 8,
      feels_like: 5,
      dew_point: 6,
      pressure: 1000,
      humidity: 87,
      uv_index: 0.08,
      visibility: 24.14,
      wind: { speed: 4.6, gusts: 9.2, dir: 'JJZ', angle: 208 },
      cloud_cover: { total: 95, low: 35, middle: 95, high: 95 },
      precipitation: { total: 0, type: 'none' },
      probability: { precipitation: 19, storm: 0, freeze: 9 },
    })
    expect(meteo?.alerts).toEqual({ data: [] })
  })

  it('keeps a brace of a string from ending the object early', () => {
    expect(readJsonObject('x = {"a":"}{","b":{"c":1}} tail', 0)).toBe('{"a":"}{","b":{"c":1}}')
    expect(readJsonObject('no braces here', 0)).toBeNull()
    expect(parseMeteogramPage('<html>nothing</html>')).toBeNull()
  })

  it('asks the page it was read from', () => {
    expect(meteocentrumUrls.meteogram('praha')).toBe('https://www.meteocentrum.cz/meteogram/praha')
  })
})

describe('the pieces the page is read with', () => {
  it('reads Czech numbers and units', () => {
    expect(parseNumber('-1°C')).toBe(-1)
    expect(parseNumber('0,4 mm')).toBe(0.4)
    expect(parseNumber('')).toBeNull()
    expect(decodeEntities('Praha &amp; &#269;ti')).toBe('Praha & čti')
  })

  it('turns a wind arrow into degrees', () => {
    expect(windDirectionFromIcon('/static/img/ico/15-wind-SW2.svg')).toBe(225)
    expect(windDirectionFromIcon('/static/img/ico/15-wind-N1.svg')).toBe(0)
    expect(windDirectionFromIcon('/static/img/ico/15-rain4.svg')).toBeNull()
  })

  it('reads the hemisphere the search writes as a suffix', () => {
    expect(parseSearchCoordinate('50.08804N')).toBe(50.08804)
    expect(parseSearchCoordinate('74.00594W')).toBe(-74.00594)
  })

  it('puts a wall clock into the right offset on both sides of a clock change', () => {
    expect(zoneOffsetMinutes('Europe/Prague', Date.parse('2026-12-31T12:00:00Z'))).toBe(60)
    expect(zoneOffsetMinutes('Europe/Prague', Date.parse('2026-07-01T12:00:00Z'))).toBe(120)
    expect(wallTimeToEpoch('Europe/Prague', '2026-12-31T14:00')).toBe(Date.parse('2026-12-31T14:00:00+01:00'))
    expect(wallTimeToEpoch('Europe/Prague', '2026-07-01T14:00')).toBe(Date.parse('2026-07-01T14:00:00+02:00'))
  })

  it('reads the search answer the site gives as JSON', () => {
    const places = searchPlaces([
      {
        name: 'Praha',
        name_local: 'Praha',
        place_id: 'prague',
        adm_area1_local: 'Hlavní město Praha',
        country_local: 'Česko',
        country_iso: 'CZ',
        lat: '50.08804N',
        lon: '14.42076E',
        timezone: 'Europe/Prague',
        elevation: 202,
        population: 1165581,
        type: 'settlement',
        link_forecast: '/predpoved-pocasi/praha',
      },
      { name: 'Bez odkazu' },
    ])
    expect(places).toHaveLength(1)
    expect(places[0]).toMatchObject({ slug: 'praha', lat: 50.08804, lon: 14.42076, placeId: 'prague' })
    expect(places[0].url).toBe('https://www.meteocentrum.cz/predpoved-pocasi/praha')
  })

  it('picks the place meant by where it is, not by the order of the answer', () => {
    const places = searchPlaces([
      { name: 'Praha', link_forecast: '/predpoved-pocasi/praha', lat: '50.08804N', lon: '14.42076E' },
      { name: 'Praha', link_forecast: '/predpoved-pocasi/praha-vestec', lat: '50.02N', lon: '14.5E' },
    ])
    expect(nearestPlace(places, { lat: 50.02, lon: 14.5 })?.slug).toBe('praha-vestec')
    expect(distanceKm({ lat: 50, lon: 14 }, { lat: 51, lon: 14 })).toBeCloseTo(111.2, 0)
  })

  it('asks the site with the paths that answered', () => {
    expect(meteocentrumUrls.search('Praha')).toBe('https://www.meteocentrum.cz/json-hledat/Praha?type=Forecast')
    expect(meteocentrumUrls.forecast('praha')).toBe('https://www.meteocentrum.cz/predpoved-pocasi/praha')
    expect(meteocentrumUrls.forecast('praha', '2027-01-03')).toBe(
      'https://www.meteocentrum.cz/predpoved-pocasi/praha/2027-01-03',
    )
    expect(meteocentrumUrls.observation('praha')).toBe('https://www.meteocentrum.cz/aktualni-pocasi/praha')
  })

  it('reads the day tabs and the hours from the page alone', () => {
    expect(parseDays(PAGE)).toHaveLength(6)
    expect(parseHours(PAGE)).toHaveLength(10)
    expect(parseSeries(PAGE).precipitation).toHaveLength(161)
  })

  it('reads the live observation and station pages', () => {
    const placePage = `
      <div class="actual-weather-icon--alternative">
        <img src="/static/img/ico/weather/7.svg" alt="Zataženo">
      </div>
      <div class="actual-weather-temperature">4°C</div>
      <div class="actual-weather-temperature-feel">pocitově -1°C</div>
      <table class="actual-weather-table"><tbody>
        <tr><th>vítr</th><td>18 km/h</td></tr>
        <tr><th>nárazy větru</th><td>32 km/h</td></tr>
        <tr><th>tlak</th><td>1003 hPa</td></tr>
        <tr><th>vlhkost</th><td>71 %</td></tr>
        <tr><th>oblačnost</th><td>93 %</td></tr>
        <tr><th>rosný bod</th><td>-2°C</td></tr>
      </tbody></table>
      <div class="actual-weather-sunrise">Východ Slunce: <span>v 08:00 </span></div>
      <div class="actual-weather-sunset">Západ Slunce: <span>v 16:10</span></div>
      <div class="actual-weather-moon">Fáze Měsíce: <span>Poslední čtvrt</span></div>`
    expect(parseObservationPage(placePage)).toEqual({
      measuredText: null,
      temperature: 4,
      apparentTemperature: -1,
      condition: 'Zataženo',
      iconNumber: 7,
      readings: {
        vítr: { value: 18, unit: 'km/h' },
        'nárazy větru': { value: 32, unit: 'km/h' },
        tlak: { value: 1003, unit: 'hPa' },
        vlhkost: { value: 71, unit: '%' },
        oblačnost: { value: 93, unit: '%' },
        'rosný bod': { value: -2, unit: '°C' },
      },
      windDirection: null,
      sunrise: '08:00',
      sunset: '16:10',
      moonPhase: 'Poslední čtvrt',
    })

    const stationPage = `
      <p>Čas měření: 08:00 1. 1. 2027</p>
      <table class="actual-weather-table"><tbody>
        <tr><th>vítr</th><td>39 m/s</td></tr>
        <tr><th>směr větru</th><td>SSW°</td></tr>
      </tbody></table>`
    expect(parseObservationPage(stationPage)).toMatchObject({
      measuredText: '08:00 1. 1. 2027',
      readings: { vítr: { value: 39, unit: 'm/s' } },
      windDirection: 'SSW°',
    })
  })
})
