// Original site icons and their download URLs are documented in docs/source-icons.md.
export const sourceMarks = {
  dwd: { name: 'Deutscher Wetterdienst', url: 'https://www.dwd.de/', icon: '/source-icons/dwd.ico', fit: 'bg-white p-[8%]' },
  geosphere: { name: 'GeoSphere Austria', url: 'https://www.geosphere.at/', icon: 'https://www.geosphere.at/apple-touch-icon.png', fit: 'bg-white' },
  ecmwf: { name: 'ECMWF', url: 'https://www.ecmwf.int/', icon: '/source-icons/ecmwf.png', fit: 'bg-white p-[7%]' },
  dmi: { name: 'DMI', url: 'https://www.dmi.dk/', icon: '/source-icons/dmi.png', fit: 'bg-white' },
  meteofrance: { name: 'Météo-France', url: 'https://meteofrance.com/', icon: '/source-icons/meteofrance.png', fit: 'bg-white p-[6%]' },
  chmi: { name: 'ČHMÚ', url: 'https://www.chmi.cz/', icon: '/source-icons/chmi.ico', fit: 'bg-[#0e2e84] p-[9%]' },
  imgw: { name: 'IMGW-PIB', url: 'https://imgw.pl/', icon: '/source-icons/imgw.png', fit: 'bg-white' },
  smhi: { name: 'SMHI', url: 'https://www.smhi.se/', icon: '/source-icons/smhi.png', fit: 'bg-white p-[5%]' },
  shmu: { name: 'SHMÚ', url: 'https://www.shmu.sk/', icon: '/source-icons/shmu.png', fit: 'bg-white p-[5%]' },
  fmi: { name: 'FMI', url: 'https://en.ilmatieteenlaitos.fi/', icon: '/source-icons/fmi.ico', fit: 'bg-[#303193]' },
  cma: { name: 'CMA', url: 'https://www.cma.gov.cn/', icon: '/source-icons/cma.ico', fit: 'bg-white' },
  jma: { name: 'JMA', url: 'https://www.jma.go.jp/', icon: '/source-icons/jma.ico', fit: 'bg-white p-[7%]' },
  eccc: { name: 'Environment and Climate Change Canada', url: 'https://weather.gc.ca/', icon: '/source-icons/eccc.ico', fit: 'bg-white p-[8%]' },
  google: { name: 'Google DeepMind', url: 'https://deepmind.google/', icon: '/source-icons/google.ico', fit: 'bg-white' },
  knmi: { name: 'KNMI', url: 'https://www.knmi.nl/', icon: '/source-icons/knmi.png', fit: 'bg-white p-[4%]' },
  meteoswiss: { name: 'MeteoSwiss', url: 'https://www.meteoswiss.admin.ch/', icon: '/source-icons/meteoswiss.png', fit: 'bg-white p-[5%]' },
  noaa: { name: 'NOAA National Weather Service', url: 'https://www.weather.gov/', icon: '/source-icons/noaa.ico', fit: 'bg-white' },
  yr: { name: 'Yr', url: 'https://www.yr.no/', icon: '/source-icons/yr.png', fit: 'bg-white' },
}

type Publisher = keyof typeof sourceMarks

const publishers: Record<string, Publisher> = {
  icon_seamless: 'dwd', icon_d2: 'dwd', aicon: 'dwd', icon_eu_eps_mean: 'dwd',
  mosmix: 'dwd', mosmix_around: 'dwd', brightsky: 'dwd',
  claef: 'geosphere', claef_p10: 'geosphere', claef_p50: 'geosphere', claef_p90: 'geosphere',
  ecmwf_ifs: 'ecmwf', ecmwf_aifs: 'ecmwf', ecmwf_ifs_eps_mean: 'ecmwf', ecmwf_aifs_eps_mean: 'ecmwf',
  arome: 'meteofrance', arpege: 'meteofrance', meteofrance_point: 'meteofrance',
  gfs: 'noaa', gefs025_mean: 'noaa', aviation: 'noaa', nws: 'noaa',
  graphcast: 'google', weathernext3: 'google',
  gem: 'eccc', gem_geps_mean: 'eccc',
  icon_ch2_eps_mean: 'meteoswiss', knmi_harmonie: 'knmi', dmi_harmonie: 'dmi', aladin: 'chmi',
}

export function sourcePublisher(id?: string): Publisher | undefined {
  if (!id) return
  const key = id.split('-', 1)[0]
  if (Object.hasOwn(publishers, key)) return publishers[key]
  if (Object.hasOwn(sourceMarks, key)) return key as Publisher
}
