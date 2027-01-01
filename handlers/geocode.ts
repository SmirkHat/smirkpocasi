import { parseCoordinates } from './coordinates';

const OPEN_METEO_GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const PHOTON_URL = 'https://photon.komoot.io/api/';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const NOMINATIM_REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse';
const PHOTON_REVERSE_URL = 'https://photon.komoot.io/reverse';
const REVERSE_TIMEOUT_MS = 1500;
const REVERSE_CACHE_MAX_ENTRIES = 500;
const PHOTON_GRACE_MS = 350;
const MAX_QUERY_LENGTH = 100;
const SEARCH_TIMEOUT_MS = 4000;
const USER_AGENT = 'SmirkPocasi/1.0 (https://smirkhat.org; weather app)';

/**
 * How much a place counts for its people, by country. Visitors are Czech: "Most" is the town of 63,000 and not one of
 * five hamlets abroad, while "Berlín" or "Benátky" still are the cities, whatever Czech village shares the name.
 */
const HOME_COUNTRY = { weight: 50, headStart: 25_000 };
const NEIGHBOR_COUNTRY = { weight: 2, headStart: 1_000 };
const OTHER_COUNTRY = { weight: 1, headStart: 0 };
const NEIGHBOR_COUNTRIES = new Set(['SK', 'PL', 'AT', 'DE']);
const CAPITAL_BONUS = 5_000_000;
/** The same place from two sources, which put its centre a little apart, and a town next to its airfield. */
const SAME_PLACE_KM = 5;
const AIRFIELD_KM = 15;
/** What the very name is worth against a longer one, in tenfolds of people. */
const EXACT_NAME = 1.25;
const OTHER_ACCENTS = 0.5;
const OTHER_LANGUAGE = 0.5;
const NOT_A_SETTLEMENT = 3;
/** Whoever types the very name of a mountain means it, unless a Czech village has that name too. */
const NAMED_PEAK = 0.5;
/** Shorter than this it is a beginning, and half the world has some name that begins like that. */
const MIN_FOREIGN_NAME_LENGTH = 4;
/** Our own list of spellings says which place is meant. */
const LISTED_SPELLING = 2.5;

