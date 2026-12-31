import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { IconArrowBigUpFilled } from '@/components/ui/icons';
import { contiguousRuns, fixedTicks, monotonePath, niceTicks } from '../../utils/chartScale';

type Mark =
  | { type: 'line'; width: number }
  | { type: 'bars'; radius: number; maxWidth: number; opacity?: (index: number) => number };

const AXIS_HEIGHT = 26;
const ARROW_SIZE = 14;
const ARROWS_HEIGHT = 20;
const FONT_SIZE = 12;
const CHARACTER_WIDTH = 7;
const MIN_LABEL_GAP = 5;
const TOOLTIP_GAP = 10;
/** Stands on any surface the chart is put on, unlike --border, which is made for the card. */
const HAIRLINE = { stroke: 'var(--foreground)', strokeOpacity: 0.12 };
/** The other columns while one is touched, as in the strip of the next hours. */
const STEPPED_BACK_OPACITY = 0.4;
const PAST_OPACITY = 0.4;

/** Mixed rather than see-through, or the lines of the axis would run across the bar. */
const faded = (color: string, share: number) => (share === 1 ? color : `color-mix(in srgb, ${color} ${share * 100}%, var(--popover))`);

const labelWidth = (text: string) => text.length * CHARACTER_WIDTH;

/** Which labels fit, counted from the last one so the end of the axis is always named. */
function labelStep(labels: string[], spacing: number) {
  return Math.max(1, Math.ceil((Math.max(...labels.map(labelWidth)) + MIN_LABEL_GAP) / spacing));
}

/** Every other step is enough to read a height from, as long as zero is one of them. */
function everyOther(ticks: number[]) {
  const zero = Math.max(0, ticks.indexOf(0));
  return ticks.filter((_, index) => (index - zero) % 2 === 0);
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
  const r = Math.min(radius, height, width / 2);
  return `M${x},${y + r}A${r},${r},0,0,1,${x + r},${y}H${x + width - r}A${r},${r},0,0,1,${x + width},${y + r}V${y + height}H${x}Z`;
}

