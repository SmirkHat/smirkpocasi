# Target

**Czech-language amateur station sites named in the brief (meteostanice.cz, pocasi-v-cesku, meteocb) plus the web applications of the five basin authorities beyond the S@P gauge tables already documented in [01-czech-private-and-basins.md](01-czech-private-and-basins.md).**

All probes ran live on **31 December 2026, 14:35–16:25 UTC**, plain `curl` with `SmirkPocasi-research/1.0`, one to five requests per endpoint. VERIFIED means I read the bytes. Nothing in this file re-reports the SaP/Srážky/Nádrže hidden-input tables of doc 01; only deltas above them are new.

The blunt finding first: **two of the three named amateur sites no longer have a domain, and the third is an e-shop.** The amateur-station scene the brief hoped for exists only as personal Cumulus pages with no API. The five basin authorities have exactly one machine-readable surprise (an RSS feed on the smallest of them) and otherwise confirm the "HTML only, values as hidden inputs, history as PNG" picture of doc 01, with three small additions: per-gauge long-term flow statistics, a live reservoir water-temperature app on Povodí Odry, and a free station-to-ČHMÚ-HPPS mapping.

## Resolved identities

| Name in the brief | What it is today |
|---|---|
| meteostanice.cz | 301 → `https://www.meteostanice.cz/` — a **Shoptet 3g e-shop** ("Meteostanice, teploměry a vlhkoměry \| Přesné měření pro domov i profesionály"), 269 kB homepage, product categories, no station network, no measurement page, no API. Store, not a network. |
| pocasi-v-cesku | **No live host.** NXDOMAIN for `.cz`, `.eu`, `.info`, `.net`, `.org`; `pocasi-v-cesku.estranky.cz` redirects to `katalog.estranky.cz/nenalezen`. The phrase matches consumer forecast fronts (pocasicesko.cz, pocasi-dnes.cz, mojepredpoved.cz) — none publishes own measurements (checked, see Dead ends). |
| meteocb | **No live host.** NXDOMAIN for `.cz/.eu/.info/.net/.org`; `meteocb.wz.cz` and `meteo-cb.wz.cz` return the WebZdarma 404 page (39,291 B); `meteocb.estranky.cz` → `katalog.estranky.cz/nenalezen`; no trace of a live "Meteo CB" in Bing, Seznam or Firecrawl. The České Budějovice amateur station pages that exist today are in-pocasi/i-meteo station profiles, both already in our stack or documented. |
| pvl.cz, pla.cz, pmo.cz, poh.cz, pod.cz | The five state basin enterprises. Data apps are MGE Data ASP.NET portals (doc 01); fronts differ: pvl.cz custom CMS, pla.cz MGE "planet", pmo.cz WordPress, poh.cz + pod.cz static-ish HTML. |

# Sources and endpoints

