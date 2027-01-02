import { useEffect, useRef } from 'react';
import type { HeroEffects } from '../utils/heroEffects';

type Weather = ReturnType<typeof import('../lib/weatherShader').startWeather>;

/** The sky between the camera and the aerial photo. */
export function WeatherEffects({ effects }: { effects: HeroEffects }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const weather = useRef<Weather>(null);
  const latest = useRef(effects);
  const signature = JSON.stringify(effects);

  useEffect(() => {
    latest.current = JSON.parse(signature);
    weather.current?.show(latest.current);
  }, [signature]);

  useEffect(() => {
    let isGone = false;
    void import('../lib/weatherShader').then(({ startWeather }) => {
      if (!isGone && canvas.current) weather.current = startWeather(canvas.current, latest.current);
    }, () => {});
    return () => {
      isGone = true;
      weather.current?.stop();
      weather.current = null;
    };
  }, []);

  return <canvas ref={canvas} aria-hidden="true" className="weather-effects" />;
}
