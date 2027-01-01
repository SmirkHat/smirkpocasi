# App and version

**MyRadar Weather Radar** (`com.acmeaom.android.myradar`) by **Acme AtronOmatic LLC**, Orlando, Florida. Version **8.0.0** (vercode 20384), built 2020-02-18 (`assets/crashlytics-build.properties`: `build_id=a824fccb-c1ea-44c6-b2ad-e959e9f4f0f9`, `version_name=8.0.0`, `app_name=MyRadar`). One `classes.dex` (5.6 MB), an Android Wear module (`com.acmeaom.android.wear.RadarImage`), an aviation/airspace module, and a Star Citizen easter egg (`assets/planet_details_filled.json`, `com.acmeaom.android.model.starcitizen.*`, `sc_outposts_*` preference keys).

**This build credits no third-party weather vendor of any kind.** The vendors the parent expected (Baron, Vaisala, DTN, Aeris, Earth Networks, AccuWeather, Meteogroup, UbiMet, Meteoblue, RainViewer) are absent from the DEX, `resources.arsc` and `assets` — case-insensitive grep of the whole extracted tree, with the only `DTN` hits being Base64 inside `META-INF/CERT.SF`. MyRadar runs its own stack.

- Source: Aptoide app id 50366365, uploader account `taylan-soylu` (pool path `taylan-soylu/com-acmeaom-android-myradar-20384-50366365-b751e564195395ffc352d601ce59ac09.apk`) — but the file is signed with MyRadar's own long-lived key, so it is the genuine developer build, not a repack: `Owner: CN=Unknown, OU=Unknown, O=ACME AtronOmatic, L=Orlando, ST=FL, C=US`, serial `4f0ddc71`, valid 2012-01-11 → 2039-05-29, certificate SHA-256 `0E:6D:4F:E8:56:6D:24:E5:3A:D5:BB:5A:0B:9D:3D:47:C5:D7:80:A5:99:96:70:A0:90:24:25:40:5F:04:6E:7B` (SHA1withRSA, 2048-bit).
- APK `app.apk`, 10 306 440 B, md5 `b751e564195395ffc352d601ce59ac09` (matches the Aptoide file name), **sha256 `f673f7df64d3c47d2ae62e99028e59a627290dc93e67bad43482de4b7637647d`**, PK header verified.
- Only build on Aptoide (`apps/search?query=MyRadar` → exactly this one); current 9.x is Play-only, f-droid has nothing (closed source).
- Work dir outside the repo: `/c/Users/dast/apk-re/myradar/` — APK, extracted tree, the two images viewed below (`sr_prague.png`, `sr_prague512.png`, `sr_ostrava.png`, `sr_dc.png`) and every probe payload (`fc_cz.json`, `fc_cz1.json`, `fc_us.json`).
- Method: the APK has a single dex, so its 39 874-entry string table was parsed directly (no jadx needed) plus a printable-string dump of `resources.arsc`; `res/xml` holds only `file_provider_paths.xml` and `prefs_wear.xml`, so **there is no `remote_config_defaults.xml`**, and `assets/` holds no JS — this is a native app, not a WebView or Cordova wrapper. Every endpoint below was probed with plain `curl` on 31 December 2026, 14:36–14:41 UTC, at Prague 50.08,14.44, Ostrava 49.82,18.26 (eastern Moravia), and Washington 38.9,-77.03 / Denver 39.74,-104.99 for the US comparison. No auth bypass, no pinning defeat, no patching, no sign-ups.

# Backend and providers

The complete foreign-host inventory of the APK is 36 domains: ten `acmeaom.com` hosts (nine subdomains plus the apex), `mrsvg.co` as an alias of the same infrastructure (`forecast.acmeaom.com` itself only surfaces at runtime, as the redirect target), Google/Firebase/Crashlytics, and the three US data hosts in the table. That is the entire vendor surface — two keyless worldwide services of MyRadar's own, and everything third-party is American.