/** Beside the hour, at the top, where no finger covers it. Changes sides rather than leaving the plot. */
function FloatingTooltip({ x, plot, interactive, children }: {
  x: number;
  plot: { left: number; right: number };
  interactive: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    setWidth(ref.current!.offsetWidth);
  }, [children]);

  const left = x + TOOLTIP_GAP + width <= plot.right ? x + TOOLTIP_GAP : Math.max(x - TOOLTIP_GAP - width, plot.left);

  return (
    <div
      ref={ref}
      className="motion-fade absolute top-0 left-0 z-10"
      style={{ transform: `translate(${left}px, 0)`, pointerEvents: interactive ? 'auto' : 'none', visibility: width ? 'visible' : 'hidden' }}
      // A finger scrolls what is inside without picking another hour. A mouse passes through, or it would be caught here.
      onPointerDown={(event) => event.stopPropagation()}
      onPointerMove={(event) => event.stopPropagation()}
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
  showValue,
  windFrom,
  nowIndex = -1,
  reading,
  tooltip,
  interactiveTooltip = false,
}: {
  label: string;
  height: number;
  /** Right is where the numbers of the axis stand, so that the plot begins in line with the text around it. */
  margin: { top: number; right: number; left: number };
  labels: string[];
  /** Defaults to as many labels as fit. */
  showLabel?: (index: number, spacing: number) => boolean;
  values: Array<number | null>;
  /** Fixes the top of the axis; otherwise it ends at a round number above the data. */
  max?: number;
  formatTick: (value: number) => string;
  /** One colour, or the colour of each value for bars whose colour says something. */
  color: string | ((value: number) => string);
  mark: Mark;
  valueLabels?: string[];
  /** Defaults to every value if they fit side by side, or else those whose step is labelled. */
  showValue?: (index: number, spacing: number) => boolean;
  /** Degrees the wind comes from, drawn as arrows above the labelled steps. */
  windFrom?: Array<number | null>;
  /** The step in progress, named on the axis; what lies before it is past and dimmed. */
  nowIndex?: number;
  /** Show the day until the visitor picks an hour. */
  reading?: (index: number | null) => { value: string; caption: string; detail?: string; source?: string };
  tooltip?: (index: number) => ReactNode;
  interactiveTooltip?: boolean;
}) {
  const [ref, width] = useWidth();
  const [pointed, setPointed] = useState<number | null>(null);
  const clipId = useId();
  const slider = useRef<HTMLInputElement>(null);

  const plot = { left: margin.left, right: width - margin.right, top: margin.top, bottom: height - AXIS_HEIGHT - (windFrom ? ARROWS_HEIGHT : 0) };
  const finite = values.filter((value): value is number => value != null);
  const low = Math.min(0, ...finite);
  const ticks = max != null ? fixedTicks(low, max) : niceTicks(low, Math.max(...finite, low));
  const band = (plot.right - plot.left) / values.length;

  const shownTicks = everyOther(ticks);

  const xAt = (index: number) => plot.left + band * (index + 0.5);
  const yAt = (value: number) =>
    plot.bottom - ((value - ticks[0]) / (ticks[ticks.length - 1] - ticks[0])) * (plot.bottom - plot.top);
  /** The first and the last text are wider than their step and would be cut off by the edge. */
  const textX = (index: number, text: string) => Math.min(width - labelWidth(text) / 2, Math.max(labelWidth(text) / 2, xAt(index)));

  const step = showLabel ? 1 : labelStep(labels, band);
  const isLabelled = (index: number) => showLabel ? showLabel(index, band) : (labels.length - 1 - index) % step === 0;
  const isBesideNow = (index: number) => {
    if (nowIndex < 0) return false;
    const gap = Math.abs(textX(index, labels[index]) - textX(nowIndex, 'teď'));
    return gap < (labelWidth(labels[index]) + labelWidth('teď')) / 2 + MIN_LABEL_GAP;
  };
  const isPast = (index: number) => index < nowIndex;

  function trackPointer(clientX: number) {
    const x = clientX - ref.current!.getBoundingClientRect().left;
    const index = Math.floor((x - plot.left) / band);
    setPointed(index >= 0 && index < values.length ? index : null);
  }

  const colorOf = (value: number) => (typeof color === 'string' ? color : color(value));
  const active = pointed != null && pointed < values.length ? pointed : null;
  const activeValue = active == null ? null : values[active];
  const current = reading?.(active);
  const selected = active ?? Math.max(0, nowIndex);
  const spoken = values.length && reading ? (active == null ? reading(selected) : current) : null;

  const isNumbered = showValue ?? (Math.max(0, ...(valueLabels ?? []).map(labelWidth)) <= band ? () => true : isLabelled);
  const numbers = values.flatMap((value, index) => {
    const text = valueLabels?.[index];
    if (value == null || !text || !isNumbered(index, band)) return [];
    // Clear of the neighbours too, where it reaches over them. A line comes up to the text from both sides.
    const reach = Math.max(mark.type === 'line' ? 1 : 0, Math.ceil((labelWidth(text) - band) / 2 / band));
    const around = values.slice(Math.max(0, index - reach), index + reach + 1).filter((beside): beside is number => beside != null);
    const above = yAt(Math.max(...around)) - 6;
    const below = yAt(Math.min(...around)) + FONT_SIZE + 3;
    // In a dip of a line the text above would stand far from its point.
    const isDip = mark.type === 'line' && around.reduce((sum, beside) => sum + beside, 0) / around.length > value;
    return [{ index, text, x: textX(index, text), y: isDip && below < plot.bottom - 2 ? below : above }];
  });

  /** Ends at its own number and lets the numbers in its way through. */
  function gridLine(tick: number) {
    const tickWidth = labelWidth(formatTick(tick));
    // A height without a number says nothing.
    if (!tickWidth && tick !== ticks[0]) return '';
    const y = yAt(tick);
    let path = '';
    let from = plot.left;
    for (const number of numbers) {
      if (y < number.y - FONT_SIZE || y > number.y + 3) continue;
      const reach = labelWidth(number.text) / 2 + 2;
      if (number.x - reach > from) path += `M${from},${y}H${number.x - reach}`;
      from = number.x + reach;
    }
    return `${path}M${from},${y}H${width - (tickWidth && tickWidth + 6)}`;
  }

  function renderLine(line: Extract<Mark, { type: 'line' }>) {
    const runs = contiguousRuns(values.map((value, index) => (value == null ? null : { x: xAt(index), y: yAt(value) })));
    const drawing = <path d={runs.map(monotonePath).join('')} fill="none" stroke={colorOf(0)} strokeWidth={line.width} strokeLinecap="round" />;
    if (nowIndex < 0) return drawing;
    const nowX = xAt(nowIndex);
    const nowValue = values[nowIndex];
    return (
      <>
        <clipPath id={`${clipId}past`}><rect x={0} width={nowX} height={height} /></clipPath>
        <clipPath id={`${clipId}ahead`}><rect x={nowX} width={Math.max(0, width - nowX)} height={height} /></clipPath>
        <g clipPath={`url(#${clipId}past)`} opacity={PAST_OPACITY}>{drawing}</g>
        <g clipPath={`url(#${clipId}ahead)`}>{drawing}</g>
        {nowValue == null ? null : <circle cx={nowX} cy={yAt(nowValue)} r={4} fill={colorOf(nowValue)} />}
      </>
    );
  }

  function renderBars({ radius, maxWidth, opacity }: Extract<Mark, { type: 'bars' }>) {
    const barWidth = Math.min(Math.floor(band * 0.8), maxWidth);
    return values.map((value, index) => {
      if (value == null || value === ticks[0]) return null;
      const y = yAt(value);
      return (
        <path
          key={index}
          d={barPath(xAt(index) - barWidth / 2, y, barWidth, plot.bottom - y, radius)}
          fill={faded(colorOf(value), index === active ? 1 : (opacity?.(index) ?? 1) * (isPast(index) ? PAST_OPACITY : 1) * (active == null ? 1 : STEPPED_BACK_OPACITY))}
        />
      );
    });
  }

  function renderArrow(degrees: number | null, index: number) {
    const [x, y] = [xAt(index), plot.bottom + 4 + ARROW_SIZE / 2];
    if (degrees == null || !Number.isFinite(degrees)) return <circle key={index} cx={x} cy={y} r={1.5} />;
    return (
      // Degrees say where the wind comes from, the arrow where it goes.
      <g key={index} transform={`rotate(${degrees + 180} ${x} ${y})`}>
        <IconArrowBigUpFilled x={x - ARROW_SIZE / 2} y={y - ARROW_SIZE / 2} size={ARROW_SIZE} />
      </g>
    );
  }

  const chart = (
    <div
      ref={ref}
      className="relative w-full touch-pan-y touch-pinch-zoom rounded-lg has-focus-visible:outline-2 has-focus-visible:outline-ring"
      style={{ height }}
      role={reading ? undefined : 'img'}
      aria-label={reading ? undefined : label}
      onPointerDown={(event) => {
        if (slider.current) {
          event.preventDefault();
          slider.current.focus({ preventScroll: true });
        }
        trackPointer(event.clientX);
      }}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse') setPointed(null); }}
      onPointerMove={(event) => trackPointer(event.clientX)}
      // The browser took the finger over to scroll the page.
      onPointerCancel={() => setPointed(null)}
    >
      {spoken ? (
        <input
          ref={slider}
          type="range"
          className="sr-only"
          aria-label={label}
          aria-valuetext={[spoken.caption, spoken.value, spoken.detail].filter(Boolean).join(', ')}
          min={0}
          max={values.length - 1}
          value={selected}
          onChange={(event) => setPointed(event.currentTarget.valueAsNumber)}
          onFocus={() => setPointed(selected)}
          onBlur={() => setPointed(null)}
          onKeyDown={(event) => { if (event.key === 'Escape') setPointed(null); }}
        />
      ) : null}
      {width > 0 ? (
        <svg width={width} height={height} aria-hidden="true" className="block overflow-hidden tabular-nums" fontSize={FONT_SIZE}>
          <g {...HAIRLINE}>
            {/* The bars need a ground even where the axis has no number for it. */}
            {shownTicks[0] === ticks[0] ? null : <path d={`M${plot.left},${plot.bottom}H${plot.right}`} />}
            {shownTicks.map((tick) => (
              <path key={tick} d={gridLine(tick)} />
            ))}
          </g>
          <g fill="var(--muted-foreground)">
            {shownTicks.map((tick) => (
              <text key={tick} x={width} y={yAt(tick)} dy="0.355em" textAnchor="end">
                {formatTick(tick)}
              </text>
            ))}
            {labels.map((text, index) =>
              isLabelled(index) && index !== nowIndex && !isBesideNow(index) ? (
                <text key={index} x={textX(index, text)} y={height - 6} textAnchor="middle">
                  {text}
                </text>
              ) : null,
            )}
          </g>
          <g fill="currentColor" className="text-muted-foreground">
            {windFrom ? <title>Šipky ukazují, kam vítr fouká</title> : null}
            {windFrom?.map((degrees, index) => (isLabelled(index) ? renderArrow(degrees, index) : null))}
          </g>
          {nowIndex >= 0 ? (
            <text x={textX(nowIndex, 'teď')} y={height - 6} fill="var(--foreground)" fontWeight={600} textAnchor="middle">
              teď
            </text>
          ) : null}
          {reading && (active != null || nowIndex >= 0) && mark.type === 'bars' ? (
            <path d={`M${xAt(selected)},${plot.top}V${plot.bottom}`} stroke="var(--foreground)" strokeOpacity={active == null ? 0.3 : 0.55} strokeDasharray={active == null ? '2 3' : undefined} />
          ) : null}
          {mark.type === 'line' ? renderLine(mark) : renderBars(mark)}
          <g fill="var(--foreground)" fontWeight={600} textAnchor="middle">
            {numbers.map(({ index, text, x, y }) => (
              <text key={index} x={x} y={y} fillOpacity={isPast(index) ? 0.6 : 1}>
                {text}
              </text>
            ))}
          </g>
          {active != null && mark.type === 'line' ? (
            <g pointerEvents="none">
              <line x1={xAt(active)} x2={xAt(active)} y1={activeValue == null ? plot.top : yAt(activeValue)} y2={plot.bottom} stroke="var(--foreground)" strokeOpacity={0.4} />
              {activeValue == null ? null : <circle cx={xAt(active)} cy={yAt(activeValue)} r={4} fill={colorOf(activeValue)} />}
            </g>
          ) : null}
        </svg>
      ) : null}
      {active == null || !tooltip ? null : (
        <FloatingTooltip x={xAt(active)} plot={plot} interactive={interactiveTooltip}>
          {tooltip(active)}
        </FloatingTooltip>
      )}
    </div>
  );

  if (!current) return chart;
  return (
    <div className="@container">
      <div className="flex min-h-12 flex-col items-start tabular-nums @min-[20rem]:min-h-8 @min-[20rem]:flex-row @min-[20rem]:items-baseline @min-[20rem]:justify-between @min-[20rem]:gap-x-2">
        <span className="flex items-baseline gap-2 whitespace-nowrap">
          <strong className="text-xl font-semibold tracking-tight">{current.value}</strong>
          <span className="text-sm text-muted-foreground">{current.caption}</span>
        </span>
        {current.detail ? (
          <span className="text-sm text-muted-foreground @min-[20rem]:text-right" title={current.source}>
            {current.detail}
            {current.source ? <span className="sr-only"> · {current.source}</span> : null}
          </span>
        ) : null}
      </div>
      {chart}
    </div>
  );
}
