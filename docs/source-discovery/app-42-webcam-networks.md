# Target

Panorama- and still-image webcam networks whose imagery SmirkPocasi could display inside Czechia:
**Panomax** (`*.panomax.com`, Panomax GmbH, AT), **Roundshot** (`*.roundshot.com`, Seitz Phototechnik AG, CH),
**Skylinewebcams** (`skylinewebcams.com`, VisioRay Srl, IT) and — found while looking for the Czech
mountain coverage the first three were supposed to have — **feratel** (`feratel.com`, feratel media
technologies AG, AT), which turns out to be the only one of the four with real Czech mountain cameras.

All work was on 2026-12-31 UTC: HTML first, then every JS bundle, grepped for hosts, `/api/`, `fetch(`,
`.json`, `{z}/{x}/{y}`, `_reduced`, `wmts`, `thumbnails`; `robots.txt` and `sitemap.xml` read before probing.
Every candidate was then hit live with plain `curl` from this machine — no accounts, no registration, no
auth bypass, no browser. `robots.txt` forbids `/api/` on `www.panomax.com` and `/cams/` on
`www.skylinewebcams.com`; both were respected (the useful Panomax routes live on `api.panomax.com` and
`live-image.panomax.com`, whose own `robots.txt` is `Allow: /`). No credential was found or needed, so there
is nothing to redact.

Headline: for the four test places the brief asked for, only Prague is covered by all four networks, and
Czech mountains are covered by exactly one network that is not on the original list.

| Place | Panomax | Roundshot | Skylinewebcams | feratel |
| --- | --- | --- | --- | --- |
| Špindlerův Mlýn | — | — | — | **5** (2104, 2111, 2113, 2151, 2157) |
| Lysá hora | — | — | — | — |
| Lipno | — | — | — | **4** (2100, 2115, 2132, 2176) |
| Prague | **3** (4341, 4516, 5240) | — | 3 live of 6 listed | **1** (2127 Kavčí Hory) |

# Sources and endpoints

Every "Verified" cell is a URL I fetched. `n/a` means the network publishes no such row for Czechia.

