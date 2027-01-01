# App and version

**meteoblue – "Weather forecast & live radar"**, publisher meteoblue AG (Basel, CH). Package `com.meteoblue.droid`.

Two builds were analysed (work dir outside the repo: `/c/Users/dast/apk-re/meteoblue/`):

- **Cirrus uncinus 59** (vercode 59, the 2017-era Xamarin/.NET build; the only one Aptoide serves): `meteoblue.apk`, sha256 `5bca31f6bbf5bb27c1f9dce0f6a252a251b105d3959e2ae1532c840fc0050ff8`, md5 `a258e6aa1d45ca1a89f2f55cc9d8219e` (matches the hash embedded in the Aptoide file name). Signed by the genuine meteoblue cert. Code lives in `assemblies/Meteoblue.dll` (core) + `Meteoblue.Droid.dll` (UI); the DEX is mostly Mono runtime.
- **Cirrus Uncinus 3.1.8** (current Kotlin/Compose + MapLibre build, obtained as a split XAPK via `apk.cafe` → `filesincloud` mirror; APKPure/APKMirror 403 to curl): bundle `m31.zip` sha256 `5bd63d660126fe7fd01f63685f3670747a333446280fe4d9281982c62f6122`, base APK `meteoblue-Cirrus_Uncinus_3.1.8.apk` sha256 `cd035441b2d4897db7e482c67ac3564c924e6b69`.

Method: no jadx on this machine. DEX string pools (MUTF-8 regex + keyword context dumps), a custom .NET `#US`-heap parser (exact string-literal boundaries), `resources.arsc` string-pool mining, and plain-curl probes (Prague 50.08,14.44 and Basel 47.5596,7.5886) on 31 December 2026. No auth bypass; the one embedded credential found (2017 build) is reported redacted.

# Backend and providers

meteoblue is a **single-provider app**: there is no third-party forecast source in either build. The only non-meteoblue data source is Windy's webcams API in the modern build. All meteoblue hosts answer plain curl with a Cloudflare challenge (403 `Just a moment...`), so **nothing below is usable from our server side** – the table is a map of what the app itself calls.

| Provider | Endpoint | Auth | Verified (coords used) | Licence | CZ coverage | Worth adding | Evidence |
|---|---|---|---|---|---|---|---|
| meteoblue multimodel meteogram (image) | `GET https://my.meteoblue.com/images/meteogram_multimodel?…` (+ `/images/meteogram`, `/images/meteogram_14day`) | app backend (key not in APK) | BLOCKED – CF 403 for curl, Prague + Basel | proprietary © meteoblue AG | full (global) | NO – keyed + CF | DEX strings ×3 in 3.1.8 |
| meteoblue JSON packages API | `GET https://my.meteoblue.com/packages/<name>?…` | documented **apikey** (paid; not embedded in 3.1.8) | BLOCKED – CF 403 (earlier agent saw 403 without apikey; consistent) | commercial per-call | full | NO unless we ever buy a key | DEX string; documented API |
| meteoblue official warnings | `GET https://my.meteoblue.com/warnings/list/<location>` | app backend | BLOCKED – CF 403 | proprietary | CZ: meteoblue redistributes official warnings incl. CHMI | NO (we have CHMI CAP directly) | DEX string; `ApiWeatherWarning`, `ApiOfficialWarning` models |
| meteoblue server time | `GET https://api.meteoblue.com/utilities/servertime` | none visible | BLOCKED – CF 403 | n/a | n/a | NO | DEX string + `ServerTimestamp` adapter |
| meteoblue terrain basemap | `https://maptiles.meteoblue.com/styles/terrain-…` (MapLibre style + vector tiles) | none visible | BLOCKED – CF 403 | proprietary tiles | full | NO | DEX string; `libmaplibre.so` in config.arm64 |
| Windy webcams | `GET https://api.windy.com/webcams/api/v3/…` (`WindyWebcams`, `WindyWebcamImage/Info/Location/PlayerURL` models) | Windy API key (**not in the APK** – runtime/remote-config) | host reachable: 404 without valid path/key, Prague | Windy terms, key required | yes, CZ webcams exist | MAYBE – if we ever get a Windy key; keys are free for webcams | DEX string + Moshi adapters |
| meteoblue geocoder (2017 build) | `GET https://www.meteoblue.com/server/search/query3?query=<name>&itemsPerPage=<n>&coord=<lat,lon>` | none (website search) | BLOCKED – CF 403 (Prague, Basel) | proprietary | full | NO – CF | `Meteoblue.dll` #US: `query`, `itemsPerPage`, `coord`, response keys `city`, `iso2` |
| meteoblue radar/satellite tiles (2017 build) | `GET https://www.meteoblue.com/{lang}/weather/forecast/tiledmap/{z/x/y}?type=radar` (also `?type=satellite`, `/weather/forecast/webmap/{…}`) | none | BLOCKED – CF 403 | proprietary | full | NO – CF; we have EUMETSAT/Radarbox equivalents | `Meteoblue.dll` #US ×3 |
| meteoblue content site | `https://content.meteoblue.com/en/help/weather-variables`, `/en/legal/terms-conditions`, `/en/legal/privacy` | none | BLOCKED – CF 403 (one request slipped through to a genuine 404 page) | n/a | n/a | NO | DEX strings in both builds |

# The app's own backend

