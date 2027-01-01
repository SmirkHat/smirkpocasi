# Meteocentrum.cz — the API behind the pages

Meteocentrum.cz has no free JSON API. The site is rendered by Nette 3 on every request, and the "API počasí pro vývojáře" link in its footer leads to [Meteosource](https://www.meteosource.com/cs/), the paid service the same company runs. What a browser gets, though, carries everything: one endpoint answers JSON, one page embeds the whole forecast as a JavaScript object in Meteosource's own shape, and the rest can be read off the markup.

Everything below was taken from the live site on **31 December 2026** and holds today: `/api/meteocentrum` and `src/api/meteocentrum.ts` in this repo are built on it.

## What answers by machine

| Endpoint | Answer | Size |
| --- | --- | --- |
| `GET /json-hledat/{query}?type=Forecast` | Place search, JSON — the only JSON the site serves | ~10 kB |
| `GET /meteogram/{slug}` | `var meteogramData = {…}` — 161 hours, Meteosource's `/point` shape | ~185 kB page, 114 kB of it JSON |
| `GET /predpoved-pocasi/{slug}` | The rendered forecast: minute nowcast, hours with detail rows, 6 days, texts, warnings, neighbours | ~150 kB |
| `GET /aktualni-pocasi/{slug}` | Their reading for the place: temperature, wind, gusts, pressure, humidity, cloud, dew point, 24 h chart | ~60 kB |
| `GET /meteostanice/{id}` | One station's measurement, uncorrected | ~56 kB |
| `GET /radar` | The radar page: frame list, directories, map extent | ~145 kB, plus ~45 kB per frame |
| `GET /porovnani-predpovedi/{slug}` | Meteocentrum against GFS, ICON, GEM, NOR and ARPEGE, 3-hourly | ~73 kB |
| `GET /dlouhodoba-predpoved-pocasi/{slug}` | 14 days | ~155 kB |
| `GET /kvalita-ovzdusi/{slug}` | Air quality and biopředpověď | ~72 kB |

A slug the site does not know answers **500** with its error page, not 404 — `/meteogram/neexistuje-xyz` did.

The same shapes exist on the other language sites: `meteocentre.co.uk`, `meteozentrum.de`, `meteozentrum.at`, `pogodowecentrum.pl`. Only the slugs change — `praha` is `prague` on the English site, and `/predpoved-pocasi/prague` on the Czech one is a 404. Resolve a place through the search of the site you are reading.

No key, no account and no cookie is needed for any of the addresses above.

## The place search

```
GET https://www.meteocentrum.cz/json-hledat/{query}?type=Forecast
```

- `query` — one character is enough; the page's own script waits for three before it asks. Diacritics optional.
- `type` — `Forecast` on every page of the site; leaving it out answered too.
- A coordinate pair as the query answers `[]`, so there is no way to hand it a point.

The answer is an array, best match first:

```json
[
  {
    "name": "Praha",
    "name_local": "Praha",
    "place_id": "prague",
    "adm_area1": "Hlavní město Praha",
    "adm_area2": null,
    "country": "Česko",
    "country_iso": "CZ",
    "lat": "50.08804N",
    "lon": "14.42076E",
    "timezone": "Europe/Prague",
    "elevation": 202,
    "population": 1165581,
    "popularity": 100000,
    "type": "settlement",
    "seo_place_ids": { "cs": "praha", "de": "prag", "def": "prague", "en": "prague", "pl": "praga" },
    "country_seo_place_ids": { "cs": "cesko-3077311", "def": "czechia-3077311" },
    "adm1_seo_place_ids": { "cs": "hlavni-mesto-praha" },
    "adm2_seo_place_ids": { "cs": null },
    "link_forecast": "/predpoved-pocasi/praha",
    "display_adm2": 0
  }
]
```

Worth knowing:

- `lat` and `lon` are **strings with a hemisphere suffix** — `50.08804N`, `74.00594W`. `place_id` is the Meteosource name (`prague`), not the slug in the URL.
- `link_forecast` is the path to use; its last segment is the slug every other endpoint wants.
- `type` is `settlement`, `administrative_area` or similar. Searching a country name answers the country itself, and small villages may have no entry at all — then their district or the town next to them is the place to ask for.

## The forecast page

```
GET https://www.meteocentrum.cz/predpoved-pocasi/{slug}
GET https://www.meteocentrum.cz/predpoved-pocasi/{slug}/{day}
```

`{day}` takes four forms, all answered:

| Form | Example | Shows |
| --- | --- | --- |
| `dnes` | `/predpoved-pocasi/praha/dnes` | Today, the same as the bare page |
| `zitra` | `/predpoved-pocasi/praha/zitra` | Tomorrow |
| a weekday name | `/predpoved-pocasi/praha/nedele` | The next Sunday, rolling forward |
| an ISO date | `/predpoved-pocasi/praha/2027-01-03` | That day, if it is inside the six |

Two parameters look like they work and do not: `?date=2027-01-01` is ignored (the page still selects `dnes`), and `?units=ms` changes nothing (the wind stays in km/h). The unit switch is a form of its own, below.

The data, block by block:

| What | Where in the markup |
| --- | --- |
| Place, region, country | `ul.breadcrumbs` — the first link is the country, the second the region, the last item the place |
| Their name for it | `h1.content-title`, "Předpověď počasí Praha" |
| When it was written | `strong` in `.content-perex`: "Předpověď byla naposledy aktualizována dnes v 14:00." — `dnes`, `včera` or `zítra` and a clock time |
| Warnings | `div.alert` → `div.alert-text strong` (title) and the rest, e.g. "Platí od 1. 1. (20:00) do 2. 1. (13:00)" |
| The minute nowcast | `p.actual-weather-summary` ("Nejbližší hodinu neočekáváme srážky.") and 60 `div.actual-weather-minute`, each with `<time datetime="…">` every tenth minute and `div.actual-weather-rain` whose `style="height: N%"` is the share of the rain scale, not millimetres |
| "Now" | `div.actual-weather-now`: `<time datetime="2026-12-31T14:09:00+01:00">14:09</time>` and `div.actual-weather-temperature` ("8°C"); the condition is `div.actual-weather-icon img` — `alt="Zataženo"` and `/static/img/ico/weather/7.svg` |
| Six day tabs | `ul.weather-tabs > li.weather-tab` — `--active` marks the day shown; label (`Dnes`), `date=YYYY-MM-DD` in the tab link, short date (`31.12`), the day's sentence as the icon's `alt`, `weather-tab-degrees-primary` (max) and `…-secondary` (min) |
| Hours | the **second** `table.hourly-forecast-table` of the page. The first is a three-hour table; the hourly one comes after `hourly-forecast-button-wrapper` |
| Hour detail | a `tr.hourly-forecast-detail` after some hours: the condition, `oblačnost`, `UV index` (x/10), `tlak`, `vlhkost`, `přízemní teplota`, and a `drawRainSpot("…")` grid of 7 × 7 characters, `#` where it rains within 80 km |
| The day's words | `div.hp-weather-message p` — first the summary ("Zataženo. Teploty 4/9 °C."), then "Komentář meteorologa: …" and `span.weather-comment-author a` |
| Sunrise and sunset | `.hp-weather-sunrise span`, `.hp-weather-sunset span` — a clock time, no date |
| Biopředpověď, pranostika | `.hp-weather-bio`, `.hp-weather-prophecy` |
| Stations nearby | `a.nearby-station-link` → `/meteostanice/11520`, name, `strong.nearby-station-temperature` |
| Places nearby | the list under "Předpověď počasí pro okolí", each `href="/predpoved-pocasi/{slug}"` |

One hour row, as the page writes it and as it reads:

```html
<tr class="hourly-forecast-unit">
  <td><b>14:00</b></td>
  <td><div class="hourly-forecast-icon"><img src="/static/img/ico/weather/7.svg" alt="Zataženo" title="Zataženo"></div></td>
  <td>
    <div class="hourly-forecast-td-primary"><b>8°C</b></div>
    <div class="hourly-forecast-td-secondary">5°C</div>
  </td>
  <td>
    <div class="hourly-forecast-td-primary"><img src="/static/img/ico/15-rain4.svg" alt="srážky">
      <span class="forecast-text-darker">0 mm</span></div>
    <div class="hourly-forecast-td-secondary" title="Pravděpodobnost srážek…">19 %</div>
  </td>
  <td>
    <div class="hourly-forecast-td-primary"><img src="/static/img/ico/15-wind-SW2.svg" alt="vítr">
      <span class="forecast-text-darker">18 km/h</span></div>
    <div class="hourly-forecast-td-secondary">32 km/h</div>
  </td>
</tr>
```

- The wind arrow's file name carries the direction — `15-wind-SW2.svg` is 225°, `N`, `NE`, `E`, `SE`, `S`, `SW`, `W`, `NW` and their halves. The trailing digit is a style, not a speed.
- Precipitation is `mm` and the wind `km/h` by default. **Read the unit out of the text** rather than assuming it: a visitor who switched the unit gets `m/s` in the same cells, from the session, not from a URL.
- A day page holds its hours only: on 31 December 2026 the hourly table ran from 14:00 to 23:00, ten rows, each with its detail row, and the three-hour table above it had four.

### The series in the page's chart

The minichart script carries six and a half days of hourly values, in one request:

```js
var rainDataPerHour = [0,0,…];            // mm
var snowDataPerHour = [0,0,…];            // cm
var temperatureDataPerHour = [8,7.8,7,…]; // °C
var windDataPerHour = [16.6,16.2,…];      // km/h
var rainUnit = "mm"; var snowUnit = "cm"; var temperatureUnit = "°C"; var windUnit = "km/h";
var pointStart = 1798722000000;           // epoch ms of the first hour
var placeTimezone = "Europe/Prague";
```

161 values each, one per hour, starting at the hour the page was rendered (14:00 local on the day it was read). The tab dates carry the year the short date leaves out — `?day=dnes&date=2026-12-31` in the tab link.

### The two AJAX signals

The page talks to itself through [Naja](https://naja.js.org/), a Nette AJAX library. Both calls return a JSON envelope with HTML snippets, not data:

| Signal | URL | What it does |
| --- | --- | --- |
| `do=changeTab` | `/predpoved-pocasi/praha?day=zitra&date=2027-01-01&do=changeTab` | Swaps the hourly table to another day |
| `do=changeUnitsWind` | `/predpoved-pocasi/praha?do=changeUnitsWind&unitsWind=ms&day=dnes` | Switches the wind of the session to m/s |

Requirements, found the hard way: **a session cookie from a first plain request**, `X-Requested-With: XMLHttpRequest` and a `Referer` of the page. Without the cookie the server answers `{"redirect":"https://www.meteocentrum.cz/predpoved-pocasi/praha","state":{"locale":"cs"}}`; with it, `{"postGet":true,"url":"…","snippets":{"snippet--hourly":"<div …>","snippet--tabsContainer":"…"}}`. Nothing there that the plain day URLs do not give, which is why this app uses those instead.

## The meteogram — the whole forecast as JSON

```
GET https://www.meteocentrum.cz/meteogram/{slug}
```

The page draws a chart from one object:

```js
var meteogramData = {"lat":"50.08804N","lon":"14.42076E","elevation":202,"timezone":"UTC","units":"metric",
  "current":null,"minutely":null,
  "hourly":{"data":[{"date":"2026-12-31T13:00:00","weather":"overcast","icon":7,"summary":"Zataženo", …}]},
  "daily":null,
  "alerts":{"data":[]}}
```

It is Meteosource's `/v1/{tier}/point` answer, with `current`, `minutely` and `daily` left empty and 161 hours filled in — 6 days and 17 hours from the hour it was rendered. The object sits inside a `<script>` and must be cut out by matching braces, not by a regex on `};`, because summaries and rain grids hold braces and quotes of their own.

Every hour, with the units the payload declares:

| Field | Meaning |
| --- | --- |
| `date` | `2026-12-31T13:00:00`, **UTC to the hour** — `timezone` says `UTC` |
| `weather`, `icon`, `summary` | `overcast`, `7`, `Zataženo` — the same icon numbering as Meteosource |
| `temperature`, `temperature_nearest_node`, `feels_like`, `wind_chill` | °C |
| `dew_point`, `soil_temperature`, `surface_temperature` | °C |
| `wind.speed`, `wind.gusts` | **m/s** — 4.6 is the page's 18 km/h |
| `wind.dir`, `wind.angle` | Czech compass (`JJZ`) and degrees (208) |
| `cloud_cover.total`, `.low`, `.middle`, `.high` | % |
| `pressure` | hPa |
| `precipitation.total`, `.convective`, `.type` | mm, `none` / `rain` / `snow` |
| `precipitation.rainspot` | the 7 × 7 grid of the 80 km around, as a string with `\n` |
| `probability.precipitation`, `.storm`, `.freeze` | % |
| `cape`, `lftx`, `ozone`, `irradiance`, `evaporation` | instability and radiation, as Meteosource defines them |
| `uv_index` | 0.08 — a fraction, not the round 0–10 of the table on the other page |
| `humidity` | % |
| `visibility` | **km** — 24.14 |
| `snow_depth` | cm |
| `sunshine_duration` | s per hour |

`alerts.data` was empty in every answer taken; the warning banner of the forecast page is the reliable place for them.

This is the cheapest complete answer of the site for numbers, and the one `/api/meteocentrum` uses by default.

## Icons

`/static/img/ico/weather/{1…36}.svg` — 1 to 36 exist, and the numbering is Meteosource's `icon_num` (26 to 36 are the night variants). The pages pair an icon with a Czech sentence, which is how the numbering was tied down; `4` and `5` came with "Polojasno"/"Oblačno", `6` and `7` with "Zataženo", `10` with "Slabý déšť", `11` with "Déšť", `16` and `18` with "Slabé sněžení", `17` with "Sněžení", `28` with the night "Polojasno".

`src/api/normalizers/meteosource.ts` already maps that numbering to WMO codes, and `normalizeMeteocentrum` reuses it: 7 → overcast (3), 11 → 63, 17 → 73, 10 → 61.

## The reading page and the station page

`/aktualni-pocasi/{slug}` and `/meteostanice/{id}` share one table:

```html
<table class="actual-weather-table"><tbody>
  <tr><th>vítr</th><td>14 km/h</td></tr>
  <tr><th>nárazy větru</th><td>29 km/h</td></tr>
  <tr><th>tlak</th><td>1000 hPa</td></tr>
  <tr><th>vlhkost</th><td>71 %</td></tr>
  <tr><th>oblačnost</th><td>93 %</td></tr>
  <tr><th>rosný bod</th><td>3°C</td></tr>
</tbody></table>
```

- The place page adds `div.actual-weather-temperature` ("9°C"), `div.actual-weather-temperature-feel` ("pocitově 6°C"), the icon, sunrise, sunset and the moon phase, and a 24 h series as `var data = [{ date: "0:00 30. 12. 2026", value: 6.4 }, …]`. It carries no `Čas měření:` line.
- The station page adds `Čas měření: 12:00 31. 12. 2026` and a `směr větru` row. It says the numbers are "zobrazena bez jakýchkoli úprav" — and they look it: station 11520 reported `vítr 39 m/s` while the place had 14 km/h. Read the unit, and do not expect the two to agree.

## Radar

`GET /radar` writes its configuration into the page:

```js
var radarDir = "https://www.meteocentrum.cz/static/maps//radar_cz/";
var radarArchiveDir = "https://www.meteocentrum.cz/static/maps_archive//radar_cz/";
var radarArchiveThresholdMs = 1790860294000;
var radarExtent = [11.267,48.047,19.624,51.458];
var timelineTimeData = {"2026-12-31":[[1798671600,"00:00",0], …]};
```

- A frame is `{dir}/{YYYY-MM-DD_HH-MM-SS}.png`, the file name being the **UTC** instant of the epoch in the list (`1798725900` → `2026-12-31_14-05-00.png`), while the label beside it (`15:05`) is local time. Frames before `radarArchiveThresholdMs` live in the archive directory; earlier still, and the file is missing.
- Every five minutes, 182 frames a day. Frames up to about an hour past the page's own time are already published — at 13:31 UTC the frame for 14:30 UTC answered — so the tail of the timeline is the site's own nowcast. Some of the newest answer 404 and must be skipped.
- The third number of a frame (`0` or `1`) was not explained by anything on the page; both values occur, and both kinds of file exist.
- One frame is about 45 kB, the extent covers Czechia. No key, no referer check.

## What this repo does with it

`GET /api/meteocentrum` (`handlers/meteocentrum.ts`, `src/api/meteocentrum.ts`):

| Parameter | |
| --- | --- |
| `place` | A slug from the search, e.g. `praha` |
| `q` | A name to search, e.g. `Brno` |
| `lat`, `lon` | Coordinates — named by Photon, then by Nominatim, then matched to the nearest place of the search answer |
| `parts` | `meteogram` (default), `forecast`, `observation`, or any of them joined by commas |

The answer is `{ source, unofficial, fetchedAt, place, meteogram?, forecast?, observation?, links }`, with each part as the site gives it: the meteogram verbatim, the forecast page parsed into `current`, `nowcast`, `hours`, `days`, `series`, `summary`, `sun`, `alerts`, `nearby`.

Five minutes of cache per place and part set, `s-maxage=300` outward, plus a 24-hour cache for resolved places so repeat refreshes skip reverse geocoding and `/json-hledat`. `normalizeMeteocentrum` turns one answer into the consensus shape: the reading wins for temperature, the meteogram fills wind (m/s → km/h), clouds, rain, dew point, UV and visibility, and the forecast page supplies the warnings and the day texts. When `forecast.current.time` is present, `currentUntil` stays valid for one hour; when falling back to the meteogram's first UTC hour, it uses two hours like `meteosource`. `slimMeteocentrumForecast` reuses `slimMeteosourceForecast` in `src/utils/forecastSeries.ts`, so the 161 hourly points feed both the merged forecast and the benchmark. The provider sits behind `VITE_ENABLE_EXPERIMENTAL_SOURCES`, weight 1, marked unofficial.

## Terms and manners

- `robots.txt` allows every path (`Disallow:` empty) except for Amazonbot. No public terms-of-use page was found — only `/osobni-udaje` (privacy) and `/cookies`. The operator is IFYS, s.r.o., Prague.
- There is no quota to respect, only politeness: every address above is 50–190 kB rendered for that one request, with `Cache-Control: max-age=0`, so nothing is cached on their side. Keep it to one request per place per five minutes or more, and identify the client.
- Data attribution is required — "Meteocentrum.cz" with a link to the place page — and anything beyond personal use is worth a conversation with them, or with Meteosource, whose API is the official route.