| Source | Endpoint | Auth | Verified (probe) | Licence | CZ coverage | Worth adding | Evidence |
|---|---|---|---|---|---|---|---|
| **Povodí Odry — S@P table as RSS** | `GET http://www.pod.cz/feed.rss` (menu label "Prognóza průtoků"; content is the *current* table, not a forecast) | none | VERIFIED 31.12.2026: item pubDate `14:45:00`, 23 gauges with level cm + discharge m³/s (Bohumín 176/28.10, Věřňovice 99/17.70, Děhylov 84/4.56, VD Šance 116/1.82, VD Kružberk 66/1.14 …) | none published; © Povodí Odry, s.p.; "Veškerá uváděná data jsou bez záruky" | Odra, Opava, Olše, Ostravice — Moravskoslezský kraj | **HIGH** | 6,838 B `application/rss+xml`; one `<item>` with an HTML `<TABLE>` in CDATA; `guid` is the time-of-day; channel `lastBuildDate` frozen at 2010 (ignore); pubDate says GMT but the values are Prague time. Only POD of the five has a feed (pvl/pla/pmo/poh `/feed.rss` → 404). |
| **Basin S@P "Přehled" page with long-term flows** | `GET https://www.pvl.cz/portal/SaP/cz/pc/Prehled.aspx` (same ASPX name exists on all five portals) | none | VERIFIED on PVL: 464,114 B; columns Stanice, Tok, Graf, vodní stav `[cm] ([hod.])`, průtok `[m3.s-1] ([hod.])`, **Qa**, **Q355**, poznámka; filter by "závod" | as above | every gauge of the host basin (PVL 141 shown) | **MEDIUM** | Qa (long-term mean discharge) and Q355 (355-day low flow) appear nowhere else in any basin portal; one GET replaces a manual normals table. |
| **Basin per-gauge detail incl. ČHMÚ HPPS deep link** | `GET https://www.pvl.cz/portal/SaP/cz/pc/Mereni.aspx?id={CODE}&oid={1..3}` | none | VERIFIED BEBE (Berounka – Beroun B): 70,018 B; contains `https://hydro.chmi.cz/hppsevlist/download?seq=307284` | as above | per gauge | MEDIUM | 305-entry station dropdown on PVL (112 on PMO); each page exposes the gauge's HPPS `seq`, so the portal hands us a free basin-gauge → ČHMÚ series mapping. History charts are PNG only: thumbnail 60×38 px, full `GrafQH_3_BEBE.png` 450×600 px — values of the *history* are pixels, current values are numbers. |
| **Povodí Odry — Jakost vody v nádržích 4.2 (JVN)** | `GET https://www.pod.cz/portal/jvn/cz/mapa_vse.htm` (frameset: `index.htm` = `menu.htm` + `mapa_vse.htm`) | none | VERIFIED 31.12.2026: water temperature per dam — Slezská Harta **4.6 °C**, Kružberk 3.1, Šance 3.9, Těrlicko-Stonávka 3.7, Morávka 5.2 (all dated 31.12.2026); transparency cm (29.10.2026); chlorophyll µg/l | as above | 5–7 Odra-basin reservoirs | LOW–MEDIUM | 15,124 B; numbers are in HTML text, extractable; bytes are windows-1250 and the page does not always declare it. Poh.cz runs the same app (`www.poh.cz/portal/jvn/cz/index.htm`, 200, frameset); PLA's `mapa_vse.htm` is 404. |
| Povodí Vltavy — same JVN app | `GET https://www.pvl.cz/portal/jvn/cz/index.htm` | none | VERIFIED: 1,184 B frameset; data stale — Lipno 5.4 °C dated **6.4.2020** | as above | Vltava reservoirs | **no** | abandoned copy of the app; do not integrate. |
| PMO news feed | `GET https://pmo.cz/feed/` | none | VERIFIED: 10,339 B RSS; items are PR news (PF 2027, Zpravodaj o vodě 4/2026) | editorial | Morava basin | no | WordPress feed, no operational data. |
| ČZU agropočasí (own stations) | `https://agropocasi.cz/` = `meteostanice.agrobiologie.cz`, `agrometeorologie.cz` (301) | none | VERIFIED homepage 200, 115,320 B (Astro); anchor `/api/stanice-export?stanice=suchdol` → **404** (196 B Apache) on http, https and case variants; `/katastr/729981-suchdol` → 404 | not stated | per cadastral area; own stations **Praha-Suchdol** and **Praha-Troja** | LOW–MEDIUM | the only Czech source of *measured* daily soil-moisture rasters (ČZU+ČHMÚ), 14-day rain and temperature trend per katastr; the only API link in the HTML is dead, so today it is HTML-only and needs an e-mail to ČZU before use. |
| meteostanice.cz | `https://www.meteostanice.cz/` | none | VERIFIED: 269,274 B Shoptet shop page | shop terms | none | no | no network, no data; see Dead ends. |
| pocasi-v-cesku | — | — | NXDOMAIN on 5 TLDs | — | none | no | see Dead ends. |
| meteocb | — | — | NXDOMAIN + wz.cz/estranky 404 | — | none | no | see Dead ends. |
| vseopocasi.cz | `https://vseopocasi.cz/` | none | VERIFIED: 161,015 B; links `opendata.chmi.cz`, 9 "ČHMÚ" mentions, "Naměřeno na stanicích" | — | CZ | no | ČHMÚ consumer, no own network. |
| meteoforum.cz | `https://meteoforum.cz/` | none | VERIFIED: 59,128 B; station links say "Meteostanice ČHMÚ" | — | CZ | no | consumer; only `/manifest.json` on the page. |
| mpocasi.cz | `https://mpocasi.cz/stanice` | none | VERIFIED: 1,386,319 B server-rendered page, "aktuální počasí ze 473 stanic" of ČHMÚ | — | CZ | no | republishes the ČHMÚ station map we already read; a worse format of data we have. |
| lapel.cz (Mníšek pod Brdy) | `https://lapel.cz/meteo` | none | VERIFIED: 20,823 B; Cumulus template, no `clientraw.txt`, no JSON, no XML | — | one village | no | the archetype the brief predicted: one person, one station, no API. |

## Prague and Brno: what we would actually gain

Nothing in *weather* elements. Every amateur and basin rain gauge near Prague I could enumerate is a ČHMÚ instrument: PVL's Srážky page lists six Prague gauges and all six are tagged ČHMÚ (AKS2 Praha-Klementinum, AMS Praha-Kbely, AMS Praha-Ruzyně, AMS1 Praha-Karlov, AMS1 Praha-Libuš, ASS Praha-Břevnov) — already in our ČHMÚ feed. PMO's 67 rain gauges carry no ownership note at all; the Brno-area ones (Svratka KS Brno, Bobrava KS Želešice, Svratka KS Vír I) are climate-station names we read from ČHMÚ anyway.

