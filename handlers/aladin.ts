const POINT_SERVICE_URL = 'https://data-provider.chmi.cz/api/graphs/graf.meteogram';
const MIRROR_URL = 'https://aladinonline.oblacno.cz/get_data.php';
const USER_AGENT = 'SmirkPocasi/1.0 (https://smirkhat.org; weather app)';
/** The page gives Aladin 4.5 s, so a silent point service must leave time for the mirror. */
const POINT_SERVICE_TIMEOUT_MS = 2200;
/** How long every place goes straight to the mirror after the point service hung or failed. */
const POINT_SERVICE_PAUSE_MS = 3 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** Runs come every six hours and are out after five at the latest. Older than this, the point service is stuck. */
const MAX_RUN_AGE_MS = 18 * HOUR_MS;
const SHORTEST_FORECAST_HOURS = 48;

function perHundred(value) {
  return value === null ? null : value / 100;
}

function known(values) {
  return values.filter((value) => value !== null);
}

function sumOf(values) {
  return values.reduce((sum, value) => sum + value, 0);
}

/** The limits behind the mirror's icons, read off 243 of them at nine places. Null when the hours do not tell. */
function iconName(clouds, rain, snow) {
  const sum = sumOf(known(rain));
  if (sum >= 0.2) {
    if (!known(snow).length) return null;
    const strength = sum >= 4 ? 'heavy' : sum >= 2 ? 'medium' : 'light';
    return `wi_cloud_${sumOf(known(snow)) / sum >= 0.8 ? 'snow' : 'rain'}_${strength}`;
  }
  if (!known(clouds).length) return null;
  const cover = Math.max(...known(clouds));
  if (cover > 0.9) return 'wi_cloud';
  return cover >= 0.3 ? 'wi_day_cloud' : 'wi_day';
}

/**
 * ČHMÚ's own answer in the shape of the mirror, which the rest of the app and the benchmark's history are built on.
 * ČHMÚ stamps rain with the end of its hour and the mirror an hour later still, so rain moves down by one.
 */
function inShapeOfMirror(answer, now) {
  const hours = answer?.data;
  if (!Array.isArray(hours) || hours.length <= SHORTEST_FORECAST_HOURS) throw new Error('Unexpected answer of the ČHMÚ point service.');
  const start = Date.parse(hours[0].validityTime);
  const isHourly = hours.every((hour, index) => Date.parse(hour.validityTime) === start + index * HOUR_MS);
  if (!isHourly || !hours.every((hour) => Number.isFinite(hour.t2m))) throw new Error('Unexpected answer of the ČHMÚ point service.');
  if (now - start > MAX_RUN_AGE_MS) throw new Error('The ČHMÚ point service holds an old run.');

  // The service may rename a column without a word. Then its values are unknown, not zero.
  const column = (name) => hours.map((hour) => (Number.isFinite(hour[name]) ? hour[name] : null));
  const rain = [null, ...column('prec')];
  const snow = [null, ...column('snow')];
  const clouds = column('cloudsTot').map(perHundred);
  const pairs = Array.from({ length: Math.floor(hours.length / 2) }, (_, pair) => [2 * pair, 2 * pair + 1]);
  return {
    forecastTimeIso: new Date(start).toISOString(),
    forecastLength: hours.length - 1,
    weatherIconNames: pairs.map((pair) => iconName(pair.map((i) => clouds[i]), pair.map((i) => rain[i]), pair.map((i) => snow[i]))),
    parameterValues: {
      TEMPERATURE: column('t2m'),
      HUMIDITY: column('rh2m').map(perHundred),
      PRESSURE: column('mslp').map((hectopascals) => (hectopascals === null ? null : hectopascals * 100)),
      CLOUDS_TOTAL: clouds,
      PRECIPITATION_TOTAL: rain,
      PRECIPITATION_SNOW: snow,
      WIND_SPEED: column('windSpeed'),
      WIND_DIRECTION: column('windDirection'),
      // Gusts under 10 m/s come as 0, which means "not given".
      WIND_GUST_SPEED: column('windGustSpeed').map((gust) => gust || null),
    },
  };
}

/** When the point service last hung or failed. Null while it answers. */
let failedAt: number | null = null;

async function askPointService(lat, lon) {
  try {
    const response = await fetch(`${POINT_SERVICE_URL}?${new URLSearchParams({ x: lon, y: lat })}`, {
      signal: AbortSignal.timeout(POINT_SERVICE_TIMEOUT_MS),
    });
    const body = await response.text();
    if (response.status >= 500) throw new Error(`ČHMÚ point service: ${response.status}`);
    failedAt = null;
    return { ok: response.ok, status: response.status, body };
  } catch (error) {
    failedAt = Date.now();
    throw error;
  }
}

/** ČHMÚ's point forecast from its 1 km model, 72 hours ahead. It feeds ČHMÚ's own pages and is not documented. */
async function fetchPointService(lat, lon) {
  const { ok, status, body } = await askPointService(lat, lon);
  if (!ok) throw new Error(`ČHMÚ point service: ${status}`);
  return inShapeOfMirror(JSON.parse(body), Date.now());
}

/** After a failure no visitor waits for the point service again until a request in the background got an answer. */
function isPointServiceResting(lat, lon) {
  if (failedAt === null) return false;
  const age = Date.now() - failedAt;
  if (age < 0 || age >= POINT_SERVICE_PAUSE_MS) {
    // Set first, so that the visitors of the next minutes do not send one each.
    failedAt = Date.now();
    askPointService(lat, lon).catch(() => undefined);
  }
  return true;
}

/**
 * This mirror says where the wind blows to. ČHMÚ's own files, and everybody else, say where it comes from: the two were
 * 180° apart in all 54 hours of a run, in Praha and on Churáňov. Belongs to the mirror and leaves with it.
 */
function windFromTheRightSide(data) {
  const values = data?.parameterValues;
  if (!values) return data;
  const turned = Object.fromEntries(
    ['WIND_DIRECTION', 'WIND_GUST_DIRECTION']
      .filter((name) => Array.isArray(values[name]))
      .map((name) => [name, values[name].map((degrees) => (degrees === null ? null : (degrees + 180) % 360))]),
  );
  return { ...data, parameterValues: { ...values, ...turned } };
}

/** The same model from a private mirror: 54 hours, and radar instead of the model up to the present. */
async function fetchMirror(lat, lon) {
  // The upstream answers Node's default fetch User-Agent with a 401 HTML page.
  const response = await fetch(`${MIRROR_URL}?${new URLSearchParams({ latitude: lat, longitude: lon })}`, {
    headers: { 'User-Agent': USER_AGENT },
  });
  return { status: response.status, body: windFromTheRightSide(await response.json()) };
}

export default async function handler(req, res) {
  const { lat, lon } = req.query;

  if (!lat || !lon) {
    res.status(400).json({ error: 'Missing lat or lon.' });
    return;
  }

  try {
    const { status, body } = isPointServiceResting(lat, lon)
      ? await fetchMirror(lat, lon)
      : await fetchPointService(lat, lon).then(
          (answer) => ({ status: 200, body: answer }),
          () => fetchMirror(lat, lon),
        );
    if (status === 200) res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(status).json(body);
  } catch (error) {
    res.status(502).json({ error: 'Aladin is unavailable.', detail: error.message });
  }
}
