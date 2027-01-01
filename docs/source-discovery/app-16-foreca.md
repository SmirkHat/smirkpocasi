# App and version

**Foreca Weather** (`com.foreca.android.weather`) — the consumer app of **Foreca Oy** (Espoo/Helsinki, Finland). Version **3.1.7** (vercode 59), a 2017-era build (Fabric/Crashlytics, AdMob, `platformBuildVersionCode` 25 = Android 7.1.1). Czech UI included (`cs` is one of its 88 locales; the License Terms dialog ships as `res/raw/tc.html` + `res/raw-fi/tc.html`).

ForecastWatch measured [24-hour precipitation probability](https://forecastwatch.com/wp-content/uploads/ForecastWatch_Global_and_Regional_Weather_Forecast_Accuracy_Overview_2021-2024.pdf#page=10) in 2021–2024. Foreca/Vaisala ranked [first in Europe](https://forecastwatch.com/wp-content/uploads/ForecastWatch_Global_and_Regional_Weather_Forecast_Accuracy_Overview_2021-2024.pdf#page=37) and [second globally](https://forecastwatch.com/wp-content/uploads/ForecastWatch_Global_and_Regional_Weather_Forecast_Accuracy_Overview_2021-2024.pdf#page=28) by first-place points for that category. Hourly accuracy in Czechia needs a separate test.

- Source: Aptoide app id 33936491, store "apps", developer "Foreca Ltd.", listed malware rank TRUSTED. APK `app.apk`, 5 526 467 B, md5 `90a5b31dc50f1f10d1bd6f0890d4a343` (matches the Aptoide file name), **sha256 `02b309b7afc0f2bec559eaeaa5d44a00e8ba8968f5342d32518e27282e83e34a`**, PK header verified.
- Signing cert (Aptoide listing): `CN=Marko Moilanen, OU=Marketing, O=Foreca Ltd, L=Helsinki, ST=Unknown, C=FI` — this is Foreca's own app, not a reskin.
- Work dir (outside the repo): `/c/Users/dast/apk-re/foreca/` — APK, extracted tree, all live probe responses (`hr_prague_*.json`, `hr_helsinki_1.json`, `daily_*.json`, `recent_helsinki.json`, `latest_prague.json`, `search_praha.json`, `teaser.png`, web bundles) and the web pages/bundles used to locate the successor API.
- This is the only Foreca build on Aptoide (`apps/search?query=foreca` returns exactly one `com.foreca.android.weather`); newer versions (5.x/6.x) are Play-Store-only. f-droid has nothing (closed source).

Method: the APK has a single `classes.dex`. All endpoints were extracted with JADX (REA MCP tools) from `com.foreca.android.weather.Config` static fields and the `service.api.http.*` request builders, cross-checked against the DEX string table and decoded resources (`decode_android_resources`: `defaultUnits = metric`, UI strings `rain_probability`, `latest_observations`). No `res/xml/remote_config_defaults.xml` exists; `assets/` holds only `crashlytics-build.properties`; **no key, token or secret of any kind exists in the app** — `aid` is an advertising/analytics device ID and `client` the version name, appended by `GetDailyForecast.execute()` et al. as plain GET query params. Because the app's 2017 host turned out to be dead, the app's own web fallback URL (`m.foreca.com`, present in the DEX) was followed to the current `www.foreca.com` web app, whose webpack bundles hard-code the successor JSON API on `api.foreca.net`. Every endpoint below was **probed live with plain `curl` from this machine on 31 December 2026, 14:07–14:25 UTC** (Prague 50.08,14.44 and Helsinki 60.17,24.94, plus Sušice for CZ-wide proof). No auth bypass, no patching, no sign-ups.

# Backend and providers

The app is a pure Foreca client: one backend, Foreca's own model data, no third-party weather provider anywhere in the DEX (the only foreign hosts are AdMob/DoubleClick, Crashlytics and Google Analytics). The 2017 backend (`pw.foreca.com`) is dead; its exact request shape survives in the code, and Foreca's current consumer web app serves the same product family keylessly from `api.foreca.net`.

| Provider | Endpoint | Auth | Verified (coordinates used) | Licence | CZ coverage | Worth adding | Evidence |
|---|---|---|---|---|---|---|---|
| **Foreca mobile API (2017, app's own)** | `GET http://pw.foreca.com/gp/data-tz-combined.php?type={1 hourly, 2 daily, 3 latest obs, 4 meteogram}&lon={lon}&lat={lat}&lang={iso}&measure={metric}&aid={devid}&client={ver}` (or `l={locationId}` instead of lon/lat); plus `/gp/coord-search.php?lon=&lat=&lang=`, `/gp/search.php?q=`, `/gp/info-tz3.php?`, `/gp/layer2.php?` (map/animation layers) | **none** — no key, no signature, no headers (`HTTPCall.getConnection` sets none) | NOT VERIFIED — host `pw.foreca.com` no longer resolves (NXDOMAIN, confirmed 2026-12-31) | Foreca Oy personal-use terms (below); dead host anyway | full (lat/lon anywhere) in its day | request shape only — the successor API replaces it | `Config.URI_*` static fields + `GetDailyForecast/GetHourlyForecast/GetLatestConditions/GetNearestLocation.execute()` decompiled; DEX strings |
| **Foreca web API (live successor, `api.foreca.net`)** — current conditions | `GET https://api.foreca.net/data/recent/{id}.json` (comma-separated `{id,id,…}` allowed) → `symb, temp, flike, flikeFCA, dewp, rain, rainl, rains, rainp, snowp, windd, winds, snowff, maxwind, rhum, pres, uvi, aqi, windc, vis, cloud, updated` | **none** (CORS `access-control-allow-origin: *`, Express behind Cloudflare, ETag) | VERIFIED — Prague id 103067696 (50.088,14.4208): temp 9 °C, rainp 54, symb d400; Helsinki id 100652282 (Kluuvi 60.1701,24.9482): temp 4 °C, rainp 99, symb n420 | undocumented-but-keyless; Foreca's own consumer web app; see licence note | full — every Czech place resolvable | yes — `rainp`/`snowp` at current time | curl 2026-12-31 14:07Z, `recent_helsinki.json`, probe log |
| Foreca web API — point daily | `GET https://api.foreca.net/data/daily/{id}.json` → 13 days with `tmin, tmax, rain, rainp, snowp, ptype, snowff, rhum, windd, winds, maxwind, uvi, sunhours, sunrise/sunset, daylen, moonrise/moonset/moonup, moonphase, symbtxt, temptxt, daysteps[4×(symb,temp,rain,time)]` | none | VERIFIED — Prague (13 days 2026-12-31…2027-01-12, rainp 76/8…, `daysteps` 07:00/13:00/…/night), Sušice id 103064662 (rainp 96), Helsinki (13 days) | as above | full | yes — 13-day rainp + ptype + daysteps | `daily_prague.json`, `daily_susice.json`, `daily_helsinki.json` |
| Foreca web API — point hourly | `GET https://api.foreca.net/data/hourly/{15m\|1\|3\|6}/{id}.json` (interval path segment **before** the id) → 1 h: **340 steps ≈ 14 days**; 15 m: 12 steps (3-h nowcast); same fields as recent | none | VERIFIED — Prague 340×1h (14:00Z→+14 d), Helsinki 340×1h; 15 m steps 14:30→17:15Z | as above | full | yes — hourly rainp/snowp for 14 days + 15-min rain timing | `hr_prague_1.json` etc. |
| Foreca web API — one-GET compact | `GET https://api.foreca.net/data/latest/{id}.json` → `{location{…}, nowcast{…}, day{…}}` in a single request | none | VERIFIED — Prague (location P.PPLC + nowcast 14:15Z + today's day record) | as above | full | yes — the white-label-style compact shape | `latest_prague.json` |
| Foreca web API — location search/reverse | `GET https://api.foreca.net/locations/search/{query}.json?limit=30&lang={l}`; `GET /locations/{lon},{lat}.json?accuracy={m}` → id, timezone, admin divisions, slug | none | VERIFIED — `search/Praha.json?lang=cs` → "Praha, Česká republika, Hlavní město Praha"; `search/Sušice.json` (diacritics OK); `locations/14.44,50.08.json` → Královské Vinohrady; `24.94,60.17.json` → Kluuvi | as above | full, Czech names | yes — id resolution + multilingual search | `search_praha.json` |
| Foreca radar teaser image | `GET https://map-cf.foreca.net/teaser/map/{light\|dark}/radar/8/{lon}/{lat}/{w}/{h}.png?units=mm&names` | none | VERIFIED — Prague 600×385 PNG (145 KB) with city names | as above | CZ within global coverage | marginal — we already run ČHMÚ radar; global fallback only | `teaser.png` (PNG 600×385) |
| Foreca Weather API (paid, documented) | `GET https://weatherapi.foreca.net/api/v1/{current\|forecast/daily\|forecast/hourly\|forecast/3hourly\|forecast/minutely\|observation/latest\|location}/{location}` | `Authorization: Bearer YOUR_KEY` or `?token=` | NOT VERIFIED — no key; not signed up (rule: no trials) | commercial licence, business.foreca.com/weather-api | full | reference only — the documented, licence-clean route | developer.foreca.com front page (fetch examples) |

Attribution: the app presents data under its own name ("ForecaWeather"); no third-party attribution string exists anywhere in the app — the data is Foreca's own. For our use the only correct attribution is **"Foreca"** (© Foreca Oy).

# The app's own backend

**2017 (analysed APK): `pw.foreca.com/gp/` — plain HTTP, zero auth.** The eight routes and their exact query shape are recovered completely from `Config` + the four `HTTPCall` subclasses:

```
base    = http://pw.foreca.com/gp/
hourly  = data-tz-combined.php?type=1&{Q}
daily   = data-tz-combined.php?type=2&{Q}     latest obs = data-tz-combined.php?type=3&{Q}
meteogr = data-tz-combined.php?type=4&{Q}
Q = (l={locationId} | lon={urlencoded lon}&lat={urlencoded lat})
    &lang={Locale.getLanguage()} &measure={metric|…}   # MeasureUnitHelper, default "metric"
    &aid={analytics device id}   &client={versionName}
coord-search.php?lon=&lat=&lang=…  search.php?q={query}  info-tz3.php?…  layer2.php?…
```

`HTTPCall.getConnection()` opens a bare `HttpURLConnection` — no User-Agent override, no headers, no signing. The `type=1..4` pattern (one PHP route, type-scoped payload, tz-adjusted) is the same design we saw at `tcw.fcawx.net`: a **white-label-shaped single-request feed**. That is evidence Foreca's mobile backend has always been "one GET per product per point", which is exactly what a licensing conversation would buy.

**Today: the host is dead** (`pw.foreca.com` NXDOMAIN; `m.foreca.com`, the app's web fallback `http://m.foreca.com/?src=android&loc=`, now 301s to `www.foreca.com`). But the successor is fully alive and keyless: Foreca's current consumer web app (webpack bundles `main.bundle…js` on `www.foreca.com`) calls **`https://api.foreca.net`**, and the request family is a direct descendant of the 2017 shape:

- `data/latest/{id}.json` = the modern "one GET" (location + nowcast + today's daily record) — same spirit as `data-tz-combined.php?type=…`
- `data/hourly/{interval}/{id}.json` (interval `15m|1|3|6` in the path, **before** the id — the router 400s with `{"error":"interval must be 15m, 1, 3 or 6"}` otherwise, which is how the shape was cracked)
- `data/daily/{id}.json` (13 days) takes no interval. The Prague check with an extra `/1/` returned HTTP 404.
- `data/recent/{ids}.json` (current, multi-id), `data/favorites/{ids}.json` (daily, multi-id)
- `locations/{lon},{lat}.json` = the old `coord-search.php`; `locations/search/{q}.json` = the old `search.php?q=`

Payload for a Czech point (Prague, hourly, 2026-12-31 14:00Z): `{"time":"2026-12-31T14:00Z","symb":"d400","temp":9,"flike":7,"flikeFCA":7,"dewp":5,"rain":0.01,"rainl":0.0325565,"rains":0,"rainp":54,"snowp":1,"windd":201,"winds":3,"maxwind":7,"rhum":75,"pres":998.967,"uvi":0,"aqi":27,"vis":10000,"cloud":"4",…}` — values metric only (all `units=`/`measure=` params are ignored by this API), times in UTC with local `sunrise`/`sunset`, `timezone` from the location record. `symb` is Foreca's own code family (`d`/`n` day/night, first digit cloudiness 0–4, last two digits phenomenon: observed d400 "Overcast", n420 night rain, d430 heavy-rain day); the consumer API exposes no symbol-legend JSON, but `symbtxt` gives the day's plain-text reading (only `lang=en|de|fr`; `cs` returns null there). Daily adds `ptype` (precip type), `sunhours`, `daylen`, full moon set (`moonrise/moonset/moonup/moonphase/moonphaseTitle`), `daysteps` (4 sub-daily steps), `temptxt`.

Fields of interest include **`rainp`, `snowp`, `ptype`**, plus `flikeFCA`, `windc`, `aqi`, `uvi`, `vis`, `sunhours`. There is **no astronomy-style "seeing" index** — the closest are `uvi`, `aqi`, `vis` and the moon block.

# Worth stealing for SmirkPocasi

1. **Hourly precipitation probability.** The Prague sample has 340 hourly steps. The [licensed API](https://developer.foreca.com/docs/point-forecasts) defines hourly `precipProb` for the hour **ending** at the timestamp. SmirkPočasí labels the [start of the hour](../../src/server/benchmark/series.ts). Verify the consumer field `rainp` covers the same interval and precipitation types before interpreting it. With authorized data, compare the consensus with and without Foreca using Brier scores for the same stations, hours and lead times. The [live benchmark](../../src/server/benchmark/config.ts) currently scores six-hour precipitation totals.
2. **The 15-minute nowcast** (`data/hourly/15m/{id}.json`, 12 steps ≈ 3 h). Finer rain-timing granularity than we currently ingest from any forecast source; a model second witness for the radar/gauge rain-timing logic, and cheap to poll (ETag responses, `cf-cache-status: DYNAMIC`).
3. **`data/latest/{id}.json` as the single-GET compact template** — location metadata + nowcast + today in one response, the descendant of the 2017 `data-tz-combined.php` and the sibling of the `tcw.fcawx.net` white-label feed we found earlier. If we ever license Foreca, this is the request shape to ask for; and it is a good design pattern for our own aggregator's point endpoint.
4. **Aux indices we lack per-point**: `aqi` (air quality index), `uvi`, `vis` (visibility, m), `windc`, `flikeFCA`, `sunhours`, and the moon block — all per Czech location, all in the same payloads as 1–3.
5. **`locations/search` with Czech diacritics and `lang=cs` names** (`Praha`, `Česká republika`, `Hlavní město Praha`) — a high-quality multilingual place search that returns ids, admin divisions, timezone and slugs; useful even independent of the forecast data.

# Licence

The app links to no external terms page — it ships the Terms of Use as an embedded resource, `res/raw/tc.html` (per-locale: `res/raw-fi/tc.html`, …), shown in the "ForecaWeather License Terms" dialog (`Dialogs.showTCDialog`). Key passages verbatim:

> "Terms of Use By accessing and/or using of the ForecaWeather Application including any services provided through the ForecaWeather Application (together "Application") You accept these Terms of Use ("TERMS"), which are binding to You. The developer and rights holder of the Application, Foreca Oy (Finnish Business ID 1084243-9) ("Foreca"), reserves the right to change these TERMS at any time by posting the changes here."
>
> "The intellectual property rights (including without limitation trademarks, copyrights and rights to database) relating to the Application and any information, data and materials obtained through the Application are owned by Foreca and its licensors. You are not allowed to alter, modify, remove, copy, publish or transfer any items embodying the intellectual property rights (including without limitation logos, pictures or data). You may use the Application for limited personal use only. All other rights than those expressly granted herein are reserved by Foreca."
>
> "FORECA MAKES NO WARRANTIES (EXPRESS OR IMPLIED) OR REPRESENTATIONS WITH RESPECT TO THE APPLICATION OR ANY INFORMATION, MATERIALS OR DATA RELATED THERETO. IN NO EVENT WILL FORECA BE LIABLE TO YOU OR TO ANY THIRD PARTY FOR ANY DIRECT, INDIRECT, INCIDENTAL, CONSEQUENTIAL, SPECIAL, PUNITIVE OR EXEMPLARY DAMAGES."
>
> "By using the Application you consent to Foreca using your location data, which reveals where you currently are."

So: the keyless `api.foreca.net` endpoints are **undocumented-but-keyless, personal-use in spirit (web-app-only)**; no embedded key exists anywhere (nothing to redact — `aid`/`client` are device/version identifiers, not credentials). Commercial use of Foreca data goes through their paid, documented **Weather API** at `https://weatherapi.foreca.net/api/v1/…` (`Authorization: Bearer YOUR_KEY`, `forecast/minutely`, `observation/latest`, weather maps; docs on `developer.foreca.com`, sales via `business.foreca.com/weather-api`). Classification for the consensus: Foreca is a licensing conversation, not a scrape.

# Dead ends

- **`pw.foreca.com` is gone.** NXDOMAIN on this machine (2026-12-31); the app's own backend as shipped cannot be probed. Everything above about it comes from static analysis only.
- **No newer APK obtainable.** Aptoide carries only 3.1.7 (2017); Play-Store-only newer builds would need scraping we did not attempt (Cloudflare rule). The live successor API was reconstructed from Foreca's own web app instead.
- **No station observations on the consumer API.** `data/obs|observations|obs/…` → 404; `data/latest` and `data/recent` are model/nowcast values ("LATEST OBSERVATIONS" in the 2017 UI named type=3, but the live payload is nowcast, not a station reading). Foreca's measured-station feed is a paid-API feature (`/api/v1/observation/latest/…`) we could not verify without a key.
- **Units and text are limited.** All data endpoints return metric regardless of `units=`/`measure=` params; `symbtxt`/`temptxt` exist only for `lang=en|de|fr` (any other value, incl. `cs`, nulls the text fields — numeric fields unaffected). No symbol-legend JSON in the consumer API (only the app's drawable mapping and the paid API's docs).
- **`data/*` reject raw coordinates** (`data/daily/14.44,50.08.json` → `{"error":"Unknown location id …"}`); the two-step id resolution via `locations/{lon},{lat}.json` is mandatory.
- **No minute-by-minute nowcast** on the consumer API (15 m is the finest); `forecast/minutely` exists only on the paid Bearer API.
- **No secrets at all** — no `remote_config_defaults.xml`, no provider keys in DEX/resources/assets, nothing to redact. The one "keyish" string family (`aid`) is an ad device ID; the 2017 app already leaked nothing.
