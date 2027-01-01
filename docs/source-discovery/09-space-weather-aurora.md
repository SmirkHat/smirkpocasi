# Scope

SmirkPočasí currently reads exactly one space-weather number: the planetary K index from
`services.swpc.noaa.gov/products/noaa-planetary-k-index.json`, rendered as a "Polární záře" cell
when `Kp >= 4`. This round asked what else exists in that corner: the upstream physics (solar wind
speed, Bz, dynamic pressure), the ring-current indices (Dst, SYM-H), the solar side (X-ray flux,
flare classes, proton events, sunspot numbers), the official SWPC warning and scale products
(G1–G5 / R1–R5 / S1–S5), the OVATION aurora grid and the 3-day / 27-day outlooks — plus the
non-US space-weather institutes (GFZ Potsdam, FMI, SIDC, BGS, Tromsø, AuroraWatch UK,
Aurorasaurus, ESA's European portal). Everything was probed from this machine on
31 December 2026 with `curl -m 25`, and every claim below is marked VERIFIED (I saw the
response, the status and the payload) or DOCS-ONLY. The honest headline is at the bottom:
for a Czech weather app at 50 °N, most of this is scenery, and four tiny SWPC files are the
whole useful content.

## Sources

| Source | Data | Endpoint pattern | Auth | CORS | Licence | Attribution | CZ coverage | Cadence/resolution | Verified | Priority | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **NOAA SWPC — solar wind summary** | `bt`, `bz_gsm`, `time_tag` | `https://services.swpc.noaa.gov/products/summary/solar-wind-mag-field.json` | none | `ACAO: *` | US Gov public domain (17 USC 105) | `Data: NOAA SWPC` | planetary, applies to CZ | 1 min, `Cache-Control: max-age=60` | **VERIFIED** — 200, `application/json`, **61 bytes**, `[{"bt":6,"bz_gsm":-4,"time_tag":"2026-12-31T13:27:00Z"}]` | **HIGH** | The single most useful missing number. Bz south of −10 nT is what actually precedes an aurora, with roughly 30–60 min of warning. 61 bytes. |
| **NOAA SWPC — solar wind speed** | speed, density, temperature | `https://services.swpc.noaa.gov/products/summary/solar-wind-speed.json` | none | `ACAO: *` | public domain | `Data: NOAA SWPC` | planetary | 1 min | DOCS-ONLY — listed in the `/products/summary/` directory index, payload not fetched | HIGH | Pair with Bz: "500 km/s and Bz −12" is the aurora signature; neither alone means much. |
| **NOAA SWPC — RTSW 1-min mag** | full GSM/GSE vector, `bt`, `bz_gsm`, `theta_gsm`, `phi_gsm` | `https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json` | none | `ACAO: *` | public domain | `Data: NOAA SWPC` | planetary | 1 min | **VERIFIED** — 200, 1.7 MB, `[{"time_tag":"2026-12-31T13:25:00","active":true,"source":"SOLAR1","bt":6.42,"bz_gsm":…}]` | MEDIUM | Only if you want a 60-min Bz sparkline. The summary file above gives the same number for 28 000× less bandwidth. |
| **NOAA SWPC — RTSW 1-min plasma** | speed, density, temperature | `https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json` | none | `ACAO: *` | public domain | `Data: NOAA SWPC` | planetary | 1 min | DOCS-ONLY — present in `/json/rtsw/` index | MEDIUM | Sparkline only. |
| **NOAA SWPC — Dst (Kyoto, hourly)** | `time_tag`, `dst` in nT | `https://services.swpc.noaa.gov/products/kyoto-dst.json` | none | `ACAO: *` | public domain (SWPC mirror of WDC Kyoto) | `Data: NOAA SWPC / WDC Kyoto` | planetary | 1 h, ~7 days of history | **VERIFIED** — 200, 7 457 bytes, `[{"time_tag":"2026-12-24T14:00:00","dst":-33},…]` | MEDIUM | The cleanest ring-current integral. Better than Kp for "how deep is this storm". |
| **NOAA SWPC — geospace Dst 1 h** | `dst` (float, `-2.24e+001` format) | `https://services.swpc.noaa.gov/json/geospace/geospace_dst_1_hour.json` | none | `ACAO: *` | public domain | `Data: NOAA SWPC` | planetary | ~1 min samples, 1 h window | **VERIFIED** — 200, 4 219 bytes | LOW | Redundant with `kyoto-dst.json` and returns exponent-notation floats that need `Number()` care. |
| **NOAA SWPC — R/S/G scales** | today + 3 forecast days, each with scale value, text, minor/major probability | `https://services.swpc.noaa.gov/products/noaa-scales.json` | none | `ACAO: *` | public domain | `Data: NOAA SWPC` | planetary | updated ~8×/day | **VERIFIED** — 200, 1 097 bytes, `{"0":{"DateStamp":"2026-12-31","R":{"Scale":"0","Text":"none"},"S":{…},"G":{…}},"1":{…}}` | **HIGH** | The only official, machine-readable "radio blackout / radiation storm / geomagnetic storm" verdict. Keys are day offsets `"0".."3"`, not a list — parse accordingly. |
| **NOAA SWPC — alerts feed** | full text of every watch / warning / alert, incl. `WARK04`, `ALTEF3`, G-scale alarms | `https://services.swpc.noaa.gov/products/alerts.json` | none | `ACAO: *` | public domain | `Data: NOAA SWPC` | planetary text | on-event, rolling window | **VERIFIED** — 200, 51 578 bytes, `[{"product_id":"K04W","issue_datetime":"2026-12-31 12:03:44.800","message":"Space Weather Message Code: WARK04\r\n…"}]` | MEDIUM | Genuine human-written warnings, but English, verbose, `\r\n`-laden, and 51 KB. Filter by `product_id` prefix (`WAR`/`ALT`/`SUM`) and pick the newest. |
| **NOAA SWPC — Kp 3-day forecast** | 3-hourly `kp`, `observed`/`predicted` flag, `noaa_scale` (`G1`…`G5`) | `https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json` | none | `ACAO: *` | public domain | `Data: NOAA SWPC` | planetary | 3 h steps, ~3 days out | **VERIFIED** — 200, 6 907 bytes, `[{"time_tag":"2026-12-24T03:00:00","kp":5.67,"observed":"observed","noaa_scale":"G2"},…]` | **HIGH** | Same file already contains observed history. Turning "Kp 4 now" into "Kp 6 tomorrow at 03 UT" is the cheapest possible upgrade and needs no new source at all. |
| **NOAA SWPC — OVATION aurora grid** | 1°×1° global grid of aurora probability, `[lon, lat, percent]` | `https://services.swpc.noaa.gov/json/ovation_aurora_latest.json` | none | `ACAO: *` | public domain | `Data: NOAA SWPC OVATION model` | **yes** — includes the Czech cell | model run every ~30 min; `Forecast Time` ≈ observation + 41 min | **VERIFIED** — 200, 924 340 B raw / **157 612 B gzipped**, `{"Observation Time":"2026-12-31T13:23:00Z","Forecast Time":"2026-12-31T14:04:00Z","Data Format":"[Longitude, Latitude, Aurora]","coordinates":[[0,-90,4],[0,-89,0],…]}` | **HIGH** | The only source that answers "aurora over Czechia, yes or no" with a number instead of a vibe. Fetch server-side, index `(lon+360)%360 === 14`, `lat === 50`, keep the percentage. 158 KB every 30 min is ~7.5 MB/day and totally acceptable once cached. |
| **NOAA SWPC — hemispheric power** | hemispheric power in GW, 30-min forecast windows | `https://services.swpc.noaa.gov/text/aurora-nowcast-hemi-power.txt` | none | n/a (text) | public domain | `Data: NOAA SWPC` | planetary | 30 min | **VERIFIED** — 200, 9 399 bytes, `#Aurora Hemispheric Power Tabular Values / # Timestamp is the valid time of a 30 minute forecast` | MEDIUM | One scalar for "how much energy is being dumped into the oval". Good as a trend, less useful than OVATION for a point. |
| **NOAA SWPC — OVATION text grid** | magnetic latitude × local time grid, `je_diff`, `je_mono`, `je_wav`, `je_ions` | `https://services.swpc.noaa.gov/text/ovation_latest_aurora_n.txt` | none | n/a (text) | public domain | `Data: NOAA SWPC` | global | 30 min | **VERIFIED** — 200, 568 911 bytes, `Hemispheric Power: 44.6 / Forecast Kp: 4` | LOW | Larger than the JSON and in magnetic coordinates, so you would have to re-project to use it. Skip. |
| **NOAA SWPC — X-ray flares (latest)** | `current_class` (`B5.6`), `begin_class`, `max_class`, `max_time`, ratio | `https://services.swpc.noaa.gov/json/goes/primary/xray-flares-latest.json` | none | `ACAO: *` | public domain | `Data: NOAA SWPC / GOES` | global (daylit hemisphere) | 1 min | **VERIFIED** — 200, **452 bytes**, `[{"time_tag":"2026-12-31T13:26:00Z","satellite":18,"current_class":"B5.6","max_class":"C1.3",…}]` | MEDIUM | 452 bytes for "the Sun just did a C1.3". Pure nerd-zone material, but free. |
| **NOAA SWPC — X-ray flux series** | long (0.1–0.8 nm) and short channel flux | `https://services.swpc.noaa.gov/json/goes/primary/xrays-6-hour.json` | none | `ACAO: *` | public domain | `Data: NOAA SWPC / GOES` | global | 1 min | **VERIFIED** — 200, 162 846 bytes, `[{"time_tag":"2026-12-31T07:29:00Z","satellite":18,"flux":2.02e-08,"observed_flux":…,"energy":"0.05-0.4nm"},…]` | LOW | Only for a flux log-plot. Note the `electron_contaminaton` typo in their own key — that is their spelling, not mine. |
| **NOAA SWPC — proton flux** | `>=10 MeV`, `>=50 MeV`, `>=100 MeV` integral flux | `https://services.swpc.noaa.gov/json/goes/primary/integral-protons-plot-6-hour.json` | none | `ACAO: *` | public domain | `Data: NOAA SWPC / GOES` | global | 5 min | **VERIFIED** — 200, 30 147 bytes, `[{"time_tag":"2026-12-31T07:30:00Z","flux":0.244,"energy":">=10 MeV"},…]` | LOW | S-scale radiation storm input. No Czech consumer cares; only if you build one "space weather" page. |
| **NOAA SWPC — 3-day forecast text** | greatest observed/expected Kp, rationale paragraph | `https://services.swpc.noaa.gov/text/3-day-forecast.txt` | none | n/a (text) | public domain | `Data: NOAA SWPC` | planetary | issued ~12:30 UT daily | **VERIFIED** — 200, `text/plain`, 1 884 bytes, `:Product: 3-Day Forecast / :Issued: 2026 Dec 31 1230 UTC` | LOW | Prose in English. Do not parse; if you show it, show it as a quote. |
| **NOAA SWPC — 27-day outlook** | daily Kp/A-index/10.7 cm flux/sunspot table | `https://services.swpc.noaa.gov/text/27-day-outlook.txt` | none | n/a (text) | public domain | `Data: NOAA SWPC` | planetary | weekly, Mondays | **VERIFIED** — 200, 1 606 bytes, `:Product: 27-day Space Weather Outlook Table 27DO.txt / :Issued: 2026 Dec 28 0739 UTC` | LOW | Fixed-width ASCII table. A week-3 Kp forecast has essentially no skill for a consumer app. |
| **NOAA SWPC — solar activity** | sunspot report, active regions, M/X flare probabilities | `/json/sunspot_report.json`, `/json/solar_regions.json`, `/json/solar_probabilities.json` | none | `ACAO: *` | public domain | `Data: NOAA SWPC` | global | daily | DOCS-ONLY — present in the `/json/` index; payloads not fetched | LOW | Would replace SIDC's sunspot number without the licence problem. Worth a fetch if you ever want "aktivita Slunce" in Czech. |
| **NOAA SWPC — misc** | 1-min estimated Kp, predicted Kp, 45-day forecast, ICAO advisories, D-RAP frequencies | `/json/planetary_k_index_1m.json`, `/products/geospace/geospace_pred_est_kp_1_hour.json`, `/json/45-day-forecast.json`, `/json/icao-space-weather-advisories.json`, `/text/drap_global_frequencies.txt` | none | `ACAO: *` | public domain | `Data: NOAA SWPC` | planetary | varies | DOCS-ONLY — all confirmed present in the directory listings | LOW | `robots.txt` on `services.swpc.noaa.gov` returns 404, i.e. no crawl restrictions declared. |
| **WDC Kyoto — real-time Dst** | hourly `DST` rows, plain ASCII | `https://wdc.kugi.kyoto-u.ac.jp/dst_realtime/{YYYYMM}/dst{YYMM}.for.request` | none | unknown | free use with citation, no formal licence | `Data: WDC for Geomagnetism, Kyoto` | planetary | hourly, quicklook | **VERIFIED** — 200, `application/vnd.nervana`, 3 794 bytes, `DST2612*04RRX020   0  -6  -6  -2  -4 -14 -10 …` | LOW | Same data SWPC already mirrors as clean JSON. Only interesting if you distrust the mirror. |
| **GFZ Potsdam — Kp / Hp30 / Hp60** | Kp nowcast, Hp30/Hp60 30-/60-min indices, definitive Kp since 1932 | `https://www-app3.gfz-potsdam.de/kp_index/Kp_ap_nowcast.txt`, `…/Hp30_ap30_nowcast.txt`, `https://kp.gfz-potsdam.de/app/json/` | none | unknown | CC BY 4.0 per their data policy (UNCONFIRMED — see notes) | `Kp data: GFZ German Research Centre for Geosciences` | planetary | 3 h (Kp) / 30 min (Hp30) | **VERIFIED UNREACHABLE** — four hosts (`www-app3`, `kp`, `www`, `isdc`), ports 443 and 80, all TCP connect timeouts at 10–21 s; DNS resolves `www-app3.gfz-potsdam.de` → `139.17.229.9`. Content is DOCS-ONLY. | MEDIUM (blocked) | Content would be excellent — Hp30 is a genuine 30-min Kp with better time resolution than anyone else. But nothing on `gfz.de` answers from this machine, so I could not verify a single byte or the licence text. |
| **FMI — magnetometer observations** | 1 Hz magnetometer data for Finnish stations (Sodankylä, Nurmijärvi, Rovaniemi, Kevo…) | `https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature&storedquery_id=fmi::observations::magnetometer::simple&stationname={STATION}&starttime={ISO}&endtime={ISO}` | none | unknown | **CC BY 4.0** — verified at `en.ilmatieteenlaitos.fi/open-data-licence` | `Source: Finnish Meteorological Institute` + link | Finland only | 1 s / 1 min | **VERIFIED** — 200, `text/xml`, but **28 495 932 bytes** for a 2-hour window (`numberReturned="45423"`), and 171 MB without a time range | LOW | The payload is unusable: `stationname` and `maxlocations` do not actually filter, so you get every station at 1 Hz as verbose GML. Needs `fmi::observations::magnetometer::multipointcoverage` or the legacy `timeseries` endpoint to be worth anything, and it still measures 15° of latitude north of Prague. |
| **FMI — aurora probability / "public service"** | aurora probability maps, geomagnetic activity for Finland | `https://aurora.fmi.fi/public_service/` → redirects to `https://astra.fmi.fi/public_service/` | unknown | n/a | CC BY 4.0 | FMI | Finland | — | **VERIFIED DEAD** — `astra.fmi.fi/public_service/` returns **403 Forbidden**; `aurora.fmi.fi` and `ava.fmi.fi` both fail TLS with `SEC_E_WRONG_PRINCIPAL` (certificate for a different hostname) | DEAD | FMI's aurora product is not obtainable. I tried both the redirect target and the image host. Nothing to integrate. |
| **SIDC / SILSO Belgium — sunspot number** | daily total sunspot number, 1818 → present | `https://www.sidc.be/SILSO/DATA/SN_d_tot_V2.0.csv` | none | unknown | **CC BY-NC 4.0** — verified on `sidc.be/SILSO/datafiles` (`href="…licenses/by-nc/4.0/"`, "Licence: CC BY-NC") | `Source: SILSO data, Royal Observatory of Belgium, Brussels` | global | daily, updated monthly | **VERIFIED** — 200, `text/csv`, 2 899 590 bytes, `1818;01;01;1818.001;  -1; -1.0;   0;1` | **LOW — licence risk** | The **non-commercial** clause is the whole problem: MIT permits commercial reuse, so shipping this would make the app's licence claim false. Do not integrate without written permission. SWPC's `sunspot_report.json` covers the same field in the public domain. |
| **BGS — geomagnetism / space weather** | UK space-weather condition summaries, alerts, observatory data | `https://geomag.bgs.ac.uk/data_service/space_weather/Global_activity_now.html`, `…/alerts.html` | none | n/a | `© NERC` / `© UKRI`, no open licence found | `BGS © UKRI` | UK | irregular | **VERIFIED** — 200 HTML (29 245 bytes). The old `…/space_weather/forecast.shtml` is **404**; `data_service/home.html` is a link farm. No JSON or text data endpoint found. | DEAD | Human-rendered pages only. `© NERC` with no open licence means you cannot redistribute it anyway. |
| **Tromsø Geophysical Observatory (UiT)** | magnetograms, riometer, ionosonde | `https://flux.phys.uit.no/` → `https://geo.phys.uit.no/` | none | n/a | none stated | — | Norway | — | **VERIFIED** — the "DataAccess" page (`flux.phys.uit.no/div/DataAccess.html`) contains exactly three links out: FMI's image service, DTU Space and SGO. TGO publishes no machine-readable endpoint of its own. | DEAD | A pure redirect shell. `Last24H.html` → 404. Nothing to integrate. |
| **Sodankylä Geophysical Observatory (SGO)** | magnetometer, ionospheric data, portal | `https://www.sgo.fi/` | none | n/a | none stated | — | Finland | — | **VERIFIED** — 200, `text/html`, 9 393 bytes | LOW | Portal, not an API. Only worth a look if you need raw magnetograms; it would need a licence conversation first. |
| **AuroraWatch UK (Lancaster University)** | current/previous alert state (`green`/`yellow`/`amber`/`red`), value, colour, station | `https://aurorawatch.lancs.ac.uk/api/0.1/status.xml` | none | `ACAO: *` | not stated on the site — **must ask before use** | `AuroraWatch UK, Lancaster University` | UK / Shetland only | ~1 min, `max-age=259200` | **VERIFIED** — 200, `text/xml`, **343 bytes**: `<aurorawatch><current><state name="green" value="0" color="#33ff33">No significant activity</state></current>…<station>AWN/SUM. Sumburgh Head, UK.</station>` | LOW | Genuinely charming and tiny, and it is a decent independent cross-check on SWPC. But Shetland sits ~9° of magnetic latitude north of Prague, so an amber alert there means nothing for Czechia. `activity.xml` is 404. |
| **Aurorasaurus** | crowdsourced aurora sighting reports | `https://api.aurorasaurus.org/` | key (per docs) | — | — | — | — | — | **VERIFIED DEAD** — `curl: (6) Could not resolve host: api.aurorasaurus.org`. `aurorasaurus.org` itself returns 200 (marketing site, no API). | DEAD | No API host. |
| **ESA Space Weather Service Network** | portal, service catalogue, TEC/radiation/geomag service links | `https://swe.ssa.esa.int/` | varies per service; some need registration | n/a | ESA terms per service | `ESA Space Weather Service Network` | Europe | — | **VERIFIED** — 200, 209 998 bytes of Liferay portal HTML. No keyless data endpoint on the landing page. | DEAD (for us) | Portal, not a feed. Individual services are behind registration. |
| **"European space weather portal"** | — | `https://www.spaceweather.eu/` and `https://spaceweather.esa.int/` | — | — | — | — | — | — | **VERIFIED DEAD** — both TCP connection timeouts at 20 s | DEAD | The FP7-era portal is gone. Do not chase it. |
| **NASA CDAWeb HAPI** | OMNI 1-min dataset — would give Bz, SYM-H, Dst, Kp, F10.7 in one documented JSON API | `https://cdaweb.gsfc.nasa.gov/hapi/catalog`, `…/hapi/data?id=OMNI_HRO_1MIN&…` | none | unknown | NASA open data | `NASA CDAWeb` | planetary | 1 min / 5 min | **VERIFIED UNREACHABLE** — `curl: (28) Failed to connect to cdaweb.gsfc.nasa.gov:443` after 21 s, twice | MEDIUM (blocked) | The one source that would have replaced four SWPC files with one clean, documented, keyless, paginated API with proper units and a `time.min`/`time.max` window. Blocked from this machine. |

## Worth implementing first

Four files, ~5 KB per refresh, one provider, zero licence risk. All are SWPC, public domain,
`Access-Control-Allow-Origin: *`.

1. **`products/summary/solar-wind-mag-field.json` + `…/solar-wind-speed.json` — 61 bytes and a bit.**
   This is the physics. Kp is a 3-hour average of what twelve magnetometers already felt; Bz going
   south of −10 nT at L1 is the actual cause, and it arrives 30–60 minutes before the aurora does.
   Cost: nothing. Latency: one static file behind a 60-second cache.

2. **`json/ovation_aurora_latest.json` — the Czech cell only.**
   Index `lon = 14`, `lat = 50`, keep the percentage, discard the other 65 000 grid points.
   This replaces a guess ("Kp 5, maybe?") with a number from the model NOAA itself uses, and it is
   the only source in this entire report that has an opinion about Prague specifically.
   Cost: 158 KB gzipped every 30 minutes server-side, cached — about 7.5 MB/day.

3. **`products/noaa-planetary-k-index-forecast.json` — already fetched, half unused.**
   The file the app downloads today contains observed *and* predicted 3-hourly Kp for ~3 days plus a
   `noaa_scale` field. Reading `predicted` rows turns "Kp 4 now" into "Kp 6 in the early hours of
   Saturday" for free. No new endpoint, no new licence, no new bytes.

4. **`products/noaa-scales.json` — 1 KB, official, machine-readable.**
   G/R/S scale levels plus the 3-day probability outlook, in a stable JSON shape. One line of text
   under the aurora cell ("G2 — geomagnetická bouře") and one honest note about GPS/radio effects,
   derived from an authority rather than from us inventing severity language.

Optional fifth, if you ever want a "vesmírné počasí" nerd panel: **`json/goes/primary/xray-flares-latest.json`**,
452 bytes, gives `current_class` like `B5.6` or `M2.1`. It is the cheapest "the Sun is spicy today"
indicator that exists. Rank it below the four above because no consumer opens a weather app for it.

## The consumer angle, honestly

**Is Kp enough?** Almost. Kp is enough to *frame* the question and not enough to *answer* it, and
the gap is smaller than this list of 27 sources suggests.

- **The threshold the app currently uses is wrong.** `CurrentDetails.tsx:290` renders the aurora cell
  at `kp >= 4`, and at `kp >= 5` it says *"Geomagnetická bouře — šance na polární záři na severním
  obzoru"*, at `kp >= 6` *"možná viditelná polární záře i v Česku"*. For Prague (50.08 °N,
  geomagnetic latitude ≈ 49.5 °N) the equatorward edge of the auroral oval sits at roughly
  `66.5° − 2·Kp` of geomagnetic latitude. Kp 5 puts that edge near 56.5° — a thousand kilometres
  north of us, over southern Sweden. Kp 6 lands around 54.5°, still past Denmark. **Kp 5 and 6 are
  not aurora over Czechia**; treating them as such teaches users to distrust the card. Realistic
  naked-eye threshold is **Kp 8 (G4)**; Kp 7 (G3) is photographable from a dark site with a long
  exposure; Kp ≤ 6 belongs in a footnote at most. This is a copy fix, not a data fix, and it matters
  more than every source in this report combined.