What the basin portals do add near both cities is **water-level profiles on small urban streams**, from the S@P app's full station dropdown (PVL lists 305 stations, 9 in Prague; PMO lists 112, 28 in the Svratka/Dyje area):

- **Prague (PVL):** Berounka – Praha-Radotín lávka; Botič – Praha-Nusle, Praha-Petrovice; Radotínský potok – Praha-Radotín; Rokytka – Praha-Libeň, Praha-Vysočany; Vltava – Praha-Malá Chuchle (live row seen: 48 cm, 55.34 m³/s), Praha-Na Františku, Praha-Výtoň. The Vltava profiles almost certainly exist in the ČHMÚ HPPS we already read; **Rokytka, Radotínský potok and Botič-Petrovice are the likeliest genuine additions.** Diff against the HPPS station list before shipping.
- **Brno (PMO):** Svratka – **LG Brno-Poříčí** (inside the city), Svratka – Veverská Bítýška, Svitava – Bílovice nad Svitavou, plus 25 more Dyje/Jihlava/Svratka profiles (Ivančice, Přibice, Břeclav, Vranov-Hamry …).
- The S@P rows also carry per-gauge flood-activity thresholds in the note field (e.g. Malá Chuchle: "SPA podle prutoku 450/1000/1500"), which is enough to colour a gauge without a second source.
- Caveat: the MGE pages carry **no coordinates** — stations are names only, so a 9-row manual name→lat/lon table is the whole geocoding cost for the Prague set.

## How the basin surfaces are read (delta on doc 01)

