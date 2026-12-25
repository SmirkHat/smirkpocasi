import type { ComponentProps, ReactNode } from 'react';

export type WeatherIconProps = ComponentProps<'svg'> & {
  /** The smirk of the logo, for sizes where it can be read. Left out when the weather is no laughing matter. */
  face?: boolean;
  /** Dark edges, for a picture that stands on the colour of the sky. */
  outlined?: boolean;
};

/** The cloud and the sun of our own logo, so every icon belongs to the same family. 20 × 11 units. */
const CLOUD =
  'M15.6 2.2c-.45 0-.89.07-1.3.2A3.58 3.58 0 0 0 10.93 0C9.25 0 7.85 1.15 7.46 2.71A2.45 2.45 0 0 0 5.97 2.2 2.48 2.48 0 0 0 3.49 4.68c0 .33.07.65.19.94A2.75 2.75 0 1 0 2.75 11H15.6a4.4 4.4 0 1 0 0-8.8Z';
const INK = '#292f33';
const LIGHT = '#e1e8ed';
const DARK = '#93a4b3';
const SUN = '#ffac33';
/** Yellow, because a warm sky has the very colour of the sun. */
const SUN_ON_SKY = '#ffe14d';
const MOON = '#f7dc93';
const RAIN = '#38bdf8';
const RAYS = Array.from({ length: 8 }, (_, index) => index * 45);

function Face({ x, y, scale }: { x: number; y: number; scale: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} fill={INK} stroke={INK} strokeLinecap="round">
      <path strokeWidth=".7" fill="none" d="M6.1 5.5Q7 4.2 8.6 4M12.9 3.9q1.5.1 2.6 1.4M6.75 6.7q.85-.5 2.4-.45M11.1 6.6q.85-.5 2.4-.45" />
      <path stroke="none" d="M8.2 6.3h1.4v.4a.7.7 0 0 1-1.4 0ZM12.5 6.2h1.4v.4a.7.7 0 0 1-1.4 0ZM8.7 9.8c1.7.05 2.5-.05 3.9-.8.2-.1.4.05.3.25-.4.8-.9 1.1-1.6 1.1l-2.6-.2c-.2 0-.2-.35 0-.35Z" />
    </g>
  );
}

/** Extra width of the dark edge around a shape, in units of the picture. It keeps a white cloud readable on a bright sky. */
const EDGE = 1.5;

const edgeOf = (outlined: boolean | undefined, scale = 1) => (outlined ? { stroke: INK, strokeWidth: EDGE / scale, strokeLinejoin: 'round' as const, paintOrder: 'stroke' } : {});

function Cloud({ x, y, scale, dark, face, outlined }: { x: number; y: number; scale: number; dark?: boolean; face?: boolean; outlined?: boolean }) {
  return (
    <>
      <path d={CLOUD} fill={dark ? DARK : LIGHT} transform={`translate(${x} ${y}) scale(${scale})`} {...edgeOf(outlined, scale)} />
      {face ? <Face x={x} y={y} scale={scale} /> : null}
    </>
  );
}

/** A line has no fill to put an edge around, so a wider one lies under it. */
function Line({ outlined, width, ...props }: { outlined?: boolean; width: number } & ComponentProps<'path'>) {
  return (
    <>
      {outlined ? <path {...props} stroke={INK} strokeWidth={width + EDGE} strokeLinecap="round" /> : null}
      <path {...props} strokeWidth={width} strokeLinecap="round" />
    </>
  );
}

function Sun({ x, y, r, outlined }: { x: number; y: number; r: number; outlined?: boolean }) {
  const color = outlined ? SUN_ON_SKY : SUN;
  return (
    <g transform={`translate(${x} ${y})`}>
      {RAYS.map((angle) => (
        <Line key={angle} outlined={outlined} stroke={color} width={r * 0.44} d={`M0 ${-r * 1.58}V${-r * 1.9}`} transform={`rotate(${angle})`} />
      ))}
      <circle r={r} fill={color} {...edgeOf(outlined)} />
    </g>
  );
}

function Moon({ x, y, scale, outlined }: { x: number; y: number; scale: number; outlined?: boolean }) {
  return <path fill={MOON} transform={`translate(${x} ${y}) scale(${scale})`} d="M8.3 2.2A8.6 8.6 0 1 1-.5-8.6 7 7 0 0 0 8.3 2.2Z" {...edgeOf(outlined, scale)} />;
}

type Fall = 'drizzle' | 'rain' | 'snow' | 'ice' | 'hail' | 'storm';

