const ALADIN_URL = 'https://aladinonline.oblacno.cz/get_data.php';
const USER_AGENT = 'SmirkPocasi/1.0 (https://smirkhat.org; weather app)';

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

export default async function handler(req, res) {
  const { lat, lon } = req.query;

  if (!lat || !lon) {
    res.status(400).json({ error: 'Missing lat or lon.' });
    return;
  }

  const params = new URLSearchParams({ latitude: lat, longitude: lon });

  try {
    // The upstream answers Node's default fetch User-Agent with a 401 HTML page.
    const response = await fetch(`${ALADIN_URL}?${params}`, { headers: { 'User-Agent': USER_AGENT } });
    const data = await response.json();

    if (!response.ok) {
      res.status(response.status).json(data);
      return;
    }

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(200).json(windFromTheRightSide(data));
  } catch (error) {
    res.status(502).json({ error: 'Aladin is unavailable.', detail: error.message });
  }
}
