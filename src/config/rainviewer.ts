export const SMIRKHAT_RAINVIEWER_COLOR_SCHEME = {
  value: 'smirkhat',
  name: 'SmirkHat.org',
  stops: [
    [-32, 0, 0, 0, 0],
    [-10, 30, 80, 200, 74],
    [0, 20, 100, 255, 130],
    [5, 10, 120, 255, 160],
    [10, 0, 168, 255, 195],
    [18, 0, 220, 200, 222],
    [25, 50, 230, 80, 236],
    [32, 255, 235, 0, 244],
    [40, 255, 145, 0, 250],
    [48, 255, 40, 40, 252],
    [56, 255, 0, 170, 255],
    [64, 255, 120, 230, 255],
    [72, 255, 255, 255, 255],
    [82, 255, 255, 255, 255],
    [95, 255, 255, 255, 255]
  ],
  snowStops: [
    [-32, 0, 0, 0, 0],
    [-10, 180, 160, 255, 90],
    [0, 180, 160, 255, 150],
    [10, 180, 160, 255, 200],
    [25, 210, 200, 255, 228],
    [45, 232, 228, 255, 244],
    [65, 255, 255, 255, 252],
    [95, 255, 255, 255, 255]
  ]
};

/** ČHMÚ distinguishes precipitation aloft. Keep the intensity's opacity, soften only the colour. */
export const ALOFT_STOPS = SMIRKHAT_RAINVIEWER_COLOR_SCHEME.stops.map(([dbz, red, green, blue, alpha]) => {
  const grey = (red + green + blue) / 3;
  const muted = (channel: number) => Math.round(channel * 0.35 + grey * 0.65);
  return [dbz, muted(red), muted(green), muted(blue), alpha];
});

/** Official ČHMÚ scl-dbz-mmh.png discrete colors → dBZ. */
export const CHMI_RADAR_SOURCE_COLORS = [
  [4, 56, 0, 112],
  [8, 48, 0, 168],
  [12, 0, 0, 252],
  [16, 0, 108, 192],
  [20, 0, 160, 0],
  [24, 0, 188, 0],
  [28, 52, 216, 0],
  [32, 156, 220, 0],
  [36, 224, 220, 0],
  [40, 252, 176, 0],
  [44, 252, 132, 0],
  [48, 252, 88, 0],
  [52, 252, 0, 0],
  [56, 160, 0, 0],
  [60, 252, 252, 252]
];

/** Pale variants of the same scale: precipitation aloft that does not reach the ground. */
export const CHMI_RADAR_ALOFT_COLORS = [
  [4, 139, 110, 168],
  [8, 154, 141, 186],
  [12, 177, 177, 208],
  [16, 152, 175, 193],
  [20, 137, 184, 137],
  [24, 150, 192, 150],
  [28, 171, 199, 162],
  [32, 190, 200, 164],
  [36, 201, 201, 166],
  [40, 208, 199, 177],
  [44, 208, 193, 177],
  [48, 208, 188, 177],
  [52, 208, 177, 177],
  [56, 184, 137, 137]
];

/** Outside the range of the radars. */
export const CHMI_RADAR_NO_DATA_COLOR = [196, 196, 196];

/** RainViewer's published "Universal Blue" table as [dBZ, r, g, b, a]; colours in between lie on straight lines. */
export const UNIVERSAL_BLUE_RAIN_STOPS = [
  [-10, 99, 97, 89, 20],
  [5, 146, 136, 113, 100],
  [10, 206, 192, 135, 150],
  [14, 222, 208, 151, 190],
  [15, 136, 221, 238, 255],
  [20, 0, 163, 224, 255],
  [25, 0, 119, 170, 255],
  [30, 0, 85, 136, 255],
  [34, 0, 71, 104, 255],
  [35, 255, 238, 0, 255],
  [40, 255, 170, 0, 255],
  [44, 255, 129, 0, 255],
  [45, 255, 68, 0, 255],
  [50, 193, 0, 0, 255],
  [54, 93, 0, 0, 255],
  [55, 255, 170, 255, 255],
  [64, 255, 78, 255, 255],
  [65, 255, 255, 255, 255],
  [74, 255, 255, 255, 255]
];

