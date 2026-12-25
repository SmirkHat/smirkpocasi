import type { ComponentProps, ReactNode } from 'react';

/** The cloud and the sun of our own logo, so every icon belongs to the same family. 20 × 11 units. */
const CLOUD =
  'M15.6 2.2c-.45 0-.89.07-1.3.2A3.58 3.58 0 0 0 10.93 0C9.25 0 7.85 1.15 7.46 2.71A2.45 2.45 0 0 0 5.97 2.2 2.48 2.48 0 0 0 3.49 4.68c0 .33.07.65.19.94A2.75 2.75 0 1 0 2.75 11H15.6a4.4 4.4 0 1 0 0-8.8Z';
const LIGHT = '#e1e8ed';
const DARK = '#93a4b3';
const SUN = '#ffac33';
const MOON = '#f7dc93';
const RAIN = 'var(--info)';
const RAYS = Array.from({ length: 8 }, (_, index) => index * 45);

function Cloud({ x, y, scale, dark }: { x: number; y: number; scale: number; dark?: boolean }) {
  return <path d={CLOUD} fill={dark ? DARK : LIGHT} transform={`translate(${x} ${y}) scale(${scale})`} />;
}

function Sun({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g transform={`translate(${x} ${y})`} fill={SUN} stroke={SUN} strokeLinecap="round">
      <circle r={r} stroke="none" />
      {RAYS.map((angle) => (
        <path key={angle} strokeWidth={r * 0.44} d={`M0 ${-r * 1.58}V${-r * 1.9}`} transform={`rotate(${angle})`} />
      ))}
    </g>
  );
}

function Moon({ x, y, scale }: { x: number; y: number; scale: number }) {
  return <path fill={MOON} transform={`translate(${x} ${y}) scale(${scale})`} d="M8.3 2.2A8.6 8.6 0 1 1-.5-8.6 7 7 0 0 0 8.3 2.2Z" />;
}

type Fall = 'drizzle' | 'rain' | 'snow' | 'ice' | 'hail' | 'storm';

function Drop({ x, short }: { x: number; short?: boolean }) {
  return <path stroke={RAIN} strokeWidth="1.9" strokeLinecap="round" d={short ? `M${x + 0.2} 17l-.5 1.5` : `M${x + 0.7} 16.4l-1.4 4.2`} />;
}

function Flake({ x, y }: { x: number; y: number }) {
  return <path stroke="#fff" strokeWidth="1" strokeLinecap="round" d={`M${x} ${y - 1.9}v3.8M${x - 1.65} ${y - 0.95}l3.3 1.9M${x + 1.65} ${y - 0.95}l-3.3 1.9`} />;
}

function Falling({ kind, count }: { kind: Fall; count: number }) {
  const places = count === 2 ? [8.4, 14.4] : [6, 11.6, 17.2];
  if (kind === 'storm' || kind === 'hail') {
    return (
      <>
        <path fill="#ffd23f" d="M12.9 12.6 8.6 18h2.7l-1.4 4.6 5.3-6.3h-3l2.1-3.7Z" />
        {kind === 'storm' ? <><Drop x={5.8} /><Drop x={18} /></> : <><circle cx="5.8" cy="18.4" r="1.5" fill="#fff" /><circle cx="18.2" cy="18.4" r="1.5" fill="#fff" /></>}
      </>
    );
  }
  return places.map((x, index) => {
    if (kind === 'snow' || (kind === 'ice' && index % 2)) return <Flake key={x} x={x} y={18.1 + (index % 2) * 0.9} />;
    return <Drop key={x} x={x} short={kind === 'drizzle'} />;
  });
}

type Scene = { sky?: 'sun' | 'moon'; cloud?: 'small' | 'light' | 'dark' | 'double' | 'unknown'; fog?: boolean; fall?: Fall; count?: number };

