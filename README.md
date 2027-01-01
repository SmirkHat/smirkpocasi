# SmirkPočasí

Open-source Czech weather PWA for the SmirkHat.org community. The UI is Czech; code, comments, and project documentation are English.

## Stack

- React 19 + TypeScript + TanStack Start (SSR) + TanStack Router
- Tailwind CSS v4
- Local coss UI-style primitives in `src/components/ui`
- Vite 7 + Nitro (Node server output)
- Server routes under `src/routes/api/*`, wrapping handlers from `/handlers`; provider handlers have no route and only run inside `/api/home`
- Leaflet + react-leaflet 5
- vite-plugin-pwa
- Zustand

## Features in the MVP

- Current weather and hourly forecast as a consensus of about 30 sources through `/api/home`
- City autocomplete through Open-Meteo Geocoding via `/api/geocode`
- Favorite locations stored in `localStorage`
- LibreWXR radar as the default source, with ČHMÚ OpenData (MAX_Z) and RainViewer toggles
- ČHMÚ hydrology overview through `/api/hydro`
- PWA manifest and service worker cache strategies
- Offline fallback to last stored weather and hydro data

## Local development

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

## Checks

```bash
npm run lint
npm run typecheck
npm test
```

`.github/workflows/ci.yml` runs them, and the build, on every push to `main` and every pull request.

## Build

```bash
npm run build
npm run start   # Node: node .output/server/index.mjs
```

## Deployment

TanStack Start builds a Nitro server (`.output/`). **One repo, one build** — the same artifact runs on Vercel and on a VPS.

### Modes

| Mode | Where UI runs | Where `/api` runs | Config |
| --- | --- | --- | --- |
| All-in-one (default) | Vercel or VPS | same host | leave `VITE_API_BASE` empty |
| Split | Vercel | VPS (`api.pocasi…` or `pocasi-api…`) | set `VITE_API_BASE` on **Vercel build**; set `CORS_ORIGINS` on VPS |

Client calls go through `apiUrl()` (`src/lib/apiBase.ts`). Health check: `GET /api/health`.

**Home page data:** one request `GET /api/home?lat=&lon=` returns weather + warnings + AQI + multi-provider consensus. Server fans out upstreams in-process, keeps a ~90s memory cache, and sets `Cache-Control: public, s-maxage=90`. The browser no longer fans out dozens of `/api/*` calls on load.

**Something to show at once:** `GET /api/home?view=quick&lat=&lon=` answers in milliseconds, in the shape of `view=compact`, from what the server holds in memory for the whole country: ČHMÚ readings, warnings, air quality and radar with DWD MOSMIX as the forecast. It waits at most a fifth of a second, on a server that has just started, and never calls a service with a quota. Without coordinates it locates the visitor first and adds `place`. `quick: false` marks a complete bundle found in the cache; `weather`, `consensus` and `forecast` are null when there is not enough in memory, such as abroad.

**The first screen without the app:** the server writes the styles and a small script into the page (`pageHeadPlugin.ts`). The script runs before the first paint and draws the top of the home page from the best thing known: an answer, a copy from the last minutes, a forecast from the last twelve hours, or the first answer of the server (`src/early`). It consists of the same components, rendered once by a tiny stand-in for React, and `src/early/earlyPage.test.tsx` holds its output against React's own. So the components used in `HomeTop` and `WeekList` must stay free of heavy libraries.

**Flat on purpose:** no gradients, shadows, glows or blurs; `src/flatDesign.test.ts` finds them. Depth is three flat surfaces (page, card, popover) and hairlines, motion is opacity and transform only, and pages change by a short cross-fade. The colour at the top of the page is the temperature (`src/utils/skyColor.ts`); until it is known the accent is neutral. The text font is a subset of Inclusive Sans with tabular digits added, so `tabular-nums` works.

### Vercel

Import the repo; build command `npm run build`. Nitro emits a Vercel-compatible output. Keep env vars from `.env.example` in the Vercel project.

For split mode, add on Vercel (build-time):

```bash
VITE_API_BASE=https://api.pocasi.smht.eu
```

(Use a flat subdomain like `pocasi-api.smht.eu` if free Cloudflare SSL blocks nested `api.pocasi…` behind orange-cloud proxy; DNS-only + Let’s Encrypt on the VPS also works.)

### Docker / Node (VPS)

Lightweight path (no panel): Docker Compose + Caddy + cron that pulls git when `main` moves.

