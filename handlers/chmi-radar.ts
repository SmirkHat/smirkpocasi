import { createDataset } from '../src/server/dataset';

const HISTORY_URL = 'https://opendata.chmi.cz/meteorology/weather/radar/composite/maxz/png_masked/';
const FORECAST_URL = 'https://opendata.chmi.cz/meteorology/weather/radar/composite/fct_maxz/png_masked/';
const HISTORY_HOURS = 3;
const FORECAST_LEADS_MIN = [10, 20, 30, 40, 50, 60];
const STEP_MS = 5 * 60 * 1000;
/** Without a picture from the last half hour the radar is out of order and the map should use another source. */
const NEWEST_MAX_AGE_STEPS = 6;
const UPSTREAM_TIMEOUT_MS = 8000;
const FILE_RE = /^pacz2gmaps3\.z_max3d\.\d{8}\.\d{4}\.0\.png$/;
const FORECAST_PNG_RE = /^pacz2gmaps3\.fct_z_max\.(\d{8})\.(\d{4})\.(\d{1,2})\.png$/;

/**
 * Corners of the whole image, from ČHMÚ's radar documentation. Only a part of it is a map: above and right of it are
 * side views of the storms. The client cuts the map out (CHMI_RADAR_IMAGE in src/utils/geo.ts).
 */
const IMAGE_BOUNDS = [
  [48.047, 11.267],
  [52.167, 20.77]
];

/** Files never change once published. Enough for three hours of measurements and forecasts, about 9 MB. */
const MAX_IMAGES = 260;
const images = new Map<string, Buffer>();
const pendingDownloads = new Map<string, Promise<void>>();

/** `20261224.2215` in UTC, as ČHMÚ writes it in file names. */
function stampOf(timeMs: number) {
  const digits = new Date(timeMs).toISOString().replace(/\D/g, '');
  return `${digits.slice(0, 8)}.${digits.slice(8, 12)}`;
}

