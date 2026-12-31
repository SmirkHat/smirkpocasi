import type { ReactNode } from 'react'

// Drawn on a 24-unit grid for the 16–20 px circles. The marks identify the
// publisher, while the link and attribution still identify the data service.
function mark(background: string, artwork: ReactNode) {
  return (
    <svg viewBox="0 0 24 24" fill="white" className="block size-full" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill={background} />
      {artwork}
    </svg>
  )
}

export const sourceMarks = {
  dwd: mark('#2353b6',
    <path d="M17.9 5.9A8 8 0 1 0 20 14c.85-4.9-4.8-8.3-9-6a5.05 5.05 0 0 0-1.6 7.5c2.4 3.1 7.2 1.4 6.7-2.2-.35-2.36-3.54-2.8-4.03-.52" fill="none" stroke="white" strokeWidth="2.15" strokeLinecap="round" />
  ),
  geosphere: mark('#004b51',
    <g fill="none" strokeLinecap="round" strokeWidth="2.25">
      <path d="M5 8.5c3.4-1.4 3.6-3 4.1-4.5M4.6 14.8C12 12 12.4 8.9 13.6 4" stroke="#88ede2" />
      <path d="M8.2 19.2c.2-5.8 7.3-4.2 9.5-12.5M13.1 19.8c1-3.2 5.6-3.1 6.7-6.7" stroke="white" />
    </g>
  ),
  ecmwf: mark('#e3f6fe',
    <g fill="none" strokeWidth="3.3">
      <path stroke="#075184" d="M1 8h6q5 0 5 4t5 4h6M1 16h6q5 0 5-4t5-4h6" />
      <path stroke="#13a2cc" d="M6 8h1q5 0 5 4t5 4h1" />
    </g>
  ),
  meteofrance: mark('#00599b',
    <>
      <path d="M14.7 3.6a8.8 8.8 0 0 0 0 16.8c-5.4-4.4-5.4-12.4 0-16.8Z" />
      <path fill="#77d8ff" d="M14 8.3a5.9 5.9 0 0 1 .1 9.3 13 13 0 0 0-.1-9.3Z" />
      <circle cx="17.4" cy="6.8" r="1.85" />
    </>
  ),
  dmi: mark('#18336e',
    <g fill="none" stroke="#fff" strokeWidth="1.95" strokeLinejoin="round" strokeLinecap="round">
      <path d="M6.9 15.4 4.4 8l4.7 2.8L12 5l2.9 5.8L19.6 8l-2.5 7.4ZM7.9 18.6h8.2" />
    </g>
  ),
  noaa: mark('#10479d',
    <>
      <path fill="#00aed8" d="M0 10.2c6-.1 10.1 4.2 12.8 3.7 4.5-.9 6.1-5.8 11.2-6.1V24H0Z" />
      <path d="M1 8.1c5.7.3 8.7 4.4 11.1 4.2 2.7-.2 4.3-5.1 10.6-5.4-5.6 2.2-6.5 9.7-11.6 10.5C10 13.8 5 12.6 1 8.1Z" />
    </>
  ),
  google: mark('#3267df',
    <>
      <path fill="#91d9ff" d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5A6.2 6.2 0 0 0 12 8.3C7.2 10.5 7.6 17.4 12 20.5A8.5 8.5 0 0 1 12 3.5Z" />
      <path d="M4.1 9A8.5 8.5 0 0 0 19.9 15C17 19.6 6 19.5 4.1 9Z" />
    </>
  ),
  meteoswiss: mark('#e53036', <path d="M9.8 4.8h4.4v5h5v4.4h-5v5H9.8v-5h-5V9.8h5Z" />),
  knmi: mark('#124471',
    <>
      <path d="M5 9h3v7h2V9h4v7h2V9h3v9H5Z" />
      <path d="M6 7h12l-2-3-4 1.5L8 4Z" fill="#ffae49" />
    </>
  ),
  eccc: mark('#fcf3ef',
    <path fill="#d42e36" d="m12 2.5 2 4 2.5-1-1 6 3.6-3 .2 2.2 2.2.9-4.9 4.5.7 2-4.6-.7.1 3.6h-1.6l.1-3.6-4.6.7.7-2-4.9-4.5 2.2-.9.2-2.2 3.6 3-1-6 2.5 1Z" />
  ),
  jma: mark('#f1f8ff',
    <g stroke="#0058ad" strokeWidth="2.2" fill="none" strokeLinecap="round">
      <path d="M6 17a6.6 6.6 0 1 1 10.7-1M8.9 14.7a3.3 3.3 0 1 1 5.3-.1" />
      <path d="M12 12v8" />
    </g>
  ),
  cma: mark('#2559a1',
    <path d="M18 10a6.2 6.2 0 0 0-12-1c-4.6.2-4.2 8.3.8 8.3H17a4 4 0 0 0 0-8h-4.8a2.1 2.1 0 0 0 0 4.2h2.5" stroke="white" strokeWidth="2" fill="none" strokeLinecap="round" />
  ),
  chmi: mark('#103779',
    <>
      <circle cx="8.5" cy="8.8" r="4.3" fill="#ffcd55" />
      <path d="M7.5 18a3.8 3.8 0 1 1 .8-7.5 5 5 0 0 1 9.5 1.3 3.1 3.1 0 0 1-.2 6.2Z" />
    </>
  ),
  shmu: mark('#185ead',
    <>
      <path d="m3 14 5.9-8.8 3.4 4.7 3-3.4L21 14Z" />
      <path d="M4.8 17.7q3.5-2.2 7.2 0t7.2 0" fill="none" stroke="#7ee8ff" strokeWidth="2.4" strokeLinecap="round" />
    </>
  ),
  imgw: mark('#12475f',
    <>
      <path d="M0 12h24V0H0Z" fill="#15bfae" />
      <path d="m4 10 5-5 3.2 3.3L15 6l5 4Z" />
      <path d="M4 15.5q2-2 4 0t4 0 4 0 4 0" fill="none" stroke="white" strokeWidth="2.25" strokeLinecap="round" />
    </>
  ),
  smhi: mark('#f2f7fa',
    <g stroke="#172e39" strokeWidth="2.1" fill="none" strokeLinecap="round">
      <path d="M4.5 11h11a3.2 3.2 0 1 0-3.2-3.2M6.5 14.8h7.3a2.6 2.6 0 1 1-2.6 2.6" />
    </g>
  ),
  fmi: mark('#3b3796',
    <g stroke="white" fill="none" strokeWidth="1.9" strokeLinecap="round">
      <path d="M5 7q9 3 14 10M5 12q5.5 1.5 9 7M10 5q6 2 9 7M5 17Q10 10 19 7M10 19q3.5-5.5 9-7M5 12q3-5 9-7" />
    </g>
  ),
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
