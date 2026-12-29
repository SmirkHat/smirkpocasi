import { useMemo } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { adaptMeteostatDays } from '../../utils/chartAdapters';
import { formatDegrees, formatPrecipitation, formatTemperature } from '../../utils/formatters';
import { ChartFrame } from './ChartFrame';
import { ChartTooltip } from './ChartTooltip';
import { getChartTheme } from './chartTheme';

export default function MeteostatHistoryChart({ days }) {
  const data = useMemo(() => adaptMeteostatDays(days), [days]);
  const theme = useMemo(() => getChartTheme(), []);

  if (!data.length) return null;

  return (
    <ChartFrame label="Historie teplot a srážek Meteostat" height={210} className="mb-4">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={theme.border} vertical={false} />
          <XAxis dataKey="label" tick={{ fill: theme.muted, fontSize: 12 }} tickLine={false} axisLine={false} minTickGap={12} />
          <YAxis
            yAxisId="temp"
            orientation="right"
            tickCount={4}
            tick={{ fill: theme.muted, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={36}
            tickFormatter={formatDegrees}
          />
          {/* Rain keeps to the lower part, where it does not hide the temperature. */}
          <YAxis yAxisId="precip" domain={[0, (highest) => Math.max(2, highest * 2.5)]} hide />
          <Tooltip
            content={
              <ChartTooltip
                formatter={(value, name, entry) => {
                  if (name === 'precip') return `Srážky: ${formatPrecipitation(value)}`;
                  if (name === 'span') {
                    const row = entry?.payload;
                    return `Min–max: ${formatTemperature(row?.tmin)} – ${formatTemperature(row?.tmax)}`;
                  }
                  if (name === 'tavg') return `Průměr: ${formatTemperature(value)}`;
                  if (name === 'base') return null;
                  return `${name}: ${value}`;
                }}
              />
            }
          />
          <Area
            yAxisId="temp"
            type="monotone"
            dataKey="base"
            stackId="range"
            stroke="none"
            fill="transparent"
            isAnimationActive={false}
          />
          <Area
            yAxisId="temp"
            type="monotone"
            dataKey="span"
            name="span"
            stackId="range"
            stroke={theme.primary}
            strokeWidth={1.5}
            fill={theme.primary}
            fillOpacity={0.2}
            isAnimationActive={false}
          />
          <Bar
            yAxisId="precip"
            dataKey="precip"
            name="precip"
            fill={theme.info}
            radius={[3, 3, 0, 0]}
            maxBarSize={20}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