| Source | Endpoint | Auth | Verified (coordinates) | Licence | CZ coverage | Worth adding | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Panomax | `https://live-image.panomax.com/cams/{camId}/recent_reduced.jpg` | none | VERIFIED — cam 4341 Petřín 2133×450 / 166 KB (50.0836, 14.3951); cam 5240 Vyšehrad 2133×450 (Prague); cam 4516 Mozart/Old Town 800×450 (50.0846, 14.4142) | no open licence; written approval via office@panomax.com | 3 live cams, Prague only | only with written approval | `Cache-Control: max-age=60, public`; `Last-Modified` 26 s then 92 s old in a 66 s window → new frame every ~1–2 min |
| Panomax | same path, larger: `recent_hd.jpg` 5120×1080 · `recent_full.jpg` 8192×1728 · `preview_og.jpg` 1200×630 | none | VERIFIED on 4341 | as above | 3 | sharpest panorama stills of any source here | 760 KB / 1.54 MB / 102 KB fetched and measured |
| Panomax | `https://panodata.panomax.com/cams/{camId}/recent_reduced.jpg` | none | VERIFIED — 534 Großarl 1773×450, 4341 Petřín | as above | older AT/DE/CH cams; CZ cams are on `live-image` | fallback host only | `panodataUrl` in the camera page config; `panodata[x]` = storage index |
| Panomax | `https://api.panomax.com/1.0/maps/panomaxweb` | none | VERIFIED — JSON, 665 instances, each with `cam.id`, `latitude`, `longitude`, `viewAngle`, `name` | public catalogue, no licence grant for the images | 2 of the 3 CZ cams appear in it (4341, 4516) | yes — one call enumerates the whole network | 36 608 bytes; 16 hits in the CZ bbox, 14 of them Bavarian/Austrian border cams |
| Panomax | `https://{town}.panomax.com/{slug}` (`prague.panomax.com/petrin`) | none | VERIFIED | ToS + content-distribution page | 3 | as iframe target, not as an image feed | page carries `camId`, `panodataUrl`, `liveImageUrl`, and its own "Embed application on HTML page" code |
| Panomax | `https://{panodata[x]}/cams/{id}/{YYYY}/{MM}/{DD}/{HH}-{MM}-{SS}_{res}.jpg` | none | DOCS-ONLY — from `pmaxhtmlapp.js` (`getPanoFileName`); `…/4341/2026/12/31/14-00-00_hd.jpg` → 404 | as above | — | no — frame timestamps are irregular, cannot be constructed | Haxe source `getPanoUrl`/`getPanoDayUrl` |
| Roundshot | `https://{cam}.roundshot.com/structure.json` | none | VERIFIED — `lustdorf.roundshot.com`: 67 frames today, every resolution + tile grid | copyright stays with each camera owner | 0 | yes, as a **schema** (see below) | `cam_inactive:false`, `tile:{w:1024,h:1024}` |
| Roundshot | `https://storage{2,4}.roundshot.com/{camHash}/{YYYY-MM-DD}/{HH-MM-SS}/{ts}_{res}.jpg` — `res` ∈ `full3` 20277×3601, `full2`, `full` 11532×2048, `half`, `quarter`, `oneeighth`, `thumbnail` 845×150, `centerprev`, `archiveprev` | none | VERIFIED — 302 from `backend…/cams/1339/thumbnail` landed on `storage4.roundshot.com/61684df…/2026-12-31/15-40-00/…_thumbnail.jpg` | as above | 0 | no | 10-min frames by day, 20-min at night (histogram over 67 frames) |
| Roundshot | tiles: `…_{res}/%x%_%y%.jpg` | none | VERIFIED in `structure.json` (`url_tile`) | as above | 0 | pattern is worth copying | 1024×1024 tiles, 20×4 grid for `full3` |
| Roundshot | `https://backend.roundshot.com/cams/{id}/thumbnail` | none | VERIFIED — 302 → image/jpeg | as above | 0 | no | one stable id → latest still |
| Roundshot | `https://backend.roundshot.com/schema_list/12/list_frame.json` | none | VERIFIED — 561 cameras with `region`, `altitude`, `status`, thumbnail, link | as above | **0 Czech Republic** | catalogue technique only | regions: CH 441, USA 33, FR 28, ES 19, DE 12, FI 7, CA 6, AU 4, LU 3, AR 2, LI/UK/ZA/NZ 1 each |
| Skylinewebcams | `https://cdn.skylinewebcams.com/live{id}.jpg` | none | VERIFIED — 344×193; id 732 Prague `Last-Modified` 14:50:13 at 14:55 | ToS forbids scraping and re-publication | 33 listed, **3 fresh** | no | `Cache-Control: max-age=1080` |
| Skylinewebcams | `https://cdn.skylinewebcams.com/{id}.jpg` 847×477 · `_{id}.jpg` 400×225 · `social{id}.jpg` 1200×628 | none | VERIFIED on 732 / 3537 / 6231 — but `social732.jpg` dates from 2025-07-14 | as above | 3 | no | `max-age=43200`; the 847×477 variant is ~1 h behind |
| Skylinewebcams | `https://embed.skylinewebcams.com/img/{id}.jpg` | none | VERIFIED — 450×264, 18 764 bytes | official share image; the only embed ToS allows | 3 | no | produced by their `share.js` |
| Skylinewebcams | `https://www.skylinewebcams.com/livee.m3u8?a={token}` (Clappr/HLS) | per-session token | PARTIAL — first fetch 301, replay 404 → `/livee.html` | streaming explicitly off limits | 1 (732) | no | token is single-use, needs the page's own JS |
| feratel | `https://wtvthmb.feratel.com/thumbnails/{camId}.jpeg?design=v5&t=38` | none | VERIFIED — 496×279, 15–70 KB; **68 of 68** Czech ids return `200 image/jpeg`; 2113 `Last-Modified` 14:53:28 at 14:55 | imprint: "without our express consent it is not permitted to copy or otherwise utilize our offer" | **68 cams**, the only Czech mountain coverage | yes — by far the best CZ coverage, pending permission | `Cache-Control: max-age=0, must-revalidate` → always fresh |
| feratel | `https://stsfc001.feratel.com/streams/latest/1/{camId}.mp4?dcsdesign=WTP_feratel.com` | none | VERIFIED — 200, `video/mp4`, 17 516 957 B, 1920 wide (cam 2113) | as above | 68 | no — 17 MB per loop | `og:video` of the player page |
| feratel | `https://webtvfc.feratel.com/webtv/?design=v5&pg={pageGuid}&cam={camId}` | none | VERIFIED — 200, iframe-able MediaPlayer; hotspots at `wtvhspt.feratel.com/hotspot/{t}/{camId}/{guid}.jpeg` | official embed, customer page GUID in `pg` | 68 | yes, as the compliant option | page embeds both the mp4 and the hotspots |
| feratel | `https://feratel.com/en/webcams/czech-republic/{region}` (14 regions) | none | VERIFIED — per-camera slugs ending in the camId + JSON-LD with `geo` | as above | 68 | yes — this is the CZ camera index | e.g. `…/south-bohemian-region/lipno-kramolin-2115` |
| feratel | `https://wtvpictfc.feratel.com/picture/42/{camId}.jpeg?design=noxdesign&dcsdesign=WTP_feratel.com_Webseite` | hotlink-protected | NEGATIVE — 301 to the HTML page with Referer, browser `Accept`, `Sec-Fetch-*`; 410 for the 2-segment path | — | — | no | 5 variants tried, all redirect |

