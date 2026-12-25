/**
 * One colour for one temperature on every page and in every season, so −2° never looks like yesterday's 20°.
 * Frost is violet blue, mild days are pale green, heat runs from yellow to red. All of them stand out at least
 * 3:1 from the cards. The steps around zero are pale to stay apart from the cyan of rain, drawn in the same chart.
 */
const STOPS: Array<[number, [number, number, number]]> = [
  [-20, [176, 124, 240]],
  [-6, [124, 124, 245]],
  [1, [140, 164, 252]],
  [6, [160, 208, 226]],
  [11, [186, 224, 158]],
  [17, [246, 212, 96]],
  [25, [251, 154, 60]],
  [33, [242, 96, 68]],
  [39, [232, 62, 92]],
];

export function temperatureChannels(celsius: number): number[] {
  const next = STOPS.findIndex(([limit]) => celsius < limit);
  if (next === 0) return STOPS[0][1];
  if (next < 0) return STOPS[STOPS.length - 1][1];
  const [from, low] = STOPS[next - 1];
  const [to, high] = STOPS[next];
  const share = (celsius - from) / (to - from);
  return low.map((channel, index) => Math.round(channel + (high[index] - channel) * share));
}

export function temperatureColor(celsius: number) {
  return `rgb(${temperatureChannels(celsius).join(' ')})`;
}

const NIGHT_SHARE = 0.5;
const PAGE = 23;

/** The same colour in the dark half of the day: halfway to the background of the page. */
export function nightTemperatureColor(celsius: number) {
  return `rgb(${temperatureChannels(celsius).map((channel) => Math.round(PAGE + (channel - PAGE) * NIGHT_SHARE)).join(' ')})`;
}
