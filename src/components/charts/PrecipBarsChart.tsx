import { DEFAULT_TIME_ZONE } from '../../utils/hourlyForecast';
import { formatClock, formatDecimal } from '../../utils/formatters';
import { type RainStep, isUnsure } from '../../utils/rainOutlook';
import { ChartTooltip } from './ChartTooltip';
import { HourlyChart } from './HourlyChart';

/** Below this the axis would stretch hundredths of a millimetre over the full height. */
const MIN_SCALE_MM_PER_HOUR = 2;

/** Rain step by step as a rate, so steps of any length compare. */
export default function PrecipBarsChart({ steps, label, timeZone = DEFAULT_TIME_ZONE }: { steps: RainStep[]; label: string; timeZone?: string }) {
  const rates = steps.map((step) => ((step.mm ?? 0) * 60) / step.minutes);
  const labels = steps.map((step) => formatClock(step.time, timeZone));

  return (
    <HourlyChart
      label={label}
      height={132}
      margin={{ top: 22, right: 4, left: 4 }}
      labels={labels}
      values={rates}
      max={Math.max(MIN_SCALE_MM_PER_HOUR, Math.ceil(Math.max(...rates)))}
      // Every bar carries its number, so the axis needs none.
      formatTick={() => ''}
      color="var(--info)"
      mark={{ type: 'bars', radius: 3, maxWidth: 28, opacity: (index) => (isUnsure(steps[index]) ? 0.45 : 1) }}
      valueLabels={rates.map((rate) => (rate >= 0.05 ? formatDecimal(rate) : ''))}
      valueLabelGap={5}
      tooltip={(index) => (
        <ChartTooltip
          active
          label={labels[index]}
          payload={[{ value: rates[index], color: 'var(--info)' }]}
          formatter={(value) => `Srážky: ${formatDecimal(value)} mm/h`}
        />
      )}
    />
  );
}
