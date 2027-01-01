# Weather & Radar (WetterOnline) — APK provider survey

## App and version

| | |
| --- | --- |
| Name | Weather & Radar UK/Ireland: Storm & Rainfall Radar (WetterOnline's own app, international edition) |
| Package | `de.wetteronline.wetterapp` |
| Version | 2020.21.2 (versionCode 2020212) |
| Source | Aptoide (`pool.apk.aptoide.com/milan-topinka/…`, md5 `a18b35aeb5e8e4ab6d74197944901fed` in the filename matched the download) |
| Size | 23 620 190 bytes |
| SHA-256 | `8e2d1039fed862112574586f1c5b79e01563ebd66a9b2311ffacbd4f62164df0` |

Method: the APK is R8-obfuscated and Retrofit annotations are renamed (`@GET` →
`Lc0/g0/e;`, `@Query` → `Lc0/g0/q;`, `@Path` → `Lc0/g0/p;`), so endpoint paths were
recovered by parsing the DEX annotation sections directly (method + parameter
annotations of every `f.a.a.*`/`de.wetteronline.*` class), cross-checked with a
const-string/static-value xref scan, then every candidate host/path was probed live
with plain `curl` from this machine. The remote config (`res/xml/remote_config_defaults.xml`,
binary AXML) and the radar WebView app served by `radar.wo-cloud.com` were also read.

## Backend and providers

The app has **no third-party weather vendor at all** — no MeteoGroup, no DWD, no
Foreca, no AccuWeather (nothing outside ads/analytics SDKs: AppsFlyer, Criteo, Facebook,
Google Ads, Amazon DTB, Huawei HMS, Sourcepoint, IOAM). Every weather byte comes from
WetterOnline's own backend under `wetteronline.de` / `wo-cloud.com`. The DEX carries
no attribution string for any external data source. So this is a one-provider app:
an agency running its own models and its own radar composite, served from its own
cloud (AWS, eu-central-1 per response headers).

| Provider | Endpoint | Auth | Verified (coordinates used) | Licence | CZ coverage | Worth adding | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WO rendered snippet (tiles) | `https://tiles.wo-cloud.com/snippet?width=&height=&latitude=&longitude=&layergroup=<RegenRadar\|WetterRadar\|Temperature\|Gust>&geoonly=&updateHint=&format=webp` | **none — keyless** | **Yes** — Prague 50.08,14.44; Brno 49.195,16.607; Munich 48.137,11.575; Dresden 51.05,13.74 (HTTP 200, `image/webp`, decodable 480×480 raster; `X-Wo-Time: …14:20:00.000Z` when probed at 14:22:45) | proprietary WetterOnline (undocumented-but-keyless; a licensing conversation, not a scrape-right) | yes — Brno/Prague answered with fresh frames | **yes** | `Lc0/g0/q` params `width,height,latitude,longitude,layergroup,geoonly,temperatureunit,format` on `f.a.b.t.a`, base `https://tiles%s.wo-cloud.com` (prod: no suffix) from `ApiModuleKt$apiModule$1$17`; live probes |
| WO snippet metadata | `https://tiles.wo-cloud.com/snippet-metadata?width=&height=&latitude=&longitude=&layergroup=&geoonly=&temperatureunit=&format=webp` (width/height ≥ 20) | none — keyless | Yes — Prague (returns `imageUrl` + `geoCenter`) | proprietary | yes | yes (widget flow) | same Retrofit interface; live probe 200 JSON |
| WO nowcast (5-min precipitation timeline) | `GET https://api-app.wo-cloud.com/weather/nowcast/{version}?latitude=&longitude=&altitude=&language=&timeformat=&timezone=&windunit=` (`windunit` ∈ ms/kmh/kn/bft/mph) | embedded Basic credential (AES-encrypted in DEX) | **No** — 401 Unauthorized (`WWW-Authenticate: Basic`) | proprietary | presumed yes | yes — request shape documented | `f.a.b.w.m` `@GET('/weather/nowcast/{version}')` + `@Path version`, `@Query latitude,longitude,altitude,language,timeformat,timezone,windunit`; base override `ApiModuleKt$apiModule$1$8` |
| WO weather forecast | `GET https://api-app.wetteronline.de/app/weather/forecast?latitude=&longitude=&altitude=&timezone=&av=1&mv=1` (same params for `hourcast`, `aqi`, `water`) | embedded Basic credential | No — 401 | proprietary | yes (app is localized cs, CZ in country map) | licensing talk only | `f.a.b.w.l` annotations; default base `f.a.a.h0.a.b()` → `https://api-app.wetteronline.de/` |
| WO warnings | `GET https://api-app.wo-cloud.com/warnings/{version}?latitude=&longitude=&altitude=&language=&timezone=&timeformat=&windunit=` and `warnings/maps/{version}/data?map_id=&timezone=` | embedded Basic credential | No — 401 | proprietary | likely (CZ is core market) | licensing talk only | `f.a.b.v.b` annotations; base `ApiModuleKt$apiModule$1$10` |
| WO radar config (2021 native radar) | `GET …/app/radar/config?resolution=&av=1&mv=1` | embedded Basic credential | No — 401 | proprietary | yes | no (WebView replaced it) | `f.a.b.o.f` annotations + default radar-map JSON baked in DEX (Europe 33.5–62 N, −11–35 E, 13800×11400, tiles 256 px, 5-min and 15-min Europe periods) |
| WO search/geocoder | `…/search?name=&lang=&region=&area=&format=&av=&mv=` (also `lat/lon/range` reverse variant, `geoObjectKey` detail, `autosuggest`) | embedded Basic credential | No — 401 | proprietary | yes | no | `f.a.b.q.b` annotations; remote-config default `reverse_geocoders = wetteronline,google` |
| WO pollen/ski/news/teasers | `app/pollen/overview|content`, `app/ski/overview|content`, `app/news/overview`, `app/topnews/overview` (`av`,`mv`), `content/app/wo-home-teaser`, `content/app/in-app-purchase-teaser?language=&region=` | embedded Basic credential | No — 401 | proprietary | pollen yes | no | `f.a.b.x.f`, `f.a.b.p.b`, `f.a.b.n.a/c`, `f.a.b.r.b` annotations |
| WO WebRadar (current radar app) | `https://radar.wo-cloud.com/android/index.html` + chunks; data via `${apiBaseUrl}/live?channels=…` (SSE) and service-worker tiles; config in `assets/applications/android/start-config.js` | start-config behind S3 ACL (403 to plain curl) | Partially — SPA shell and all JS chunks fetched openly | proprietary | yes (radar covers CZ) | maybe (live SSE shape) | `WeatherRadarModelImpl.b()` → `https://radar(-dev|-stage)?.wo-cloud.com/android/index.html`; live fetch of the SPA; `EventSource` in chunk JS |
| WO static maps | `https://st.wetteronline.de/images/wmaps/topo_bg_wr_1150.png` (Europe radar basemap), `topo_bg_wrglobal_G2880.png` (global) | none | Yes — 200 PNG | proprietary | yes (Europe map) | no (basemap art) | radar-map config JSON in `classes.dex`; live fetch 200 |
| Legacy radar metadata | `https://%s%s.wetteronline.de/metadata?wrextent=europe&bev=3&av=1` (`bev` = backend version 3, `av` = app version) | none | **Dead today** — returns the website SPA HTML, not JSON | proprietary | was yes | no | `WetterradarApiImpl.b()`; live probes on www/app/api/radar/m subdomains |
| aws api (unknown role) | `https://api.wo-cloud.com/app/weather/forecast…` | API Gateway token | No — 403 `MissingAuthenticationTokenException` | proprietary | ? | no | `f.a.a.h0.a.d()`; live probe |

The embedded Basic credentials: three AES-encrypted blobs (one per host regex
`api.*\.wetteronline\.de`, `api-app.*\.wo-cloud\.com`, and a third for URLs containing
`mtpm`), held in classes `f.a.b.a`, `f.a.b.c`, `f.a.b.g`, decrypted at runtime with two
AES keys derived from further base64 blobs (class `f.a.b.d`). Not decrypted, not
reproduced here — location and mechanism only. `av`/`mv` are app/model version params
("1"/"1" baked in), and every request's query is re-sorted alphabetically by
`SortQueryAlphabeticallyInterceptor`.

## The app's own backend

This is the interesting case: the app's own backend IS the product. WetterOnline runs a
vertical stack on `wo-cloud.com` (AWS eu-central-1, CloudFront) plus `api-app.wetteronline.de`:

1. **Signed-in JSON API** (Retrofit, R8-hardened): forecast/hourcast/aqi/water, nowcast,
   warnings, pollen, ski, news, geocoder, member/login — all behind per-host Basic
   credentials embedded AES-encrypted in the DEX. A plain curl gets 401; the request
   shapes above are exact, taken from the annotations.
2. **Rendering service** `tiles.wo-cloud.com`: a **keyless** image renderer — give it a
   lat/lon, size and layergroup and it returns a server-rendered WebP of the radar
   (rain, weather composite, temperature, gust) centered on that point. The widget
   flow is `snippet-metadata` (JSON with `imageUrl`, `geoCenter`, `size`) → `snippet`
   (WebP). Freshness: `X-Wo-Time` header carries the frame's timestamp (observed ~2.5 min
   old at fetch; `Cache-Control: max-age=150,s-maxage=15`); the app's own radar UI has
   `segmented_group_current_europe_5min` and `…_15min` products, so the underlying
   Europe radar — which covers Czechia — runs on a 5-minute cycle. The response also
   advertises an `X-Rain` header (rain flag for the point) and `X-WO-Missinglayers`.