```bash
# on a fresh VPS
sudo apt update && sudo apt install -y git docker.io docker-compose-v2
sudo usermod -aG docker "$USER"   # re-login after

sudo mkdir -p /opt/smirkpocasi && sudo chown "$USER":"$USER" /opt/smirkpocasi
git clone https://github.com/OWNER/pocasi.git /opt/smirkpocasi
cd /opt/smirkpocasi
cp deploy/env.vps.example .env   # set CORS_ORIGINS
# edit deploy/Caddyfile hostnames, point DNS A/AAAA here (CF grey-cloud for nested subs)
docker compose up -d --build

sudo cp deploy/update.sh /usr/local/bin/smirkpocasi-update
sudo chmod +x /usr/local/bin/smirkpocasi-update
# every 5 minutes — no-op if HEAD unchanged
echo '*/5 * * * * REPO_DIR=/opt/smirkpocasi /usr/local/bin/smirkpocasi-update >> /var/log/smirkpocasi-update.log 2>&1' | sudo tee /etc/cron.d/smirkpocasi
```

Or one-off without Compose: `docker build -t smirkpocasi . && docker run -p 3000:3000 --env-file .env smirkpocasi`.

On the API VPS (split mode): `CORS_ORIGINS=https://pocasi.smht.eu`. On Vercel set `VITE_API_BASE` to this host.

For Dokploy API-only (no UI on that host), set:

```bash
API_ONLY=true
FRONTEND_URL=https://pocasi.smht.eu
CORS_ORIGINS=https://pocasi.smht.eu
```

Non-`/api/*` requests then return 404 JSON, or redirect to `FRONTEND_URL` when set.

### Forecast accuracy benchmark

`/benchmark` fills itself on a long-running API host where `BENCHMARK_DATA_DIR` is set. `docker-compose.yml` already sets it with a named volume. On Dokploy, add a volume mount at `/data/benchmark` first, or every redeploy deletes the data. See [docs/benchmark.md](docs/benchmark.md).

Optional comparisons with Foreca, Météo-France and Meteopress run only on the benchmark host. The forecast on the home page keeps its existing weights. To compare it hour by hour with an individual model, turn on **Výpočty v grafu**, expand a day and choose **Porovnat se zdrojem**.

### Air quality and border weather

`/ovzdusi` shows hourly **ČHMÚ** station measurements and the Czech air quality classes. The world map opens on WAQI's site by default. To display the **US AQI** layer in the app, set `WAQI_TOKEN` on the API host after meeting the [WAQI conditions](https://aqicn.org/api/). Public nonprofit deployments must notify WAQI in advance and commercial deployments need an agreement. The tile endpoint streams PNGs without caching them.

Near the Czech–Slovak border, `/api/home` includes **SHMÚ** rain totals and warnings for nearby Slovak districts. These are separate from the local Czech warnings. [Data sources and geographic limits](docs/weather-sources.md#air-quality-and-slovak-border).

### Cloudflare Workers

Use the Cloudflare Vite plugin path from [Start hosting docs](https://tanstack.com/start/latest/docs/framework/react/guide/hosting). A starter `wrangler.jsonc` is included. Swap the Vite Cloudflare plugin in for Nitro when targeting Workers (do not run both plugins at once).

Migration details: [`MIGRATION_PLAN.md`](./MIGRATION_PLAN.md).

Keep private values in `.env`; use `.env.example` as the public template.

## Data attribution

- Weather forecast: Open-Meteo
- Forecast accuracy benchmark: ČHMÚ OpenData (measurements), Open-Meteo Previous Runs (archived model runs)
- Optional experimental forecast: Počasí.cz / Seznam.cz, described by Seznam as using data from Windy.com
- Maps: our own drawing from Natural Earth (public domain), GeoNames (CC BY 4.0) and Czech names from Wikidata (CC0), made by `scripts/build-basemap.mjs`; streets close up from OpenStreetMap contributors
- Radar: LibreWXR (data CC-BY-4.0, see https://librewxr.net/terms), ČHMÚ OpenData (MAX_Z), optional RainViewer tiles
- Warnings: ČHMÚ CAP bulletins, matched to districts by ČÚZK RÚIAN boundaries (CC BY 4.0, simplified to about 500 m in `data/orp-areas.json`)
- Words of the meteorologists: ČHMÚ forecasts for regions and mountain ranges (CC BY 4.0, excerpts)
- Usual temperatures of the season: ČHMÚ climate normals 1991-2020 (CC BY 4.0, `data/climate-normals.json`)
- Air quality: ČHMÚ IMIS (OpenData), fallback Open-Meteo CAMS
- Hydrology (rivers): ČHMÚ, In-počasí, SHMÚ, PEGELONLINE, Hub'Eau, EA, USGS, IMGW, OPW, WSC, BAFU
- Sea temperature: Open-Meteo Marine (Copernicus SST)
- Neighbor observations: SHMÚ, GeoSphere Austria, IMGW-PIB
- Optional station aggregate: In-počasí
- Optional experimental forecast: Meteocentrum.cz (IFYS, s.r.o.), read from its own pages — the meteogram JSON, the forecast page and the readings; see [docs/meteocentrum-api.md](docs/meteocentrum-api.md)
- Location search: Open-Meteo Geocoding (GeoNames)
- Place photos: Wikimedia projects, optionally OpenTripMap and Openverse

## License

MIT