/** Spellings under which Open-Meteo does not know the place that is meant, or puts it behind its namesakes. */
const QUERY_ALIASES = {
  chernobyl: ['Chornobyl', 'Černobyl'],
  chornobyl: ['Chernobyl', 'Černobyl'],
  cernobyl: ['Chernobyl', 'Chornobyl'],
  pripyat: ['Prypiat', 'Pripyat'],
  prypiat: ['Pripyat', 'Prypiat'],
  wien: ['Vídeň'],
  roma: ['Řím'],
  milano: ['Milán'],
  venezia: ['Benátky'],
  venice: ['Benátky'],
  firenze: ['Florencie'],
  napoli: ['Neapol'],
  torino: ['Turín'],
  warszawa: ['Varšava'],
  linz: ['Linec'],
};
function cleanText(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeText(value) {
  return cleanText(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .toLocaleLowerCase('cs-CZ');
}

function uniqueParts(parts) {
  const seen = new Set();
  return parts
    .map(cleanText)
    .filter(Boolean)
    .filter((part) => {
      const key = normalizeText(part);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function featureLabel(code) {
  if (!code) return null;
  if (code.startsWith('PPL')) return 'obec';
  if (code.startsWith('ADM')) return 'území';
  if (code === 'MT') return 'vrchol';
  if (code === 'STREET') return 'ulice';
  if (code === 'ADDRESS') return 'adresa';
  return null;
}

/** Czech villages often share a name — bake okres into the label (matches Wikipedia titles). */
function disambiguatedPlaceName(item) {
  const name = cleanText(item.name);
  const featureCode = cleanText(item.feature_code);
  const country = cleanText(item.country_code).toUpperCase();
  const districtRaw = cleanText(item.admin2);
  const district = districtRaw.replace(/^okres\s+/iu, '');

  if (!name || !district || normalizeText(district) === normalizeText(name)) return name;
  if (!featureCode.startsWith('PPL') || featureCode === 'PPLC' || featureCode === 'PPLA') return name;

  if (country === 'CZ') return `${name} (okres ${district})`;
  return `${name} (${districtRaw})`;
}

function formatOpenMeteoItem(item) {
  const lat = Number(item?.latitude);
  const lon = Number(item?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const baseName = cleanText(item.name);
  if (!baseName) return null;

  const name = disambiguatedPlaceName(item) || baseName;
  const adminParts = uniqueParts([item.admin3, item.admin2, item.admin1, item.country]);
  // Compare against bare name only — okres in "(okres X)" must stay in subtitle for UI
  // after formatPlaceName strips the parenthetical from the title line.
  const subtitleParts = adminParts.filter((part) => {
    const key = normalizeText(part);
    return key !== normalizeText(baseName) && !normalizeText(baseName).includes(key);
  });
  const label = featureLabel(item.feature_code);
  const fullName = uniqueParts([name, ...subtitleParts]).join(', ');

  return {
    id: String(item.id || `${lat.toFixed(6)}:${lon.toFixed(6)}:${normalizeText(fullName)}`),
    name,
    label,
    subtitle: subtitleParts.length ? subtitleParts.join(', ') : null,
    fullName,
    lat,
    lon,
    type: cleanText(item.feature_code) || 'place',
    source: 'Open-Meteo',
    population: Number(item.population) || 0,
    countryCode: cleanText(item.country_code).toUpperCase(),
    featureCode: cleanText(item.feature_code),
    baseName,
  };
}

/** Skip streets, stops, POIs — weather suggest wants settlements. */
const PHOTON_PLACE_VALUES = new Set([
  'city',
  'town',
  'village',
  'hamlet',
  'municipality',
  'suburb',
  'borough',
  'neighbourhood',
  'neighborhood',
  'locality',
  'quarter',
  'province',
  'county',
  'district',
  'region',
  'state',
]);

const ADMIN_NOISE_NAME = /^(?:SO\s+(?:ORP|POÚ))\s+/iu;
const ROMAN_SUFFIX = /\s+(?:i|ii|iii|iv|v|vi|vii|viii|ix|x)$/iu;

function isUsefulPhotonFeature(props) {
  const key = cleanText(props?.osm_key).toLowerCase();
  const value = cleanText(props?.osm_value).toLowerCase();
  const name = cleanText(props?.name);
  if (!key) return false;
  if (ADMIN_NOISE_NAME.test(name)) return false;
  if (key === 'place') return PHOTON_PLACE_VALUES.has(value);
  if (key === 'boundary' && (value === 'administrative' || value === 'historic')) return true;
  // Chernobyl plant / exclusion zone etc. when searching that name.
  if (key === 'landuse' && /industrial|military/u.test(value)) return true;
  if (key === 'military') return true;
  return false;
}

function photonFeatureCode(props) {
  const value = cleanText(props?.osm_value).toLowerCase();
  const type = cleanText(props?.type).toLowerCase();
  // Prefer OSM value — Photon's `type=city` is also used for towns/municipalities.
  if (value === 'city') return 'PPLA';
  if (value === 'town' || value === 'municipality') return 'PPL';
  if (value === 'village' || value === 'hamlet' || value === 'locality') return 'PPL';
  if (value === 'suburb' || value === 'borough' || value === 'neighbourhood') return 'PPLX';
  if (type === 'city') return 'PPLA';
  if (type === 'locality') return 'PPL';
  if (type === 'district') return 'PPLX';
  if (props?.osm_key === 'boundary') return 'ADM3';
  if (props?.osm_key === 'landuse' || props?.osm_key === 'military') return 'ADM3';
  return 'PPL';
}

function formatPhotonItem(feature) {
  const props = feature?.properties || {};
  if (!isUsefulPhotonFeature(props)) return null;

  const coords = feature?.geometry?.coordinates;
  const lon = Number(coords?.[0]);
  const lat = Number(coords?.[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const baseName = cleanText(props.name);
  if (!baseName) return null;

  const countryCode = cleanText(props.countrycode).toUpperCase();
  const country = cleanText(props.country);
  const admin1 = cleanText(props.state);
  const admin2 = cleanText(props.county || props.district);
  const featureCode = photonFeatureCode(props);

  const synthetic = {
    name: baseName,
    feature_code: featureCode,
    country_code: countryCode,
    admin2,
  };
  const name = disambiguatedPlaceName(synthetic) || baseName;
  const adminParts = uniqueParts([admin2, admin1, country]);
  const subtitleParts = adminParts.filter((part) => {
    const key = normalizeText(part);
    return key !== normalizeText(baseName) && !normalizeText(baseName).includes(key);
  });
  const fullName = uniqueParts([name, ...subtitleParts]).join(', ');
  const osmId = props.osm_id != null ? `${props.osm_type || 'n'}${props.osm_id}` : null;

  return {
    id: String(osmId || `${lat.toFixed(6)}:${lon.toFixed(6)}:${normalizeText(fullName)}`),
    name,
    label: featureLabel(featureCode),
    subtitle: subtitleParts.length ? subtitleParts.join(', ') : null,
    fullName,
    lat,
    lon,
    type: featureCode,
    source: 'Photon',
    population: 0,
    countryCode,
    featureCode,
    baseName,
  };
}

function nominatimFeatureCode(item) {
  const type = cleanText(item.type).toLowerCase();
  const cls = cleanText(item.class).toLowerCase();
  if (type === 'city' || type === 'municipality') return 'PPLA';
  if (type === 'town') return 'PPL';
  if (type === 'village' || type === 'hamlet' || type === 'locality') return 'PPL';
  if (type === 'administrative' || cls === 'boundary') return 'ADM3';
  if (type === 'suburb' || type === 'neighbourhood') return 'PPLX';
  if (type === 'peak' || type === 'volcano') return 'MT';
  if (type === 'square' || (cls === 'highway' && item.name === item.address?.road)) return 'STREET';
  return cls === 'place' && type !== 'house' ? 'PPL' : 'POI';
}

function nominatimTown(address) {
  return cleanText(address.city || address.town || address.village || address.municipality || address.hamlet);
}

/** For a house Nominatim sends the shops and pubs in it, so a typed house number asks for the address, not for their names. */
function nominatimHouse(item, query) {
  const address = item.address || {};
  const number = cleanText(address.house_number);
  const street = cleanText(address.road) || nominatimTown(address);
  if (!number || !street) return null;

  const typedNumbers: string[] = normalizeText(query).match(/\d+[a-z]?/gu) || [];
  const numberParts = normalizeText(number).split('/');
  if (cleanText(item.name) && !numberParts.some((part) => typedNumbers.includes(part))) return null;
  // One house is "677/10" in one entry and "10" in the next.
  return { name: `${street} ${number}`, baseName: `${street} ${numberParts.at(-1)}` };
}

function formatNominatimItem(item, query) {
  const lat = Number(item?.lat);
  const lon = Number(item?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const address = item.address || {};
  const house = nominatimHouse(item, query);
  const town = nominatimTown(address);
  const baseName = house?.baseName || cleanText(item.name || town || String(item.display_name || '').split(',')[0]);
  if (!baseName) return null;

  const countryCode = cleanText(address.country_code || item.country_code).toUpperCase();
  const country = cleanText(address.country || item.country);
  const admin1 = cleanText(address.state || address.region || address.county);
  const admin2 = cleanText(address.county || address.district || address.state_district);
  const featureCode = house ? 'ADDRESS' : nominatimFeatureCode(item);
  const isInTown = !/^(?:PPL|ADM)/u.test(featureCode);

  const synthetic = {
    name: baseName,
    feature_code: featureCode,
    country_code: countryCode,
    admin2,
  };
  const name = house?.name || disambiguatedPlaceName(synthetic) || baseName;
  const adminParts = uniqueParts([isInTown ? town : null, admin2, admin1, country]);
  const subtitleParts = adminParts.filter((part) => {
    const key = normalizeText(part);
    return key !== normalizeText(baseName) && !normalizeText(baseName).includes(key);
  });
  const fullName = uniqueParts([name, ...subtitleParts]).join(', ');

  return {
    id: String(item.place_id || `${lat.toFixed(6)}:${lon.toFixed(6)}:${normalizeText(fullName)}`),
    name,
    label: featureLabel(featureCode),
    subtitle: subtitleParts.length ? subtitleParts.join(', ') : null,
    fullName,
    lat,
    lon,
    type: featureCode,
    source: 'Nominatim',
    population: Number(item.extratags?.population) || 0,
    countryCode,
    featureCode,
    baseName,
    town: isInTown ? town : null,
  };
}

function prominence(item) {
  const code = cleanText(item.countryCode).toUpperCase();
  const country = code === 'CZ' ? HOME_COUNTRY : NEIGHBOR_COUNTRIES.has(code) ? NEIGHBOR_COUNTRY : OTHER_COUNTRY;
  const capital = item.featureCode === 'PPLC' ? CAPITAL_BONUS : 0;
  return (Number(item.population) || 0) * country.weight + country.headStart + capital;
}

/**
 * How well the name fits what was typed, in tenfolds of `prominence`. "Ústí" offers the city of 90,000 before the
 * villages called just Ústí, and "Kol" is Kolín on its way, not a hamlet in Sudan.
 */
function nameFit(item, query, queryNorms) {
  // Found by street, number and town together, which its name never repeats as typed.
  if (item.featureCode === 'ADDRESS') return 0;
  const name = cleanText(item.baseName || item.name);
  const nameNorm = normalizeText(name);
  const typedNorm = normalizeText(query);
  if (nameNorm !== typedNorm && queryNorms.has(nameNorm)) return LISTED_SPELLING;
  if (nameNorm !== typedNorm) {
    const words = ` ${nameNorm.replace(/-/gu, ' ')}`;
    if ([...queryNorms].some((norm) => words.includes(` ${norm}`))) return 0;
    // Open-Meteo answers in Czech: "London" comes back as Londýn and "Dresden" as Drážďany.
    return item.source === 'Open-Meteo' && typedNorm.length >= MIN_FOREIGN_NAME_LENGTH ? OTHER_LANGUAGE : -3;
  }

  const typed = cleanText(query).toLocaleLowerCase('cs-CZ');
  // Czech names are often typed without accents. A name that has others than the typed ones is another place.
  const leftOutAccents = typedNorm === typed && item.countryCode === 'CZ';
  return name.toLocaleLowerCase('cs-CZ') === typed || leftOutAccents ? EXACT_NAME : EXACT_NAME - OTHER_ACCENTS;
}

function kindPenalty(item, typedNorm) {
  const code = cleanText(item.featureCode);
  if (code.startsWith('PPL') || code === 'STREET' || code === 'ADDRESS') return 0;
  return code === 'MT' && normalizeText(item.baseName) === typedNorm ? NAMED_PEAK : NOT_A_SETTLEMENT;
}

function suggestionScore(item, query, queryNorms) {
  // Our own list of spellings is about places abroad, so there the Czech hamlet of that name comes last.
  const typedNorm = normalizeText(query);
  const isAlias = typedNorm in QUERY_ALIASES;
  if (isAlias && item.countryCode === 'CZ') return -Infinity;
  const isDistrictPrefix = /^okres\s+/iu.test(cleanText(item.baseName || item.name)) && !/^okres\s+/iu.test(typedNorm);
  return Math.log10(prominence(item) + 1) + nameFit(item, query, queryNorms) - kindPenalty(item, typedNorm) - (isDistrictPrefix ? 3 : 0);
}

function isSameTownPart(aNorm, bNorm, queryNorm = '') {
  if (ROMAN_SUFFIX.test(queryNorm)) return false;
  return (aNorm.startsWith(`${bNorm} `) && ROMAN_SUFFIX.test(aNorm.slice(bNorm.length)))
    || (bNorm.startsWith(`${aNorm} `) && ROMAN_SUFFIX.test(bNorm.slice(aNorm.length)));
}

function isSamePlace(a, b, queryNorm = '') {
  // Neighbouring towns have streets of the same name.
  if (a.town && b.town && a.featureCode !== 'MT' && a.town !== b.town) return false;
  const aNorm = normalizeText(a.baseName || a.name);
  const bNorm = normalizeText(b.baseName || b.name);
  if (aNorm !== bNorm && !isSameTownPart(aNorm, bNorm, queryNorm)) return false;
  const kmPerDegree = 111.2;
  const northKm = (a.lat - b.lat) * kmPerDegree;
  const eastKm = (a.lon - b.lon) * kmPerDegree * Math.cos((a.lat * Math.PI) / 180);
  const isAirfield = [a, b].some((item) => cleanText(item.featureCode).startsWith('AIR'));
  return Math.hypot(northKm, eastKm) < (isAirfield ? AIRFIELD_KM : SAME_PLACE_KM);
}

function dedupeSuggestions(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = `${item.lat.toFixed(3)}:${item.lon.toFixed(3)}:${normalizeText(item.baseName || item.name)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function publicSuggestion(item) {
  const population = Number(item.population);
  return {
    id: item.id,
    name: item.name,
    label: item.label,
    subtitle: item.subtitle,
    fullName: item.fullName,
    lat: item.lat,
    lon: item.lon,
    type: item.type,
    source: item.source,
    ...(Number.isFinite(population) && population > 0 ? { population } : {}),
  };
}

/** A web page with status 200 is a failure too. Read as an empty list, it said "no such place" for up to eight days. */
function assertReadable(source, isExpected) {
  if (!isExpected) throw new Error(`${source} sent an unreadable answer.`);
}

async function fetchOpenMeteoSuggestions(query, onlyCountry = '') {
  const params = new URLSearchParams({
    name: query,
    count: onlyCountry ? '100' : '40',
    language: 'cs',
    format: 'json',
    ...(onlyCountry ? { countryCode: onlyCountry } : {}),
  });

  const response = await fetch(`${OPEN_METEO_GEOCODE_URL}?${params}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const error: any = new Error(data?.reason || data?.error || `Open-Meteo geocoding ${response.status}`);
    error.statusCode = response.status;
    error.detail = data;
    throw error;
  }

  // Without a match it leaves `results` out.
  assertReadable('Open-Meteo geocoding', data && typeof data === 'object');
  return (data.results || []).map(formatOpenMeteoItem).filter(Boolean);
}

async function fetchPhotonSuggestions(query) {
  // Photon public instance: lang cs is unsupported (default/de/en/fr only).
  const params = new URLSearchParams({
    q: query,
    lang: 'en',
    limit: '12',
  });

  const response = await fetch(`${PHOTON_URL}?${params}`, {
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    headers: {
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    },
    cache: 'no-store',
  });
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const error: any = new Error(data?.message || `Photon ${response.status}`);
    error.statusCode = response.status;
    error.detail = data;
    throw error;
  }

  assertReadable('Photon', Array.isArray(data?.features));
  return data.features.map(formatPhotonItem).filter(Boolean);
}

async function fetchNominatimSuggestions(query) {
  const params = new URLSearchParams({
    q: query,
    format: 'json',
    addressdetails: '1',
    extratags: '1',
    limit: '8',
    'accept-language': 'cs',
  });

  const response = await fetch(`${NOMINATIM_URL}?${params}`, {
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    headers: {
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    },
    cache: 'no-store',
  });
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const error: any = new Error(`Nominatim ${response.status}`);
    error.statusCode = response.status;
    error.detail = data;
    throw error;
  }

  assertReadable('Nominatim', Array.isArray(data));
  return data.map((item) => formatNominatimItem(item, query)).filter(Boolean);
}

function isSettlementFeature(item) {
  return cleanText(item.featureCode || item.type).startsWith('PPL');
}

function aliasQueriesFor(query) {
  const key = normalizeText(query).replace(/\s+/gu, '');
  return QUERY_ALIASES[key] || [];
}

function queryMatchNorms(query) {
  return new Set([
    normalizeText(query),
    ...aliasQueriesFor(query).map((alias) => normalizeText(alias)),
  ]);
}

function nameMatchesAnyQuery(nameNorm, queryNorms) {
  for (const queryNorm of queryNorms) {
    if (nameNorm === queryNorm || nameNorm.startsWith(queryNorm) || queryNorm.startsWith(nameNorm)) {
      return true;
    }
  }
  return false;
}

/** Settlement with exact/prefix name — not just a military zone or street-adjacent hit. */
function hasStrongSettlementMatch(items, queryNorms) {
  return items.some((item) => {
    if (!isSettlementFeature(item)) return false;
    const nameNorm = normalizeText(item.baseName || item.name);
    return nameMatchesAnyQuery(nameNorm, queryNorms);
  });
}

async function expandWithAliases(fetchFn, query, primary) {
  const aliases = aliasQueriesFor(query);
  if (!aliases.length) return primary;
  const extras = await Promise.all(aliases.map((alias) => fetchFn(alias).catch(() => [])));
  return dedupeSuggestions([...primary, ...extras.flat()]);
}

const reverseCache = new Map();

function settle(promise) {
  return promise.then(
    (value) => ({ status: 'fulfilled', value }),
    (reason) => ({ status: 'rejected', reason }),
  );
}

/** Photon adds addresses and small places but takes a second: an obvious city must not wait for it. */
async function primarySuggestions(query, queryNorms) {
  const photonPending = settle(fetchPhotonSuggestions(query));
  // For a short beginning like "Kol" the worldwide list is full before it gets to Kolín.
  const [openMeteoResult, czechResult] = await Promise.all([
    settle(fetchOpenMeteoSuggestions(query)),
    settle(fetchOpenMeteoSuggestions(query, 'CZ')),
  ]);
  const strong = openMeteoResult.status === 'fulfilled'
    && hasStrongSettlementMatch(openMeteoResult.value, queryNorms);
  if (!strong) return [openMeteoResult, await photonPending, czechResult];

  const gracePeriodOver = new Promise((resolve) => {
    setTimeout(() => resolve({ status: 'fulfilled', value: [] }), PHOTON_GRACE_MS);
  });
  return [openMeteoResult, await Promise.race([photonPending, gracePeriodOver]), czechResult];
}

function reverseResult(lat, lon, source, { name, area, county }) {
  if (!name) return null;
  const label = [area && area !== name ? area : null, county].filter(Boolean).join(' · ');
  return { name, lat, lon, ...(label ? { label } : {}), source };
}

async function reverseFromNominatim(lat, lon) {
  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
    format: 'jsonv2',
    zoom: '14',
    'accept-language': 'cs',
  });
  const response = await fetch(`${NOMINATIM_REVERSE_URL}?${params}`, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(REVERSE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Nominatim ${response.status}`);
  const address = (await response.json())?.address || {};
  return reverseResult(lat, lon, 'nominatim', {
    name: address.city || address.town || address.village || address.municipality || address.hamlet || address.suburb,
    area: address.suburb || address.city_district,
    county: address.county || address.state,
  });
}

async function reverseFromPhoton(lat, lon) {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon), limit: '1' });
  const response = await fetch(`${PHOTON_REVERSE_URL}?${params}`, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(REVERSE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Photon ${response.status}`);
  const properties = (await response.json())?.features?.[0]?.properties || {};
  return reverseResult(lat, lon, 'photon', {
    name: properties.city || properties.town || properties.village || properties.district,
    area: properties.district,
    county: properties.county || properties.state,
  });
}

/** Place name for GPS coordinates. Cached by ~100 m cell: Nominatim allows one request per second. */
async function reverseGeocode(lat, lon) {
  const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
  if (reverseCache.has(key)) return reverseCache.get(key);

  const place =
    (await reverseFromNominatim(lat, lon).catch(() => null)) ||
    (await reverseFromPhoton(lat, lon).catch(() => null));
  if (place) {
    if (reverseCache.size >= REVERSE_CACHE_MAX_ENTRIES) reverseCache.delete(reverseCache.keys().next().value);
    reverseCache.set(key, place);
  }
  return place;
}

async function handleReverse(req, res) {
  const point = parseCoordinates(req.query);
  if (!point) {
    res.status(400).json({ error: 'Chybí platné lat nebo lon.' });
    return;
  }
  const place = await reverseGeocode(point.lat, point.lon);
  if (!place) {
    res.status(404).json({ error: 'Místo se nepodařilo pojmenovat.' });
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800');
  res.status(200).json(place);
}

export default async function handler(req, res) {
  if (req.query.lat != null && req.query.lon != null) {
    await handleReverse(req, res);
    return;
  }

  const query = String(req.query.q || '').trim().slice(0, MAX_QUERY_LENGTH);

  if (query.length < 2) {
    res.status(400).json({ error: 'Hledání potřebuje alespoň 2 znaky.' });
    return;
  }

  try {
    const queryNorms = queryMatchNorms(query);
    const [openMeteoResult, photonResult, czechResult] = await primarySuggestions(query, queryNorms);

    let openMeteo = [czechResult, openMeteoResult].flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    let photon = photonResult.status === 'fulfilled' ? photonResult.value : [];

    if (aliasQueriesFor(query).length) {
      [openMeteo, photon] = await Promise.all([
        expandWithAliases(fetchOpenMeteoSuggestions, query, openMeteo),
        expandWithAliases(fetchPhotonSuggestions, query, photon),
      ]);
    }

    let merged = dedupeSuggestions([...openMeteo, ...photon]);
    let incomplete = [openMeteoResult, photonResult, czechResult].some((result) => result.status === 'rejected');

    // Nominatim only when both primary sources miss a settlement name hit (rate-limited).
    if (merged.length === 0 || !hasStrongSettlementMatch(merged, queryNorms)) {
      const nominatim = await fetchNominatimSuggestions(query).catch(() => {
        incomplete = true;
        return [];
      });
      merged = dedupeSuggestions([...merged, ...nominatim]);
    }

    if (
      openMeteoResult.status === 'rejected'
      && photonResult.status === 'rejected'
      && merged.length === 0
    ) {
      throw openMeteoResult.reason || photonResult.reason || new Error('Geocoding unavailable.');
    }

    const typedNorm = normalizeText(query);
    const ranked = [...merged]
      .map((item) => ({ item, score: suggestionScore(item, query, queryNorms) }))
      .sort((a, b) => b.score - a.score)
      .map(({ item }) => item)
      .filter((item, index, all) => !all.slice(0, index).some((better) => isSamePlace(better, item, typedNorm)))
      .map(publicSuggestion)
      .slice(0, 8);

    res.setHeader(
      'Cache-Control',
      // One source down and nothing from the others is not proof that the place does not exist.
      incomplete ? 'no-store' : 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800',
    );
    res.status(200).json(ranked);
  } catch (error) {
    res.status(error.statusCode || 502).json({
      error: error.message || 'Našeptávání lokací je nedostupné.',
      ...(error.detail ? { detail: error.detail } : {})
    });
  }
}
