# App and version

**The Weather Channel** (`com.weather.Weather`) by **The Weather Company / IBM**, version **10.69.1** (vercode 1069010149). Pulled from Aptoide (store account `appupdater`, 100 000 000 downloads, Aptoide malware verdict `TRUSTED`), pool path `appupdater/com-weather-weather-1069010149-75240582-5377e30b80e5236bdefb0d3dbc855aae.apk`.

- APK `app.apk`, **89 367 886 B**, md5 `5377e30b80e5236bdefb0d3dbc855aae` (equals the hash in the download file name), **sha256 `532ce91c48ffab803d3873aa77452357b9253e006b971880ac5f2fb303f41814`**, `PK` header verified.
- Four DEX files (9.9 / 9.2 / 11.4 / 8.4 MB), Mapbox GL native (`libmapbox-gl.so`), IBM's own map renderer (`libPangeaRenderer2.so`, `libpangea-mapbox.so`), and a Flutter AOT bundle (`libapp.so`, 2.2 MB) whose `AssetManifest.json` is **empty** — Flutter is a leftover, not the client. No `res/xml`, no Cordova/WebView app shell; this is a native app.
- Remote config is **IBM Airlock**, not Firebase: defaults are baked into `res/B0Q.json` (301 KB, all feature flags and URL templates), `res/DKO.json` (the map layer registry), `res/S5Q.json` (CMS/image URL templates), `res/yQJ.json` (module lists), `res/Eb7.json` (392 KB of Airlock rules JS). These five files are exactly the "provider registry hidden outside the DEX" case.
- **95 locales**, including `cs` and `sk` — the app ships a Czech and a Slovak UI, so it carries European data (it is not US-only).
- Work dir outside the repo: `/c/Users/dast/apk-re/the-weather-channel/` (APK, extracted tree `ex/`, `*.strings.txt` dumps, `res_values_default.json`, probe payloads). Probes run 31 Dec 2026, 15:0x–15:4x CET with plain `curl`, no key, no auth bypass, no patching, no account.

**Headline: this app has no keyless weather surface and no European data vendor.** Every product runs through IBM's own global pipeline; the only third-party data partner in the whole build is **Sickweather** (US illness reports), and that endpoint is now dead. Nothing here belongs in the SmirkPocasi merge list.

# Backend and providers

Every `api.weather.com` path — real, invented, v2, v3 — returns the same gateway error before routing: `401 {"code":"CDN-0004","message":"Missing apiKey."}`. Product existence therefore had to be proven statically, from the app's own templates and POJO class names.