- **Timing matters as much as magnitude.** Substorms that push the oval this far south cluster in the
  late evening and around magnetic midnight — call it 21:00–01:00 CET — and a storm that peaks at
  09:00 CET is invisible from Czechia no matter what Kp it reached. Any aurora card should show the
  *forecast hour*, not the last observed Kp.
- **The app already owns the missing half of the answer: cloud cover.** "Kp 8 tonight, but overcast
  in Prague" is a genuinely better aurora product than anything on this list, and it needs no new
  source at all — just the existing cloud forecast and a conjunction. That combination is the only
  reason a Czech weather app should have an aurora card at all.
- **GPS and radio disruption:** real, and irrelevant to this audience at Czech latitudes. A G4 storm
  can degrade HF and single-frequency GNSS, but nothing a consumer will notice before their phone
  does, and we would be inventing alarm. The honest form is one muted sentence sourced from
  `noaa-scales.json`, or nothing.
- **Everything else in this report is a hidden nerd line**, and that is fine — Bz, Dst, X-ray class,
  proton flux and the 27-day outlook belong in a collapsible "vesmírné počasí" detail for the three
  users who want them. Do not give them cards.

## Dead ends

- **GFZ Potsdam** — every `gfz.de` host is unreachable from this machine: `www-app3.gfz-potsdam.de`,
  `kp.gfz-potsdam.de`, `www.gfz-potsdam.de`, `isdc.gfz-potsdam.de`, on both 443 and 80, TCP connect
  timeout at 10–21 s, twelve attempts in total. DNS resolves fine (`139.17.229.9`), so this is a
  routing or edge block, not a dead service. Their Hp30 nowcast would have been the best
  time-resolution geomagnetic index available. Re-check from a different network before giving up;
  the licence text is unverified because the page would not load.