| Provider | Endpoint | Auth | Verified (coordinates) | Licence | CZ coverage | Worth adding | Evidence |
|---|---|---|---|---|---|---|---|
| **MyRadar forecast (own)** | `GET https://forecast.acmeaom.com/Forecast?lat={lat}&lon={lon}&unit={0\|1}` — the app calls `https://fc.mrsvg.co/Forecast`, which 301s here | **none** — no key, no header, no signature | VERIFIED — Prague 50.08,14.44: HTTP 200, 6 353 B, `"tz":"Europe/Prague"`, 26 hourly + 4 twelve-hourly + 7 daily steps; Denver 39.74,-104.99: 200, 6 137 B, `"tz":"America/Denver"` | proprietary Acme AtronOmatic; no published terms, no attribution string exists in the app | full, global — any lat/lon, timezone resolved server-side | no (no licence) — see "worth stealing" for the shape | `fc_cz.json`, `fc_us.json`; template `fc.mrsvg.co/Forecast` in DEX |
| **MyRadar radar raster (own)** | `GET https://staticradar.acmeaom.com/?lat={lat}&lng={lng}[&width=&height=]` — note **`lng`**, not `lon`; defaults 256×256, `width`/`height` honoured up to at least 512 | **none** | VERIFIED — Prague: 200 `image/png`, 49 955 B 256×256 (echoes over CZ/AT/DE/PL); 512×512 = 208 003 B; Ostrava 49.82,18.26: 44 808 B 256×256; Washington 38.9,-77.03: 35 417 B (clear) | proprietary; unlabelled product, no watermark, no attribution | full incl. eastern Moravia | cross-check oracle only | `sr_prague.png`, `sr_prague512.png`, `sr_ostrava.png`, `sr_dc.png` |
| **MyRadar airspace alerts (own, NWS-derived)** | `GET http://airspace-cdn.acmeaom.com/live/alerts/geojson`; descriptions at `/alerts/descrip/{id}` | **none** | VERIFIED — 200, 407 161 B `application/json` FeatureCollection; `"tectonic_enabled_phenoms":"FA,FF,FL,MA,SV,SS,TO,TR,HU,WS,…"` (NWS VTEC codes), feature ids like `KABQWSA0005_d14125ea_1` (KABQ = Albuquerque WFO) | underlying NWS text is US public domain; MyRadar's packaging proprietary | none — US warnings only | no | raw payload captured; endpoint string in DEX |
| MyRadar hurricanes (own) | `GET https://cyclones.acmeaom.com/v1/Hurricanes/Current` | none | NOT VERIFIED — 404 `{"error":"not_found","message":"The requested resource does not exist."}`; the JSON-error gateway is alive, the route is retired | proprietary | n/a (no tropical cyclones reach CZ) | no | DEX template + probe |
| MyRadar earthquakes (own proxy) | `GET https://quakes.acmeaom.com/v2/earthquakes/listings/%@/%@` | none | NOT VERIFIED — 404 for `/2/1`, same JSON-error shape; the two path segments are unknown | proprietary | no | no — USGS is free and global | DEX template `https://quakes.acmeaom.com/v2/earthquakes/listings/%@/%@` |
| **Iowa Environmental Mesonet RIDGE** | `GET https://mesonet.agron.iastate.edu/c/tile.py/1.0.0/ridge::USCOMP-N0R-{z}/{x}/{y}.png` | none | NOT VERIFIED — connection timed out after 21 s, then 403 from this network | Iowa State University, free with attribution | none — US NEXRAD composite only | no | template `mesonet.agron.iastate.edu/c/tile.py/1.0.0/ridge::USCOMP-N0R-` in DEX |
| Flightwise (TFRs) | `GET https://flightwise.com/ws/fi2.asmx/FIBStatic` | probably account-bound | DEAD — 410 Gone (`application/problem+json`) | dead | none — US temporary flight restrictions | no | DEX string + probe |
| Google Maps (not weather) | Android Maps key, prefix `AIzaSy`, **redacted**, stored as a bare string in the `resources.arsc` string pool (offset 0x6bb3, between the `…apps.googleusercontent.com` client id and the `4 hours ago` relative-time strings) | embedded key | not probed — Google's asset, out of scope | Google Maps ToS | n/a | no | `resources.arsc` |

