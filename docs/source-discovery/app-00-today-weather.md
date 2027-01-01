# Today Weather — APK provider survey

## App and version

| | |
| --- | --- |
| Name | Today Weather – Widget, Forecast, Radar & Alert |
| Package | `mobi.lockdown.weather` |
| Version | 1.5.0-8.070520 (versionCode 284) |
| Source | Aptoide (`pool.apk.aptoide.com`, md5 in the filename matched the download) |
| Size | 20 351 192 bytes |
| SHA-256 | `a6880406a1a05c3e2bc1bbd44e227bf1eb9ea6f454eca6ee78f0d9fda9589e37` |
| MD5 | `21e5a6748c30a2eba2c0c3214bce657a` |

Method: no jadx available, so provider endpoints came from the `classes.dex` string table
(7.4 MB, single dex) plus `assets/`, then every candidate was probed live with `curl` from
this machine. `https://todayweather.co/appinfo.json` is a remote config the app fetches and
it publishes the whole provider registry, which is what made the enum below certain.

## The provider registry

`appinfo.json` is fetched at start and decides which sources exist and are enabled. It has
two lists: an old `datasources` (7) and `datasourcesnew` (21). The new list, verbatim with
its own names:

| # | id | enabled | replaced by |
| --- | --- | --- | --- |
| 1 | `YRNO_OLD` | true | - |
| 2 | `OPEN_WEATHER_MAP` | true | - |
| 3 | `HERE_NEW_NEW` | true | - |
| 4 | `TODAY_WEATHER_WUNDER` | false | `TODAY_WEATHER_ACCU` |
| 5 | `TODAY_WEATHER_ACCU` | true | - |
| 6 | `FORECA` | true | - |
| 7 | `TODAY_WEATHER` | true | - |
| 8 | `SMHI` | true | - |
| 9 | `WEATHER_CA` | true | - |
| 10 | `BOM` | true | - |
| 11 | `METEO_FRANCE` | true | - |
| 12 | `WEATHER_NEWS` | true | - |
| 13 | `DWD` | true | - |
| 14 | `AEMET` | true | - |
| 15 | `DMI` | true | - |
| 16 | `METIE` | true | - |
| 17 | `FMI` | true | - |
| 18 | `TODAY_WEATHER_FLEX` | true | - |
| 19 | `OPENMETEO` | true | - |
| 20 | `METEOSWISS` | true | - |
| 21 | `APPLE_WEATHERKIT` | true | - |

Also in the same file: `defaultSource` = `TODAY_WEATHER_WUNDER` with `force: false`,
`fullSource` = `{enable: true, active: true}` (every source unlocked, probably a paid switch),
`searchSourceNew` = `WEATHER`, and `appinfo` = package, version_code 191, empty title/message
- the last one is a remote "you are too old, update" lever.

## Providers found, with endpoints

Priority is for SmirkPočasí (Czech consumer app), not for Today Weather.

