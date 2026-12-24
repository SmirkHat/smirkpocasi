import { useMemo } from 'react';
import { Area, AreaChart, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { floodFill, getChartTheme } from './chartTheme';

export default function HydroSparkline({ history, floodLevel = 0, className }) {
  const theme = useMemo(() => getChartTheme(), []);
  const data = useMemo(
    () => (Array.isArray(history) ? history.map((p, i) => ({ i, v: p.v, t: p.t })) : []),
    [history],
  );

  if (data.length < 3) return null;

  const stroke = floodFill(floodLevel, theme);
  const min = Math.min(...data.map((d) => d.v));
  const max = Math.max(...data.map((d) => d.v));
  const pad = Math.max(1, (max - min) * 0.15);

  return (
    <div className={className} style={{ height: 36 }} role="img" aria-label="Průběh vodního stavu">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
          <YAxis domain={[min - pad, max + pad]} hide />
          <XAxis dataKey="i" hide />
          <Area
            type="monotone"
            dataKey="v"
            stroke={stroke}
            fill={stroke}
            fillOpacity={0.18}
            strokeWidth={1.5}
            isAnimationActive={false}
            dot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