- **FMI aurora probability** — `aurora.fmi.fi` and `ava.fmi.fi` present TLS certificates for the wrong
  hostname (`SEC_E_WRONG_PRINCIPAL`), and the redirect target `astra.fmi.fi/public_service/` answers
  403. Dead. The FMI WFS magnetometer query technically works but returns 28 MB of GML for two hours
  because `stationname`/`maxlocations` are ignored — do not build on it without switching to
  `multipointcoverage`.
- **SIDC / SILSO** — not dead, but CC BY-NC 4.0 and therefore not shippable in an MIT app. Verified
  on their own data page. Do not spend time on it; SWPC's `sunspot_report.json` covers the field.
- **BGS** — HTML only, `© NERC`/`© UKRI`, no open licence, no data endpoint. `forecast.shtml`, the URL
  most guides still cite, is 404.
- **Tromsø Geophysical Observatory** — a redirect to `geo.phys.uit.no` whose entire "DataAccess" page
  is three outbound links. No own endpoint.
- **Aurorasaurus** — `api.aurorasaurus.org` does not resolve. No API.
- **European space weather portal / ESA** — `www.spaceweather.eu` and `spaceweather.esa.int` both time
  out; `swe.ssa.esa.int` is a portal with no keyless feed.
- **NASA CDAWeb HAPI** — `cdaweb.gsfc.nasa.gov:443` fails to connect (21 s, twice). Would have been
  the single best "one API for OMNI" source. Worth retrying from the Vercel or Docker deployment,
  where the network path is different.
- **Kyoto WDC direct** — works, but the payload is a fixed-width quicklook ASCII table served as
  `application/vnd.nervana`, and SWPC already republishes the identical index as clean JSON.
- **AuroraWatch UK `activity.xml`** — 404. Only `status.xml` exists.
