import { useMemo } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { TargetReport } from '../../hooks/useBenchmark'
import { CONTEXT_LINE_COLOR, FIELD_META, SERIES_COLORS, formatNumber } from '../../utils/benchmarkFormat'
import type { Highlight } from '../../utils/benchmarkFormat'
import { niceTicks } from '../../utils/chartScale'
import { formatDecimal } from '../../utils/formatters'
import { ChartFrame } from './ChartFrame'
import { ChartTooltip } from './ChartTooltip'
import { getChartTheme } from './chartTheme'

export function rowsByLead(series: TargetReport['series']) {
  const rows = new Map<number, Record<string, number>>()
  for (const entry of series) {
    for (const point of entry.points) {
      const row = rows.get(point.leadHours) ?? { leadHours: point.leadHours }
      row[entry.id] = point.value
      rows.set(point.leadHours, row)
    }
  }
  return [...rows.values()].sort((a, b) => b.leadHours - a.leadHours)
}

const DAY_HOURS = 24

function dayTicks(rows: ReturnType<typeof rowsByLead>) {
  return Array.from({ length: Math.floor((rows[0]?.leadHours ?? 0) / DAY_HOURS) + 1 }, (_, index) => index * DAY_HOURS)
}

/** Round numbers around everything the sources said and what was measured, without empty steps above. */
function levelTicks({ series, observed }: TargetReport) {
  const values = series.flatMap((entry) => entry.points.map((point) => point.value))
  if (observed !== null) values.push(observed)
  if (!values.length) return [0, 1]
  const top = Math.max(...values)
  const ticks = niceTicks(Math.min(...values), top)
  return ticks.slice(0, ticks.findIndex((tick) => tick >= top) + 1)
}

function leadLabel(hours: number) {
  return hours >= 48 ? `${Math.round(hours / 24)} d` : `${hours} h`
}

export default function BenchmarkTargetChart({ report, highlights }: { report: TargetReport; highlights: Highlight[] }) {
  const theme = useMemo(() => getChartTheme(), [])
  const rows = useMemo(() => rowsByLead(report.series), [report.series])
  const levels = useMemo(() => levelTicks(report), [report])
  const slotOf = new Map(highlights.map((entry) => [entry.id, entry.slot]))
  const meta = FIELD_META[report.field]

  return (
    <ChartFrame label="Jak se předpověď na vybranou hodinu měnila s blížícím se časem" height={280} empty={rows.length === 0}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={theme.border} vertical={false} />
          <XAxis
            dataKey="leadHours"
            type="number"
            reversed
            domain={['dataMax', 0]}
            ticks={dayTicks(rows)}
            tick={{ fill: theme.muted, fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: theme.border }}
            tickFormatter={leadLabel}
            minTickGap={24}
          />
          <YAxis
            domain={[levels[0], levels.at(-1)]}
            ticks={levels}
            tick={{ fill: theme.muted, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={28}
            tickFormatter={(value) => formatDecimal(value, 1, { trim: true })}
          />
          {report.observed !== null ? (
            <ReferenceLine
              y={report.observed}
              stroke={theme.foreground}
              strokeWidth={2}
            />
          ) : null}
          <Tooltip
            content={({ active, payload, label }) => (
              <ChartTooltip
                active={active}
                payload={payload}
                label={`${leadLabel(Number(label))} předem`}
                formatter={(value, name) => `${name}: ${formatNumber(value, 1)} ${meta.unit}`}
              />
            )}
          />
          {report.series.map((entry) => {
            const slot = slotOf.get(entry.id)
            const color = slot === undefined ? CONTEXT_LINE_COLOR : SERIES_COLORS[slot]
            return (
              <Line
                key={entry.id}
                dataKey={entry.id}
                name={entry.name}
                stroke={color}
                strokeWidth={slot === undefined ? 1 : 2}
                dot={slot === undefined ? false : { r: 3.5, fill: color, stroke: theme.card, strokeWidth: 2 }}
                activeDot={slot === undefined ? false : { r: 5, fill: color, stroke: theme.card, strokeWidth: 2 }}
                tooltipType={slot === undefined ? 'none' : undefined}
                connectNulls
                isAnimationActive={false}
              />
            )
          })}
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  )
}
