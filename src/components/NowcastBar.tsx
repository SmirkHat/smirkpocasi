import { type RainStep, isUnsure, isWet } from '../utils/rainOutlook';
import PrecipBarsChart from './charts/PrecipBarsChart';

/** Rain in the next hour or two. Stays away when none is coming: the sentence in the hero already says so. */
export default function NowcastBar({ steps, source, now, isRaining, timeZone }: {
  steps: RainStep[];
  source: string;
  now: number;
  /** What the sentence says about this moment. */
  isRaining: boolean;
  timeZone?: string;
}) {
  const ahead = steps
    // Hours too cold for the radar come from the hourly forecast, which the strip shows already.
    .filter((step) => !step.restOfHour && step.time.getTime() + step.minutes * 60_000 > now)
    // The bars follow the sentence, which calls an unlikely step dry, and the one in progress when it is not raining.
    .map((step) => (isWet(step) && (isRaining || step.time.getTime() > now) ? step : { ...step, mm: 0 }));
  // The step in progress may be all but over.
  if (!ahead.some((step) => step.time.getTime() > now && isWet(step))) return null;

  return (
    <div className="motion-panel mt-4 border-t border-border pt-3">
      <h3 className="text-sm font-semibold">Srážky v nejbližší době</h3>
      <p className="mb-2 text-xs text-muted-foreground">mm/h, {source}</p>
      <PrecipBarsChart steps={ahead} label={`Srážky v nejbližší době podle ${source}`} timeZone={timeZone} />
      {ahead.some(isUnsure) ? <p className="mt-1 text-xs text-muted-foreground">Tlumené sloupce: pravděpodobnost pod 60 %.</p> : null}
    </div>
  );
}