function timeOf(day: string, time: string) {
  return Date.parse(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T${time.slice(0, 2)}:${time.slice(2)}:00Z`);
}

const observationFile = (timeMs: number) => `pacz2gmaps3.z_max3d.${stampOf(timeMs)}.0.png`;
const forecastFile = (computedMs: number, lead: number) => `pacz2gmaps3.fct_z_max.${stampOf(computedMs + lead * 60000)}.${lead}.png`;

/** Minimal USTAR reader — enough for ČHMÚ forecast PNG bundles. */
function extractTarPngs(buffer: Buffer) {
  const files = new Map<string, Buffer>();
  let offset = 0;

  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '').trim();
    if (!name) break;

    const sizeOctal = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const size = Number.parseInt(sizeOctal, 8) || 0;
    offset += 512;

    if (size > 0 && offset + size <= buffer.length) {
      const baseName = name.split('/').pop();
      if (baseName && FORECAST_PNG_RE.test(baseName)) {
        files.set(baseName, Buffer.from(buffer.subarray(offset, offset + size)));
      }
    }

    offset += Math.ceil(size / 512) * 512;
  }

  return files;
}

function rememberImage(file: string, image: Buffer) {
  images.delete(file);
  images.set(file, image);
  if (images.size > MAX_IMAGES) images.delete(images.keys().next().value);
}

/** Puts the images of one upstream file into memory. Concurrent requests for it share one download. */
function downloadImages(url: string, unpack: (body: Buffer) => Map<string, Buffer>) {
  const running = pendingDownloads.get(url);
  if (running) return running;
  const download = fetch(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) })
    .then(async (response) => {
      // Not published (yet): the image simply is not in memory afterwards.
      if (response.status === 404) return;
      if (!response.ok) throw new Error(`ČHMÚ radar file ${response.status}`);
      for (const [name, image] of unpack(Buffer.from(await response.arrayBuffer()))) rememberImage(name, image);
    })
    .finally(() => pendingDownloads.delete(url));
  pendingDownloads.set(url, download);
  return download;
}

/** A forecast comes in an archive named by the time it was computed, which is its own time minus the lead. */
async function loadImage(file: string) {
  if (!images.has(file)) {
    const forecast = file.match(FORECAST_PNG_RE);
    if (forecast) {
      const computedMs = timeOf(forecast[1], forecast[2]) - Number(forecast[3]) * 60000;
      await downloadImages(`${FORECAST_URL}pacz2gmaps3.fct_z_max.${stampOf(computedMs)}.ft60s10.tar`, extractTarPngs);
    } else {
      await downloadImages(`${HISTORY_URL}${file}`, (body) => new Map([[file, body]]));
    }
  }
  const image = images.get(file);
  if (image) rememberImage(file, image);
  return image ?? null;
}

/**
 * ČHMÚ publishes a picture every five minutes under a predictable name. Asking for the newest one directly takes a tenth
 * of a second; the directory listings weigh 330 kB each and took up to two seconds.
 */
async function newestObservationTime() {
  const latestStep = Math.floor(Date.now() / STEP_MS) * STEP_MS;
  for (let steps = 0; steps <= NEWEST_MAX_AGE_STEPS; steps += 1) {
    const timeMs = latestStep - steps * STEP_MS;
    if (await loadImage(observationFile(timeMs))) return timeMs;
  }
  throw new Error('ČHMÚ has not published a radar picture for half an hour.');
}

async function newestForecast(observedMs: number) {
  for (const computedMs of [observedMs, observedMs - STEP_MS]) {
    if (await loadImage(forecastFile(computedMs, FORECAST_LEADS_MIN[0]))) {
      return FORECAST_LEADS_MIN.map((lead) => ({ file: forecastFile(computedMs, lead), lead, timeMs: computedMs + lead * 60000 }));
    }
  }
  return [];
}

function frame(type: 'history' | 'nowcast', timeMs: number, lead: number, file: string) {
  return {
    id: type === 'history' ? `h-${timeMs / 1000}` : `f-${timeMs / 1000}-${lead}`,
    type,
    time: new Date(timeMs).toISOString(),
    lead,
    file,
    url: `/api/chmi-radar?action=image&file=${encodeURIComponent(file)}`
  };
}

async function loadFrames() {
  const newestMs = await newestObservationTime();
  const history = [];
  for (let timeMs = newestMs - HISTORY_HOURS * 60 * 60 * 1000; timeMs <= newestMs; timeMs += STEP_MS) {
    history.push(frame('history', timeMs, 0, observationFile(timeMs)));
  }
  const forecast = await newestForecast(newestMs).catch(() => []);
  return [...history, ...forecast.map(({ file, lead, timeMs }) => frame('nowcast', timeMs, lead, file))];
}

export const chmiRadarFrames = createDataset({ ttlMs: 60 * 1000, keepOnErrorMs: 30 * 60 * 1000, load: loadFrames });

async function sendImage(req, res) {
  // Pages opened before this version ask for a forecast by its lead time, and what that means changes every five minutes.
  const lead = Number(req.query.lead);
  const file = lead > 0
    ? (await chmiRadarFrames.current()).find((candidate) => candidate.lead === lead)?.file
    : String(req.query.file || '');

  if (!(lead > 0) && !FILE_RE.test(file) && !FORECAST_PNG_RE.test(file)) {
    res.status(400).json({ error: 'Neplatný název radarového souboru.' });
    return;
  }

  const image = file ? await loadImage(file).catch(() => null) : null;
  if (!image) {
    // An empty picture instead of an error would read as "no rain anywhere".
    res.status(404).json({ error: 'Radarový snímek není k dispozici.' });
    return;
  }

  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', lead > 0 ? 'public, max-age=60' : 'public, max-age=10800, immutable');
  res.statusCode = 200;
  res.end(image);
}

export default async function handler(req, res) {
  const action = req.query.action || 'frames';

  try {
    if (action === 'image') {
      await sendImage(req, res);
      return;
    }

    if (action !== 'frames') {
      res.status(400).json({ error: 'Neznámá akce.' });
      return;
    }

    const frames = await chmiRadarFrames.current();
    const historyCount = frames.filter((frame) => frame.type === 'history').length;
    const nowcastCount = frames.length - historyCount;

    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
    res.status(200).json({
      ok: true,
      source: 'chmi',
      generatedAt: new Date().toISOString(),
      historyHours: HISTORY_HOURS,
      forecastMinutes: nowcastCount ? 60 : 0,
      bounds: IMAGE_BOUNDS,
      attribution: 'Radar: ČHMÚ OpenData (MAX_Z + FCT_MAX_Z)',
      frames
    });
  } catch (error) {
    res.status(502).json({ error: 'Radar ČHMÚ je nedostupný.', detail: error.message });
  }
}