| Provider | Endpoint pattern | Auth | Verified | Terms | Worth adding for CZ | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| **Météo-France point service** | `https://webservice.meteofrance.com/forecast?token=<app token>&lat=&lon=&lang=` | app token, public constant | **200 for Prague**, resolved to *Střížkov*, 296 m, 119 three-hourly steps | undocumented app backend | **HIGH** - a candidate for the Czech benchmark. Independence from AROME and ARPEGE has not been established | `mf.json` probe |
| Météo-France observation | `https://webservice.meteofrance.com/observation?token=&lat=&lon=&lang=` | same | **200 for Prague**: T 8.8, wind 2.2 m/s @183 | undocumented | MEDIUM - a single value, `weather.icon` is null outside France | probe |
| **WAQI / aqicn** | `https://api.waqi.info/feed/geo:<lat>;<lon>/?token=` , `https://tiles.waqi.info/tiles/usepa-aqi/<z>/<x>/<y>.png?token=` , also `usepa-pm25` | per-app token, free to register | **200**, Prague → `Pha2-Riegrovy sady`, idx 2706, O3/NO2/PM10/PM2.5/SO2 + t/h/w/p, attributions list **ČHMÚ** | free token at waqi.info; data attributed upstream | **HIGH** for the AQ layer - we have ČHMÚ AQI numbers but no map tiles | feed + two tiles |
| ECCC Canada (their app backend) | `https://app.weather.gc.ca/v1/<lang>/Location/<lat>,<lon>` | none | **200, keyless** - big JSON with `zonePoly` MULTIPOLYGON | undocumented | LOW for CZ (Canada only); good template for a national backend | probe |
| Xiaomi MIUI weather | `https://weatherapi.market.xiaomi.com/wtr-v3/location/city/geo?latitude=&longitude=&locale=` and `/wtr-v3/weather/all?latitude=&longitude=&locationKey=&locale=&isGlobal=&appKey=` | geo keyless; `weather/all` needs `appKey` + signature | geo **200**, Prague → `Vinohrady`, `locationKey: accu:125566`; `weather/all` 400 `Param appKey error` | undocumented, signed | LOW - the `accu:` prefix shows MIUI is rebranding AccuWeather, which we already have as an option | probes |
| The Weather Company | `https://api.weather.com/v2/turbo/vt1hourlyforecast;vt1dailyForecast;vt1observation;vt1alerts?apiKey=&format=json&units=&language=&geocode=`, `https://api.weather.com/v3/wx/forecast/{daily/7day,hourly/2day}`, `/v3/wx/observations/current`, `/v3/TileServer/series/productSet?productSet=twcAll` | `apiKey` | not probed (no key) | commercial | LOW - enterprise, already rejected in docs/weather-sources.md | strings |
| AccuWeather | `https://api.accuweather.com/{currentconditions,forecasts}/v1/...`, `/locations/v1/cities/geoposition/search.json?q=<lat>,<lon>` | `apikey` | not probed | commercial | LOW | strings |
| Weatherbit | `https://api.weatherbit.io/v2.0/{current,forecast/hourly,forecast/daily,current/airquality}` | `key` | **403** - "Your API Key does not allow access to this endpoint" for the embedded AQ key | commercial | DEAD for us | probe |
| HERE Weather | `https://weather.api.here.com/weather/1.0/report.json?product=observation&product=forecast_7days_simple&product=forecast_hourly&product=nws_alerts&latitude=&longitude=` | `apiKey`/`app_id`+`app_code` | not probed | HERE terms | LOW | strings |
| HERE Places | `https://places.cit.api.here.com/places/v1/autosuggest?at=<lat>,<lon>&q=` | app_id + app_code hardcoded in the APK | **401** "These credentials do not authorize access" | dead | DEAD - old app_code era | probe |
| Foreca private | `https://pw.foreca.com/gp/data-tz-combined.php?type=1&lon=&lat=&aid=&client=2.3.6&lang=` | `aid` | **DNS does not resolve** | dead host | DEAD | probe |
| BOM Australia | `https://api.weather.bom.gov.au/v1/locations?search=<lat>,<lon>`, `/locations/<id>/forecasts/{daily,3-hourly}`, `/observations` | none | **403** (Akamai, blocks non-AU clients) | BOM terms | DEAD from abroad | probe |
| NWS / weather.gov | `https://api.weather.gov/points/<lat>,<lon>`, `/alerts/active?point=`, `https://forecast.weather.gov/MapClick.php?lat=&lon=&FcstType=digitalJSON` | none | not probed | US public domain | LOW - US only; `MapClick.php` is an undocumented classic | strings |
| MET Norway | `https://api.met.no/weatherapi/locationforecast/{1.9,2.0}/.json` | none | not probed | CC BY 4.0 | already have via Yr | strings |
| SMHI | `https://opendata-download-metfcst.smhi.se/api/category/pmp3g/version/2/geotype/point/lon/<lon>/lat/<lat>/data.json` | none | not probed | CC BY 4.0 | already have | strings |
| OpenWeatherMap pro | `https://pro.openweathermap.org/data/2.5/{weather,forecast/hourly,forecast/daily}` | `appid` | not probed | commercial | already have | strings |
| Aeris / XWeather | `https://api.aerisapi.com/batch?p=<lat>,<lon>&...&requests=/observations,/forecasts,/forecasts?filter=1hr,/alerts` | client_id/secret | not probed | commercial | already have normalizer | strings |
| Dark Sky | `https://api.darksky.net/forecast/` | dead | - | dead | DEAD (residual string only) | strings |
| TimeZoneDB VIP | `https://vip.timezonedb.com/v2/get-time-zone?key=&format=json&by=position&lat=&lng=` | key embedded | **200**, Prague, CET | paid service | LOW - not weather, we do not need it | probe |
| ArcGIS geocoder | `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/{suggest,reverseGeocode,findAddressCandidates}` | none seen | not probed | Esri terms | LOW - we use Nominatim/Photon | strings |
| ipinfo.io | `https://ipinfo.io/json` | none | not probed | free tier | LOW - IP geolocation | strings |
| AirNow, AirVisual/IQAir, BreezoMeter, KECO Korea | marketing links only (`https://airnowapi.org/`, `https://airvisual.com/`, `https://breezometer.com/`, `https://www.keco.or.kr/`) | - | no endpoints in this APK | - | nothing to take | strings |
| Windy map embed | `https://api4.windy.com/assets/libBoot.js`, key in `assets/windyapi.html` | Windy key | asset read | Windy Map Forecast licence | LOW - testing keys return shuffled data, production is paid | asset |