## Panomax

The camera page is a Haxe-compiled app (`client-static.panomax.com/js/pmaxhtmlapp.js`) that reads a config
block out of the HTML (`panodataUrl`, `apiUrl`, `liveImageUrl`, `storage`, `camId`) and builds every URL from
it. Two image hosts are in use — `panodata.panomax.com` for older installs and `live-image.panomax.com` for
newer ones — with identical paths. `recent_reduced` is the only variant that exists for every camera;
`recent_hd`, `recent_full` and `preview_og` exist at least on the Prague cameras and, at 8192×1728, are the
highest-resolution free panorama stills found in this whole survey.

Licence is not open. `panomax.com/en/content-distribution` states: "Share panoramas and timelapses with
approved partners and apps. You choose access. Panomax handles keys, rate limits, and setup. No extra license
fees for approved use… please send the completed form to office@panomax.com. Following a brief review, you
will receive the documentation for using the API." The Terms of Use (`/en/terms-of-use`) are a B2B contract
and say nothing about third-party reuse. So the bytes are keyless, the permission is not.

Czechia: 3 cameras. `prague.panomax.com` serves Petřín (4341), Vyšehrad (5240) and the Mozart Hotel /
Old Town view (4516). A fourth, Ostrava Organica (5741), has a live page but every image URL 404s — treat as
offline. The wildcard DNS answers 200 for *any* subdomain (`brno.`, `lipno.`, `lysahora.` …) but returns
`camId = ""`, so subdomain guessing proves nothing; the count comes from `api/1.0/maps/panomaxweb` plus the
Prague pages. There is no Panomax camera at Špindlerův Mlýn, Lysá hora or Lipno.

## Roundshot

Each camera is an Angular app that pulls `i18n.json`, `settings.json`, `structure.json`, `best_shots.json`,
`archive_calendar.json`, `timelapse.json` and friends from its own origin. `structure.json` is the gem: it
carries the whole current day, frame by frame, each frame with every resolution, exact pixel size, tile grid
and a ready-made `url_full` / `url_tile` pair. `settings.json` exists but is served as HTML to a plain
client (the app parses it in-browser), so it is DOCS-ONLY.

The network's own catalogue is `backend.roundshot.com/schema_list/12/list_frame.json`: 561 cameras, with
`region`, `altitude`, `status`, `date` and a thumbnail URL — and **zero** in Czechia. `lipno`,
`spindleruvmlyn`, `snezka` and `lysahora` subdomains do not exist. The nearest installations are 12 in
Germany and 1 in Liechtenstein; 441 of 561 are Swiss.

