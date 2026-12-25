import { createDataset } from '../src/server/dataset';
import {
  FORECAST_LEADS_MIN,
  PICTURE_INTERVAL_MS,
  forecastFile,
  isRadarFileName,
  nextPictureAt,
  observationFile,
  radarImageFile,
} from '../src/server/radarFiles';

const HISTORY_HOURS = 3;
/** Without a picture from the last half hour the radar is out of order and the map should use another source. */
const NEWEST_MAX_AGE_STEPS = 6;

/**
 * Corners of the whole image, from ČHMÚ's radar documentation. Only a part of it is a map: above and right of it are
 * side views of the storms. The client cuts the map out (CHMI_RADAR_IMAGE in src/utils/geo.ts).
 */
const IMAGE_BOUNDS = [
  [48.047, 11.267],
  [52.167, 20.77]
];

/**
 * ČHMÚ publishes a picture every five minutes under a predictable name. Asking for the newest one directly takes a tenth
 * of a second; the directory listings weigh 330 kB each and took up to two seconds.
 */
async function newestObservationTime() {
  const latestStep = Math.floor(Date.now() / PICTURE_INTERVAL_MS) * PICTURE_INTERVAL_MS;
  for (let steps = 0; steps <= NEWEST_MAX_AGE_STEPS; steps += 1) {
    const timeMs = latestStep - steps * PICTURE_INTERVAL_MS;
    if (await radarImageFile(observationFile(timeMs))) return timeMs;
  }
  throw new Error('ČHMÚ has not published a radar picture for half an hour.');
}

async function newestForecast(observedMs: number) {
  for (const computedMs of [observedMs, observedMs - PICTURE_INTERVAL_MS]) {
    if (await radarImageFile(forecastFile(computedMs, FORECAST_LEADS_MIN[0]))) {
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

/** The next picture and forecast come together. While the last forecast is missing, it is looked for all the time. */
function framesRenewAt(frames) {
  const newest = frames.findLast(({ type }) => type === 'history');
  const forecast = frames.find(({ type }) => type === 'nowcast');
  const newestMs = Date.parse(newest.time);
  const isComplete = forecast && Date.parse(forecast.time) === newestMs + forecast.lead * 60000;
  return isComplete ? nextPictureAt(newestMs) : newestMs;
}

async function loadFrames() {
  const newestMs = await newestObservationTime();
  const history = [];
  for (let timeMs = newestMs - HISTORY_HOURS * 60 * 60 * 1000; timeMs <= newestMs; timeMs += PICTURE_INTERVAL_MS) {
    history.push(frame('history', timeMs, 0, observationFile(timeMs)));
  }
  const forecast = await newestForecast(newestMs);
  return [...history, ...forecast.map(({ file, lead, timeMs }) => frame('nowcast', timeMs, lead, file))];
}

export const chmiRadarFrames = createDataset({
  ttlMs: PICTURE_INTERVAL_MS + 60 * 1000,
  renewsAt: framesRenewAt,
  keepOnErrorMs: 30 * 60 * 1000,
  load: loadFrames,
});

async function sendImage(req, res) {
  // Pages opened before this version ask for a forecast by its lead time, and what that means changes every five minutes.
  const lead = Number(req.query.lead);
  const file = lead > 0
    ? (await chmiRadarFrames.current()).find((candidate) => candidate.lead === lead)?.file
    : String(req.query.file || '');

  if (!(lead > 0) && !isRadarFileName(file)) {
    res.status(400).json({ error: 'Neplatný název radarového souboru.' });
    return;
  }

  const image = file ? await radarImageFile(file) : null;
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