**There is one, and it is app-signed – but it is useless to us as a keyless source.**

2017 build (`Meteoblue.dll`, exact literals from the .NET `#US` heap):
- URL shape: `string.Format("https://my.meteoblue.com{0}&sig={1}", path, sig)` where `path = string.Format("/{0}/{1}?{2}", feed, package, query)`; the query is built with `{0}&secret={1}`.
- Query params found: `lat`, `lon`, `asl`, `tz`, `lang`, `ts`, `format=json`, `timeformat`, `apikey`, `secret`, `fcstlength` (value `144` = 6 days hourly), plus `radius`/`period`/`date` for the where2go product.
- Product names on that host: `meteogram_web`, `meteogram_14day`, **`meteogram_multiSimple`** (the 2017 name for the multimodel meteogram), `pictoweb_json`, `where2go_json`, and a `feed` param (`feed_pictoweb_json`).
- Auth: `apikey` + `secret` + `sig` where sig is MD5 (`ComputeMD5Hash` is a real method in the DLL). The secret is embedded **obfuscated**: a 13-char alphanumeric literal in the `#US` heap at offset `0x7c0a` plus four 2-char fragments reordered at runtime by a `{3}{1}{2}{0}` format string. **REDACTED** (`ju8r3…`) – and in any case a 2017 mobile key, long stale; not a credential for us.
- Pictocodes: `01_sunny` … `08_snow`, `night_*` variants, `dust_concentration` – meteoblue's own 1–8 icon index, richer than most.

Modern build (3.1.8):
- The meteograms are **server-rendered images**: `my.meteoblue.com/images/meteogram`, `/images/meteogram_14day`, `/images/meteogram_multimodel` – the app downloads a PNG, it does not plot JSON itself.
- The JSON comes from the documented keyed `my.meteoblue.com/packages/` API. **No apikey and no signing secret appear anywhere in the DEX, resources, assets or config splits** – the key must arrive at runtime (remote config/first-launch handshake).
- `api.meteoblue.com/utilities/servertime` (clock sync), `my.meteoblue.com/warnings/list/` (official warnings per saved location), `maptiles.meteoblue.com` (own MapLibre terrain basemap) and the Windy webcams API are the only other network calls.
- What the multimodel product actually contains, per a full response fixture embedded in the DEX (test data for the meteogram renderer): hourly arrays for `temperature`, `windspeed`, `winddirection`, `gust`, `precipitation`, `precipitation_probability`, `snowfraction`, `cape`, `liftedindex`, `uvindex`, `visibility`, `skintemperature`, `evapotranspiration`, `referenceevapotranspiration_fao`, `ghi_total`, `sunshinetime`, `relativehumidity`, `dewpointtemperature`, `sealevelpressure`, cloud layers (`lowclouds/midclouds/highclouds/hiclouds`), moon/sun times, `pictocode*`, `isdaylight` – and the unique multimodel fields **`temperature_spread`, `precipitation_spread`, `windspeed_spread`, `totalcloudcover_spread`, `predictability` (percent) and `predictability_class` (1–5)**, plus daily `_min/_max/_mean` aggregates and UI colour arrays.
- Not present in either build: soil moisture profiles, 90 m wind, the `seeing` index. Those are website/pro-API products, not app products.

# Worth stealing for SmirkPocasi

Ranked, and none of it requires touching meteoblue's servers:

1. **The multimodel-spread data model.** Four `*_spread` arrays + `predictability` (%) + `predictability_class` (1–5) is a complete, battle-tested schema for showing ensemble uncertainty. We already merge ~57 providers; computing spread + predictability class from our own model set (AROME/ICON/GFS/ECMWF via Open-Meteo) gives the same UX with zero licensing risk. Their colour bands for spread/predictability are in the fixture too.
2. **Server-rendered meteogram PNGs.** The `my.meteoblue.com/images/meteogram*` pattern (one GET → a ready PNG for a location) is ideal for e-mail digests, OG images and widgets where client-side charting is impractical. We can render our own with the same URL shape (`/images/meteogram_multimodel?lat=&lon=`).
3. **Agrometeorology field naming** for a future "farmers" panel: `skintemperature`, `evapotranspiration`, `referenceevapotranspiration_fao` map 1:1 onto Open-Meteo soil variables and ET₀ inputs.
4. **where2go** – a "where to go this weekend" search (params `radius`, `period`, `date` over a set of cities) is a cheap, data-light feature differentiator for a travel-leaning weather site.
5. **The 1–8 pictocode index with night/dust variants** as a compact storage encoding for icons across our providers.

# Dead ends

- **Cloudflare on every meteoblue host** (`www`, `my`, `api`, `content`, `static`, `maptiles`): plain curl gets a 403 challenge for both Prague and Basel coordinates. Nothing keyless to harvest.
- **The 2017 embedded apikey/secret/sig scheme** is dead anyway (stale key, MD5-signed, and off-limits per our rules).
- **No embedded key in 3.1.8** – the modern app gets its credentials at runtime, so no static leak to analyse.
- **Soil/90 m wind/seeing**: not in the app; those remain paywalled in the web API.
- **Windy webcams key** is not in the APK; the API needs a key.
- **Aptoide only has the 2017 build**; the modern XAPK came via an ad-farm mirror (apk.cafe), which worked but is not a trustworthy long-term source.
