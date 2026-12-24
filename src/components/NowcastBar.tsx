import type { RainStep } from '../utils/rainOutlook';
import PrecipBarsChart from './charts/PrecipBarsChart';

/** Rain in the next hour or two. Stays away when none is coming: the sentence in the hero already says so. */
export default function NowcastBar({ steps, source, timeZone }: { steps: RainStep[]; source: string; timeZone?: string }) {
  // The first step is in progress and may be all but over.
  if (!steps.slice(1).some((step) => (step.mm ?? 0) > 0)) return null;

  return (
    <div className="mt-4">
      <h3 className="mb-1 text-sm font-semibold">
        Srážky v nejbližší době <span className="font-normal text-muted-foreground">(mm/h, {source})</span>
      </h3>
      <PrecipBarsChart steps={steps} label={`Srážky v nejbližší době podle ${source}`} timeZone={timeZone} />
    </div>
  );
}