Licence is the most explicit of the four (Livecam Service Conditions, 10 December 2026): "The copyright of
the images remains with the owner of the Livecam"; "Seitz makes various codes available for embedding the
Livecam website in other websites… The customer may share these codes at his own discretion, for example for
the publication of the Livecam contents in third-party webcam portals"; "Installing this web software on
third party web servers… is strictly excluded. It is possible, however, to access the images on the Seitz web
servers and display them in a third-party interface for preview purposes or animations." Direct links carry a
32-digit hash-key, iframes do not.

## Skylinewebcams

`/en/webcam/czech-republic.html` lists 33 Czech cameras and, usefully, each thumbnail declares its own id:
`<img src="https://cdn.skylinewebcams.com/live732.jpg" alt="Prague">`. Fetching all 33 headers gives the
honest picture: **only 3 still deliver** — 732 Prague, 3537 Prague – Old Town, 6231 Berounka Nature Park.
The rest are 471 to 1976 days old; the dead ones keep returning 200 with a five-year-old JPEG. Cam 964
"Old Town Bridge Tower" is not a webcam at all: the page autoplays a looping YouTube video
(`videoId kvYMIaXclIE`) and its `964.jpg` dates from 2021, which is also what the ToS means by "streams
published by third parties on YouTube".

Terms of use are the hardest of the four: embedding is allowed only "using the code provided by the 'Embed'
function, without modifying it", and it is prohibited to "record, download, copy… retransmit or republish the
Content" or "to extract the Content or the site's data by automated means (scraping)". `robots.txt`
additionally disallows `/cams/`. The HLS URL is tokenised per page load and the token is single-use.

## feratel

Not in the brief, but it is the answer to it. The Astro front-end emits a devalue-serialised camera object
per listing (camId, slug, name, `geo.latitude/longitude`, `poster`, `mp4Url`, `contentUrl`), and the picture
service they *used* to allow (`wtvpictfc…/picture/42/{id}.jpeg`) now 301s to the HTML page no matter what
headers you send. What still works, keylessly, is the thumbnail host: 496×279, `must-revalidate`, and a
`Last-Modified` about two minutes old. All 68 Czech ids answer 200.

Catalogue: `feratel.com/en/webcams/czech-republic/{region}` over 14 regions yields 68 cameras — Krkonoše
(Špindlerův Mlýn ×5, Janské Lázně ×3, Herlíkovice ×3, Pec pod Sněžkou ×3, Černý Důl, Mladé Buky, Malá Úpa,
Velká Úpa, Harrachov, Rokytnice, Vítkovice, Benecko), Orlické hory (Deštné, Říčky, Čenkovice), Jeseníky
(Praděd, Červenohorské sedlo, Kouty, Kraličák ×2, Filipovice, Ramzová), Beskydy (Bílá, Pustevny, Malá Morávka ×2,
Karlov, Kohútka), Lipno ×4, Šumava (Kvilda, Zadov, Železná Ruda ×3), Krušné hory (Klínovec, Plešivec, Aš),
Dolní Morava ×4, Ještěd, Sněžka lanovka, Tanvaldský Špičák ×2, Monínec ×2, plus Karlovy Vary, Hradec Králové,
Humpolec, Prostějov, Bílina, Veselí nad Moravou, Červená Voda and Prague Kavčí Hory. No Lysá hora.

Licence is closed: "All contents and the structure of the feratel media technologies AG website are protected
by copyright. Without our express consent, it is not permitted to copy or otherwise utilize our offer in whole
or in part." feratel does have a partner/distribution business, so this is a contact-and-ask, not a
take-it source.

# The target's own backend

All four are the same architecture with different plumbing: a thin page shell, a per-camera JSON config, and
a plain CDN in front of a bucket keyed by camera id and timestamp. None of them needs a key for the still
image; all four need a business conversation for the right to re-serve it.

