import { useMemo } from 'react';
import { adaptNowcastPrecip } from '../../utils/chartAdapters';
import { formatPrecipitation } from '../../utils/formatters';
import { ChartTooltip } from './ChartTooltip';
import { HourlyChart } from './HourlyChart';

export default function PrecipBarsChart({ aladin, limit = 10 }) {
  const data = useMemo(() => adaptNowcastPrecip(aladin, limit), [aladin, limit]);
  const maxPrecip = Math.max(...data.map((row) => row.precip), 0.1);

  if (!data.length) return null;

  return (
    <HourlyChart
      label="Graf srážkového výhledu Aladin"
      height={160}
      margin={{ top: 8, right: 4, left: 16 }}
      labels={data.map((row) => row.label)}
      values={data.map((row) => row.precip)}
      formatTick={(value) => value.toFixed(value >= 1 ? 0 : 1)}
      color="var(--info)"
      mark={{
        type: 'bars',
        radius: 4,
        maxWidth: 28,
        opacity: (index) => 0.35 + (data[index].precip / maxPrecip) * 0.65,
      }}
      tooltip={(index) => (
        <ChartTooltip
          active
          label={data[index].label}
          payload={[{ value: data[index].precip, color: 'var(--info)' }]}
          formatter={(value) => `Srážky: ${formatPrecipitation(value)}/h`}
        />
      )}
    />
  );
}