No attribution string for weather data exists anywhere in the APK. The only sentence that even looks like one is sample alert copy stored as a UI string: `THE NATIONAL WEATHER SERVICE IN WILMINGTON HAS ISSUED A FLOOD ADVISORY FOR...` — filler text for the warnings card, not a credit line. MyRadar presents all data as its own.

# The app's own backend

Two keyless services, both alive today, both worldwide. They are not a licensed vendor feed we could buy into — they are Acme AtronOmatic's own delivery tier, running on Cloudflare in front of a Sozu gateway (`Sozu-Id`, `cf-cache-status` headers).

**1. Forecast — `https://forecast.acmeaom.com/Forecast`** (the app's `fc.mrsvg.co/Forecast` 301s here):

```
GET /Forecast?lat={lat}&lon={lon}&unit={0|1}
```

`unit` is accepted and **ignored** — `unit=0` and `unit=1` return byte-identical payloads, always Fahrenheit and inHg. Response (6 353 B for Prague):

```json
{"creationTime":"2026-12-31T14:36:36Z",
 "location":{"lon":14.44,"lat":50.08,"tz":"Europe/Prague","tzOffset":3600},
 "forecastInfo":{"model":"DEPRECATED","domain":"DEPRECATED","index":0},
 "analysisInfo":{…"DEPRECATED"…},"precipProbInfo":{…},"historicalInfo":{…},
 "hourly":[{"time":1798725600,"temp":45,"apTemp":39.9,"dewPt":37.6,"rh":75,
            "windDir":219,"windSpd":8.7,"windGust":19,"icon":"shra",
            "pressure":29.51,"vis":"10"}, … 26 steps],
 "twelveHourly":[…4…],
 "twentyFourHourly":[{"startTime":1798671600,"endTime":1798758000,"heading":"Today",
                      "icon":"shra","minTemp":38.4,"maxTemp":46.6,"pcpProb":50}, … 7…]}
```

`icon` is the METAR/TAF vocabulary (`shra`, `nshra`, `novc`, `bkn`, `nsct`), `time` is epoch seconds, cache is `max-age≈1094`. The model fields all read `DEPRECATED` — the producers were stripped when the service was re-fronted, so the upstream model is not disclosed. The payload is otherwise a complete 26-hour + 7-day point forecast for anywhere on Earth, with no key.

**2. Radar raster — `https://staticradar.acmeaom.com/`**:

```
GET /?lat={lat}&lng={lng}          → 256×256 PNG (default)
GET /?lat={lat}&lng={lng}&width=512&height=512  → 512×512 PNG
```

Parameter discovery came from the server's own errors: bare `GET /` → `400 invalid or missing "lat"`, `?lat=50.08&lon=14.44` → `400 invalid or missing "lng"`. `zoom`, `z`, `size` and `time` are silently ignored (identical md5), while `width`/`height` genuinely re-render. Default frame is 256×256, cache `max-age=300` with `Last-Modified` = now. The image is a precipitation mosaic in a green/blue/yellow/white palette over a dark base map that already carries country names, city names and borders — Prague's frame labels Czechia, Germany, Poland, Austria, Slovakia, Hungary, Vienna, Berlin; the 512×512 frame reaches Denmark to Serbia and Montenegro. The only CORS grant on the response is `Access-Control-Allow-Origin: ask-ifr-download.s3.amazonaws.com`, which points at MyRadar's aviation product rather than the weather app.

Both are useful as an **independent second witness for our own radar compositing** (5-minute cadence, no auth, one GET), and neither can be used in the product: there is no licence, no terms page, and no attribution anywhere in the app.

# Worth stealing for SmirkPocasi

1. **A keyless, labelled European radar frame as a QA oracle.** One `GET https://staticradar.acmeaom.com/?lat=50.08&lng=14.44&width=512&height=512` returns a 512×512 precipitation mosaic of Central Europe with country and city labels already burned in. During development this is a free cross-check of our radar layer for **eastern Moravia**, exactly where the DWD zip stops at 17 °E (Ostrava frame verified, 44 808 B). Compare it against our ČHMÚ/IMGW composite when a rain field moves through Ostrava. Use it to debug our renderer and colour scale, never to ship pixels — Acme AtronOmatic's rights are unqualified.
2. **A VTEC phenomenon taxonomy we can borrow as a data structure.** `airspace-cdn.acmeaom.com/live/alerts/geojson` hands out `"tectonic_enabled_phenoms"`, a flat code list (`FA,FF,FL,MA,SV,SS,TO,TR,HU,WS,WC,HZ,BZ,SU,RP,TY,TS,AV,IS,LE,WW,FG,ZF,FW,HT,EH,GL,HW,DU,DS,SQ`) plus GeoJSON features keyed by NWS alert id. We already normalise CAP; this is a ready-made mapping table from VTEC code to hazard class worth diffing against ours — the data itself is US-only.
3. **The single-GET contract shape**, not its contents: one request returns location + timezone + 26 hourly + 4 twelve-hourly + 7 daily, with the daily block carrying `heading` ("Today") and `pcpProb`. It is a tidy template for any point endpoint we expose, and the `"model":"DEPRECATED"` placeholders are a reminder to keep provenance fields populated rather than mutable.
4. **A negative result worth keeping in the ledger.** MyRadar — a radar-first company with its own satellite ground-station network — licenses no Baron/Vaisala/DTN feed in this build and runs its own mosaic, own forecast and own alert packaging. The commercial-radar-vendor lead the swarm hoped for does not exist; when hunting continental radar outside ČHMÚ's reach, the leads are national services and OPERA resellers, not vendor names lifted from US apps.

# Licence

Nothing in this APK grants reuse. There is no `res/raw` terms file, no attribution screen, no `data-sources` page inside the app, and no licence string for any dataset. MyRadar's consumer terms (myradar.com) restrict the app and its data to personal use; the data itself is Acme AtronOmatic's. `fc.mrsvg.co` and `staticradar.acmeaom.com` are likewise undocumented and keyless-by-neglect — classification: **app-only, proprietary, not licensable via the app**. The one genuinely free component, IEM RIDGE, is US-only and unreachable from here anyway.

# Dead ends

- **No vendor credential to redact.** 25 URLs and 36 domains total in the DEX; nothing but `acmeaom.com`, `mrsvg.co`, Google, Firebase, Crashlytics and the US hosts. The only embedded secret in the whole APK is Google's Maps key (prefix `AIzaSy`, `resources.arsc` string pool), which is not a weather source.
- **`rebaseio.com` is a grep artefact** — the string pool actually holds `myradar-becf7.firebaseio.com`, and that Firebase instance is gone: `GET https://myradar-becf7.firebaseio.com/.json` → `423 {"error":"The Firebase database 'myradar-becf7' has been deactivated."}`. So the remote-config that once fed the app's base URLs (`hurricanes_base_url_setting`, `interesting_storm_url_setting`, the `http://%s?lat=%.2f&lon=%.2f&unit=0` template) cannot be recovered.
- **Eight-year-old build.** Aptoide holds only 8.0.0 (Feb 2020). Current MyRadar (9.x) is Play-only, and APKPure/APKMirror return 403 — not chased further. A 2026 build would likely show more vendors than this one does; the vendor question is answered only for this version.
- **Retired own routes.** `cyclones.acmeaom.com/v1/Hurricanes/Current` and `quakes.acmeaom.com/v2/earthquakes/listings/{x}/{y}` both 404 with a uniform `{"error":"not_found"}` — the gateway moved on.
- **IEM RIDGE unreachable** from this network (21 s timeout, then 403 HTML), and it is a US NEXRAD composite in any case.
- **Flightwise TFR feed is dead** (`410 Gone`), and TFRs are a US aviation product.
- **`phototiles.acmeaom.com` and `registration.acmeaom.com`** are bare Azure Function App placeholders; `photos.acmeaom.com` returns an empty 200. Photo/registration services, no weather.
- **`robobunny.com`** sits in the DEX next to the HTTP helpers and resolves to an unrelated personal site — an easter egg or a leftover, not a data host.
- **myradar.com offers no credit list.** `/about` and `/data-sources` both 404; the homepage (1 MB) names no data vendor. The Star Citizen material (`planet_details_filled.json`, `mobiGlas` strings, `sc_outposts_*`) is promotion for a game, not a data source.
