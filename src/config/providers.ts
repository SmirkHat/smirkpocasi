const viteEnv: Partial<ImportMetaEnv> = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {};
const OPTIONAL_API_PROVIDERS_ENABLED =
  viteEnv.VITE_ENABLE_API_KEY_PROVIDERS === 'true' ||
  (typeof process !== 'undefined' && process.env?.VITE_ENABLE_API_KEY_PROVIDERS === 'true') ||
  (typeof process !== 'undefined' && process.env?.ENABLE_API_KEY_PROVIDERS === 'true');
const EXPERIMENTAL_SOURCES_ENABLED =
  viteEnv.VITE_ENABLE_EXPERIMENTAL_SOURCES === 'true' ||
  (typeof process !== 'undefined' && process.env?.VITE_ENABLE_EXPERIMENTAL_SOURCES === 'true') ||
  (typeof process !== 'undefined' && process.env?.ENABLE_EXPERIMENTAL_SOURCES === 'true');

export const PROVIDERS = [
  {
    id: 'chmi',
    name: 'ČHMÚ Stanice',
    enabled: true,
    weight: 0,
    url: 'https://opendata.chmi.cz/',
    coverage: { latMin: 48.3, latMax: 51.2, lonMin: 11.8, lonMax: 19.1 }
  },
  {
    id: 'aviation',
    name: 'Letecké METAR/TAF',
    enabled: true,
    weight: 0,
    url: 'https://aviationweather.gov/',
    coverage: { latMin: 48.3, latMax: 51.2, lonMin: 11.8, lonMax: 19.1 }
  },
  {
    id: 'brightsky',
    name: 'DWD Brightsky',
    enabled: true,
    weight: 0,
    url: 'https://brightsky.dev/',
    coverage: { latMin: 47, latMax: 55.5, lonMin: 5.5, lonMax: 15.5 }
  },
  {
    id: 'shmu',
    name: 'SHMÚ Stanice',
    type: 'Pozorování',
    enabled: true,
    weight: 0,
    url: 'https://www.shmu.sk/',
    coverage: { latMin: 47.5, latMax: 49.8, lonMin: 16.5, lonMax: 22.8 }
  },
  {
    id: 'geosphere',
    name: 'GeoSphere Austria',
    type: 'Pozorování',
    enabled: true,
    weight: 0,
    url: 'https://data.hub.geosphere.at/',
    coverage: { latMin: 46.2, latMax: 49.2, lonMin: 9.4, lonMax: 17.3 }
  },
  {
    id: 'imgw',
    name: 'IMGW-PIB Stanice',
    type: 'Pozorování',
    enabled: true,
    weight: 0,
    url: 'https://danepubliczne.imgw.pl/',
    coverage: { latMin: 49.0, latMax: 55.0, lonMin: 14.0, lonMax: 24.5 }
  },
  {
    id: 'aladin',
    name: 'Aladin (ČHMÚ)',
    enabled: true,
    weight: 5,
    url: 'https://www.chmi.cz/',
    coverage: { latMin: 48.3, latMax: 51.2, lonMin: 11.8, lonMax: 19.1 }
  },
  {
    id: 'ecmwf_ifs',
    name: 'ECMWF IFS',
    enabled: true,
    weight: 3,
    endpoint: '/v1/ecmwf'
  },
  {
    id: 'ecmwf_aifs',
    name: 'ECMWF AIFS',
    enabled: true,
    weight: 3,
    endpoint: '/v1/ecmwf',
    model: 'ecmwf_aifs025_single'
  },
  {
    // AIFS EPS, AICON and C-LAEF replaced GEM, GEPS, GEFS and KNMI in December 2026. Temperature got 2 to 5 % better,
    // proven for November and December only. From May to October a test with AIFS EPS alone found no change; AICON and
    // C-LAEF have no older archive, and January to April was not tested. By July the benchmark will have three warm
    // months of all three: whichever is behind GFS there needs a new test. See docs/weather-sources.md.
    id: 'ecmwf_aifs_eps_mean',
    name: 'ECMWF AIFS EPS Mean',
    type: 'Ensemble mean',
    enabled: true,
    weight: 3,
    model: 'ecmwf_aifs025_ensemble_mean'
  },
  {
    // No model means DWD's own blend: ICON-D2, then ICON-EU, then global. It repeats ICON-D2 for two days on purpose:
    // together they give the best short-range model a high weight that drops once it runs out.
    id: 'icon_seamless',
    name: 'DWD ICON',
    enabled: true,
    weight: 3,
    endpoint: '/v1/dwd-icon'
  },
  {
    id: 'icon_d2',
    name: 'DWD ICON-D2',
    enabled: true,
    weight: 5,
    endpoint: '/v1/dwd-icon',
    model: 'icon_d2',
    // Among sixteen sources weight 5 is so diluted that the consensus trailed ICON itself in the first hours. More
    // than 15 starts to lose on the second day, and wind gets worse with any increase.
    fieldWeights: { temperature: 15, apparentTemperature: 15, precipitation: 15, precipitationProbability: 15 },
    coverage: { latMin: 34, latMax: 72, lonMin: -12, lonMax: 45 }
  },
  {
    // DWD's machine-learning model, 13 km. Alone it is as close as ICON for two days.
    id: 'aicon',
    name: 'DWD AICON',
    enabled: true,
    weight: 3,
    endpoint: '/v1/dwd-icon',
    model: 'dwd_aicon_global_native'
  },
  {
    id: 'icon_eu_eps_mean',
    name: 'DWD ICON-EU EPS Mean',
    type: 'Ensemble mean',
    enabled: true,
    weight: 3,
    model: 'dwd_icon_eu_eps_ensemble_mean',
    coverage: { latMin: 34, latMax: 72, lonMin: -12, lonMax: 45 }
  },
  {
    // Named explicitly, because the blend silently turns into ARPEGE past 48 h and everywhere east of about 14.7°E.
    id: 'arome',
    name: 'Météo-France AROME',
    enabled: true,
    weight: 6,
    endpoint: '/v1/meteofrance',
    model: 'meteofrance_arome_france'
  },
  {
    id: 'arpege',
    name: 'Météo-France ARPEGE',
    enabled: true,
    weight: 2,
    endpoint: '/v1/meteofrance',
    model: 'arpege_europe',
    coverage: { latMin: 20, latMax: 75, lonMin: -20, lonMax: 50 }
  },
  {
    id: 'gfs',
    name: 'NOAA GFS',
    enabled: true,
    weight: 2,
    endpoint: '/v1/gfs'
  },
  {
    id: 'graphcast',
    name: 'AI GFS GraphCast',
    // Open-Meteo returns only nulls for this model.
    enabled: false,
    weight: 1,
    endpoint: '/v1/gfs',
    model: 'gfs_graphcast025'
  },
  {
    id: 'gefs025_mean',
    name: 'NOAA GEFS 0.25° Mean',
    type: 'Ensemble mean',
    // The mix is better without it. GFS stays: without both the sixth day got 3 % worse from November to April, and no
    // other model sends the UV index.
    enabled: false,
    weight: 2,
    model: 'ncep_gefs025_ensemble_mean'
  },
  {
    id: 'gem',
    name: 'GEM Global',
    // Off by 1.9 °C on the second day against 1.0 for AICON and the AIFS ensemble, which replaced both GEM sources.
    enabled: false,
    weight: 1,
    endpoint: '/v1/gem'
  },
  {
    id: 'gem_geps_mean',
    name: 'GEM GEPS Mean',
    type: 'Ensemble mean',
    enabled: false,
    weight: 1,
    model: 'cmc_gem_geps_ensemble_mean'
  },
  {
    id: 'ecmwf_ifs_eps_mean',
    name: 'ECMWF IFS EPS Mean',
    type: 'Ensemble mean',
    enabled: true,
    weight: 3,
    model: 'ecmwf_ifs025_ensemble_mean'
  },
  {
    // Orthogonal diffusion AI architecture (0.1° hourly to 15 d) — complements physics & GNN/AIFS models.
    id: 'weathernext3',
    name: 'Google WeatherNext 3',
    type: 'Ensemble mean',
    enabled: true,
    weight: 2,
    model: 'google_weathernext3_ensemble_mean',
    attribution: 'Google DeepMind WeatherNext 3 přes Open-Meteo (CC BY 4.0)'
  },
  {
    id: 'claef',
    name: 'GeoSphere C-LAEF',
    enabled: true,
    weight: 3,
    endpoint: '/v1/forecast',
    model: 'geosphere_claef_austria',
    attribution: 'GeoSphere Austria přes Open-Meteo (CC BY 4.0)',
    coverage: { latMin: 43.1, latMax: 51.4, lonMin: 5.1, lonMax: 22.5 }
  },
  {
    // 2 km / 120 h Alpine/Central European ensemble; northern edge ~49.9°N (covers Brno/Plzeň/ČB, skips Praha/Ostrava).
    id: 'icon_ch2_eps_mean',
    name: 'MeteoSwiss ICON-CH2 EPS',
    type: 'Ensemble mean',
    enabled: true,
    weight: 2,
    model: 'meteoswiss_icon_ch2_ensemble_mean',
    attribution: 'MeteoSwiss přes Open-Meteo (CC BY 4.0)',
    coverage: { latMin: 43.1, latMax: 49.9, lonMin: 5.1, lonMax: 17.3 }
  },
  {
    // Harmonie stops at about 60 h. The *_seamless variants carry on as a copy of ECMWF IFS, so they would count it twice.
    id: 'knmi_harmonie',
    name: 'KNMI HARMONIE',
    enabled: true,
    weight: 1,
    endpoint: '/v1/forecast',
    model: 'knmi_harmonie_arome_europe',
    attribution: 'KNMI přes Open-Meteo (CC BY 4.0)',
    // In Czechia the consensus is the same without it, and C-LAEF is better. At nine places further west it still makes
    // the wind 0.5 % better.
    coverage: { latMin: 40, latMax: 62, lonMin: -12, lonMax: 11.5 }
  },
  {
    id: 'dmi_harmonie',
    name: 'DMI HARMONIE',
    enabled: true,
    weight: 2,
    endpoint: '/v1/forecast',
    model: 'dmi_harmonie_arome_europe',
    attribution: 'DMI přes Open-Meteo (CC BY 4.0)'
  },
  {
    id: 'jma',
    name: 'JMA GSM/MSM',
    // Worst model against ČHMÚ stations (wind off by 6 km/h), and the consensus improved without it.
    enabled: false,
    weight: 1,
    endpoint: '/v1/jma'
  },
  {
    id: 'cma',
    name: 'CMA GRAPES',
    // Worst temperature against ČHMÚ stations, and the consensus improved without it.
    enabled: false,
    weight: 1,
    endpoint: '/v1/cma'
  },
  {
    id: 'yr',
    name: 'Yr.no',
    enabled: true,
    weight: 3,
    url: 'https://www.yr.no/'
  },
  {
    id: 'smhi',
    name: 'SMHI',
    type: 'Národní služba',
    attribution: 'SMHI open data (snow1g) — Nordics',
    enabled: true,
    weight: 3,
    url: 'https://opendata.smhi.se/',
    coverage: { latMin: 54.5, latMax: 71.5, lonMin: 4, lonMax: 32 }
  },
  {
    id: 'fmi',
    name: 'FMI',
    type: 'Národní služba',
    attribution: 'Finnish Meteorological Institute open data',
    enabled: true,
    weight: 3,
    url: 'https://en.ilmatieteenlaitos.fi/',
    coverage: { latMin: 55, latMax: 72, lonMin: 5, lonMax: 32 }
  },
  {
    id: 'nws',
    name: 'NWS',
    type: 'Národní služba',
    attribution: 'US National Weather Service (api.weather.gov)',
    enabled: true,
    weight: 3,
    url: 'https://www.weather.gov/',
    coverage: { latMin: 18, latMax: 72, lonMin: -180, lonMax: -65 }
  },
  {
    id: 'meteoam',
    name: 'Meteo AM',
    type: 'Neoficiální',
    attribution: 'Meteorologia Aeronautica Militare (api.meteoam.it)',
    enabled: true,
    weight: 2,
    url: 'https://www.meteoam.it/',
    coverage: { latMin: 35.5, latMax: 47.5, lonMin: 6.2, lonMax: 19.2 }
  },
  {
    id: 'bmkg',
    name: 'BMKG',
    type: 'Národní služba',
    attribution: 'BMKG Indonesia',
    enabled: true,
    weight: 2,
    url: 'https://www.bmkg.go.id/',
    coverage: { latMin: -11.5, latMax: 6.5, lonMin: 94.5, lonMax: 141.5 }
  },
  {
    id: 'weathercom',
    name: 'Weather.com',
    type: 'Neoficiální',
    attribution: 'Weather.com / The Weather Channel (neoficiální web API)',
    enabled: true,
    weight: 2,
    url: 'https://weather.com/'
  },
  {
    id: 'wttr',
    name: 'wttr.in',
    enabled: true,
    weight: 1,
    url: 'https://wttr.in/'
  },
  {
    id: 'pocasicz',
    name: 'Počasí.cz / Seznam',
    type: 'Experimentální',
    attribution: 'Počasí.cz / Seznam.cz, podle Seznam blogu data z Windy.com',
    enabled: EXPERIMENTAL_SOURCES_ENABLED,
    weight: 1,
    url: 'https://www.pocasi.cz/'
  },
  {
    // Read off the pages of the site, which has no free JSON API of its own — its developer API is Meteosource, the
    // paid service in its footer. One page is about 150 kB rendered for every request, so keep it to the home bundle.
    id: 'meteocentrum',
    name: 'Meteocentrum.cz',
    type: 'Experimentální',
    attribution: 'Meteocentrum.cz (IFYS, s.r.o.) — odečteno z předpovědních stránek, oficiální API je Meteosource',
    enabled: EXPERIMENTAL_SOURCES_ENABLED,
    weight: 1,
    url: 'https://www.meteocentrum.cz/predpoved-pocasi',
    coverage: { latMin: 48.3, latMax: 51.2, lonMin: 11.8, lonMax: 19.1 }
  },
  {
    id: 'opensensemap',
    name: 'openSenseMap',
    type: 'Kontrolní data',
    enabled: true,
    weight: 0,
    url: 'https://opensensemap.org/'
  },
  {
    id: 'sensorcommunity',
    name: 'Sensor.Community',
    type: 'Kontrolní data',
    attribution: 'Sensor.Community (ODC-DbCL 1.0)',
    enabled: true,
    weight: 0,
    url: 'https://sensor.community/'
  },
  {
    id: 'inpocasi',
    name: 'In-počasí stanice',
    type: 'Kontrolní data',
    attribution: 'In-počasí (agregace stanic)',
    enabled: true,
    weight: 0,
    url: 'https://www.in-pocasi.cz/',
    coverage: { latMin: 48.3, latMax: 51.2, lonMin: 11.8, lonMax: 19.1 }
  },
  {
    id: 'weatherapi',
    name: 'WeatherAPI.com',
    enabled: OPTIONAL_API_PROVIDERS_ENABLED,
    weight: 2,
    url: 'https://www.weatherapi.com/'
  },
  {
    id: 'pirateweather',
    name: 'Pirate Weather',
    enabled: OPTIONAL_API_PROVIDERS_ENABLED,
    weight: 2,
    url: 'https://pirateweather.net/'
  },
  {
    id: 'openweathermap',
    name: 'OpenWeatherMap',
    enabled: OPTIONAL_API_PROVIDERS_ENABLED,
    weight: 2,
    url: 'https://openweathermap.org/'
  },
  {
    id: 'tomorrowio',
    name: 'Tomorrow.io',
    type: 'API klíč',
    attribution: 'Tomorrow.io Weather API (free tier: ~3 rps / 25 req/h / 500/day)',
    enabled: OPTIONAL_API_PROVIDERS_ENABLED,
    weight: 2,
    url: 'https://www.tomorrow.io/'
  },
  {
    id: 'meteosource',
    name: 'Meteosource',
    type: 'API klíč',
    attribution: 'Meteosource Weather API',
    enabled: OPTIONAL_API_PROVIDERS_ENABLED,
    weight: 2,
    url: 'https://www.meteosource.com/'
  },
  {
    id: 'xweather',
    name: 'Xweather',
    type: 'API klíč',
    attribution: 'Xweather Weather API (formerly AerisWeather)',
    enabled: OPTIONAL_API_PROVIDERS_ENABLED,
    weight: 2,
    url: 'https://www.xweather.com/'
  },
  {
    id: 'weatherbit',
    name: 'Weatherbit',
    type: 'API klíč',
    attribution: 'Weatherbit (Free: current + 7d daily, 50 req/day — no hourly)',
    enabled: OPTIONAL_API_PROVIDERS_ENABLED,
    weight: 2,
    url: 'https://www.weatherbit.io/',
    requiredEnv: ['WEATHERBIT_KEY', 'WEATHER_BIT_KEY']
  },
  {
    id: 'accuweather',
    name: 'AccuWeather',
    type: 'Neoficiální',
    attribution: 'AccuWeather (neoficiální web klíč · current + 24 h; ACCUWEATHER_KEY → až 120 h)',
    enabled: true,
    weight: 2,
    url: 'https://www.accuweather.com/'
  },
  {
    id: 'netatmo',
    name: 'Netatmo PWS',
    type: 'Kontrolní data',
    enabled: OPTIONAL_API_PROVIDERS_ENABLED,
    weight: 0,
    url: 'https://dev.netatmo.com/'
  },
  {
    id: 'wunderground',
    name: 'Weather Underground PWS',
    type: 'Kontrolní data',
    enabled: OPTIONAL_API_PROVIDERS_ENABLED,
    weight: 0,
    url: 'https://www.wunderground.com/',
    requiredEnv: ['WUNDERGROUND_KEY']
  }
];
