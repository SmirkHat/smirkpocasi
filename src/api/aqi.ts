const POLLEN_FIELDS = {
  alder_pollen: 'olše',
  birch_pollen: 'bříza',
  grass_pollen: 'trávy',
  mugwort_pollen: 'pelyněk',
  olive_pollen: 'oliva',
  ragweed_pollen: 'ambrózie',
} as const;

export async function fetchAQI(lat, lon) {
  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    current: [
      'european_aqi',
      'pm10',
      'dust',
      'pm10_wildfires',
      'pm2_5',
      'nitrogen_dioxide',
      'ozone',
      'sulphur_dioxide',
      ...Object.keys(POLLEN_FIELDS),
    ].join(','),
    timezone: 'Europe/Prague'
  });
  
  const response = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${params}`, { signal: AbortSignal.timeout(4500) });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.reason || 'Air quality data unavailable.');
  }
  
  const data = await response.json();
  const current = data.current;
  const pollen = Object.fromEntries(
    Object.entries(POLLEN_FIELDS)
      .map(([key]) => [key, current?.[key] ?? null])
      .filter(([, value]) => typeof value === 'number' && Number.isFinite(value) && value > 0),
  );
  
  return {
    aqi: current.european_aqi,
    pm10: current.pm10,
    dust: current.dust,
    wildfirePm10: current.pm10_wildfires,
    pm25: current.pm2_5,
    no2: current.nitrogen_dioxide,
    o3: current.ozone,
    so2: current.sulphur_dioxide,
    pollen: Object.keys(pollen).length ? pollen : null,
    updatedAt: current.time,
    attribution: 'Data: Open-Meteo (CAMS)'
  };
}
