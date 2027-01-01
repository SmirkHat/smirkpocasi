# Source discovery — 31 December 2026

A one-day survey of every weather data source this app does not already read: 15 domain
surveys plus 45 Android apps and websites, run as 39 parallel research agents plus one app
(Today Weather) analysed by hand. The per-target reports are the `NN-*.md` and `app-NN-*.md`
files beside this document; this file is the index and the merged verdict.

This survey records the initial findings. See the [integration notes](../weather-sources.md#integrations-from-the-december-2026-survey)
for current coverage, the GEOGLOWS licence, the IMGW opt-in and the sources now in use.

## How the findings were graded

- **VERIFIED** — a live `curl` from this machine returned real data for a named coordinate.
  Where the orchestrator re-checked an agent's claim, it says so in *Corrections* below.
- **DOCS-ONLY** — read from documentation or a decompiled string, never answered live.
- Coordinates used throughout: Praha 50.08, 14.44 and Ostrava 49.82, 18.26. Ostrava matters
  because the DWD radar composite stops at 17° E, so it is the test of whether a radar source
  actually covers Czechia.

## The shortlist — what I would implement, in this order

| # | Source | Endpoint | Licence | Why this first |
| --- | --- | --- | --- | --- |
| 1 | **MeteoGate / OPERA radar** | `api.meteogate.eu/eu-eumetnet-weather-radar` | CC BY 4.0, declared in its own `openapi.json` | 1 km, 5 min, **float32 numbers not PNG**, covers Ostrava, anonymous. Closes the only real hole in the radar layer. |
| 2 | **Agropočasí soil moisture** | `agropocasi.cz/api/soil?code={ruian_ku}` | permits redistribution with `www.agropocasi.cz` | 68-byte response, `{"value":36.3,"unit":"% VVK"}`. Cheapest useful integration of the day. |
| 3 | **CAMS dust + wildfire PM** | `air-quality-api.open-meteo.com/...&current=dust,pm10_wildfires` | already in use | Two extra fields on a call we already make; explains the spring PM10 peak. |
| 4 | **IMGW precipitation** | `opad-api.imgw.pl/api/v1/precipitation?lat&lon` | Redistribution of this derived product needs confirmation | Numeric nowcast that reaches **27.2° E**, so it covers Ostrava. Distinguishes "no rain" from "no coverage". |
| 5 | **GEOGLOWS streamflow** | `geoglows.ecmwf.int/api/v2/forecaststats/{id}` | [CC BY 4.0](https://geoglows.ecmwf.int/license) | Per-reach ensemble flow. Match by actual gauge coordinates and river geometry. |
| 6 | **ČHMÚ wind profilers + radiosondes** | `opendata.chmi.cz/meteorology/weather/wind_profiles/recent/` | CC BY 4.0, same as existing | New vertical fields, same host, same attribution we already show. |
| 7 | **AIFS ensemble members** | `ensemble-api.open-meteo.com/v1/ensemble?models=ecmwf_aifs025_ensemble` | already in use | We take only the mean; `temperature_2m_member01…50` gives the spread for free. |
| 8 | **Kp 5 aurora text** | `src/server/spaceWeather.ts` | — | Not a source: the current copy promises aurora at Kp 5, which is wrong at 50° N (oval sits at ~56.5° geomagnetic). Fixing one sentence beats any of the 32 space-weather sources found. |

## Tier 2 — new host, clean licence, more work

| Source | Endpoint | Licence | Note |
| --- | --- | --- | --- |
| DWD precipitation composite | `app-prod-static.warnwetter.de/v16/PRECIPITATION.DE.LEGACY.{ts}.zip` | CC BY 4.0 | 1.27 MB, 0.41 s, PNG channels (R mask, G 15-level intensity, B precip type). **Covers only to 17° E.** |
| GeoSphere C-LAEF percentiles | `dataset.api.hub.geosphere.at/v1/timeseries/forecast/ensemble-v2-1h-1km?parameters=2t_p10,2t_p50,2t_p90&lat_lon=…` | CC BY 4.0 | 240 req/h per IP, so cache by rounded coordinate. Param is `lat_lon`, not `lat`/`lon`. |
| ČHMÚ agro WMS (ALADIN per cadastre) | `mapy.agrometeorologie.cz/api/map/ows/admin/agrometeo` | CC BY 4.0 + attribution | Layers `CLSMAXI_TEMPERAT_today`, `CLSMINI_…`, `CLSHUMI_…`, `CLSWIND_SPEED_…`, `SURFPREC_TOTAL_…`, each with today/tomorrow/after_tomorrow. 13 076 cadastres. |
| ČHMÚ app backend (keyless parts) | `chmu.rails.cz/api/v1/images/radar/actual.png`, `static/color_scales` | ČHMÚ CC BY 4.0 | 48 kB live PNG and 23.5 kB of official ALADIN colour ramps. The rest of that API needs an anonymous JWT — ask ČHMÚ, do not register. |
| DHMZ sea temperature | `vrijeme.hr/more_n.xml` | Open Licence RH | Measured Adriatic temperatures, 3.3 kB XML. |
| EUMETSAT `msg_fes` / `mtg_fd` extra layers | `view.eumetsat.int` GeoServer | CC BY 4.0 | `cth`, `rdt`, `rgb_fog`, `rgb_convection`. Same workspace as the true colour we already show. Returns HTTP 200 even on XML errors — check content-type. |
| EAWS neighbour regions | `static.avalanche.report/…-{PL,SK,AT}.json` | CC BY-SA 4.0 | Same CAAML shape `src/server/avalanches.ts` already parses. |
| Snow analysis (IMS) | `noaadata.apps.nsidc.org/NOAA/G02156/` | public | Daily ASCII grid, 27 kB for 24 km, 436 kB for 4 km. Numbers, not pictures. |
| WXMET stations | `wxmet.cz/api/v1/stations` | CC BY-NC 4.0 | Only keyless Czech station network with a documented API. NC fits only while the app has no ads and no donation button. |
| Povodí Odry status feed | `pod.cz/feed.rss` | per basin authority | Whole gauge table in **one** RSS item, so regex over the description, not item-per-station. |
| Infoplaza radar + nowcast | `imn-rust-lb.infoplaza.io/v4/nowcast/tiles/radar-world/…` | proprietary | Only European 5-min radar with +150 min nowcast that draws over Ostrava. Needs a licence. |

## Tier 3 — technically open, legally not yet

| Source | Endpoint | Blocker |
| --- | --- | --- |
| **Météo-France point service** | `webservice.meteofrance.com/forecast?token={public constant}&lat&lon` | Undocumented app backend. Answers for Prague (119 hourly steps). Same handling as `wapi.pocasi.seznam.cz`. `/rain` nowcast is France-only, verified. |
| **Foreca** | `api.foreca.net/data/hourly/1/{id}.json` | Keyless, 340 steps, includes `rainp` — the field we are weakest on. App-only terms; the commercial route is `weatherapi.foreca.net`. |
| **alerts.kde.org** | `/alert/area?bbox` → UUID list → `/alert/{uuid}` → CAP XML | Keyless CAP aggregator with a `cz-chmi-cs` feed. Needs attribution and a short TTL. |
| **MeteoAlarm per country** | `feeds.meteoalarm.org/api/v1/warnings/feeds-{country}` | Free, but DE is 5.11 MB and CH 17.82 MB per fetch; PL/SK/AT/HU are 200–423 kB. EMMA geodata gives exactly 206 CZ regions = the ORPs. |
| **MeteoGate warnings** | `api.meteogate.eu/warnings/collections/warnings/locations/CZ?datetime=…` | Anonymous, but the datetime range must be **under 24 h**. |
| **ŘSD / NDIC road weather** | `api.dopravniinfo.cz/WeatherAreaData.ashx` | Keyless 164 kB JSON, fog and passability per district. Footer says CC BY-SA 4.0 — confirm with `mobilitydata@rsd.cz`. |
| **IMGW warnings with geometry** | `osmet/latest/osmet-teryt` × `out1proc.json` | Closes the TERYT-only gap: 380 polygons. |
| **Met.no / Yr, SMHI, FMI, NWS** | — | Already integrated or irrelevant for Czechia. |
| **WAQI** | `api.waqi.info/feed/geo:{lat};{lon}/?token=` and `tiles.waqi.info` | Free token on request; Prague returns with ČHMÚ attribution. Cheapest way to put AQ on the map. |
| **Meteopress** | `api.meteopress.cz/v1/mobile-header-today2`, `metviz.meteopress.cz` | Keyless, Czech-owned, radar nowcast tiles. No licence stated. |
| **SHMÚ** | `www.shmu.sk/api/v1/` (59 routes) | Their app is a PWA; the API came out of its `app.js`. Keyless, no licence stated. |
| **eDWIN soil temperature** | `prod.edwin.pcss.pl/api/forecast/v1` | Claimed soil temperature at 5/25/65/200 cm — **not verified**; the route shape I tried 404s. |
| **feratel webcams** | `wtvthmb.feratel.com/thumbnails/{id}.jpeg?design=v5&t=38` | 16.7 kB JPEG, 68 Czech cameras including Špindlerův Mlýn and Lipno. Imprint requires express consent. |

## Tier 4 — closed

Everything below was checked and is either gated, licensed out, or dead. Listed so nobody
repeats the work.

- **Commercial DACH tier is uniformly shut**: Meteogroup/DTN (accounts, tiles switched off,
  alerts without CZ, and a *synthetic* demo feed that returns 25 °C on 31 December),
  Kachelmann/Meteologix (401 + paywall), meteoblue (Cloudflare), MeteoNews (md5 gate on
  `chk`, pollen CH-only), WetterOnline (`api-professional` API, Redis-backed tile service),
  UBIMET (AGB forbids filling own databases), Windy (ToS forbids crawling).
- **Measured pollen for Czechia does not exist** at any vendor: Kachelmann has stations only
  in DE/LU/ES, donnerwetter and wetter.net only "Pollenflug Deutschland", Meteologix
  `/cz/info/pollenflug` returns 500, MeteoNews returns `content:null`, Weatherzone does not
  know Czechia. Confirmed independently four times. Either keep modelled CAMS pollen or ask
  ČHMÚ.
- **Earthdata-locked**: IMERG Early (30 min), SMAP, MODIS/VIIRS snow as numbers. NASA POWER
  does serve IMERG keyless but stops at 2026-09-14 — climatology only.
- **Dead hosts/paths found**: `pw.foreca.com` (NXDOMAIN), `api.darksky.net`,
  `report.bourky.cz` (self-signed cert expired 2022 + 403), `meteocentrale.ch` (503),
  `app.weather.de` (gone), `HERE` app_code credentials (401), BOM (403 abroad),
  `ws.meteofrance.com/ws` (NXDOMAIN), `euroradar`/`satEU` (404), `HKO`, `HungaroMet` (licence
  forbids modification), `mapy.chmi.cz` (`Disallow: /`), `geo-server.chmi.cz` WMS (403; the
  WMTS works).

## Corrections — claims I disproved or qualified

Checking the agents' work was worth it; these are the ones that would have cost days.

| Claim | Reality |
| --- | --- |
| DWD radar zip "covers all of Czechia" | Stops at 17° E. Olomouc, Přerov, Zlín, Opava, Ostrava, Frýdek-Místek, Karviná, Třinec are **outside**. |
| Skiresort.info shows measured snow per resort | No `cm` values in the HTML at all; slopes and altitude are there, snow is loaded client-side. Also only 3 of 227 Czech resorts have a snow gauge. |
| Weawow lists 12 providers | 8 for both `en` and `cs`; the regional ones are locale-gated. Radar mask lives on `weather.weawow.com`, not `weawow.com`. |
| SRF Meteo answers for Prague | `geolocations` does. `forecast` is unreachable: 405 (`Allow: PATCH`), and PATCH is blocked with 501 by the CDN. |
| ČHMÚ app API is uniformly 401 | `v2/places/nearest` returns a Rails **404** — that route is not mounted. The keyless parts are only the radar PNG and the colour scales. |
| ČHMÚ AQ forecast is per ORP | The published zips are keyed by **KRAJ** (`airquality_FC-boxplots_KRAJ_NO2_h_00.zip`). Check the schema before planning 206 lookups. |
| IMGW data is CC BY-SA 2.0 | It has its own regulamin, no share-alike, and high-value data is usable for any purpose under §5. MIT-compatible with a fixed Polish attribution. |
| eWeather has a CAP feed with polygons | `getAlert.aspx?type=2` is a proprietary `<alerts>` schema: no `<info>`, `<polygon>`, `<event>`. Also gzip served as `text/plain` without `Content-Encoding`. |
| Windy serves Meteoblue NEMS4 point forecasts | Model ids `nems4` and `meteoblue` return 404; `iconD2`, `iconEu`, `ecmwf` work. |
| wunderground.com renders live station values server-side | Inconclusive: the page is 162 kB and mentions Prague, but carries no `°C`/`hPa` and no `"temperature": …` pairs. Values are probably in an Angular state blob. Use your own TWC key for product 614 instead of scraping. |

## Facts worth keeping

Small details that decide whether an implementation takes an hour or a day.

- Content-type lies, repeatedly: Ventusky's forecast returns `text/html` with a JSON body;
  elecont/MyRadar serve `application/octet-stream`; EUMETView returns **200 even on XML
  errors**; eWeather serves gzip as `text/plain`. Never trust the header alone.
- `app.wetter.zone/api/getInca` needs `date=YYYY-MM-DD` (500 without it) and **silently snaps
  Praha to 49.47° N, 67 km south**. Measure the snap distance or it will serve Táborsko to
  Prague without an error.
- GeoSphere percentiles want `lat_lon=50.08,14.44`, not `lat`/`lon` (422 otherwise).
- Kachelmannwetter paths are `/current/{lat}/{lon}`, not query parameters — a query gives
  404, not 401.
- EMMA geodata properties are `{code, country, name, type}`, filtered by `country == "CZ"`,
  which yields exactly 206 features — the ORPs that `handlers/warnings.ts` already keys by.
- `pod.cz/feed.rss` puts the whole gauge table in **one** item.
- `meteo.idmobile.ch` runs on plain HTTP.

## Method, if you run this again

- **Apps**: APKPure and APKMirror reject `curl`; Aptoide does not. Resolve the package with
  `apps/search`, take `nodes.meta.data.file.path` from `app/get/package_name=`, download with
  a Referer, verify the md5 embedded in the filename. `d.apkpure.com/b/XAPK/<pkg>` works for
  XAPK bundles.
- **No jadx needed**: DEX string tables carry every URL, host and token. But keys and whole
  provider registries hide in `res/xml/remote_config_defaults.xml` and `assets/*.html`, which
  a DEX grep never sees. A WebView or Cordova app is a JS client — mine the bundle.
- **Websites**: fetch the HTML, then every JS bundle, and grep for `/api/`, `wms`, `wmts`,
  `{z}/{x}/{y}`, `.json`, `rss`. The SHMÚ PWA gave up 59 keyless routes that way.
- **Stop at the terms, not at the 403.** Windguru and Kachelmann were left unprobed on
  purpose. Getting a key from another app's APK is evidence, never a credential.

## The 60 reports

Domain surveys, one per bucket:

| File | Bucket |
| --- | --- |
| [`01-czech-private-and-basins.md`](01-czech-private-and-basins.md) | Czech private, media, basin authorities, road weather |
| [`02-neighbour-nms-observations.md`](02-neighbour-nms-observations.md) | DE/AT/PL/SK/HU/SI/HR/CH services, mountains, snow |
| [`03-radar-and-satellite.md`](03-radar-and-satellite.md) | Radar and satellite beyond ČHMÚ + RainViewer + LibreWXR |
| [`04-marine-coast-lakes.md`](04-marine-coast-lakes.md) | Marine, coast, lakes, tides |
| [`05-hydrology-and-floods.md`](05-hydrology-and-floods.md) | Hydrology, flood forecasting, soil, groundwater |
| [`06-aviation-and-upper-air.md`](06-aviation-and-upper-air.md) | Aviation weather and upper air |
| [`07-air-quality-pollen-uv.md`](07-air-quality-pollen-uv.md) | Air quality, pollen, UV, radiation, health |
| [`08-fire-smoke-dust-ash.md`](08-fire-smoke-dust-ash.md) | Wildfire, smoke, dust, volcanic ash |
| [`09-space-weather-aurora.md`](09-space-weather-aurora.md) | Space weather and aurora |
| [`10-crowdsourced-station-networks.md`](10-crowdsourced-station-networks.md) | Crowdsourced and IoT station networks |
| [`11-climate-history-reanalysis.md`](11-climate-history-reanalysis.md) | Climate history, normals, records, reanalysis |
| [`12-emea-national-services.md`](12-emea-national-services.md) | Remaining EMEA national services |
| [`13-alerts-cap-and-hazards.md`](13-alerts-cap-and-hazards.md) | Alert aggregation, CAP, non-weather hazards |
| [`14-nwp-outside-open-meteo.md`](14-nwp-outside-open-meteo.md) | NWP and AI models outside the Open-Meteo wrapper |
| [`15-undocumented-foreign-apis.md`](15-undocumented-foreign-apis.md) | Undocumented endpoints in foreign apps and sites |

Apps and websites, `app-NN-slug.md`:

| NN | Target | Outcome |
| --- | --- | --- |
| 00 | [Today Weather](app-00-today-weather.md) | Météo-France point service, WAQI tile layer |
| 01 | [Breezy Weather](app-01-breezy-weather.md) | GeoSphere ODS, alerts.kde.org, 68-provider catalogue |
| 02 | [Weawow](app-02-weawow.md) | RainViewer nowcast lead, ECCC GeoMet WMS |
| 03 | [Transparent Clock & Weather](app-03-transparent-clock-weather.md) | Foreca white-label feed (`tcw.fcawx.net`) |
| 04 | [eWeather HDF](app-04-eweather-hdf.md) | nothing but patterns |
| 05 | [1Weather](app-05-1weather.md) | nothing (all US) |
| 06 | [ČHMÚ official app](app-06-chmi-pocasi.md) | `chmu.rails.cz` — radar PNG, colour scales, 30 gated routes |
| 07 | [DWD WarnWetter](app-07-dwd-warnwetter.md) | `PRECIPITATION.DE` zip, gemeinde warnings, station data |
| 08 | [Météo-France app](app-08-meteofrance.md) | confirmed the token service; nowcast is France-only |
| 09 | [Windy.com](app-09-windy.md) | 10 model sources; licence forbids crawling |
| 10 | [YoWindow](app-10-yowindow.md) | EUMETNET radar resold at 141 frames; capabilities schema |
| 11 | [meteoblue](app-11-meteoblue.md) | nothing, but its spread schema is the design to copy |
| 12 | [SHMÚ](app-12-shmu.md) | no APK — `shmu.sk/api/v1` mined from the PWA |
| 13 | [IMGW-PIB](app-13-imgw.md) | `opad-api`, `forecastapi`, TERYT polygons, licence settled |
| 14 | [GeoSphere Austria](app-14-geosphere-austria.md) | `wetter.zone` INCA + WGS84 warning polygons |
| 15 | [Meteopress](app-15-meteopress.md) | `api.meteopress.cz`, `metviz` radar nowcast tiles |
| 16 | [Foreca](app-16-foreca.md) | `api.foreca.net` keyless hourly with `rainp` |
| 17 | [Weather & Radar](app-17-weather-and-radar.md) | `tiles.wo-cloud.com/snippet` per-coordinate radar |
| 18 | [wetter.com](app-18-wettercom.md) | 0 new providers; `static-radar.wettercomassets.com` |
| 19 | [MeteoSwiss](app-19-meteoswiss.md) | SRF Meteo geocoding works, forecast route blocked |
| 20 | [Ventusky](app-20-ventusky.md) | `api.ventusky.com/v2` + `data.ventusky.com` + 51-model registry |
| 21 | [Bergfex](app-21-bergfex.md) | webcam vector tiles, 3 CZ snow gauges only |
| 22 | [Windy.app](app-22-windy-app.md) | dead: `apiV1.php` returns 410 Gone |
| 23 | [PredictWind](app-23-predictwind.md) | closed: OAuth + Play Integrity |
| 24 | [Kachelmannwetter](app-24-kachelmannwetter.md) | 401 everywhere; `RADAR_EU_MERGED` exists behind paywall |
| 25 | [The Weather Channel](app-25-the-weather-channel.md) | 401 everywhere; layer registry as a pattern |
| 26 | [Meteologix](app-26-meteologix.md) | no app; `v02/_doc.json` OpenAPI is the useful artefact |
| 27 | [MyRadar](app-27-myradar.md) | keyless radar that does cover Ostrava — unlicensed, oracle only |
| 28 | [Weather Underground](app-28-weather-underground.md) | dense CZ PWS; needs your own TWC key (product 614) |
| 29 | [eDWIN](app-29-edwin.md) | soil temperature claim, unverified route |
| 30 | [Skiresort.info](app-30-skiresort-info.md) | snow values not in the HTML |
| 31 | [Windguru](app-31-windguru.md) | licence forbids use; model registry as a lead list |
| 32 | [ESSL / ESWD](app-32-essl-eswd.md) | reports exist, licence + dead host |
| 33 | [Czech amateur nets + basins](app-33-czech-amateur-networks.md) | `pod.cz/feed.rss`, POD water temperature |
| 34 | [Web-first radar/satellite](app-34-web-radar-satellite.md) | DWD + GeoSphere + IMGW cover Czechia without ČHMÚ |
| 35 | [DACH vendor sites](app-35-dach-vendor-websites.md) | measured pollen for CZ does not exist |
| 36 | [Energy and agro web](app-36-energy-and-agro-web.md) | Agropočasí soil moisture, Energy-Charts CZ |
| 37 | [MeteoGate radar](app-37-meteogate-radar.md) | **OPERA composite, CC BY 4.0 declared in openapi.json** |
| 38 | [EUMETSAT lightning](app-38-eumetsat-lightning.md) | premise was stale: `src/server/lightning.ts` already does this |
| 39 | [WeatherPro](app-39-weatherpro.md) | closed, plus a synthetic demo feed to beware of |
| 40 | [MeteoNews](app-40-meteonews.md) | md5 gate, pollen CH-only |
| 41 | [UBIMET](app-41-ubimet.md) | CZ warning polygons; AGB forbids reuse |
| 42 | [Webcam networks](app-42-webcam-networks.md) | feratel 68 CZ cameras, Panomax 3 Prague |
| 43 | [NASA and GEOGLOWS](app-43-nasa-global-hydrology.md) | GEOGLOWS streamflow, IMS snow; IMERG needs Earthdata |
| 44 | [ČHMÚ portal maps + agro](app-44-czech-portal-maps.md) | AGRO WMS per cadastre, `map/init` JSON |
