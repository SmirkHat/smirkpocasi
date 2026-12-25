import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { contiguousRuns, fixedTicks, monotonePath, niceTicks } from '../../utils/chartScale';

type Mark =
  | { type: 'line'; width: number; filled?: boolean; dotStroke: string }
  | { type: 'bars'; radius: number; maxWidth: number; opacity: (index: number) => number };

type Pointer = { index: number; y: number };

const AXIS_HEIGHT = 30;
const AXIS_FONT_SIZE = 12;
const AXIS_CHARACTER_WIDTH = 6.5;
const MIN_LABEL_GAP = 5;
const TOOLTIP_GAP = 10;

/** Which labels fit, counted from the last one so the end of the axis is always named. */
function labelStep(labels: string[], spacing: number) {
  const widest = Math.max(...labels.map((label) => label.length)) * AXIS_CHARACTER_WIDTH;
  return Math.max(1, Math.ceil((widest + MIN_LABEL_GAP) / spacing));
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  // The observer reports the first size by itself. Reading it here would force a layout of the whole
  // page in the middle of the render that brings the weather.
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return [ref, width] as const;
}

function barPath(x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, height / 2, width / 2);
  return `M${x},${y + r}A${r},${r},0,0,1,${x + r},${y}H${x + width - r}A${r},${r},0,0,1,${x + width},${y + r}V${y + height}H${x}Z`;
}

/** Sits beside the pointer and flips to the other side rather than leaving the plot. */
function FloatingTooltip({
  x,
  y,
  plot,
  interactive,
  children,
}: {
  x: number;
  y: number;
  plot: { left: number; right: number; top: number; bottom: number };
  interactive: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const { offsetWidth: width, offsetHeight: height } = ref.current!;
    setSize((previous) => (previous.width === width && previous.height === height ? previous : { width, height }));
  }, [children]);

  const place = (at: number, length: number, start: number, end: number) =>
    at + TOOLTIP_GAP + length <= end ? at + TOOLTIP_GAP : Math.max(at - TOOLTIP_GAP - length, start);

  return (
    <div
      ref={ref}
      className="absolute top-0 left-0 z-10 transition-transform duration-400 ease-[ease]"
      style={{
        transform: `translate(${place(x, size.width, plot.left, plot.right)}px, ${place(y, size.height, plot.top, plot.bottom)}px)`,
        pointerEvents: interactive ? 'auto' : 'none',
        visibility: size.width ? 'visible' : 'hidden',
      }}
    >
      {children}
    </div>
  );
}

/**
 * The home page charts as plain SVG. A chart library would be the largest script on the page
 * (106 KB gzip) for what is one series on two axes. Colors are CSS variables, so the charts follow
 * the place theme without reading computed styles.
 */