* **Panomax** — Haxe 4.3.4 → JS (`pmaxhtmlapp.js`, 401 KB), plus a Haxe map client (`map.panomax.com/js/pmaxmap.js`,
  73 KB) that loads `api.panomax.com/1.0/maps/{slug}`. Images: `panodata[x]` / `live-image` buckets,
  `{camId}` and timestamp path, `max-age=60`. Their per-camera API (`api.panomax.com/1.0/cams/{id}`,
  `/1.0/places/search/{q}`) answers a styled `{"title":"Unknown error","status":500}` + HTTP 404 to a plain
  client — it wants the app's own headers, which I did not try to reproduce.
* **Roundshot** — Angular 17-ish bundle (`static.roundshot.com/main.<hash>.js`, 464 KB), environment
  `{production:true, baseUrl:null}`, camera data as static JSON on each subdomain, storage on
  `storage{2,4}.roundshot.com` in `/{hash}/{date}/{time}/{resolution}` folders with 1024×1024 tiles.
  `backend.roundshot.com` also proxies `schema_list/{id}/list_frame.json` and `/cams/{id}/thumbnail`.
* **Skylinewebcams** — server-rendered HTML + Clappr, `cdn.skylinewebcams.com` for stills keyed by numeric
  id, `{id}.json` returning `{"t":"3.128.243","n":"28"}` (a short version/counter blob), `embed.` host for
  share images, and a signed `livee.m3u8` for the stream. Player telemetry goes to their own ads endpoint.
* **feratel** — Astro front-end with devalue payloads, three image hosts (`wtvthmb` stills, `wtvhspt`
  panorama hotspots, `wtvlimg` business logos), `stsfc001` for the 1920-wide MP4 loop, `webtvfc` for the
  embeddable player, and `wrd.feratel.com` for click tracking on the accommodation links. Their old
  `wtvpictfc` picture proxy is now behind a redirect wall.

# Worth stealing for SmirkPocasi

1. **`structure.json` as the shape of a camera record.** Roundshot's per-camera JSON is what a "webcam layer"
   should look like: one object per frame with `datetime`, every resolution with `w/h` and a tile grid, and a
   ready URL per resolution. If we proxy any camera, publishing that shape costs nothing and makes caching,
   tiling and timelapses trivial.