function Drop({ x, short, outlined }: { x: number; short?: boolean; outlined?: boolean }) {
  return <Line outlined={outlined} stroke={RAIN} width={1.9} d={short ? `M${x + 0.2} 17l-.5 1.5` : `M${x + 0.7} 16.4l-1.4 4.2`} />;
}

function Flake({ x, y, outlined }: { x: number; y: number; outlined?: boolean }) {
  return <Line outlined={outlined} stroke="#fff" width={1} d={`M${x} ${y - 1.9}v3.8M${x - 1.65} ${y - 0.95}l3.3 1.9M${x + 1.65} ${y - 0.95}l-3.3 1.9`} />;
}

function Falling({ kind, count, outlined }: { kind: Fall; count: number; outlined?: boolean }) {
  const places = count === 2 ? [8.4, 14.4] : [6, 11.6, 17.2];
  if (kind === 'storm' || kind === 'hail') {
    return (
      <>
        {kind === 'storm' ? <><Drop x={5.8} outlined={outlined} /><Drop x={18} outlined={outlined} /></> : <><circle cx="5.8" cy="18.4" r="1.5" fill="#fff" {...edgeOf(outlined)} /><circle cx="18.2" cy="18.4" r="1.5" fill="#fff" {...edgeOf(outlined)} /></>}
        <path fill="#ffd23f" d="M12.9 12.6 8.6 18h2.7l-1.4 4.6 5.3-6.3h-3l2.1-3.7Z" {...edgeOf(outlined)} />
      </>
    );
  }
  return places.map((x, index) => {
    if (kind === 'snow' || (kind === 'ice' && index % 2)) return <Flake key={x} x={x} y={18.1 + (index % 2) * 0.9} outlined={outlined} />;
    return <Drop key={x} x={x} short={kind === 'drizzle'} outlined={outlined} />;
  });
}

type Scene = { sky?: 'sun' | 'moon'; cloud?: 'small' | 'light' | 'dark' | 'double' | 'unknown'; fog?: boolean; fall?: Fall; count?: number };

function scene({ sky, cloud, fog, fall, count = 3 }: Scene, face?: boolean, outlined?: boolean): ReactNode {
  if (!cloud) return sky === 'moon' ? <Moon x={11.8} y={12.2} scale={1.12} outlined={outlined} /> : <><Sun x={12} y={12} r={5.6} outlined={outlined} />{face ? <Face x={4.2} y={6.6} scale={0.75} /> : null}</>;
  if (cloud === 'small') {
    return (
      <>
        {sky === 'moon' ? <Moon x={11} y={10.8} scale={1} outlined={outlined} /> : <Sun x={10.6} y={10.6} r={4.9} outlined={outlined} />}
        <Cloud x={10.6} y={14} scale={0.62} outlined={outlined} />
      </>
    );
  }
  if (cloud === 'unknown') return <Cloud x={2} y={6.5} scale={1} dark outlined={outlined} />;
  const dark = cloud === 'dark';
  if (fall || fog) {
    return (
      <>
        {sky === 'moon' ? <Moon x={7} y={6.2} scale={0.55} outlined={outlined} /> : null}
        {sky === 'sun' ? <Sun x={7.6} y={6.7} r={3.1} outlined={outlined} /> : null}
        {fall ? <Falling kind={fall} count={count} outlined={outlined} /> : null}
        <Cloud x={sky ? 4.6 : 2} y={sky ? 4.7 : 2.6} scale={sky ? 0.9 : 1} dark={dark} face={face} outlined={outlined} />
        {fog ? <Line outlined={outlined} stroke={DARK} width={1.8} d="M3.4 17h12.4M19.4 17h1.2M6.4 20.9h13.4M3.4 20.9h.2" /> : null}
      </>
    );
  }
  if (sky) {
    return (
      <>
        {sky === 'moon' ? <Moon x={8.2} y={9} scale={0.74} outlined={outlined} /> : <Sun x={8.6} y={8.8} r={3.9} outlined={outlined} />}
        <Cloud x={4.8} y={10} scale={0.94} face={face} outlined={outlined} />
      </>
    );
  }
  return (
    <>
      <Cloud x={9} y={4.4} scale={0.72} dark outlined={outlined} />
      <Cloud x={1.4} y={7.6} scale={1} face={face} outlined={outlined} />
    </>
  );
}

function icon(parts: Scene) {
  return function WeatherIcon({ face, outlined, ...props }: WeatherIconProps) {
    return (
      <svg viewBox="0 0 24 24" fill="none" overflow="visible" {...props}>
        {scene(parts, face, outlined)}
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
