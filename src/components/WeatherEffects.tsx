import { useEffect, useMemo, useRef } from 'react';
import type { HeroSky } from '../config/heroSky';
import type { HeroEffects } from '../utils/heroEffects';
import { cloudsLike, unpacked } from '../utils/heroSky';

type Weather = ReturnType<typeof import('../lib/weatherShader').startWeather>;

/** The sky between the camera and the aerial photo. Where nobody has seen it, it follows the forecast. */
export function WeatherEffects({ effects, sky, pixelsPerKm }: { effects: HeroEffects; sky: HeroSky | null; pixelsPerKm: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const weather = useRef<Weather>(null);
  const signature = JSON.stringify(effects);
  const map = useMemo(() => sky && { clouds: cloudsLike(unpacked(sky.clouds), effects.cover), rain: unpacked(sky.rain), pixelsPerKm }, [sky, pixelsPerKm, effects.cover]);
  const latest = useRef({ effects, map });

  useEffect(() => {
    latest.current = { effects: JSON.parse(signature), map };
    weather.current?.show(latest.current.effects, map);
  }, [signature, map]);

  useEffect(() => {
    let isGone = false;
    void import('../lib/weatherShader').then(({ startWeather }) => {
      if (!isGone && canvas.current) weather.current = startWeather(canvas.current, latest.current.effects, latest.current.map);
    }, () => {});
    return () => {
      isGone = true;
      weather.current?.stop();
      weather.current = null;
    };
  }, []);

  return <canvas ref={canvas} aria-hidden="true" className="weather-effects" />;
}