function scene({ sky, cloud, fog, fall, count = 3 }: Scene): ReactNode {
  if (!cloud) return sky === 'moon' ? <Moon x={11.8} y={12.2} scale={1.12} /> : <Sun x={12} y={12} r={5.6} />;
  if (cloud === 'small') {
    return (
      <>
        {sky === 'moon' ? <Moon x={11} y={10.8} scale={1} /> : <Sun x={10.6} y={10.6} r={4.9} />}
        <Cloud x={10.6} y={14} scale={0.62} />
      </>
    );
  }
  if (cloud === 'unknown') return <Cloud x={2} y={6.5} scale={1} dark />;
  const dark = cloud === 'dark';
  if (fall || fog) {
    return (
      <>
        {sky === 'moon' ? <Moon x={7} y={6.2} scale={0.55} /> : null}
        {sky === 'sun' ? <Sun x={7.6} y={6.7} r={3.1} /> : null}
        <Cloud x={sky ? 4.6 : 2} y={sky ? 4.7 : 2.6} scale={sky ? 0.9 : 1} dark={dark} />
        {fall ? <Falling kind={fall} count={count} /> : null}
        {fog ? <path stroke={DARK} strokeWidth="1.8" strokeLinecap="round" d="M3.4 17h12.4M19.4 17h1.2M6.4 20.9h13.4M3.4 20.9h.2" /> : null}
      </>
    );
  }
  if (sky) {
    return (
      <>
        {sky === 'moon' ? <Moon x={8.2} y={9} scale={0.74} /> : <Sun x={8.6} y={8.8} r={3.9} />}
        <Cloud x={4.8} y={10} scale={0.94} />
      </>
    );
  }
  return (
    <>
      <Cloud x={9} y={4.4} scale={0.72} dark />
      <Cloud x={1.4} y={7.6} scale={1} />
    </>
  );
}

function icon(parts: Scene) {
  return function WeatherIcon(props: ComponentProps<'svg'>) {
    return (
      <svg viewBox="0 0 24 24" fill="none" {...props}>
        {scene(parts)}
      </svg>
    );
  };
}

export const icons = {
  clear: icon({ sky: 'sun' }),
  clearNight: icon({ sky: 'moon' }),
  mostlyClear: icon({ sky: 'sun', cloud: 'small' }),
  mostlyClearNight: icon({ sky: 'moon', cloud: 'small' }),
  partlyCloudy: icon({ sky: 'sun', cloud: 'light' }),
  partlyCloudyNight: icon({ sky: 'moon', cloud: 'light' }),
  overcast: icon({ cloud: 'double' }),
  fog: icon({ cloud: 'light', fog: true }),
  drizzleLight: icon({ cloud: 'light', fall: 'drizzle', count: 2 }),
  drizzle: icon({ cloud: 'light', fall: 'drizzle' }),
  rainLight: icon({ cloud: 'light', fall: 'rain', count: 2 }),
  rain: icon({ cloud: 'light', fall: 'rain' }),
  rainHeavy: icon({ cloud: 'dark', fall: 'rain' }),
  freezing: icon({ cloud: 'light', fall: 'ice' }),
  snowLight: icon({ cloud: 'light', fall: 'snow', count: 2 }),
  snow: icon({ cloud: 'light', fall: 'snow' }),
  snowHeavy: icon({ cloud: 'dark', fall: 'snow' }),
  showers: icon({ sky: 'sun', cloud: 'light', fall: 'rain', count: 2 }),
  showersNight: icon({ sky: 'moon', cloud: 'light', fall: 'rain', count: 2 }),
  showersHeavy: icon({ sky: 'sun', cloud: 'dark', fall: 'rain' }),
  showersHeavyNight: icon({ sky: 'moon', cloud: 'dark', fall: 'rain' }),
  snowShowers: icon({ sky: 'sun', cloud: 'light', fall: 'snow', count: 2 }),
  snowShowersNight: icon({ sky: 'moon', cloud: 'light', fall: 'snow', count: 2 }),
  storm: icon({ cloud: 'dark', fall: 'storm' }),
  hail: icon({ cloud: 'dark', fall: 'hail' }),
  unknown: icon({ cloud: 'unknown' }),
};
