import { memo, useMemo } from 'react'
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
import type { BenchmarkField } from '../../server/benchmark/config'
import type { BenchmarkReport } from '../../hooks/useBenchmark'
import {
  BASELINE_COLOR,
  BASELINE_SOURCE,
  CONTEXT_LINE_COLOR,
  FIELD_META,
  SERIES_COLORS,
  formatNumber,
  sourceName,
} from '../../utils/benchmarkFormat'
import type { Highlight } from '../../utils/benchmarkFormat'
import { leadChartRows } from '../../utils/benchmarkRows'
import { ChartFrame } from './ChartFrame'
import { ChartTooltip } from './ChartTooltip'
import { getChartTheme } from './chartTheme'

/** Recharts' automatic ticks run to 8 for a top value of 4.3, which flattens the lines that matter. */
function errorAxis(rows: ReturnType<typeof leadChartRows>, limit: number) {
  const values = rows.flatMap((row) => Object.values(row).filter((value): value is number => typeof value === 'number'))
  const top = Math.ceil(Math.max(limit, ...values))
  return { domain: [0, top], ticks: Array.from({ length: top + 1 }, (_, value) => value) }
}

function BenchmarkLeadChart({
  report,
  field,
  highlights,
}: {
  report: BenchmarkReport
  field: BenchmarkField
  highlights: Highlight[]
}) {
  const theme = useMemo(() => getChartTheme(), [])
  const rows = useMemo(() => leadChartRows(report, field), [report, field])
  const meta = FIELD_META[field]
  const slotOf = new Map(highlights.map((entry) => [entry.id, entry.slot]))
  const unit = field === 'rain' ? '' : ` ${meta.unit}`
  const digits = field === 'wind' ? 1 : 2

  const context = report.sources.filter((source) => !slotOf.has(source.id) && source.id !== BASELINE_SOURCE)
  const emphasized = report.sources.filter((source) => slotOf.has(source.id))
  const baseline = report.sources.find((source) => source.id === BASELINE_SOURCE)

  return (
    <ChartFrame
      label={`Jak se ${field === 'rain' ? 'mění úspěšnost' : 'zvětšuje chyba'} s délkou předstihu`}
      height={320}
      empty={rows.length === 0}
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={theme.border} vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: theme.muted, fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: theme.border }}
            interval="preserveStartEnd"
            minTickGap={12}
          />
          <YAxis
            tick={{ fill: theme.muted, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={28}
            {...(field === 'rain' ? { domain: [0, 'auto'] } : errorAxis(rows, meta.limit))}
            tickFormatter={(value) => formatNumber(value, field === 'rain' ? 1 : 0)}
          />
          <ReferenceLine y={meta.limit} stroke={theme.muted} strokeWidth={1} strokeDasharray="4 4" ifOverflow="extendDomain" />
          <Tooltip
            content={
              <ChartTooltip
                formatter={(value, name) => `${name}: ${formatNumber(value, digits)}${unit}`}
              />
            }
          />
          {context.map((source) => (
            <Line
              key={source.id}
              dataKey={source.id}
              name={sourceName(source)}
              stroke={CONTEXT_LINE_COLOR}
              strokeWidth={1}
              dot={false}
              activeDot={false}
              tooltipType="none"
              connectNulls={false}
              isAnimationActive={false}
            />
          ))}
          {baseline ? (
            <Line
              dataKey={baseline.id}
              name={sourceName(baseline)}
              stroke={BASELINE_COLOR}
              strokeWidth={2}
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          ) : null}
          {emphasized.map((source) => {
            const color = SERIES_COLORS[slotOf.get(source.id) as number]
            return (
              <Line
                key={source.id}
                dataKey={source.id}
                name={sourceName(source)}
                stroke={color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                dot={{ r: 4, fill: color, stroke: theme.card, strokeWidth: 2 }}
                activeDot={{ r: 5, fill: color, stroke: theme.card, strokeWidth: 2 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            )
          })}
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  )
}

export default memo(BenchmarkLeadChart)