export function HourlyChart({
  label,
  height,
  margin,
  labels,
  showLabel,
  values,
  max,
  formatTick,
  color,
  mark,
  valueLabels,
  valueLabelSize = 12,
  valueLabelGap = 8,
  nowIndex = -1,
  tooltip,
  interactiveTooltip = false,
}: {
  label: string;
  height: number;
  /** Left is where the plot starts; the axis labels are right-aligned before it. */
  margin: { top: number; right: number; left: number };
  labels: string[];
  /** Defaults to as many labels as fit. */
  showLabel?: (index: number) => boolean;
  values: Array<number | null>;
  /** Fixes the top of the axis; otherwise it ends at a round number above the data. */
  max?: number;
  formatTick: (value: number) => string;
  /** One colour, or the colour of each value for a line whose colour says something. */
  color: string | ((value: number) => string);
  mark: Mark;
  valueLabels?: string[];
  valueLabelSize?: number;
  valueLabelGap?: number;
  /** The step in progress, marked with a line; what lies before it is past. */
  nowIndex?: number;
  tooltip: (index: number) => ReactNode;
  interactiveTooltip?: boolean;
}) {
  const id = useId();
  const [ref, width] = useWidth();
  const [pointer, setPointer] = useState<Pointer | null>(null);

  const plot = { left: margin.left, right: width - margin.right, top: margin.top, bottom: height - AXIS_HEIGHT };
  const finite = values.filter((value): value is number => value != null);
  const low = Math.min(0, ...finite);
  const ticks = max != null ? fixedTicks(low, max) : niceTicks(low, Math.max(...finite, low));
  const bars = mark.type === 'bars';
  const band = (plot.right - plot.left) / (bars ? values.length : Math.max(values.length - 1, 1));

  const xAt = (index: number) => plot.left + band * (bars ? index + 0.5 : index);
  const yAt = (value: number) =>
    plot.bottom - ((value - ticks[0]) / (ticks[ticks.length - 1] - ticks[0])) * (plot.bottom - plot.top);

  const step = showLabel ? 1 : labelStep(labels, band);
  const isLabelled = showLabel ?? ((index: number) => (labels.length - 1 - index) % step === 0);

  function trackPointer(clientX: number, clientY: number) {
    const box = ref.current!.getBoundingClientRect();
    const x = clientX - box.left;
    const y = clientY - box.top;
    if (x < plot.left || x > plot.right || y < plot.top || y > plot.bottom) {
      setPointer(null);
      return;
    }
    const position = (x - plot.left) / band - (bars ? 0.5 : 0);
    setPointer({ index: Math.min(values.length - 1, Math.max(0, Math.round(position))), y });
  }

  const colorOf = (value: number) => (typeof color === 'string' ? color : color(value));
  const active = pointer && pointer.index < values.length ? pointer : null;
  const activeValue = active ? values[active.index] : null;

  function renderLine(line: Extract<Mark, { type: 'line' }>) {
    const runs = contiguousRuns(values.map((value, index) => (value == null ? null : { x: xAt(index), y: yAt(value) })));
    const paths = runs.map((run) => ({ d: monotonePath(run), from: run[0].x, to: run[run.length - 1].x }));
    const top = ticks[ticks.length - 1];
    const base = yAt(top < 0 ? top : Math.max(ticks[0], 0));
    // A height in the plot is a value, so the values of the ticks can carry the colours in between as well.
    const stops = [...ticks].reverse().map((tick, index) => ({ offset: index / (ticks.length - 1), color: colorOf(tick) }));
    const gradient = (name: string, opacity: (offset: number) => number) => (
      <linearGradient id={`${id}${name}`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={plot.top} y2={plot.bottom}>
        {stops.map(({ offset, color: stop }) => (
          <stop key={offset} offset={offset} stopColor={stop} stopOpacity={opacity(offset)} />
        ))}
      </linearGradient>
    );
    return (
      <>
        <defs>
          {gradient('line', () => 1)}
          {gradient('fill', (offset) => 0.26 * (1 - offset) + 0.02)}
        </defs>
        {line.filled ? (
          <path d={paths.filter(({ d }) => d).map(({ d, from, to }) => `${d}L${to},${base}L${from},${base}Z`).join('')} fill={`url(#${id}fill)`} />
        ) : null}
        <path d={paths.map(({ d }) => d).join('')} fill="none" stroke={`url(#${id}line)`} strokeWidth={line.width} strokeLinecap="round" />
      </>
    );
  }

  function renderBars({ radius, maxWidth, opacity }: Extract<Mark, { type: 'bars' }>) {
    const room = Math.floor(band * 0.8);
    const barWidth = Math.min(room, maxWidth);
    return values.map((value, index) => {
      if (!value) return null;
      const y = yAt(value);
      const x = plot.left + band * index + band * 0.1 + (room - barWidth) / 2;
      return (
        <path
          key={index}
          d={barPath(x, y, barWidth, plot.bottom - y, radius)}
          fill={colorOf(value)}
          fillOpacity={opacity(index)}
        />
      );
    });
  }

  return (
    <div
      ref={ref}
      className="relative w-full touch-pan-y touch-pinch-zoom"
      style={{ height }}
      role="img"
      aria-label={label}
      onMouseMove={(event: MouseEvent) => trackPointer(event.clientX, event.clientY)}
      onMouseLeave={() => setPointer(null)}
      onPointerMove={(event: PointerEvent) => event.pointerType !== 'mouse' && trackPointer(event.clientX, event.clientY)}
      // The browser took the finger over to scroll the page.
      onPointerCancel={() => setPointer(null)}
    >
      {width > 0 ? (
        <svg width={width} height={height} className="block overflow-hidden" fontSize={AXIS_FONT_SIZE}>
          <g stroke="var(--border)" strokeDasharray="3 6">
            {ticks.map((tick) => (
              <line key={tick} x1={plot.left} x2={plot.right} y1={yAt(tick)} y2={yAt(tick)} />
            ))}
          </g>
          <g fill="var(--muted-foreground)">
            {labels.map((text, index) =>
              isLabelled(index) ? (
                <text key={index} x={xAt(index)} y={plot.bottom + 8} dy="0.71em" textAnchor="middle">
                  {text}
                </text>
              ) : null,
            )}
            {ticks.map((tick) => (
              <text key={tick} x={plot.left - 8} y={yAt(tick)} dy="0.355em" textAnchor="end">
                {formatTick(tick)}
              </text>
            ))}
          </g>
          {nowIndex >= 0 ? (
            <g>
              <rect x={plot.left} y={plot.top} width={xAt(nowIndex) - plot.left} height={plot.bottom - plot.top} fill="var(--color-black)" fillOpacity={0.2} />
              <line x1={xAt(nowIndex)} x2={xAt(nowIndex)} y1={plot.top - 12} y2={plot.bottom} stroke="var(--foreground)" strokeOpacity={0.6} />
              <text
                x={xAt(nowIndex)}
                y={12}
                fill="var(--foreground)"
                textAnchor={nowIndex > values.length - 3 ? 'end' : nowIndex < 2 ? 'start' : 'middle'}
              >
                teď
              </text>
            </g>
          ) : null}
          {mark.type === 'line' ? renderLine(mark) : renderBars(mark)}
          {valueLabels ? (
            <g fill="var(--foreground)" fontSize={valueLabelSize} fontWeight={600} textAnchor="middle">
              {values.map((value, index) =>
                value != null && isLabelled(index) ? (
                  <text key={index} x={xAt(index)} y={yAt(value) - valueLabelGap}>
                    {valueLabels[index]}
                  </text>
                ) : null,
              )}
            </g>
          ) : null}
          {active ? (
            <>
              <line x1={xAt(active.index)} x2={xAt(active.index)} y1={plot.top} y2={plot.bottom} stroke="#ccc" pointerEvents="none" />
              {mark.type === 'line' && activeValue != null ? (
                <circle cx={xAt(active.index)} cy={yAt(activeValue)} r={4} fill={colorOf(activeValue)} stroke={mark.dotStroke} strokeWidth={2} />
              ) : null}
            </>
          ) : null}
        </svg>
      ) : null}
      {active ? (
        <FloatingTooltip x={xAt(active.index)} y={active.y} plot={plot} interactive={interactiveTooltip}>
          {tooltip(active.index)}
        </FloatingTooltip>
      ) : null}
    </div>
  );
}