3. **WebRadar**: a versioned Angular/WebView radar app (`/android/index.html`) whose
   data plane is an SSE stream `${apiBaseUrl}/live?channels=…` plus service-worker tile
   caching, configured by an S3-ACL-protected `start-config.js` the native shell
   requests (403 to us — app-only).

## Worth stealing for SmirkPocasi

- **`tiles.wo-cloud.com/snippet` (keyless, verified for Prague and Brno):** a
  per-location rendered radar/temperature/gust WebP with a 5-minute timestamp and an
  `X-Rain` point flag. Smallest usable shape:
  `https://tiles.wo-cloud.com/snippet?width=480&height=480&latitude=50.08&longitude=14.44&layergroup=RegenRadar&geoonly=false&format=webp`.
  Not a tile pyramid — but it is a second commercial witness for "is it raining in
  Brno right now" at a 5-minute cadence, something we have from no commercial vendor.
  Needs a licence conversation before production use; it is undocumented-but-keyless.
- **The nowcast API contract** (`/weather/nowcast/{version}?latitude&longitude&altitude&language&timeformat&timezone&windunit`):
  the exact parameter list for a licensing inquiry with WetterOnline's B2B desk —
  their answer to RainViewer-style minute-by-minute precipitation is a server-side
  nowcast endpoint, versioned in the path.