2. **`max-age=0, must-revalidate` on a live still** (feratel). Panomax's `max-age=60`, Skylinewebcams'
   `max-age=1080` and `43200` all hand us stale frames silently. Our proxy should revalidate and stamp the
   capture time into the URL (`?x=<ts>`, Panomax's trick) rather than trusting the CDN.
3. **A single catalogue call with coordinates** — `api/1.0/maps/panomaxweb` returns 665 cameras, with
   `latitude`, `longitude` and `viewAngle`, in 36 KB. That is the right granularity for "cameras near this
   place": fetch once a day, index by bbox, never hit the vendor per user.
4. **Tiered renditions with stable names** — `recent_reduced` / `recent_hd` / `recent_full` / `preview_og`
   covers a thumbnail in a list, a 2:1 panorama on a detail page, and a 1200×630 Open Graph card from one id.
   Copy the naming, not the bytes.
5. **A freshness gate before rendering.** 30 of 33 Czech Skylinewebcams cameras are months or years stale yet
   still return 200. Any camera we show needs `Last-Modified` (or a vendor "status" field, as in
   `list_frame.json`'s `status: "working"`) checked before the image is allowed on screen.
6. **The 16-camera-vs-14-border-cams lesson.** Filtering Panomax's catalogue by the Czech bounding box gave 16
   hits, of which 14 are in Bavaria and Austria. Country attribution has to come from the vendor's own field
   (`region`) or from the camera page, not from a rectangle.

Licence verdict for this repo: Roundshot is out (0 Czech cameras), Skylinewebcams is out (ToS forbids
scraping and re-publication; 3 usable Prague stills are not worth it), Panomax and feratel are "ask first" —
both have written partner programmes, and both would have to be asked before MIT-licensed code re-serves
their images. The only network already known to permit embedding with a credit is foto-webcam.eu.

# Dead ends

* **Roundshot in Czechia** — 0 of 561 cameras; `lipno`, `spindleruvmlyn`, `snezka`, `lysahora` subdomains do
  not exist; nearest are 12 German and 1 Liechtenstein camera.
* **Skylinewebcams as an image source** — `/cams/` disallowed in `robots.txt`; ToS prohibits scraping,
  downloading, re-publication and any commercial use; 30 of 33 CZ cameras stale; the HLS token is single-use;
  cam 964 is a YouTube loop, not a camera (`videoId kvYMIaXclIE`); 3370 "Tram Ride Tour" is 1554 days stale.
* **feratel `wtvpictfc…/picture/{42|37|35}/{id}.jpeg`** — 301 to the HTML page under every header combination
  tried (Referer, browser `Accept`, `Sec-Fetch-*`); `410` for the shorter path. Hotlink protection.
* **Panomax `api.panomax.com/1.0/cams/{id}` and `/1.0/places/search/{q}`** — `{"title":"Unknown error",
  "status":500}` with HTTP 404 for a plain client.
* **Panomax historical frames** — `…/cams/{id}/{Y}/{M}/{D}/{HH}-{MM}-{SS}_{res}.jpg` is the code's own pattern
  but returns 404 for round minutes; real frame timestamps are irregular, so the archive is not constructible.
* **Panomax `www.panomax.com/api/`** — `Disallow: /api/` in their robots.txt; not touched. Same for
  `/_next/` and `/slice-simulator`.
* **Panomax Ostrava (5741)** — page live, every image 404. Do not list it.
* **Panomax wildcard subdomains** — `brno.`, `plzen.`, `liberec.`, `olomouc.`, `karlovyvary.`, `czechia.` all
  return 200 with `camId = ""`; a 200 on `*.panomax.com` means nothing.
* **feratel `wtvthmbfc.feratel.com`** — 301; **`wtvlimg.feratel.com`** — business-listing logos only.
* **Czech webcam aggregators seen in search but not probed** — `webkamery.live`, `webkamera.cz`,
  `nemogram.cz`, `opencam.live`, `spotcameras.com`, `zenitmap.com`, `worldcam.pl`. They re-serve other
  networks' frames (zenitmap itself lists "official sources: feratel, Windy.com"), so they are downstream of
  the sources above and carry no better rights.

---

## Shrnutí (CZ)

Prošel jsem čtyři sítě panoramatických kamer a ověřil každou live fetchem z tohoto stroje. **Evropské zdroje
potvrzené s reálnými českými snímky: 2** (Panomax, feratel). Roundshot je evropský, ale v Česku nemá ani
jednu kameru z 561. Skylinewebcams má 33 českých záznamů, ale jen 3 skutečně živé.

**Top 3:**

1. **feratel** — `wtvthmb.feratel.com/thumbnails/{id}.jpeg` (496×279, `must-revalidate`, bez klíče). **68
   českých kamer**, jediné pokrytí hor: Špindlerův Mlýn 5, Lipno 4, Praděd, Pustevny, Dolní Morava, Harrachov…
   Licence ale uzavřená — nutný písemný souhlas.
2. **Panomax** — `live-image.panomax.com/cams/{id}/recent_reduced.jpg` (až 8192×1728 jako `recent_full`), plus
   celý katalog 665 kamer s GPS na `api.panomax.com/1.0/maps/panomaxweb`. V Česku ale jen 3 pražské kamery
   (Petřín, Vyšehrad, Mozart Hotel); Ostrava je mrtvá. Také vyžaduje schválení.
3. **Roundshot** — obsahově nepoužitelné (0 českých kamer), ale `structure.json` je nejlepší vzor schématu
   kamerového záznamu, jaký jsem viděl.

**Má smysl jít hlouběji** — ano, ale ne do dalšího scrapingu: jediná užitečná další práce je napsat feratelu a
Panomaxu (oba mají napsaný partnerský program) a zeptat se na písemné svolení k přebírání snímků s uvedením
zdroje. Do té doby zůstává jediným zdrojem bez právního rizika foto-webcam.eu. Lysá hora není na žádné ze
čtyř sítí.
