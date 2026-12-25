import { type RainStep, isWet } from '../utils/rainOutlook';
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
    .filter((step) => step.time.getTime() + step.minutes * 60_000 > now)
    // The bars follow the sentence, which calls an unlikely step dry, and the one in progress when it is not raining.
    .map((step, index) => (isWet(step) && (index > 0 || isRaining) ? step : { ...step, mm: 0 }));
  // The first step is in progress and may be all but over.
  if (!ahead.slice(1).some(isWet)) return null;

  return (
    <div className="mt-4">
      <h3 className="mb-1 text-sm font-semibold">
        Srážky v nejbližší době <span className="font-normal text-muted-foreground">(mm/h, {source})</span>
      </h3>
      <PrecipBarsChart steps={ahead} label={`Srážky v nejbližší době podle ${source}`} timeZone={timeZone} />
    </div>
  );
}
