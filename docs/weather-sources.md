# Weather data source candidates

This document tracks possible data sources for future SmirkPočasí integrations. User-facing labels remain Czech in the app; this technical catalog is English.

The [source discovery report](source-discovery/README.md) ranks eight candidates and links to 15 domain surveys and 45 app and website reviews.

## Integrations from the December 2026 survey

The initial forecast still uses the home bundle. Opening **Nerd zóna** requests one separate `/api/home?view=details&lat=…&lon=…` response. Each source can fail independently. The server keeps this response out of the rounded forecast cache because the same weather grid cell can cross a cadastral boundary.

| Where | Source and handling |
| --- | --- |
| Radar → Evropa | [EUMETNET OPERA / Météo-France](https://api.meteogate.eu/eu-eumetnet-weather-radar) (CC BY 4.0). The server reads byte ranges from the public EUMETSAT `openradar-24h` COG files and serves only the requested blocks at `/api/opera-radar`. The app reprojects the 1 km grid and smooths it on the common reflectivity scale. Each five-minute frame shows the previous ten-minute maximum including advected echoes. The last 13 frames are observations, with no extrapolation. |
| Current air quality | [CAMS via Open-Meteo](https://open-meteo.com/en/docs/air-quality-api). The existing request also reads mineral dust and wildfire PM10 in µg/m³. Positive estimates are shown separately and never added to measured PM10 or the index. |
| Aurora | [NOAA SWPC](https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json). Omit observations older than six hours. At Kp 5–6 the Czech copy describes naked-eye visibility as exceptional. [Czech Astronomical Society](https://www.astro.cz/na-obloze/slunce/monitor-polarnich-zari.html). |
| Soil | [RÚIAN / ČÚZK](https://ags.cuzk.gov.cz/arcgis/rest/services/RUIAN/MapServer/7) (CC BY 4.0) receives the selected point. Only an unambiguous cadastral code goes to [Agropočasí, ČZU and ČHMÚ](https://agropocasi.cz/). The 0–40 cm estimate applies to the centre of that area, in percent of plant-available water capacity. Omit data more than two Prague calendar days old. |
| Upper air | [ČHMÚ OpenData](https://opendata.chmi.cz/meteorology/weather/) (CC BY 4.0). Nearest available wind profile and balloon sounding within 250 km, with independent age limits of 90 minutes and 15 hours. The station name, distance, height units and sample time accompany each profile. |
| Temperature spread | [ECMWF AIFS via Open-Meteo](https://open-meteo.com/en/docs/ensemble-api) and [GeoSphere Austria C-LAEF](https://data.hub.geosphere.at/dataset/ensemble-v2-1h-1km) (CC BY 4.0). Compare P10, P50 and P90 for the same forecast time. AIFS requires at least 45 of 51 members. C-LAEF provides its own percentiles. Neither adds votes to the consensus. Coordinates are rounded to two decimals and the server caches each grid cell for one hour. |
| Avalanche bulletin | [EAWS regions](https://regions.avalanches.org/) (CC0) and [avalanche.report](https://avalanche.report/content/more/open-data/en.html) (CC BY 4.0 for the four included services: Tyrol, Carinthia, South Tyrol and Trentino). Show the highest rating from the latest valid bulletin in the matching region with a link to the full forecast. Expiry or missing coverage leaves the rating unknown. |
| Road weather and visibility | [ŘSD ČR – NDIC / dopravniinfo.gov.cz](https://api.dopravniinfo.cz/WeatherAreaData.ashx) (operator declares CC BY-SA 4.0). One cached 165 kB JSON every 15 minutes covers 208 Czech road areas; coordinates are S-JTSK (EPSG:5514). Shown standalone with attribution inside Nerd zóna, never merged into the forecast consensus. Omit reports older than six hours. |
| Satellite snow cover abroad | [NOAA / U.S. National Ice Center IMS 24 km](https://nsidc.org/data/g02156/versions/1) (public domain). Daily Northern Hemisphere ASCII grid, cached six hours, used outside Czechia (where ČHMÚ station snow depth in cm is available). |
| Satellite map layers | [EUMETSAT Meteosat](https://user.eumetsat.int/data-access/eumetview) (CC BY 4.0). `/radar` offers true-colour clouds (`mtg_fd:rgb_truecolour`), fog (`mtg_fd:rgb_fog`), convection (`msg_fes:rgb_convection`), RDT storm outlines (`msg_fes:rdt`) and cloud-top height (`msg_fes:cth`) from the same WMS. |
| Local rain, disabled by default | `IMGW_NOWCAST_ENABLED=1` on the API host enables the two-hour IMGW point nowcast. Enable only with redistribution rights for this derived product. The [public data terms](https://danepubliczne.imgw.pl/docs/regulamin_udostepniania_danych.pdf) do not clearly identify it. Missing coverage, stale imagery and unknown intensities stay unknown. |
| Voda → sea temperatures | [DHMZ](https://meteo.hr/proizvodi.php?param=xml_korisnici&section=podaci) ([Open Licence RH](https://data.gov.hr/open-licence-republic-croatia)). Pula, Rovinj, Zadar, Split and Dubrovnik show station observations younger than 24 hours alongside the model. |
| Voda → expanded river gauge | [GEOGLOWS ECMWF Streamflow Service](https://geoglows.ecmwf.int/license) (CC BY 4.0). `/api/river-outlook?station=…` serves the median and middle 50% of modelled flow in m³/s at the next three 12 UTC samples. The model has no effect on official flood levels, height charts or warnings. |

### River reach selection

The [109 gauge mappings](../data/geoglows-reaches.json) are derived from [ČHMÚ HPPS metadata](https://opendata.chmi.cz/hydrology/now/metadata/meta1.json) and [GEOGLOWS v2 hydrography](https://geoglows-v2.s3.us-west-2.amazonaws.com/licenses.md) on 31 December 2026. A lookup at the town centre can select a tributary. The app only offers a match when the station ID, river name and coordinates still agree.

To reproduce the selection, use `hydrography/vpu={vpu}/streams_{vpu}.gpkg` from the GEOGLOWS v2 bucket for VPUs 205, 209 and 211. Project each gauge to EPSG:3857 and query the stream R-trees within 500 projected metres on each axis. Multiply point-to-line distances by the cosine of latitude and round to metres. Keep the nearest LINKNO within 120 m if the next candidate is at least 30 m farther away and DSContArea is at least 550 km². Exclude the Austrian profile 429800. Save coordinates to six places. The endpoint accepts only mapped IDs, checks units and the returned reach, and drops gaps and runs at least 48 hours old.

## Current direction

For Czech forecast quality, the best default strategy is still:

1. Use **Aladin / ČHMÚ** for Czech short-range and nowcasting.
2. Use **Open-Meteo model endpoints** as independent NWP inputs for consensus.
3. Use **Open-Meteo Ensemble Mean** sources for probabilistic model guidance without pulling every ensemble member.
4. Use **Yr.no / MET Norway** as an additional external provider through a User-Agent proxy.
5. Add API-key providers only as optional self-hosted integrations.

Community feedback from Python/weather API discussions strongly favors Open-Meteo for free forecast work. Tomorrow.io, Visual Crossing, OpenWeatherMap, Weatherbit, Meteomatics, Meteosource, GribStream, and Google Weather API are worth tracking, but most require keys, have small limits, or solve a different product problem.

## Open-Meteo NWP model endpoints

Czech weights below come from a backtest against 12 ČHMÚ stations over January, April, July and September 2026, using archived runs from Open-Meteo's Previous Runs API at 0, 1, 2, 3 and 5 days ahead. ICON-EU EPS, IFS EPS, Aladin, Yr and the commercial APIs were not in it, so their weights are judgement, not measurement. An ensemble mean never weighs more than its parent model.

ICON-D2 has a second weight, 15, for temperature and rain. It was measured in December 2026 in the mix the home page had before the swap below: at weight 5, sixteen open sources dilute ICON to a fifth of the vote, and the consensus trailed ICON alone for the first twelve hours. Wind keeps weight 5, because every increase made it worse on the second day.

### Swap of December 2026

AICON, the mean of the AIFS ensemble and C-LAEF replaced GEM, GEPS, GEFS and, in Central Europe, KNMI HARMONIE. The old runs come from Open-Meteo's public archive at AWS, which costs no quota (see below). Change of the mean error of the consensus, with 95 % intervals from resampled days, runs of 2 November to 24 December 2026:

| | Today | Day 2 | Day 3 | Days 4-5 | Days 6-7 |
| --- | --- | --- | --- | --- | --- |
| Temperature, 24 ČHMÚ stations | -2.0 % [-2.6, -1.4] | -2.8 % [-3.2, -2.3] | -4.8 % [-6.0, -3.5] | -3.5 % [-5.8, -1.5] | -4.2 % [-6.7, -1.9] |
| Temperature in the mix production stored, 5 stations, 22 days | -2.4 to -4.9 % | -4.7 % [-6.0, -3.5] | -10.1 % [-12.4, -7.7] | -7.7 % [-11.1, -4.1] | -6.0 % [-8.5, -3.3] |
| Wind, 24 stations | -0.9 % [-1.4, -0.6] | -1.2 % [-1.6, -0.8] | -1.1 % [-1.7, -0.5] | -0.1 % [-0.9, +0.7] | +0.4 % [-0.6, +1.4] |

- **Proven for November and December only.** From May to October (43 runs, the real AIFS ensemble from ECMWF's files, no AICON and C-LAEF because they have no archive) the swap changed nothing measurable: +0.1 % on day 1, +0.4 % on day 2, -0.4 % on day 4, +1.7 % [-0.3, +3.8] on day 6. January to April was not tested.
- **Rain:** no measurable change in amounts or rainy days. Without GEM the chance of rain from the third day on is 1.3 % worse (Brier score, from first-day data).
- **Abroad, temperature:** better at every distance ahead in Slovakia (4 places, -2.5 to -8.2 %), Austria (6, -1.2 to -6.4 %), Germany (7, -0.7 to -4.9 %) and Amsterdam (-1.2 to -4.9 %). New York and Boston -0.5 to -2.5 %, without the AIFS ensemble, which has no archive there. **Wind** is up to 4 % better or unchanged in Europe, but 2 to 3 % worse at the two American airports (0.1 to 0.2 km/h).
- The weights equal those of the sister models and were not tuned. A weight for the AIFS ensemble from the third day on only is not better over the year.
- Constants fitted on the old mix still hold: ICON-D2 at 15, the odds factor 0.4, a wet hour from 0.2 mm, 8 % for the daily extremes. The current temperature starts from values that differ by 0.06 °C on average.
- **Open-Meteo does not correct ensemble means for height.** The old mix had four of them, the new one has three. With all of them corrected the gain is the same (-2.0, -3.0, -5.3, -4.1, -4.3 %).
- Open question: without the IFS EPS mean the new mix is another 0.4 to 1.3 % better at 24 stations and 0.7 to 3.6 % at the five. Confirm that on forecasts issued later.
- Tried and left out: AIGFS and HGEFS (NOAA), IFS ensemble on its own 9 km grid, ICON-D2 RUC, ALADIN at 2.3 km next to 1 km. Each makes the consensus worse or leaves it as it is. ICON-CH1/CH2 and ItaliaMeteo ICON-2I do not cover Praha.

Two traps cost hours. Without a stand-in for the sources that have no archive, every new model seems to help by 2 to 7 % in the first two days, even the worst. And ICON, ICON-D2 and Best Match are one and the same number for two days: once they hold half of the vote, the robust mean returns ICON alone and the result says nothing about the mix.

`s3://openmeteo/data_run/<model>/<year>/<month>/<day>/<hour>00Z/<variable>.om` (no account needed) keeps about three months of complete runs of nearly every deterministic model and of `ecmwf_aifs_europe_ensemble_mean`. GEFS, GEPS, ICON-EU EPS and WeatherNext are not there.

### Quota

A request costs `variables / 10` of the 10,000 free calls a day, at least 1, and `daily` counts too ([Open-Meteo](https://github.com/open-meteo/open-meteo/blob/main/docs/api-rate-limiting.md)). Every answer carries `X-RateLimit-Cost` and `X-RateLimit-Remaining`. A first visit to Praha costs 23.1 of them in all, measured from that header. It was 31.3 before `NEVER_SENT` in `fetchProvidersServer.ts` listed the fields a model leaves empty, and 25.1 before the swap of models. A page left open for an hour costs 115.5 instead of 156.5, simulated with the test upstreams and Open-Meteo's formula.

### Endpoints

Endpoints without `models` are seamless blends, not one model. `/v1/dwd-icon` is ICON-D2 for about 48 h, then ICON-EU, then global. `/v1/meteofrance` is AROME where it exists (west of about 14.7°E, up to about 48 h) and ARPEGE everywhere else. `knmi_seamless`, `dmi_seamless` and `metno_seamless` fall back to ECMWF IFS, and MET Norway has no data over Czechia at all, so it is a pure IFS copy here. A point outside a regional grid gets HTTP 400 `No data is available for this location`, which we report as "out of coverage".

Each row can be treated as a separate model source in the consensus engine, if the endpoint is available for the selected location and returns the required variables.

| Model | Operator | Czech resolution | Update | Range | Endpoint | Czech weight | Status |
| --- | --- | ---: | --- | --- | --- | ---: | --- |
| ECMWF IFS HRES | ECMWF | 9 km | 6h | 15 days | `/v1/ecmwf` | 3 | Active, use hourly fallback because `current` may be absent. |
| ECMWF AIFS | ECMWF | 25 km | 6h | 15 days | `/v1/ecmwf?models=ecmwf_aifs025_single` | 3 | Active. Open-Meteo model id is `ecmwf_aifs025_single`. Better temperature than IFS at every tested lead. |
| ECMWF AIFS EPS Mean | ECMWF | 25 km | 6h | 15 days | `https://ensemble-api.open-meteo.com/v1/ensemble?models=ecmwf_aifs025_ensemble_mean` | 3 | Active since December 2026. 51 members, CC BY 4.0. Complete about 7 h after the run (one run timed). No gusts, no chance of rain. |
| DWD AICON | DWD | 13 km | 6h | 7.5 days, 5 from the 06 and 18 UTC runs | `/v1/dwd-icon?models=dwd_aicon_global_native` | 3 | Active since December 2026. Machine learning, CC BY 4.0. 3 to 4 h after the run. Only temperature, humidity, pressure, rain and wind. |
| GeoSphere C-LAEF | GeoSphere Austria | 1 km | 3h | 2.5 days | `/v1/forecast?models=geosphere_claef_austria` | 3 | Active since December 2026, 43-51.5°N and 5-22.6°E. CC BY 4.0. About 4.5 h after the run. Replaced AROME Austria on 4 November 2026. Better than KNMI in temperature, rain and wind. |
| DWD ICON | DWD | 2 km, then 7 km, then global | 3h | 7+ days | `/v1/dwd-icon` | 3 | Active. Deliberately overlaps ICON-D2: together they give ICON a high weight for two days and 3 after. |
| DWD ICON-D2 | DWD | 2 km | 3h | 2 days | `/v1/dwd-icon?models=icon_d2` | 5, temperature and rain 15 | Active where data exists. Best short-range temperature of all tested models. |
| DWD ICON-EU EPS Mean | DWD | 13 km | 6h | 5 days | `https://ensemble-api.open-meteo.com/v1/ensemble?models=dwd_icon_eu_eps_ensemble_mean` | 3 | Active. Ensemble mean source with `temperature_2m_spread` for uncertainty. |
| Aladin / ČHMÚ | ČHMÚ | 1 km | 6h | 72 hours | `handlers/aladin.ts` | 5 | Active. ČHMÚ's own point service `data-provider.chmi.cz/api/graphs/graf.meteogram?x=<lon>&y=<lat>`, undocumented, 15 kB, no quota, CC BY 4.0. The mirror `aladinonline.oblacno.cz` (54 hours) is the fallback. Same run at nine places: temperature within 0.05 °C (0.2 where the two take another grid cell), rain within 0.05 mm from the eighth hour on. Before that the mirror puts radar in place of the model's rain. Open-Meteo has the model too (`chmi_aladin_cz_1km`), for quota. Its third day does not change the error of the consensus measurably. |
| Météo-France AROME | Météo-France | 1.3 km | 3h | 2 days | `/v1/meteofrance?models=meteofrance_arome_france` | 6 | Active west of about 14.7°E (Prague, western Bohemia). Out of coverage further east. |
| Météo-France ARPEGE | Météo-France | 11 km | 6h | 4 days | `/v1/meteofrance?models=arpege_europe` | 2 | Active. |
| KNMI HARMONIE | KNMI | 2 km | 1h | 2.5 days | `/v1/forecast?models=knmi_harmonie_arome_europe` | - | Active only west of 11.5°E, where it makes the wind 0.5 % better. In Czechia the consensus is the same without it. CC BY 4.0. `/v1/knmi` returns 404, `models=` works. |
| DMI HARMONIE | DMI | 2 km | 3h | 2.5 days | `/v1/forecast?models=dmi_harmonie_arome_europe` | 2 | Active. CC BY 4.0. `/v1/dmi` returns 404, `models=` works. |
| MET Norway | MET Norway | 1 km | 1h | 2.5 days | `/v1/forecast?models=metno_seamless` | 3 | Disabled via Open-Meteo for Czech locations: identical to ECMWF IFS here. Use Yr.no proxy instead. |
| UK Met Office | UKMO | 10 km over CZ | 6h | 6.5 days | `/v1/forecast?models=ukmo_seamless` | - | Works, but disabled: CC BY-SA 4.0, whose share-alike could reach the whole consensus. Would cut wind errors by about 1 % at 3-5 days, with no gain in temperature. |
| NOAA GFS | NOAA | 13–25 km | 6h | 16 days | `/v1/gfs` | 2 | Active as a broad global baseline. |
| NOAA HRRR | NOAA | US only | 1h | 2 days | `/v1/gfs?models=hrrr` | 1 | Not useful for Czech locations. |
| AI GFS GraphCast | NOAA + Google | 25 km | 6h | 10 days | `/v1/gfs?models=gfs_graphcast025` | 3 | Disabled. Open-Meteo currently returns only nulls for it. |
| NOAA GEFS 0.25° Mean | NOAA | 25 km | 6h | 10 days | `https://ensemble-api.open-meteo.com/v1/ensemble?models=ncep_gefs025_ensemble_mean` | - | Disabled in December 2026: the mix is better without it. |
| GEM Global | MSC Canada | Global | 6h | 10 days | `/v1/gem` | - | Disabled in December 2026: 1.9 °C off on the second day against 1.0 for AICON. |
| GEM GEPS Mean | MSC Canada | 25 km | 12h | 16 days | `https://ensemble-api.open-meteo.com/v1/ensemble?models=cmc_gem_geps_ensemble_mean` | - | Disabled in December 2026: 2.1 °C off on the second day. |
| ECMWF IFS EPS Mean | ECMWF | 25 km | 6h | 15 days | `https://ensemble-api.open-meteo.com/v1/ensemble?models=ecmwf_ifs025_ensemble_mean` | 3 | Active. Ensemble mean, separate from deterministic IFS HRES. |
| JMA GSM/MSM | JMA | Coarse over CZ | 3–6h | 4 days | `/v1/jma` | - | Disabled: wind error 6 km/h against 3-4 for the others, and the consensus improved without it. |
| CMA GRAPES | CMA | 15 km | 6h | 10 days | `/v1/cma` | - | Disabled: worst temperature of the tested models, and the consensus improved without it. |
| BOM ACCESS-G | BOM Australia | 12 km | 6h | 10 days | `/v1/bom` | 2 | Disabled: tested endpoint returned null for Czech current forecast. |

## Good candidates without API keys

| Source | Data | Access | CORS | Notes |
| --- | --- | --- | --- | --- |
| Open-Meteo | Forecast models and selected historical data | Free, no key | Yes | Already used. Best base for model consensus. Community feedback is consistently positive. |
| Yr.no / MET Norway | Forecast, weather symbol, cloud layers, fog fraction, UV clear-sky | Free, no key | Proxy recommended | Already used through `handlers/yr.ts` because of User-Agent policy. Uses official MET Norway Locationforecast `complete` JSON, not Yr.no HTML scraping. |
| Aladin / ČHMÚ | Point forecast from the 1 km model | Free, no key | Proxy used | `handlers/aladin.ts`: ČHMÚ's point service, a private mirror as the fallback. |
| DWD MOSMIX | Station forecasts, 10 days | Free, no key | Proxy | Stands in for all models in `/api/home?view=quick` and is collected by the benchmark, see [benchmark.md](benchmark.md). It is not in the full consensus. 47 stations in Czechia and Slovakia, 18 kB each, four runs a day, out 75 minutes after the run. CC BY 4.0. |
| DWD / Brightsky | Observations and DWD data wrapper | Free, no key | Yes | Good future source for station observations near Czech border and ICON context. |
| ČHMÚ open data | Stations, hydro, radar, lightning, AQI, warnings | Free, no key | Proxy likely | Highest priority for replacing scraping once stable endpoints are confirmed. |
| AviationWeather / NOAA | METAR, TAF, aviation weather | Free, no key | Proxy | Used through `handlers/aviation.ts`. METAR feeds consensus; TAF is shown in source attribution. |
| US National Weather Service | US-only forecast and alerts | Free, no key | Yes | Not useful for Czech locations, but good API design reference. |
| openSenseMap | Personal weather stations | Free, no key | Yes | Interesting future layer for community observations. |
| 7Timer! | Astro/weather forecast | Free, no key | Unknown | Niche source; lower priority. |
| wttr.in | Simple weather output, text/JSON formats | Free, no key | Likely usable | Good fallback/demo source, not a precision provider for Czech consensus. |

## Own accuracy benchmark

`/benchmark` measures these sources against ČHMÚ stations, see [benchmark.md](benchmark.md). For Czech locations, trust its numbers over the global table below once it has enough data.

## Air quality and Slovak border

- The [ČHMÚ ISKO feed](https://opendata.chmi.cz/air_quality/now/) supplies station locations, measured concentrations and Czech class codes 1A–3B on `/ovzdusi`. [ČHMÚ attribution](https://www.chmi.cz/vylou%C4%8Den%C3%AD-odpov%C4%9Bdnosti) applies. The [WAQI map](https://aqicn.org/faq/2015-09-18/map-web-service-real-time-air-quality-tile-api/) has its own US AQI scale and [usage conditions](https://aqicn.org/api/). No cross-scale conversions or extra votes for the same station.
- Near the shared border, the page selects Slovak districts within 20 km of their Czech-facing boundary segments. The closest [SHMÚ gauge](https://arcgis.shmu.sk/arcgis/rest/services/public/SietZrazkomernychStanic/MapServer) within 30 km must have five consecutive [one-minute readings](https://opendata.shmu.sk/meteorology/precipitation/now/) ending within the last 20 minutes. [SHMÚ open data](https://opendata.shmu.sk/README.txt) and district boundaries from [CAP](https://opendata.shmu.sk/meteorology/weather/alerts/cap/) are credited in the UI.
- The [Slovak MeteoAlarm feed](https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-slovakia) supplies SHMÚ warnings in force or starting within 48 hours. The page labels the Slovak district and keeps its warnings separate from Czech warnings.
- [Today Weather](https://todayweather.co/) offers multiple upstream data sources. Counting the app as another model could double count an existing provider. In **Výpočty v grafu** the user can instead compare one named source to the consensus using the hours already in the bundle.
- [Optional benchmark inputs](benchmark.md#optional-point-forecasts) include Foreca, Météo-France and Meteopress. The point forecast's independence from AROME and ARPEGE remains unverified.

## ForecastWatch benchmark references

The ForecastWatch table from the Živě.cz article ranks global forecast providers by first-place finishes across high temperature, low temperature, precipitation probability, wind speed, and sky cover metrics. Lower rank is better.

| Provider | Overall | High temp | Low temp | POP | Wind speed | Sky cover | Notes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Microsoft Weather | 1 | 1 | 1 | 3 | 1 | 2 | Best overall in the cited table. Proprietary aggregator using multiple sources and ML; no simple open API for this project. |
| The Weather Channel | 2 | 2 | 2 | 2 | 2 | 11 | Strong all-around. Commercial/proprietary through The Weather Company. |
| Foreca/Vaisala | 3 | 5 | 5 | 1 | 6 | 8 | Best POP rank in the table. Paid/enterprise candidate. |
| Wetter | 4 | 21 | 20 | 13 | 4 | 1 | Strong sky cover and wind, weak temperature ranks. |
| AccuWeather | 5 | 4 | 3 | 15 | 3 | 14 | Good temperature/wind, weak POP/sky cover. MinuteCast is interesting but free tier is constrained. |
| Dark Sky | 7 | 8 | 8 | 4 | 5 | 13 | Dead; useful only as historical reference. |
| Weerplaza | 8 | 18 | 15 | 5 | 9 | 3 | Dutch-focused provider, not currently a priority. |
| Weather Trends | 9 | 6 | 6 | 7 | 16 | 10 | Commercial reference. |
| World Weather Online | 11 | 23 | 18 | 17 | 13 | 4 | Weak overall in the table despite sky-cover rank. |
| AerisWeather | 13 | 12 | 12 | 12 | 14 | 7 | Commercial reference. |
| OpenWeather | 15 | 22 | 22 | 8 | 12 | 12 | Not a precision upgrade based on this benchmark. Keep as fallback only. |
| Pelmorex | 16 | 17 | 17 | 10 | 8 | 15 | Commercial reference. |
| Weatherbit | 17 | 14 | 20 | 9 | 11 | 16 | Useful for AQI later, but not a top forecast source in the table. |

## API-key and freemium candidates

| Source | Data | Free tier | CORS | Notes |
| --- | --- | --- | --- | --- |
| WeatherAPI.com | Forecast, astronomy, marine, geolocation | Large free tier reported | Yes | Good optional self-host integration; users report it is easy to use. |
| Visual Crossing | Forecast and historical timeline | 1,000 records a day, one 15-day forecast counts as one | Yes | Free plan again (checked 25 December 2026). The terms allow storing, commercial use and showing results calculated from the data, with a visible credit and link. Raw values must not be available through an API, so it would have to stay out of `/api/home`. Needs a key from the owner. Accuracy unknown, no archive: benchmark first. |
| Windy.com Point Forecast | Forecast model data | Testing key only for development; production is paid | Server-side recommended | Not suitable as a default consensus source. The testing tier intentionally returns modified/shuffled data, and the professional tier is paid. |
| Windy.com Map Forecast | Map layers | Testing tier, paid production | Browser SDK | Better for a map/radar experience than raw consensus data. |
| The Weather Channel / The Weather Company | Forecast, radar, alerts | Commercial | Unknown | Rank 2 in the ForecastWatch table. Strong but proprietary/enterprise. |
| Microsoft Weather | Forecast, radar, alerts, AI summaries | No public simple API | Unknown | Rank 1 in the ForecastWatch table. Treat as strategy reference, not an integration target. |
| Foreca/Vaisala | Forecast | Paid/enterprise | Unknown | Rank 3 overall and rank 1 for POP in the ForecastWatch table. Strong paid candidate. |
| OpenWeatherMap | Forecast and observations | Around 1,000 calls/day reported | Unknown | Popular and cheap for hobby usage, but not better than current free model stack; weak in the cited ForecastWatch table. |
| Weatherbit | Forecast and AQI | Free tier varies; some reports mention low daily limits | Unknown | Publishes forecast metrics; candidate for AQI later. |
| Tomorrow.io | Proprietary forecast and layers | Commonly reported 25 requests/hour, 500/day | Unknown | Slick API, but strict free limit and mixed accuracy reports. |
| Pirate Weather | Dark Sky-compatible forecast | Free key, generous daily limit reported | Proxy recommended | Interesting open-source Dark Sky-style API. |
| Meteomatics | Many parameters, commercial-grade API | Trial/freemium | Unknown | Powerful but pricing needs evaluation. |
| Meteosource | ML-enhanced forecast | Limited freemium | Unknown | Candidate if API-key integrations are accepted. |
| Meteoblue | Many variables and models | Freemium/paid | Yes | Good quality, likely paid for serious use. |
| Oikolab | Historical and forecast data | API key | Yes | Strong historical archive; future history feature. |
| GribStream | Bulk model pulls, NBM/GFS | Free tier reported | Unknown | Potential server-side bulk ingestion source, not a client provider. |
| NOAA NOMADS / GRIB | Raw model data files | Free | Server-side only | Powerful but requires GRIB parsing and storage. Better for a future ingestion worker than for Vercel functions. |
| Google Weather API | Google Maps Weather | 10k/month reported | Yes via Google platform | New candidate, requires billing setup and Google Maps Platform dependency. |
| QWeather | Weather forecast | API key | Yes | Lower priority for Czech-focused app. |
| Storm Glass | Marine and multi-source weather | Very small free tier reported | Yes | Marine-specific, not relevant for MVP. |
| IQAir | Air quality and weather | API key | Unknown | Candidate when AQI is in scope. |
| AEMET | Spain weather | API key | Unknown | Not relevant for Czech coverage. |
| KMA | Korea weather | API key | Unknown | Not relevant for Czech coverage. |
| Foreca | Forecast | Licensed server API | Server only | Optional [hourly probability benchmark](benchmark.md#hourly-precipitation-probability). |
| Apple WeatherKit | Forecast and current weather | Requires Apple Developer account | Apple auth | Good quality but not open-source friendly for this project. |
| AccuWeather | Forecast and MinuteCast | Very small free tier | Unknown | Strong temperature/wind ranks in the cited table; MinuteCast is interesting, but free tier is too constrained. |
| Wetter | Forecast | Commercial/freemium unclear | Unknown | Excellent sky-cover rank in the cited table, weak temperature ranks. |
| Weerplaza | Forecast | Commercial/freemium unclear | Unknown | Dutch-focused; good POP/sky-cover ranks in the cited table. |
| World Weather Online | Forecast and historical weather | API key | Unknown | Present in benchmark but weak overall. |
| AerisWeather | Forecast, maps, alerts | API key | Unknown | Commercial weather platform; mid/low benchmark rank. |
| Pelmorex | Forecast | Commercial | Unknown | The Weather Network parent company; low benchmark rank. |

## Internal or undocumented web APIs

| Source | What we found | Status |
| --- | --- | --- |
| Počasí.cz / Seznam `wapi.pocasi.seznam.cz` | `pocasicz.html` embeds cached calls to `/v2/place`, `/v2/forecast`, `/v2/weatherInCR`, and POI endpoints. `/v2/forecast?lat=...&lon=...&include=current,place,entries,daily` returns JSON with current temperature, apparent temperature, pressure, UV, wind, gusts, precipitation, icon id, hourly-ish entries, and daily summaries. CORS currently allows browser access. | Implemented only as an opt-in experimental provider because it is not a documented public API and usage terms/data redistribution are unclear. Keep it server-side, cached, attributed, low volume, and removable. |
| Meteocentrum.cz | Rendered by Nette on every request, with no JSON forecast endpoint of its own — the "API počasí pro vývojáře" link in its footer leads to Meteosource, the same company's paid service. Three addresses carry what a browser gets: `/json-hledat/{q}?type=Forecast` (place search, the only JSON), `/meteogram/{slug}` (`var meteogramData = {…}` — Meteosource's `/point` shape, 161 hourly points, wind in m/s) and `/predpoved-pocasi/{slug}` (minute nowcast, hours with detail rows, 6 days, the meteorologist's text, warnings, nearby stations). Radar is five-minute PNGs. | Implemented as an opt-in experimental provider, weight 1. Every endpoint, selector and pitfall is in [meteocentrum-api.md](./meteocentrum-api.md). |

## Czech open-data and hydrology notes

The Živě.cz poradna thread about weather and hydrology APIs adds several practical Czech-specific points:

- ČHMÚ historical station metadata and historical datasets are usable, but they are not enough for real-time app weather.
- The dataset **"Naměřená hydrologická data – now"** existed with only a small subset of stations, reportedly around 8 navigation-related stations at the time of the discussion.
- A response attributed to the National Open Data Catalog administrator said broader hydrological open-data publishing was expected around late 2024 or after the public hydrometeorological service law took effect in early 2025.
- ČHMÚ can deliver current data by contract, but this is paid and not suitable for a hobby/open-source default.
- Scraping ČHMÚ pages may be legally nuanced and operationally fragile. It should stay a fallback, not the main architecture.
- Server-side caching is mandatory for any scraping or high-volume upstream use. The client should fetch from our server/cache, not hammer upstream sources per user.
- For hydrology, basin authorities such as Povodí Labe, Povodí Moravy, Povodí Vltavy, etc. may expose more practical current data than ČHMÚ pages in some cases.
- The Czech open-data portal/ArcGIS hub `https://open-data-chmi.hub.arcgis.com/` is worth evaluating before adding more scraping.
- `wttr.in` is useful as a simple machine-readable weather source, but not a precision provider for SmirkPočasí.
- GRIB/NOMADS NOAA data is an option for bulk model ingestion, but it is a different server-side pipeline, not a simple client API.

| Dataset | Data | Priority |
| --- | --- | --- |
| Meteorological stations | Temperature, precipitation, wind, pressure, snow, near real time | High |
| Hydrology | Water levels, flow, water temperature, flood stages | High; the nearest stations already come from here. First check `open-data-chmi.hub.arcgis.com`, `Naměřená hydrologická data – now`, and basin authority endpoints. |
| Radar and lightning | Official radar frames and lightning network | High; could reduce RainViewer and Blitzortung dependency. |
| Air quality | AQI, PM2.5, PM10, O3, NO2 | Medium; out of current scope. |
| Floods | Warnings, historical events, soil saturation | Medium |
| Phenology | Plant phases, flowering, harvest signals | Low but uniquely Czech/EU-interesting. |
| Climate | Normals, records, historical measurements | Low until history pages are planned. |

## Low-priority or not suitable

| Source | Reason |
| --- | --- |
| APIXU | Replaced by WeatherAPI branding in practice. |
| ODWeather | HTTPS unavailable in public catalog. |
| weather-api | CORS unavailable in public catalog. |
| Yandex.Weather | CORS unavailable and key required. |
| ColorfulClouds | Regional focus outside Czech/EU use case. |
| HG Weather | Brazil-focused. |
| Hong Kong Observatory | Local HK weather only. |
| Korea Meteorological Administration | Korea-focused. |
| Met Office DataPoint | UK-focused and legacy API-key flow. |
| Weatherstack | Very small free tier and aggregator positioning. |
| Dark Sky | Dead; acquired by Apple and shut down. |
| Xiaomi Data | Proprietary/device-focused. |
| Weathernews Inc. | Enterprise/proprietary. |
| Weather Trends | Commercial/proprietary long-range provider. |
| Wetter | Commercial/regional provider; interesting sky-cover benchmark, not a priority. |
| Weerplaza | Dutch/regional provider; not a Czech priority. |
| World Weather Online | API-key provider with weak benchmark rank. |
| AerisWeather | Commercial platform with mid/low benchmark rank. |
| Pelmorex | Commercial provider with low benchmark rank. |

## Suggested future integrations

1. **ČHMÚ open data first**: evaluate `open-data-chmi.hub.arcgis.com`, official `now` hydrology datasets, and basin authority endpoints before adding more global providers.
2. **openSenseMap observations**: add nearby community stations to map and current weather detail.
3. **Brightsky / DWD observations**: add station observations and potentially compare with Czech border regions.
4. **Optional API-key providers**: WeatherAPI.com, Visual Crossing, Pirate Weather, or Google Weather API as self-host-only extensions.
5. **AviationWeather**: add METAR/TAF cards for nearby Czech airports.
6. **AQI later**: IQAir, Weatherbit, or ČHMÚ AQI when air quality becomes in scope.

## Implemented provider tiers

Provider handlers run inside `/api/home` and have no public route of their own, so nobody else can spend the quotas of our keys through them.

### Enabled by default

These providers need no user API key and are included in the consensus or source table by default:

| Provider | Type | Implementation | Notes |
| --- | --- | --- | --- |
| Aladin / ČHMÚ | Model | `handlers/aladin.ts` | ČHMÚ's point service, the mirror as fallback. |
| ČHMÚ stations | Observation | `handlers/chmi.ts` | Weight 0. Temperature and humidity "now" come from the feed behind ČHMÚ's own station map (`data-provider.chmi.cz/api/data/map/klima/10m/T/<YYYYMMDDHHmm>`, one file per element for the whole country, median age 26 minutes when seen). It is not documented, so the per-station open data stay as the fallback and as the source of rain and wind; they are published once an hour. chmi.cz states CC BY 4.0. |
| ČHMÚ snow depth | Observation | - | November to April. `data-provider.chmi.cz/api/data/map/klima/dly/SCE/<YYYYMMDD>0000`, one file a day for the country, measured at 7:00. Undocumented like the station map; without it the line about snow is missing. CC BY 4.0. |
| ČHMÚ sunshine | Observation | - | October to March, by day. `…/klima/10m/SSV10M/<YYYYMMDDHHmm>`, seconds of sunshine in ten minutes, for the line about sun above the clouds. Undocumented. CC BY 4.0. |
| Horská služba avalanche bulletin | Official statement | - | November to April. `static.avalanche.report/eaws_bulletins/<day>/<day>-CZ.json`. Only Krkonoše and Jeseníky, quoted unchanged with time and author under CC BY-SA 4.0. Region borders from EAWS (CC0) in `data/avalanche-regions.json`. |
| Aviation METAR/TAF | Observation | `handlers/aviation.ts` | METAR in consensus; TAF surfaced in attribution. |
| Brightsky / DWD | Observation | `src/api/brightsky.ts` | Border DE stations; weight 0. |
| SHMÚ | Observation | `handlers/shmu.ts` | Slovak AWS near CZ–SK border; weight 0. |
| GeoSphere Austria | Observation | `handlers/geosphere.ts` | TAWES current; weight 0 near AT border. |
| IMGW-PIB | Observation | `handlers/imgw.ts` | Weight 0. The three closest of about 300 Polish stations from `danepubliczne.imgw.pl/api/data/meteo`, one 520 kB file for the whole country with positions and altitudes. New temperatures every 20 minutes, 41 to 61 minutes old. They count half as much as ČHMÚ stations. Station observations are high-value data under regulation (EU) 2023/138, so any use is allowed, but the terms demand the two Polish sentences in `src/config/imgwCredit.ts`. |
| Open-Meteo NWP models | Independent model endpoints | `src/server/fetchProvidersServer.ts` | ECMWF IFS/AIFS, ICON, AICON, AROME/ARPEGE, C-LAEF, HARMONIE, GFS. |
| Open-Meteo Ensemble Mean | Probabilistic model mean | `src/server/fetchProvidersServer.ts` | ICON-EU EPS, ECMWF IFS EPS, ECMWF AIFS EPS. Uses mean values plus temperature spread. |
| Yr.no / MET Norway | Forecast provider | `handlers/yr.ts` | Proxied for required User-Agent. Uses Locationforecast `complete` and normalizes symbol code, precipitation range/probability, cloud layers, fog fraction, wind, pressure, dew point, and UV clear-sky. |
| wttr.in | Simple forecast/current fallback | `handlers/wttr.ts` | Low weight. Good fallback, not a precision source. |
| openSenseMap | Nearby station observations | `src/api/opensensemap.ts` | Observation source only; excluded from the forecast aggregate, but fresh nearby readings are blended into the current temperature, humidity and dew point (trust 0.4, as a citizen-science station). |
| LibreWXR radar | Map layer | `/api/librewxr` | Default radar, tiles from the public instance `api.librewxr.net`. Data under CC-BY-4.0 (tiles with Italian DPC radar CC-BY-SA-4.0); the UI credits LibreWXR and links its source list. Best effort without uptime guarantee, so an outage falls back to ČHMÚ or RainViewer. Tiles are read raw and unsmoothed (`/0/0_1.webp`): the smoothed ones average the bytes of rain and snow, which reads as extreme hail. |
| ČHMÚ radar | Map layer | `/api/chmi-radar` | MAX_Z every 5 minutes plus a 60-minute COTREC forecast, asked for by file name. The image holds a map (E 11.267–19.624, N 48.047–51.458) and two side views that are cut off. Pale pixels in the original mark precipitation aloft. The map shows all returns on the common reflectivity scale. Ground-rain estimates still distinguish those echoes. |
| RainViewer radar | Map layer | `/api/rainviewer` | Free for personal, educational and small community projects, with a visible link to rainviewer.com; a commercial site needs an agreement. Zoom 7 at most, no forecast: the app moves the last picture with the wind at 700 hPa and calls it an estimate. |
| Own base map | Base map up to zoom 10 | files in `src/assets/basemap` | No key and no server. Shapes from Natural Earth (public domain), towns from GeoNames (CC BY 4.0, credited on every map), Czech names from Wikidata (CC0). `scripts/build-basemap.mjs` makes the files and nothing is fetched at run time. |
| OpenStreetMap tiles | Base map from zoom 11, or when ours fails to load | direct client fetch | [Tile policy](https://operations.osmfoundation.org/policies/tiles/): exactly `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, a visible credit, browser caching as sent, no preloading and no offline copies. No uptime guarantee. |
| ČHMÚ radar forecast | Rain in the next two hours | `/api/home` (`radarRain`) | MAX_Z picture and its 60-minute extrapolation (COTREC, positions only) from opendata.chmi.cz, new every 5 minutes, about 220 kB, CC BY 4.0. `src/utils/rainNowcast.ts` blends it with the hourly forecast. Credit ČHMÚ next to the values. |
| Aladin nowcast strip | Not used for rain times | `nowCasting` in `handlers/aladin.ts` | Not the model: every wet value is one of ČHMÚ's radar classes turned into mm/h, moved ahead by 60 minutes. |
| ČHMÚ normals 1991-2020 | How warm a day is for its season | `/api/home` (`normalMaxima`) | Monthly normals of the daily maximum at 160 stations from opendata.chmi.cz, [CC BY 4.0](https://www.chmi.cz/vylou%C4%8Den%C3%AD-odpov%C4%9Bdnosti), kept in `data/climate-normals.json`; `scripts/build-climate-normals.mjs` made it and nothing is fetched at run time. A place gets a straight line by height through its 12 nearest stations. Rebuilding every station from the others misses by 0.27 °C on average and by 2 °C or more in 0.3 % of months; the nearest station alone misses by 1.2 °C. Minima are left out, because the same method misses them by up to 5 °C in mountain hollows. |
| ČHMÚ written forecasts | Words of the meteorologists under the chart of an opened day | `/api/home` (`writtenForecast`) | JSON for 14 regions (today, tonight, tomorrow; issued about 6:00, 11:00 and 17:00) and 10 mountain ranges (the next two days; about 16:00) in `opendata.chmi.cz/meteorology/weather/forecast/now/`, [CC BY 4.0](https://www.chmi.cz/vylou%C4%8Den%C3%AD-odpov%C4%9Bdnosti). `src/server/writtenForecast.ts` reads the folder every 10 minutes (55 kB) and only the last 16 kB of each new file, because up to 250 kB in front of the words are the outline of the region. Pick by `startTime` and `endTime`: after midnight the file for tomorrow is about today. Quoted word for word with the time of issue; the author, wind, rain amount, pressure and dispersion are left out. Older than 18 hours (30 for the ranges, which are written once a day) means a missed issue and shows nothing. Outlines of the ranges are in `data/mountain-areas.json`, made by `scripts/build-mountain-areas.mjs`. |
| DWD MOSMIX | First numbers on the page | `/api/home?view=quick` | Station forecasts from `opendata.dwd.de/weather/local_forecasts/mos/MOSMIX_L/single_stations/`, no key and no quota, [CC BY 4.0](https://www.dwd.de/EN/service/legal_notice/legal_notice.html). Until the full consensus arrives, the four closest stations moved to the altitude of the place replace all models, and ČHMÚ readings correct them as usual (`src/server/quickHome.ts`). The health check keeps the 62 stations of Czech places in memory: 18 kB each, four runs a day, plus the run of 21:00 UTC, because the later ones start after midnight and would give today the maximum of its evening. In 34 comparisons at 32 Czech places, all on the evening of 25 December 2026, the current temperature was within 0.9 °C of the full answer (0.3 °C on average), the next 24 hours within 0.7 °C on average. Half of that comes from the altitude, which is estimated from ČHMÚ stations until somebody has asked for the place. Outside the consensus on purpose: its weight waits for the [benchmark](benchmark.md). |
| ČHMÚ warnings | CAP alerts | `handlers/warnings.ts` | Home banner. |
| ČHMÚ AQI | Air quality | `handlers/chmi-aqi.ts` | Primary; Open-Meteo CAMS fallback. |
| Hydro HPPS | Hydrology | `/api/hydro` | ČHMÚ OpenData for the nearest stations, In-počasí for the rest; flood levels always from the limits ČHMÚ publishes. The same station files carry ČHMÚ's hourly forecast for 158 gauges (`H_F`, `Q_F`, 66 hours); `handlers/riverForecast.ts` says when it is withheld. Its archive `hydrology/recent/data/` starts on 1 January 2026; never list that folder, the index alone has 25 MB. CC BY 4.0. |

### Optional API-key providers

These are implemented but disabled unless `VITE_ENABLE_API_KEY_PROVIDERS=true` and the corresponding server-side key exists.

A provider that declares `requiredEnv` and finds none of those keys is left out of the source list entirely, so it does not stand among the failures in the nerd zone on every visit.

| Provider | Env key | Implementation | Why optional |
| --- | --- | --- | --- |
| WeatherAPI.com | `WEATHERAPI_KEY` | `handlers/weatherapi.ts` | Generous free tier, useful self-host option. |
| Pirate Weather | `PIRATEWEATHER_KEY` | `handlers/pirateweather.ts` | Dark Sky-style API, key required. |
| OpenWeatherMap | `OPENWEATHERMAP_KEY` | `handlers/openweathermap.ts` | Popular fallback, but not a precision upgrade. |
| Netatmo PWS | `NETATMO_CLIENT_ID`, `NETATMO_CLIENT_SECRET`, `NETATMO_REFRESH_TOKEN` | `handlers/netatmo.ts` | Public weathermap PWS; weight 0. |
| Weather Underground PWS | `WUNDERGROUND_KEY` | `handlers/wunderground.ts` | Nearby PWS observation; weight 0. |
| Meteostat | `METEOSTAT_KEY` | `/api/meteostat` | Seven days of history via API only. Excluded from the consensus. |

### Experimental no-key providers

These are implemented but disabled unless `VITE_ENABLE_EXPERIMENTAL_SOURCES=true`.

| Provider | Env flag | Implementation | Why experimental |
| --- | --- | --- | --- |
| Počasí.cz / Seznam | `VITE_ENABLE_EXPERIMENTAL_SOURCES` | `handlers/pocasicz.ts` | Uses Seznam's undocumented `wapi.pocasi.seznam.cz` forecast JSON. Seznam publicly described Počasí.cz as using data from Windy.com, but this is not the same as a public Windy API grant. Keep low-volume, server-side cached, attributed, and removable. |
| Meteocentrum.cz | `VITE_ENABLE_EXPERIMENTAL_SOURCES` | `handlers/meteocentrum.ts`, `src/api/meteocentrum.ts` | No documented API of its own: the numbers come from the JSON embedded in `/meteogram/{slug}`, the page carries the rest. Each part is a 50–190 kB page re-rendered for the request with `Cache-Control: max-age=0`, so the handler keeps an answer for five minutes and reads one part unless more are asked for. Weight 1. |

### Derived fields

The app normalizes provider output and fills safe missing fields where the source exposes enough base data:

| Field | Inputs | Notes |
| --- | --- | --- |
| Weather condition | Precipitation, temperature, dew point, cloud cover, visibility | Heuristic fallback only. Direct WMO `weatherCode` is preferred when present. |
| Apparent temperature | Temperature, humidity, wind speed | Uses wind chill in cold/windy conditions and apparent-temperature approximation otherwise. |
| Dew point | Temperature, relative humidity | Magnus formula fallback. |
| Wet-bulb temperature | Temperature, relative humidity | Stull approximation for quick current-condition display. |
| Vapor pressure deficit | Temperature, relative humidity | Useful dryness/stress indicator, shown as kPa. |
| Absolute humidity | Temperature, relative humidity | Shown as approximate g/m³. |

### Deliberately not implemented

| Provider | Reason |
| --- | --- |
| Microsoft Weather | No simple legal public API; proprietary benchmark reference only. |
| The Weather Channel / Weather.com | Enterprise/proprietary. |
| Foreca/Vaisala | Strong benchmark, but paid/enterprise. |
| AccuWeather | Interesting MinuteCast, but very small free tier. |
| Windy.com Point Forecast | Production tier is paid and ECMWF is excluded; testing tier data is intentionally unsuitable for production. |
| Počasí.cz / Seznam `wapi` | Undocumented/internal API. Technically easy to consume, but not safe as a default source until Seznam’s usage terms and attribution requirements are confirmed. |
| Tomorrow.io | Strict free limits and mixed accuracy reports. |
| Weatherbit | Better saved for AQI scope; not a top forecast source in benchmark. |
| Visual Crossing | Needs a key and its accuracy is unknown. Only its normalizer is kept, for `scripts/weather-source-test.js`. |
| Meteomatics, Meteoblue, Oikolab, GribStream | Powerful but better suited for paid/server-side ingestion features. |

### Survey findings (26 December 2026)

Verified live against public endpoints and license terms:

**Added:**
- **Google WeatherNext 3** (`google_weathernext3_ensemble_mean` via Open-Meteo ensemble, 0.1° hourly to 15 d, CC BY 4.0) — orthogonal diffusion AI architecture.
- **MeteoSwiss ICON-CH2 EPS** (`meteoswiss_icon_ch2_ensemble_mean` via Open-Meteo ensemble, 2 km / 120 h, CC BY 4.0) — bbox-gated to `lat <= 49.9, lon <= 17.3` (covers Brno/Plzeň/ČB/Alps, skips Praha/Ostrava).
- **Sensor.Community** (`src/api/sensorcommunity.ts`, keyless, ODC-DbCL 1.0) — dense outdoor community measurements (trust 0.4).
- **Open-Meteo CAMS pollen** (piggybacked in `src/api/aqi.ts`, zero extra quota) — shown only when active (`> 0`).
- **NOAA SWPC Kp index** (`src/server/spaceWeather.ts`, keyless, US public domain) — shown only at `Kp >= 4`.
- **EUMETView live Meteosat satellite clouds** (`mtg_fd:rgb_truecolour`, CC BY 4.0, CORS `*`) — opt-in toggle on fullscreen radar.

**Candidate next step:**
- **MeteoAlarm Atom / MeteoGate EDR** + **DWD CAP** (`opendata.dwd.de/weather/alerts/cap/`) — warnings for DE/SK/AT/PL border regions (Brightsky has no `/alerts`). Needs EMMA_ID / polygon lookup so warnings match the exact district.
- **NDIC / ŘSD DATEX II** (`mobilitydata.rsd.cz`) — free Czech road weather contract (push receiver).

**Verified dead, blocked, or unusable (do not re-evaluate):**
- **HungaroMet / OMSZ (`odp.met.hu`)** — hard no-modification licence clause + northernmost station 146 km from CZ.
- **ČHMÚ ArcGIS Hub** — 31 datasets are basin boundaries/wells/springs, no realtime meteorology.
- **WIS2 SYNOP (`meteocore.app.meteo.fi`)** — 0 Czech WIGOS stations published.
- **Blitzortung** — raw data restricted to detector operators and non-commercial use.
- **APRS-IS / CWOP** — requires amateur callsign login; `aprs.fi` requires per-end-user keys.
- **WAQI `demo` token** — silently ignores location and returns Shanghai data.
- **EEA AirQuality** — HTTP 503 outage; **JRC PVGIS** — maintenance until 4 January.
- **NASA GIBS `VIIRS_SNPP_CorrectedReflectance_TrueColor`** — stale (ended 2026-11-02); use `VIIRS_NOAA20_` / `MODIS_Aqua_` instead.
- **Google Weather API** — Maps Platform ToS forbids non-Google basemaps (conflicts with OSM/CARTO).
- **DWD GeoServer WMS radar** — 13–25 s per tile (server-cached backup only, not interactive).
- **`geosphere_arome_austria`**, **`bom_access_*`**, **`kma_*`**, **`ecmwf_ifs01`** — retired or return nulls; **`metno_seamless`** is identical to `ecmwf_ifs`.
