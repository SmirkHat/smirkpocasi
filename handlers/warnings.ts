import { createDataset } from '../src/server/dataset';
import { orpCodeAt } from './orpAreas';

const CAP_URL = 'https://vystrahy-cr.chmi.cz/data/XOCZ50_OKPR.xml';

/**
 * The page marks a warning that is not in force yet with its start. In nine files from days with warnings, 28 % of
 * those still to come began more than 24 hours after they were issued, "Silná ledovka" among them, and none after 48.
 */
const AHEAD_MS = 48 * 60 * 60 * 1000;

const SEVERITY_RANK = { Extreme: 4, Severe: 3, Moderate: 2, Minor: 1, Unknown: 0 };

function textOf(block, tag) {
  const match = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'));
  return match ? match[1].trim() : '';
}

/** Areas with the ČHMÚ district codes they cover: a warning often names a kraj but means three districts of it. */
function parseAreas(info) {
  return [...info.matchAll(/<area>([\s\S]*?)<\/area>/gi)].map(([, area]) => ({
    name: textOf(area, 'areaDesc'),
    orpCodes: [...area.matchAll(/<valueName>CISORP<\/valueName>\s*<value>(\d+)<\/value>/gi)].map(([, code]) => Number(code))
  }));
}

function parseCapTime(value) {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function isValidNowOrSoon(warning, now) {
  const onsetMs = parseCapTime(warning.onset);
  const expiresMs = parseCapTime(warning.expires);
  if (onsetMs != null && onsetMs > now + AHEAD_MS) return false;
  if (expiresMs != null && expiresMs <= now) return false;
  return true;
}

function isActiveWarning(info) {
  const event = textOf(info, 'event');
  const severity = textOf(info, 'severity') || 'Unknown';
  const certainty = textOf(info, 'certainty') || 'Unknown';

  if (!event) return false;
  if (/^žádn/i.test(event)) return false;
  if (severity === 'Minor' && (certainty === 'Unlikely' || certainty === 'Possible')) return false;
  return SEVERITY_RANK[severity] >= SEVERITY_RANK.Moderate || (severity === 'Minor' && certainty === 'Likely');
}

function parseCap(xml) {
  const infos = [...xml.matchAll(/<info>([\s\S]*?)<\/info>/gi)].map((match) => match[1]);
  const warnings = [];

  for (const info of infos) {
    const language = textOf(info, 'language').toLowerCase();
    if (language && language !== 'cs') continue;
    if (!isActiveWarning(info)) continue;

    const areas = parseAreas(info);
    warnings.push({
      id: `${textOf(info, 'event')}-${textOf(info, 'onset')}-${areas[0]?.name || 'cz'}`,
      event: textOf(info, 'event'),
      severity: textOf(info, 'severity') || 'Unknown',
      urgency: textOf(info, 'urgency') || null,
      certainty: textOf(info, 'certainty') || null,
      onset: textOf(info, 'onset') || null,
      expires: textOf(info, 'expires') || null,
      headline: textOf(info, 'headline') || textOf(info, 'event'),
      description: textOf(info, 'description') || null,
      instruction: textOf(info, 'instruction') || null,
      web: textOf(info, 'web') || 'https://vystrahy-cr.chmi.cz/',
      areas
    });
  }

  warnings.sort((a, b) => (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0));
  return warnings;
}

/** The feed changes a few times a day but weighs 1.5 MB, so an unchanged one is confirmed by a 304. */
async function loadFeed(previous, signal) {
  const headers: Record<string, string> = { Accept: 'application/xml,text/xml,*/*', 'User-Agent': 'SmirkPocasi/1.0' };
  if (previous?.lastModified) headers['If-Modified-Since'] = previous.lastModified;

  const response = await fetch(CAP_URL, { cache: 'no-store', headers, signal });
  if (previous && response.status === 304) return previous;
  if (!response.ok) throw new Error(`CAP fetch ${response.status}`);
  const xml = await response.text();
  // Even a quiet day lists a "Žádná výstraha" block per warning type. Anything less is an error page or a cut-off file.
  if (!/<info>/i.test(xml) || !/<\/alert>\s*$/i.test(xml)) throw new Error('CAP feed is incomplete');
  return { lastModified: response.headers.get('Last-Modified'), warnings: parseCap(xml) };
}

// Each warning carries its own validity, so an older copy is still true. Dropping it would hide a storm.
export const warningsFeed = createDataset({ ttlMs: 10 * 60 * 1000, keepOnErrorMs: 60 * 60 * 1000, load: loadFeed });

const ATTRIBUTION = 'Výstrahy: ČHMÚ SIVS (CAP) · hranice obvodů: ČÚZK, RÚIAN (CC BY 4.0)';

/** The warnings for the district of a place that are in force or will be soon. */
function warningsAt(all, lat, lon) {
  const orpCode = Number.isFinite(lat) && Number.isFinite(lon) ? orpCodeAt(lat, lon) : null;
  const now = Date.now();
  return all
    .filter((warning) => isValidNowOrSoon(warning, now))
    .map((warning) => ({
      ...warning,
      areas: warning.areas.filter((area) => area.orpCodes.includes(orpCode)).map((area) => area.name)
    }))
    .filter((warning) => warning.areas.length);
}

/** From the feed in memory, or null when there is none, which does not mean a quiet day. Nobody waits for a download here. */
export function warningsAtHand(lat: number, lon: number) {
  const feed = warningsFeed.atHand();
  return feed && { warnings: warningsAt(feed.warnings, lat, lon), attribution: ATTRIBUTION };
}

export default async function handler(req, res) {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);

  try {
    const { warnings: all } = await warningsFeed.current();
    const warnings = warningsAt(all, lat, lon);

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    res.status(200).json({
      ok: true,
      generatedAt: new Date().toISOString(),
      attribution: ATTRIBUTION,
      count: warnings.length,
      warnings
    });
  } catch (error) {
    res.status(502).json({ error: 'Výstrahy ČHMÚ jsou nedostupné.', detail: error.message });
  }
}