## The app's own backend

There is **no proprietary forecast model**. What looks like "their own source" is branding plus
a remote switch:

- Four self-branded ids exist: `TODAY_WEATHER`, `TODAY_WEATHER_ACCU`, `TODAY_WEATHER_WUNDER`,
  `TODAY_WEATHER_FLEX`. No dedicated data host for them appears anywhere in the DEX; the only
  own hosts are `https://todayweather.co` (appinfo, tutorial), and `stock.` /`stock2.todayweather.co`.
- `https://stock.todayweather.co` and `stock2` answer **200 with an HTML redirect to
  todayweather.co** - they are image/placeholder hosts, not data.
- The pattern is therefore: the app ships the developer's own commercial provider keys and sells
  them as "Today Weather" sources, with `defaultSource` + `force` deciding which one a user gets.
  `TODAY_WEATHER_WUNDER` (Weather Underground) is disabled and redirected to `TODAY_WEATHER_ACCU`,
  so the default today is an AccuWeather feed under their own key.
- `fullSource: {enable: true, active: true}` and `referralCode` suggest the same config file also
  sells the unlocked source list.
- Worth copying as a pattern, not as data: a tiny remote JSON that enables/disables sources and
  can force a replacement without a store update. Our own equivalent is compile-time
  `providers.ts` plus env flags.

## What is worth taking for SmirkPočasí

1. **Météo-France point service** — the Prague sample resolves to Střížkov. All 118 intervals
   between its 119 forecast timestamps are three hours. Rain fields cover six hours and overlap.
   The [optional point benchmark](../benchmark.md#optional-point-forecasts) compares temperature
   and wind with ČHMÚ after authorization. Model independence remains unverified.
2. **WAQI** — Czech stations can duplicate ČHMÚ. The optional world layer on `/ovzdusi` uses
   US AQI with separate labels and a separate legend. See [WAQI usage terms](https://aqicn.org/api/).
3. **`app.weather.gc.ca` as a design reference** - a national service that exposes its own app
   backend keylessly. It says nothing about Czechia, but it is a good example of what a national
   agency backend looks like when it is not behind a key.
4. **The remote source registry** - copy the idea (small JSON, sources + enable flags + forced
   replacement), not the file.

## Dead ends

- `pw.foreca.com` - NXDOMAIN. The private Foreca endpoint this app used is gone.
- HERE Places credentials embedded in the APK - 401, old `app_id`/`app_code` scheme.
- BOM `api.weather.bom.gov.au` - 403 from outside Australia.
- Weatherbit air-quality with the key in this APK - 403, the key does not cover that endpoint.
- Xiaomi `/wtr-v3/weather/all` - needs `appKey` plus a signature; and the geo answer
  (`locationKey: "accu:125566"`) shows the data behind it is AccuWeather anyway.
- AirNow, IQAir/AirVisual, BreezoMeter, KECO: only marketing URLs in this APK, no endpoints.
- `api.darksky.net`: residual string, service dead since 2023.
- No jadx/apktool in this environment; DEX string mining plus `assets/` was enough for endpoints,
  but class-level flow (which source is chosen for which screen) was not recovered.