- **The widget two-step** (`snippet-metadata` → `snippet`): a clean pattern for
  serving location-anchored radar thumbnails with metadata (offset, geoCenter,
  updateHint) — worth copying as an API design even if we render our own tiles.
- **`X-Wo-Time` + `Cache-Control: max-age=150,s-maxage=15`:** stamp every radar
  response with the frame time and let edge caches hold it half a cycle — the right
  caching shape for our ČHMÚ radar mirror.
- **Their warning maps API** (`warnings/maps/{version}/data?map_id=…`): per-map warning
  payloads, the same granularity as our CAP work — a model for a map-indexed alert
  feed if we ever expose one.

## Dead ends

- **Basic credentials are AES-encrypted** in the DEX (classes `f.a.b.a/c/g`, keys
  obfuscated). Per the swarm rules I did not decrypt or use them — so forecast,
  nowcast, warnings, pollen and geocoder endpoints stay "app-only" (401 for us).
- **`api.wo-cloud.com`** is an AWS API Gateway that answers 403
  `MissingAuthenticationTokenException` — no keyless surface.
- **`start-config.js`** for the current WebRadar sits behind an S3 ACL (403 via curl);
  the SSE channel list and tile paths of the 2025 radar remain unverified.
- **`https://www.wetteronline.de/metadata`** (the 2021 native radar's config endpoint)
  now falls through to the website SPA — a 200 of HTML, useless as JSON.
- **`layergroup=Lightning`** on `/snippet` returns 400 — it needs an extra parameter
  (likely a time window) I could not recover from the 2021 code.
- The Aptoide build is a 2021 version (the newest available there); the endpoint
  inventory is four years old, but the keyless snippet surface was re-verified live
  against today's backend.
- Strings hinting at a per-tile signature exist (`app/radar/image?av&mv&name&resolution`
  with sorted-query signing), but that endpoint lives behind the same Basic auth.