export const UNIVERSAL_BLUE_SNOW_STOPS = [
  [-9, 206, 255, 255, 12],
  [10, 191, 255, 255, 255],
  [25, 95, 159, 255, 255],
  [54, 2, 66, 255, 255],
  [74, 0, 2, 255, 255]
];

function interpolateChannel(start, end, ratio) {
  return Math.round(start + (end - start) * ratio);
}

export function colorForDbz(stops, dbz) {
  if (dbz <= stops[0][0]) return stops[0].slice(1);

  for (let index = 1; index < stops.length; index += 1) {
    const previous = stops[index - 1];
    const next = stops[index];
    if (dbz > next[0]) continue;

    const range = next[0] - previous[0] || 1;
    const ratio = (dbz - previous[0]) / range;
    return [
      interpolateChannel(previous[1], next[1], ratio),
      interpolateChannel(previous[2], next[2], ratio),
      interpolateChannel(previous[3], next[3], ratio),
      interpolateChannel(previous[4], next[4], ratio)
    ];
  }

  return stops[stops.length - 1].slice(1);
}

export function createRainviewerColorTable(flaggedStops = SMIRKHAT_RAINVIEWER_COLOR_SCHEME.snowStops) {
  const table = new Uint8ClampedArray(256 * 4);

  for (let rawValue = 0; rawValue <= 255; rawValue += 1) {
    const tableIndex = rawValue * 4;
    if (rawValue === 0 || rawValue === 128) {
      table[tableIndex + 3] = 0;
      continue;
    }

    const dbz = (rawValue & 127) - 32;
    const flagged = (rawValue & 128) === 128;
    const [red, green, blue, alpha] = colorForDbz(flagged ? flaggedStops : SMIRKHAT_RAINVIEWER_COLOR_SCHEME.stops, dbz);

    table[tableIndex] = red;
    table[tableIndex + 1] = green;
    table[tableIndex + 2] = blue;
    table[tableIndex + 3] = alpha;
  }

  return table;
}

function rgbToHsl(red, green, blue) {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: lightness };

  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue;
  if (max === r) hue = ((g - b) / delta + (g < b ? 6 : 0)) / 6;
  else if (max === g) hue = ((b - r) / delta + 2) / 6;
  else hue = ((r - g) / delta + 4) / 6;
  return { h: hue * 360, s: saturation, l: lightness };
}

function hueDistance(a, b) {
  const delta = Math.abs(a - b) % 360;
  return Math.min(delta, 360 - delta);
}

/**
 * Map a ČHMÚ MAX_Z PNG pixel to reflectivity (dBZ).
 * Returns null for background / grey mask pixels.
 */
export function estimateDbzFromChmi(red, green, blue) {
  const maxChannel = Math.max(red, green, blue);
  const minChannel = Math.min(red, green, blue);
  if (maxChannel < 16) return null;
  if (maxChannel - minChannel < 18 && maxChannel > 35 && maxChannel < 220) return null;
  if (red > 245 && green > 245 && blue > 245) return { dbz: 60, exact: true };

  for (const [dbz, sourceRed, sourceGreen, sourceBlue] of CHMI_RADAR_SOURCE_COLORS) {
    if (red === sourceRed && green === sourceGreen && blue === sourceBlue) {
      return { dbz, exact: true };
    }
  }

  const hsl = rgbToHsl(red, green, blue);
  if (hsl.s < 0.12) return null;

  let bestDbz = null;
  let bestScore = Infinity;

  for (const [dbz, sourceRed, sourceGreen, sourceBlue] of CHMI_RADAR_SOURCE_COLORS) {
    if (dbz === 60) continue;
    const target = rgbToHsl(sourceRed, sourceGreen, sourceBlue);
    const score =
      hueDistance(hsl.h, target.h) ** 2 * 4 +
      Math.abs(hsl.s - target.s) * 80 +
      Math.abs(hsl.l - target.l) * 40;
    if (score < bestScore) {
      bestScore = score;
      bestDbz = dbz;
    }
  }

  if (bestDbz == null || bestScore > 900) return null;
  return { dbz: bestDbz, exact: false };
}
