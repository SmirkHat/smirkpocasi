const TICK_COUNT = 5;

type Point = { x: number; y: number };

/** Sums of decimal steps drift (0.1 + 0.2); twelve digits are far beyond what an axis shows. */
function clean(value: number) {
  return Number(value.toPrecision(12));
}

function readableStep(roughStep: number, correction: number) {
  if (roughStep <= 0) return 0;
  const magnitude = Math.floor(clean(Math.log10(roughStep))) + 1;
  const unit = 10 ** magnitude;
  const granularity = magnitude === 1 ? 0.1 : 0.05;
  return clean((Math.ceil(clean(roughStep / unit / granularity)) + correction) * granularity * unit);
}

/** Five evenly spaced round values that cover the range, with 0 among them when it lies inside. */
export function niceTicks(min: number, max: number): number[] {
  if (min === max) return niceTicks(Math.min(min - 2, max), max + 2);

  for (let correction = 0; ; correction += 1) {
    const step = readableStep((max - min) / (TICK_COUNT - 1), correction);
    const middle = min <= 0 && max >= 0 ? 0 : clean((min + max) / 2 - (((min + max) / 2) % step));
    let below = Math.ceil(clean((middle - min) / step));
    let above = Math.ceil(clean((max - middle) / step));
    const spare = TICK_COUNT - (below + above + 1);
    if (spare < 0) continue;

    if (max > 0) above += spare;
    else below += spare;
    return Array.from({ length: TICK_COUNT }, (_, index) => clean(middle + (index - below) * step));
  }
}

/** Round steps from min, ending exactly at max even when it is not a round number. */
export function fixedTicks(min: number, max: number): number[] {
  const step = readableStep((max - min) / (TICK_COUNT - 1), 0);
  const ticks: number[] = [];
  for (let value = min; value < max - 0.99 * step; value = clean(value + step)) ticks.push(value);
  return [...ticks, max];
}

/** Top of a rain axis. Four steps up to an even number never need a rounded label such as "0,8" for 0.75. */
export function rainAxisTop(peakMm: number, minimumMm: number) {
  return Math.max(minimumMm, Math.ceil((peakMm * 1.15) / 2) * 2);
}

/** Tangent that never lets the curve overshoot its points (Steffen's monotone interpolation). */
function tangent(previous: Point, point: Point, next: Point) {
  const before = point.x - previous.x;
  const after = next.x - point.x;
  const slopeBefore = (point.y - previous.y) / before;
  const slopeAfter = (next.y - point.y) / after;
  const mean = (slopeBefore * after + slopeAfter * before) / (before + after);
  return (
    (Math.sign(slopeBefore) + Math.sign(slopeAfter)) *
    Math.min(Math.abs(slopeBefore), Math.abs(slopeAfter), 0.5 * Math.abs(mean))
  );
}

function endTangent(from: Point, to: Point, innerTangent: number) {
  return (3 * ((to.y - from.y) / (to.x - from.x)) - innerTangent) / 2;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

/** SVG path through the points without inventing extremes between them. */
export function monotonePath(points: Point[]): string {
  if (points.length < 2) return '';
  const start = `M${round(points[0].x)},${round(points[0].y)}`;
  if (points.length === 2) return `${start}L${round(points[1].x)},${round(points[1].y)}`;

  const last = points.length - 1;
  const tangents = points.map((point, index) =>
    index === 0 || index === last ? 0 : tangent(points[index - 1], point, points[index + 1]),
  );
  tangents[0] = endTangent(points[0], points[1], tangents[1]);
  tangents[last] = endTangent(points[last - 1], points[last], tangents[last - 1]);

  const curves = points.slice(1).map((point, index) => {
    const from = points[index];
    const third = (point.x - from.x) / 3;
    return `C${[
      from.x + third,
      from.y + third * tangents[index],
      point.x - third,
      point.y - third * tangents[index + 1],
      point.x,
      point.y,
    ]
      .map(round)
      .join(',')}`;
  });
  return start + curves.join('');
}

/** Missing hours split a line instead of being bridged. */
export function contiguousRuns<T>(items: Array<T | null>): T[][] {
  const runs: T[][] = [[]];
  for (const item of items) {
    if (item === null) runs.push([]);
    else runs[runs.length - 1].push(item);
  }
  return runs.filter((run) => run.length > 0);
}