- The four MGE apps per authority are exactly: **SaP, Nádrže, Srážky, Jakost** — nothing else exists on the portals. SaP adds three subpages: `pc/CelkovaMapa.aspx` (static PNG with 11 polygon `<area>`s, no per-station markers), `pc/Prehled.aspx` (Qa/Q355) and `pc/Mereni.aspx` (per gauge).
- No JSON, no XML, no WMS/WMTS/GetCapabilities, no export endpoints, no CORS anywhere; the "PDF" buttons are ASP.NET postbacks, not GETs. Everything valuable is in the hidden `HodnotyXXX` inputs (doc 01's parser) or, in the JVN app, in plain HTML text.
- PVL Srážky note census (214 gauges): 146 ČHMÚ (AKS/AMS/ASS), 35 "stanice PVL" (its own KS/LG at dams), 22 automatizované srážkoměrné stanice, 4 Austrian gauges fed by the Lower Austria government hydrology office (HDNÖ — Gmünd, Waidhofen an der Thaya …), 1 Plzeňský kraj, 1 MěÚ Rokycany. So the non-ČHMÚ minority is real but rural; nothing extra near Prague.
- Reservoir (Nádrže) rows are `stream | VD name | level m n.m. | second figure | time | …`; the second figure is populated only on some dams (e.g. VD České Údolí 313.47 m + 4.35) and the page gives no unit legend for it — treat it as unlabelled unless confirmed with the operator.
- robots.txt: pvl.cz serves its 404 page **with HTTP 200** at `/robots.txt` (also `/portal/` → 403, `/feed.rss` → 404-as-200 — a trap for naive scrapers); pla.cz allows all + sitemap; sap.poh.cz is Cloudflare content-signals (default allow); sap.pmo.cz has none; **pod.cz blocks AI-training bots** (GPTBot, ClaudeBot, anthropic-ai, …). An app's attributed data relay is not an AI training crawler, but honour the spirit: poll the RSS minutes-apart, never loop.
- Licence: none of the five publishes an open-data licence. Attribution line to use: `Zdroj: Povodí <Odry/…>, státní podnik` with the app URL; the pages' own disclaimer is "UPOZORNĚNÍ: Veškerá uváděná data jsou bez záruky." State-enterprise data with no licence and a clear public-information purpose — same stance as doc 01.

# The target's own backend

- **Basin portals:** MGE Data, ASP.NET WebForms (`__VIEWSTATE`, `__EVENTVALIDATION`), server-rendered Czech HTML, `?data=1` to bypass the wait page (doc 01), no client-side data calls, charts generated server-side as PNGs (60×38 thumbnails, 450×600 detail). The only text feed is POD's `/feed.rss`, one item, generated per request (channel `lastBuildDate` frozen at 2010 but item `pubDate` current).
- **meteostanice.cz:** Shoptet SaaS (`cdn.myshoptet.com`), jQuery 1.11, no data services at all.
- **ČZU agropočasí:** Astro static site with hashed `/_astro/*.js` bundles, Leaflet for the cadastral map, a dead `/api/stanice-export` route and `/katastr/{id}` anchors that 404 to plain curl (client-side routing or a server rule I did not try to defeat). Data sources named on the page: ČHMÚ measured series + ČZU's own Suchdol/Troja stations + daily soil-moisture raster.
- **pmo.cz:** WordPress (`wp-content`, `/feed/`, `xmlrpc.php?rsd`); hydro pages are editorial and link to `sap.pmo.cz` MGE app for numbers.
- **pod.cz:** static-ish generator site; menu item "Prognóza průtoků" is actually a link to `/feed.rss`.

# Worth stealing for SmirkPocasi

1. **`pod.cz/feed.rss` — the whole Odra S@P table as one 7 kB RSS GET.** Smallest machine surface found in this sweep: no `__VIEWSTATE`, no hidden inputs, HTML `<TABLE>` in CDATA, keyless. Nine minutes of work covers the Moravian-Silesian flood country where ČHMÚ HPPS is thinnest. Watch two quirks: the pubDate is labelled GMT but carries Prague-time values, and the channel `lastBuildDate` is frozen in 2010 — parse only the item.
2. **`Prehled.aspx` for Qa and Q355.** One request per basin turns every gauge row into "today vs normal": current Q, Qa, Q355 in one table — the only long-term flow statistics any basin portal exposes, and it makes the hydro page readable without a separate normals dataset. Verified on PVL; the same ASPX exists on the other four.
3. **POD's JVN water temperatures.** The only *live* reservoir water-temperature feed among the five (Odra dams, updated at least weekly in winter, today-stamped at probe time), 15 kB, numbers in HTML text. PVL's copy of the same app is six years stale — this is POD-only.
4. **Small-stream city gauges.** Rokytka (Libeň, Vysočany), Radotínský potok and Botič-Petrovice in Prague, Svratka-Brno-Poříčí in Brno — a "water in your street" panel no competitor has. Cost: one SaP GET per basin already planned in doc 01, plus a 9-row manual geocode for Prague; diff names against HPPS first so we don't double-count.
5. **The Mereni.aspx HPPS `seq` mapping.** Scrape the per-gauge pages once and store `{station code} → hydro.chmi.cz seq`; it joins basin gauges to the ČHMÚ histories we already fetch, for free.

# Dead ends

- **meteostanice.cz is a shop.** Shoptet page, product sliders, no station pages, no `/api`, nothing to integrate. If the brief meant the old "síť meteostanic" idea, it is gone.
- **pocasi-v-cesku has no host.** NXDOMAIN across `.cz/.eu/.info/.net/.org`; eStranky redirects to its "not found" catalogue. Nearest live namesakes (pocasicesko.cz, pocasi-dnes.cz, mojepredpoved.cz, pocasi.online) are forecast fronts over data we already have; none publishes measurements.
- **meteocb has no host.** NXDOMAIN, WebZdarma 404 on both wz.cz spellings, eStranky 404, zero search-engine trace. České Budějovice coverage from amateurs is inside in-pocasi / i-meteo station pages (in-pocasi in stack; i-meteo documented in doc 10, robots `Disallow: /`).
- **PVL JVN** — data frozen in 2019–2020; integrating it would show six-year-old water temperatures.
- **PDFs:** PVL `files/vhd/hydsituace.pdf` is the drought/MSL "Informační zpráva" (9 pages), POD `portal/SaP/Informacni-zprava.pdf` a 1.2 MB flood-situation report (6 pages). Neither is a machine surface; both are situational reports.
- **PMO `pmo.cz/hydrologicka-situace/`** — WordPress editorial landing ("Situace na nádržích/tocích", "Zimní zpravodajství") that links to the MGE app for numbers; no data of its own. `vodninadrze.pmo.cz` is the conference site already flagged in doc 01.
- **POD `stranka/stavy-a-prutoky-v-nadrzich-tabulka.html`** — despite the name, an editorial landing page linking to the MGE Nádrže app; 0 `Hodnoty` inputs.
- **vseopocasi.cz, meteoforum.cz, mpocasi.cz** — ČHMÚ consumers; scraping them would launder our own data into a worse format.
- **lapel.cz/meteo** — Cumulus personal page, no `clientraw.txt`, no JSON. This is what "most amateur sites" look like, and it is the honest answer to the brief's question.
- **ČZU `/api/stanice-export`** — the only API-shaped URL on any Czech amateur-adjacent site in this sweep, and it 404s on every variant. Do not build against it until ČZU confirms it; the soil-moisture rasters behind the site are the one thing worth an e-mail.
- **`agrometeorologie.cz`** is a 301 to agropocasi.cz — one target, three names; record the canonical host as agropocasi.cz.
- **Wayback CDX** for the dead domains — blocked (HTTP 429 for automated traffic); I did not retry or bypass, so "the site existed and when it died" is unverified here.