| Provider | Endpoint | Auth | Verified (coordinates) | Licence | CZ coverage | Worth adding | Evidence |
|---|---|---|---|---|---|---|---|
| **TWC v3 aggregate ("Sun")** — the app's whole data tier | `GET https://{SUN_SERVER}.weather.com/v3/aggcommon/{productId}` + `geocode`, `language`, `units`, `format`, `apiKey`, `bundleId`, `deviceType` | embedded `apiKey` — REDACTED, `res/values/strings.xml` name `v3_api_key`, 32 hex, prefix `8de2d8b3…` | **401** keyless for Prague 50.08,14.44 and NYC 40.71,-74.01 (`v3/aggcommon/v3-wx-observations-current`) | proprietary TWC; already rejected in `docs/weather-sources.md` | global, incl. CZ (95 locales, `cs`/`sk` strings) | no — data; yes — product names | `classes3/4.dex`: `https://{SUN_SERVER}.weather.com/v3/aggcommon/`, constant `SUN_PROD_SERVER`, `TurboSun` POJOs |
| **TWC raster/static map** | `GET https://api.weather.com/v2/maps/dynamic?geocode={LAT},{LON}&h=&w=&a=0&lod=&product=&language=&apiKey=` | embedded key | **401** keyless both cities | proprietary | global | no (key-locked) | exact template in `classes3.dex` |
| **TWC map tiler stack** | `https://api.weather.com/v2/tiler` (`/data-aggregate`, `/extras/data`), `https://api.weather.com/v3/TileServer` (`tileset`, `productId`, `palette`), `https://api.weather.com/v2/vector-api` (+ `/products`), `https://api.weather.com/v2/boundaries/admins/adm{0,1,2}-v1/{z}/{x}/{y}.pbf?apiKey=` | embedded key | **401** keyless (`v2/vector-api/products`, `v3/TileServer`, boundary tile `4/8/5.pbf`) | proprietary | global (mosaic, not national radar) | no | `classes4.dex` string block; `res/DKO.json`; `res/B0Q.json` `"tiler"`/`"rasterizer"` |
| **TWC tropical** | `GET https://api.weather.com/v2/tropical/…` | embedded key | **401** keyless | proprietary | n/a (no TC reach CZ) | no | `classes3.dex` |
| **TWC content (DSX)** | `https://{DSX_SERVER}.weather.com/cms/v4|v5|v8/…?api={API_KEY}`, `/wxd/v1/TropicalBulletins`, `/util/image/…` | embedded GUID key — REDACTED (`c58dba3f…` in `classes3.dex`, `7db9fe61…` in `res/B0Q.json`) | **retired**: every path returns `200 text/html` `This API is deprecated.` | proprietary | n/a | no | DEX literals + `res/S5Q.json` + probe |
| **Sickweather** (third-party data partner) | `POST https://mobilesvc.sickweather.com/ws/v1.1/submitReport.php` (`sickweatherReportUrl` in remote config) | none | **dead** — host NXDOMAIN; `sickweather.com` itself alive behind Cloudflare | Sickweather ToS, US-centric | none | no | `res/S5Q.json`, `classes3.dex` (`SICKWEATHER_REPORT_URL`) |
| **Bureau of Meteorology** (attribution only) | — | — | n/a | BoM terms | none (AU) | no | `resources.arsc`: "Some data on this app is sourced from the Bureau of Meteorology. Click for here for details." |
| **Mapbox GL** (basemap) | `api.mapbox.com`, `events.mapbox.com`, `pk.eyJ1Ijoid2VhdGhlciIsIm…` (public-style token, REDACTED) | embedded pk token | not probed — vendor asset | Mapbox ToS | n/a | no | `libmapbox-gl.so`, `resources.arsc` |
| **IBM WeatherFX triggers** | `GET https://triggers.wfxtriggers.com/json/?resp_type=json&acctid=<redacted>&current=true&df=1,2,3` (+`&zip=` on the app's older host) | `acctid` from `res/B0Q.json` (REDACTED, `B88…`) | **alive, keyless**: 200 `Improperly formatted request. Please verify your URL parameters…` with NYC `zip=10001` and no `acctid` | IBM proprietary | n/a | no — ad targeting, not weather | `res/B0Q.json` `wfxUrl`; `classes3.dex` `triggers.weather.com/json/?resp_type=json&zip=` |
| **UPSX** (own subscription backend) | `https://upsx.weather.com` (also `stage-`/`dev-`) | account/entitlement | **404** `page not found` at root (live Go service) | proprietary | n/a | no | DEX literals + probe |
| Monitoring/ads (not weather) | `airlytics.airlock.twcmobile.weather.com`, Braze, AppsFlyer, Lotame `crwdcntrl.net`, Taboola, Criteo, Rubicon, Xandr, DoubleClick, ScorecardResearch, Amazon APS/DTB, INFOnline/AGOF (`ioam.de`, `irquest.com`) | several embedded keys, REDACTED | not probed | vendor ToS | n/a | no | DEX + `res/B0Q.json` `apiKeys.PROD` |

Licences: nothing in this APK is reusable. There is no data-sources page, no attribution screen for any weather dataset except the BoM sentence for Australia, and TWC's terms restrict the app to personal use. Classification for every row above: **app-only, proprietary**. The one "free" string is a marketing claim, not a licence: `ForecastWatch, Global and Regional Weather Forecast Accuracy Overview, 2017`.

# The app's own backend

Three tiers, all IBM-owned and all key-gated.

**1. Sun aggregate (`v3/aggcommon`) — the data tier.** A path-per-product GET; the app resolves `SUN_PROD_SERVER` at runtime and appends the v3 `apiKey`. The product IDs are visible as literals in the DEX:

```
v3-wx-observations-current          v3-wx-forecast-hourly-10day
v3-wx-forecast-daily-15day          v3-wx-forecast-daily-15day-cognitiveHealth
v3-wx-forecast-fifteenminute        v3-wx-forecast-tides-daily-3day
v3-wx-conditions-historical-hourly-1day
v3-wx-conditions-historical-dailysummary-30day
v3-wx-flu-historical-1year          v3-wx-globalAirQuality
v3-wx-skiconditions                 v3-insights          v3-location-point
wwir   (warnings, POJO `Wwir`/`WWIRSunRecord`)
nowcast (POJO `NowCastPojo`, field `narrative128Char`)
```

Plus index products as POJOs: `V2idxRunDaypart`, `V2idxMosquitoDaily`, `V2idxDrySkinDaypart`, `PastPollen`/`PollenPartial`, `PastFlu`, `TidalForecast`, `Observation`, `FifteenMinuteForecast` — the complete IBM index catalogue in one place. `v3/location` is the geocoder: `/search?query=`, `/point?geocode=%.2f,%.2f`, `/point?locid=`, `/point?placeid=`.

**2. Map renderer.** Not one tile template but a configurable pair: `"tiler":"http://api.weather.com/v2/tiler"` + `"rasterizer":"http://api.weather.com/v3/TileServer"`, with the layer registry in `res/DKO.json`. 21 layer groups, each declaring an `observed`/`future` raster product pair and the frame window it is valid in — radar is `twcRadarMosaic` + `radarFcst` with `pastThreshold 2`, `futureThreshold 6`, `pastValidity 6`, `futureValidity 15` minutes. Products seen: `twcRadarMosaic`, `radarFcst`, `sensibleWeather1hrFcst`, `satrad`, `sat`, `temp`/`tempFcst`, `feelsLike`/`feelsLikeFcst`, `windSpeed`/`windSpeedFcst`, `dewpoint`/`dewpointFcst`, `uv`/`uvFcst`, `precip24hr`, `precip1hrAccum`, `snow24hr`, `snow1hrCumulativePrecipFcst`, `tempChange`, `rwi`. Severity layers are the radar pair plus a raster **overlay id** (`648` severe alerts, `6030` severe outlook). Point objects — storm cells (`StormCellDetailsPagerAdapter`, hail/tornado index) and lightning — arrive through `/v2/tiler/extras/data` and `/v2/tiler/data-aggregate`, not through a lightning vendor.

**3. Config and commerce.** Airlock serves feature flags plus the URL templates (`res/B0Q.json` is the same document the server sends); Airlytics reports user events (`/eventproxy/track`) with its own `apiKeys.PROD`; `upsx.weather.com` handles subscription entitlement (live, root 404). The old CMS (`dsx.weather.com` + the hardcoded GUID keys) is switched off server-side.

Does it deserve deeper reverse engineering? **No.** The gateway rejects before routing, every product is the already-rejected commercial v3 API, and there is no keyless tier to crawl.

# Worth stealing for SmirkPocasi

1. **The 15-minute forecast product, not its data.** `v3-wx-forecast-fifteenminute` sits between our hourly grid and a radar nowcast: 15-minute buckets *plus* a 128-character narrative (`NowCastPojo.narrative128Char`) that the card renders as one sentence. That is the shape our precipitation card lacks — a numeric frame series with a human sentence generated from the same frames, instead of two unrelated widgets.
2. **The layer-registry schema in `res/DKO.json`.** Each layer is `{type: raster, products: {observed, future}, pastThreshold, futureThreshold, pastValidity, futureValidity}` — thresholds say how far back/forward a product reaches, validity says how long a frame stays usable. It is a clean, data-driven way to describe an animated radar (observed + forecast frames) and to expire stale frames. Copy the schema for our radar/animation config; it costs nothing and removes hardcoded timeline logic.
3. **The dual alert taxonomy.** The app separates `Government Issued Alert` from its own "significant weather" hazards — eight categories: dense fog, extreme cold, extreme heat, heavy rain, heavy snowfall, high wind, ice, thunderstorm (`significant_weather_*` strings). That is exactly the normalisation layer a Czech app needs when ČHMÚ CAP and a proprietary "impact" alert disagree: map official CAP to the government class, and keep derived hazards in a second, visually distinct class.
4. **A negative result that saves the swarm a probe.** A US app with 95 locales, `cs`/`sk` UI and a global radar mosaic still carries **zero** European national data: no DWD, ZAMG, MeteoSwiss, MeteoAlarm, SMHI, FMI, met.no or Met Éireann reference survives a case-insensitive grep of DEX + `resources.arsc` + `assets`. Global reach in a closed app is not evidence of a European upstream. When a future lead claims "European data inside a US app", check for an NMS name, not for a locale list.

# Dead ends

- **Every `api.weather.com` route is key-gated, including invented paths** — `401 CDN-0004 Missing apiKey`. Path validity cannot be probed at all; the gateway answers before routing. Nothing keyless to merge.
- **`dsx.weather.com` is retired** — the server says so itself: every keyless path returns `200 text/html` `This API is deprecated.` (the embedded CMS GUID was not exercised; it is evidence, not a credential). The CMS, the `util/image` pollen maps (`tree_pol`, `grass_pol`, `rag_pol`, `forresp_1280x720.jpg`) and the tropical bulletins feed all die here.
- **`s.w-x.co` survives as a static CDN but is now S3-gated** for the polled assets: `403 AccessDenied` (`pollen_high.gif`). No data there.
- **`i.imwx.com` and `mobilesvc.sickweather.com` are NXDOMAIN** — the legacy image host and the Sickweather submit endpoint are gone. `triggers.weather.com` resolves to Fastly but serves a certificate for another principal (`SEC_E_WRONG_PRINCIPAL`); only the renamed `triggers.wfxtriggers.com` answers, and it is an ad-trigger engine.
- **`weather.com/mobile/android/maps4_2_2/webmaps.html` is 404** — the old WebView map client is gone, weather.com is a Next.js app now. No JS bundle to mine for a keyless tile scheme.
- **No lightning vendor exists in this build.** Lightning is a map layer over `twcRadarMosaic` plus a push-alert channel (`/p/services/followme-lightning/`); there is no Vaisala, GLD360 or Earth Networks string anywhere.
- **No European nowcast or radar partner.** The mosaic is one global `twcRadarMosaic`; TWC ingests national radar internally and resells pixels, so the eastern-Moravia gap (Ostrava 18.26 E, beyond DWD's 17 E zip) cannot be closed from here.
- **Flutter is vestigial** — `libapp.so` has an empty asset manifest and no provider strings; mining it was wasted effort.
- **`assets/api_key.txt` is not a weather credential.** It is a 1026-byte Amazon Appstore `APIKey` JWT (`iss:"Amazon"`, `pkg:"com.weather.Weather"`, `amzn1.application-client…`) for Appstore DRM/IAP. Noted, redacted, irrelevant to data.
- **Embedded secrets found (all redacted, evidence only):** `v3_api_key` (32 hex, `8de2d8b3…`, `res/values/strings.xml`); DSX CMS GUIDs (`c58dba3f…` in `classes3.dex`, `7db9fe61…` in `res/B0Q.json`); Airlock Airlytics `apiKeys.PROD/QAT` in `res/B0Q.json`; Mapbox `pk.eyJ1Ijoid2VhdGhlciIsIm…`; three Google `AIzaSy…` keys; Amazon APS/DTB `appId` `5e7f5106…`; WeatherFX `acctid` `B88…`. None is a data source.
- **Ads and analytics are the bulk of the third-party surface** — Taboola, Criteo, Rubicon, Xandr, DoubleClick, ScorecardResearch, Lotame, Amazon APS, Braze, AppsFlyer, INFOnline/AGOF (German audience measurement, `iam-agof-app.irquest.com`) — and none of it is weather.
