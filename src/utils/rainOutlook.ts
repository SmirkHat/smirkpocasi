import type { HourlyPoint } from './hourlyForecast';
import { DEFAULT_TIME_ZONE, WET_HOUR_MM, dayKey } from './hourlyForecast';
import { formatClock, formatRainAmount, hourOfDay } from './formatters';
import {
  NOW_VERBS,
  START_VERBS,
  type PrecipKind,
  type StartCertainty,
  briefStartPhrases,
  dayPartLabel,
  dryBonePhrases,
  dryClearPhrases,
  dryLikelyUnclearPhrases,
  dryMaybeShowerPhrases,
  formatHoursSpan,
  heavyBurstPhrases,
  intermittentShowersPhrases,
  longSteadySpellPhrases,
  nowEndingSoonPhrases,
  nowOpenEndedPhrases,
  nowWithEndPhrases,
  pickVariant,
  singleSpellPhrases,
} from './rainPhrases';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
export const OUTLOOK_HOURS = 24;

/**
 * The limits are for the chance that a gauge gets wet in one hour. A spell of several hours is likelier than its
 * best hour, so "možná" ends before 50 %.
 */
const HOUR_LIMITS = { wet: 15, likely: 40, certain: 65 };
/**
 * The chance of rain within ten minutes is a smaller number for the same shower. Over 84 days, rain came within two
 * hours of a start named at these limits in 50, 75 and 92 % of cases.
 */
const SHORT_STEP_LIMITS = { wet: 30, likely: 60, certain: 85 };
/** Enough to say that it rains right now without a gauge to confirm it. */
const RAINING_NOW_PROBABILITY = 60;
/** From this chance of the ten minutes in progress on, it rained in 53 % of the visits under a dry radar picture. */
const MAYBE_RAINING_NOW_PROBABILITY = 45;
/** Below this hourly chance, the forecast is treated as bone dry. */
const BONE_DRY_PROBABILITY = 5;
/** From here on a dry forecast mentions that a shower may come. */
const NOTABLE_PROBABILITY = 15;
/** mm of water an hour. Rain as the American Meteorological Society divides it; the WMO calls it heavy from 10 mm. */
const RAIN_LIMITS = { moderate: 2.5, heavy: 7.6 };
/** The WMO's limits. A millimetre of water makes about a centimetre of snow, so it counts for more than in rain. */
const SNOW_LIMITS = { moderate: 1, heavy: 5 };
/** Drizzle of this intensity is heavy drizzle to the WMO. What falls harder is rain, whatever code a model sends. */
const DRIZZLE_BELOW_MM_PER_HOUR = 0.5;
/** Rain that pauses for no longer than this is still one spell. */
const MAX_PAUSE_MS = HOUR_MS;
const MIN_MM_FOR_OWN_SENTENCE = 3;
const SHORT_SHOWER_MS = 30 * MINUTE_MS;
const LONG_SPELL_MS = 5 * HOUR_MS;

const OVERCAST_CODE = 3;
const FIRST_PRECIPITATION_CODE = 51;
const FIRST_STORM_CODE = 95;
const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);
const FREEZING_CODES = new Set([56, 57, 66, 67]);
const DRIZZLE_CODES = new Set([51, 53, 55]);
/** Light, moderate and heavy. */
const RAIN_CODES = [61, 63, 65];
const SHOWER_CODES = [80, 81, 82];
const SNOWFALL_CODES = [71, 73, 75];
/** There is no code for heavy snow showers of its own. */
const SNOW_SHOWER_CODES = [85, 86, 86];
const COLD_ENOUGH_FOR_SNOW = 2;

/**
 * Precipitation over one stretch of time, from any source: ten-minute steps of a nowcast and the hours
 * of the forecast go into one list. Temperature and weather code only decide between rain and snow.
 */
export type RainStep = {
  time: Date;
  minutes: number;
  /** Amount that falls during the step, not a rate. */
  mm: number | null;
  probability: number | null;
  /** The probability is for a whole hour although the step is only the rest of one. */
  restOfHour?: boolean;
  /** When that hour began: the time to name, because the step itself begins ten minutes later with every radar picture. */
  hourStart?: Date;
  /** Chance for the whole hour around a shorter step: the number the page shows for it elsewhere. */
  hourProbability?: number | null;
  /** The page shows rain in the whole hour around a shorter step, though no ten minutes of it are likely to be wet. */
  hourMayBeWet?: boolean;
  temperature?: number | null;
  weatherCode?: number | null;
};

type Spell = {
  start: Date;
  end: Date;
  steps: RainStep[];
  /** The steps of the spell and the traces next to it. */
  counted: RainStep[];
  totalMm: number;
  peakMmPerHour: number;
  probability: number | null;
  /** The list ends before the rain does. */
  openEnded: boolean;
};

export type RainOutlook = {
  text: string;
  wet: boolean;
  /** Rain that came only about every second time, so it must not look like the kind that does. */
  unsure: boolean;
  /** Intensity the text has in mind when it says that it rains right now, else null. */
  nowMmPerHour: number | null;
  /** What may be falling right now, though nothing confirms it: "prší", "sněží". The icon stays dry and says so too. */
  maybeNow: string | null;
};

type HourAmount = Pick<HourlyPoint, 'precipMm' | 'precipProb' | 'rain'>;

function stepEnd(step: RainStep) {
  return step.time.getTime() + step.minutes * MINUTE_MS;
}

function mmPerHour(step: RainStep) {
  return ((step.mm ?? 0) * 60) / step.minutes;
}

function isShort(step: RainStep) {
  return step.minutes < 60 && !step.restOfHour;
}

function limitsOf(step: RainStep) {
  return isShort(step) ? SHORT_STEP_LIMITS : HOUR_LIMITS;
}

export function isWet(step: RainStep) {
  if (mmPerHour(step) < WET_HOUR_MM) return false;
  return step.probability == null || step.probability >= limitsOf(step).wet;
}

/** Rain that is expected, but came only about every second time it was. */
export function isUnsure(step: RainStep) {
  return isWet(step) && step.probability != null && step.probability < limitsOf(step).likely;
}

/**
 * How sure the first hour of a spell is: a later hour of heavy rain says nothing about when it begins, and neither
 * does the hourly forecast that takes over from the ten-minute steps.
 */
function startCertainty({ start, steps }: Spell) {
  const levels = steps
    .filter((step) => step.time.getTime() < start.getTime() + HOUR_MS && isShort(step) === isShort(steps[0]))
    .map((step) => {
      const { likely, certain } = limitsOf(step);
      if (step.probability == null) return 'likely';
      if (step.probability >= certain) return 'certain';
      return step.probability >= likely ? 'likely' : 'possible';
    });
  return (['certain', 'likely'] as const).find((level) => levels.includes(level)) ?? 'possible';
}

/** Enough rain for a wet icon, however unlikely it is, unless the ten-minute forecast has ruled it out. */
export function hasWetAmount({ precipMm, rain }: Pick<HourlyPoint, 'precipMm' | 'rain'>) {
  return rain !== 'dry' && (precipMm ?? 0) >= WET_HOUR_MM;
}

export function isWetHour({ precipMm, precipProb, rain }: HourAmount) {
  if (rain) return rain !== 'dry';
  return isWet({ time: new Date(0), minutes: 60, mm: precipMm, probability: precipProb });
}

/** The hour in progress and the ones after it. */
export function upcomingHours<T extends { time: Date }>(hours: T[], now: number, limit = OUTLOOK_HOURS): T[] {
  return hours.filter((hour) => hour.time.getTime() > now - HOUR_MS).slice(0, limit);
}

export function isWetCode(code: number | null | undefined): code is number {
  return code != null && code >= FIRST_PRECIPITATION_CODE;
}

/** 0 light, 1 moderate, 2 heavy. */
function intensity(mmPerHour: number, { moderate, heavy }: typeof RAIN_LIMITS) {
  if (mmPerHour < moderate) return 0;
  return mmPerHour < heavy ? 1 : 2;
}

/**
 * Models agree on the millimetres far better than on the word: the same 1.8 mm an hour came as drizzle and as rain. So
 * the amount chooses the word, with the same limits for an hour, a day and the sentence.
 */
function withIntensity(code: number, mmPerHour: number) {
  const rain = intensity(mmPerHour, RAIN_LIMITS);
  const snow = intensity(mmPerHour, SNOW_LIMITS);
  if (DRIZZLE_CODES.has(code)) return mmPerHour < DRIZZLE_BELOW_MM_PER_HOUR ? code : RAIN_CODES[rain];
  if (RAIN_CODES.includes(code)) return RAIN_CODES[rain];
  if (SHOWER_CODES.includes(code)) return SHOWER_CODES[rain];
  if (SNOWFALL_CODES.includes(code)) return SNOWFALL_CODES[snow];
  return SNOW_SHOWER_CODES.includes(code) ? SNOW_SHOWER_CODES[snow] : code;
}

/**
 * Weather code for an icon that stands next to the rain text and bars. The consensus code is a separate vote:
 * it can stay "cloudy" while the models split over the amount, or say "drizzle" over an unmeasurable trace.
 */
export function hourWeatherCode(hour: HourAmount & Pick<HourlyPoint, 'temperature' | 'weatherCode'>, isWet = isWetHour(hour)) {
  const code = hour.weatherCode;
  const saysPrecipitation = isWetCode(code);
  if (isWet) {
    const frost = hour.temperature != null && hour.temperature <= 0;
    const fitsFrost = code != null && (SNOW_CODES.has(code) || FREEZING_CODES.has(code) || code >= FIRST_STORM_CODE);
    if (frost && !fitsFrost) return withIntensity(SNOWFALL_CODES[0], hour.precipMm!);
    return withIntensity(saysPrecipitation ? code : RAIN_CODES[0], hour.precipMm!);
  }
  const trace = saysPrecipitation && code < FIRST_STORM_CODE && hour.precipMm != null;
  return trace ? OVERCAST_CODE : code;
}

export function hourlyRainSteps(hours: HourlyPoint[]): RainStep[] {
  return hours.map((hour) => ({
    time: hour.time,
    minutes: 60,
    mm: hour.precipMm,
    probability: hour.precipProb,
    temperature: hour.temperature,
    weatherCode: hour.weatherCode,
  }));
}

/** Puts a finer short-range source in front of the hourly one, which continues where the first one ends. */
export function joinRainSteps(near: RainStep[], hourly: RainStep[]): RainStep[] {
  if (!near.length) return hourly;
  const nearStart = near[0].time.getTime();
  const nearEnd = stepEnd(near.at(-1)!);
  const hourAt = (time: number) => hourly.find((step) => step.time.getTime() <= time && time < stepEnd(step));

  const detailed = near.map((step) => {
    const hour = hourAt(step.time.getTime());
    return {
      ...step,
      temperature: step.temperature ?? hour?.temperature,
      weatherCode: step.weatherCode ?? hour?.weatherCode,
      hourProbability: hour?.probability,
    };
  });
  const before = hourly.filter((step) => stepEnd(step) <= nearStart);
  const after = hourly
    .filter((step) => stepEnd(step) > nearEnd)
    .map((step) => {
      const minutes = (stepEnd(step) - Math.max(nearEnd, step.time.getTime())) / MINUTE_MS;
      if (minutes >= step.minutes) return step;
      return { ...step, time: new Date(nearEnd), minutes, restOfHour: true, hourStart: step.time, mm: step.mm == null ? null : (step.mm * minutes) / step.minutes };
    });
  return [...before, ...detailed, ...after];
}

function maxProbability(steps: RainStep[]) {
  const known = steps.map((step) => step.probability).filter((value): value is number => value != null);
  return known.length ? Math.max(...known) : null;
}

function sumMm(steps: RainStep[]) {
  return steps.reduce((sum, step) => sum + (step.mm ?? 0), 0);
}

/**
 * A spell with the traces right before and after it. They are too little to name, but the strip and the row of the day
 * count them, and the same rain must not have two amounts on one page.
 */
function withTraces(steps: RainStep[], [first, last]: [number, number], next = steps.length) {
  const isTrace = (index: number) => (steps[index].mm ?? 0) > 0 && !isWet(steps[index]);
  let from = first;
  let to = last;
  while (from > 0 && isTrace(from - 1)) from -= 1;
  while (to + 1 < next && isTrace(to + 1)) to += 1;
  return steps.slice(from, to + 1);
}

function findSpells(steps: RainStep[]): Spell[] {
  const ranges: Array<[first: number, last: number]> = [];
  steps.forEach((step, index) => {
    if (!isWet(step)) return;
    const current = ranges.at(-1);
    if (current && step.time.getTime() - stepEnd(steps[current[1]]) <= MAX_PAUSE_MS) current[1] = index;
    else ranges.push([index, index]);
  });

  return ranges.map(([first, last], index) => {
    const spellSteps = steps.slice(first, last + 1);
    const counted = withTraces(steps, [first, last], ranges[index + 1]?.[0]);
    return {
      start: steps[first].time,
      end: new Date(stepEnd(steps[last])),
      steps: spellSteps,
      counted,
      totalMm: sumMm(counted),
      peakMmPerHour: Math.max(...spellSteps.map(mmPerHour)),
      probability: maxProbability(spellSteps),
      openEnded: last === steps.length - 1,
    };
  });
}

function stepKind(step: RainStep): PrecipKind {
  const code = step.weatherCode ?? 0;
  if (code >= FIRST_STORM_CODE) return 'storm';
  if (FREEZING_CODES.has(code)) return 'freezing';
  if (SNOW_CODES.has(code)) return 'snow';
  if (step.temperature == null) return 'rain';
  if (step.temperature <= 0) return 'snow';
  if (code < FIRST_PRECIPITATION_CODE && step.temperature <= COLD_ENOUGH_FOR_SNOW) return 'mixed';
  return DRIZZLE_CODES.has(code) && mmPerHour(step) < DRIZZLE_BELOW_MM_PER_HOUR ? 'drizzle' : 'rain';
}

function spellKind(steps: RainStep[]): PrecipKind {
  const kinds = new Set(steps.map(stepKind));
  if (kinds.has('storm')) return 'storm';
  if (kinds.has('freezing')) return 'freezing';
  if (kinds.has('rain')) kinds.delete('drizzle');
  return kinds.size === 1 ? [...kinds][0] : 'mixed';
}

function spellNoun(spell: Spell) {
  const kind = spellKind(spell.steps);
  if (kind === 'storm') return 'bouřky';
  if (kind === 'freezing') return 'mrznoucí déšť';
  if (kind === 'mixed') return 'déšť se sněhem';
  if (kind === 'drizzle') return 'mrholení';
  if (kind === 'snow') return ['slabé sněžení', 'sněžení', 'silné sněžení'][intensity(spell.peakMmPerHour, SNOW_LIMITS)];
  return ['slabý déšť', 'déšť', 'silný déšť'][intensity(spell.peakMmPerHour, RAIN_LIMITS)];
}

/** How a start is announced, by how sure it is. Rain begins, but a storm arrives. */
function startPhrase(kind: PrecipKind, certainty: StartCertainty, isHeavy = false) {
  if (kind === 'storm') {
    const verb = { possible: 'může přijít', likely: 'přijde nejspíš', certain: 'přijde' }[certainty];
    return `${verb} bouřka${isHeavy ? ' s lijákem' : ''}`;
  }
  const verb = { possible: 'může začít', likely: 'začne nejspíš', certain: 'začne' }[certainty];
  return `${verb} ${isHeavy ? 'silně ' : ''}${START_VERBS[kind]}`;
}

const STORM_LATER = ' Později může přijít i bouřka.';

/** What the spell begins with, and whether a storm comes only later in it: the start must not be named as the storm's. */
function startKind({ start, steps }: Spell) {
  const kind = spellKind(steps);
  const isStorm = (step: RainStep) => stepKind(step) === 'storm';
  const stormLater = kind === 'storm' && !steps.some((step) => isStorm(step) && step.time.getTime() < start.getTime() + HOUR_MS);
  return { kind: stormLater ? spellKind(steps.filter((step) => !isStorm(step))) : kind, stormLater };
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Wording that needs to know what "now" is and whose clock the place runs on. */
function clockWords(now: number, timeZone: string) {
  const clock = (time: Date) => formatClock(time, timeZone);
  const day = (time: Date) => {
    if (dayKey(time, timeZone) === dayKey(new Date(now), timeZone)) return '';
    return hourOfDay(time, timeZone) < 5 ? 'v noci ' : 'zítra ';
  };
  const around = (time: Date) => {
    const shown = toTenMinutes(time, now, timeZone);
    return `${day(shown)}kolem ${clock(shown)}`;
  };
  const part = (time: Date) => {
    const label = dayPartLabel(hourOfDay(time, timeZone));
    if (dayKey(time, timeZone) === dayKey(new Date(now), timeZone) || label === 'v noci') return label;
    return `zítra ${label}`;
  };
  return { clock, around, day, part, now };
}

/** Snowfall is reported as melted water, which nobody expects when reading about snow. */
function amountText(spell: Spell, minMm = 1) {
  if (spell.totalMm < minMm || spellKind(spell.steps) === 'snow') return null;
  return `asi ${formatRainAmount(spell.totalMm)}`;
}

function describeSpell(spell: Spell, words: ReturnType<typeof clockWords>, seed: string): SentencePart {
  const unsure = spell.probability != null && spell.probability < HOUR_LIMITS.likely;
  const kind = spellKind(spell.steps);
  const start = namedStart(spell, words.now);
  const durationMs = spell.end.getTime() - start.getTime();
  const from = `${words.day(start)}zhruba od ${words.clock(start)}`;
  const amount = amountText(spell);
  const spellSeed = `${seed}:${start.getTime()}:${kind}`;

  const isHeavyBurst =
    !unsure &&
    durationMs <= 2 * HOUR_MS &&
    (kind === 'rain' || kind === 'storm') &&
    spell.peakMmPerHour >= RAIN_LIMITS.heavy;
  if (isHeavyBurst) {
    return { text: pickVariant(spellSeed, heavyBurstPhrases(capitalize(words.around(start)), amount, kind)), unsure: false };
  }

  if (durationMs >= LONG_SPELL_MS && (kind === 'rain' || kind === 'snow' || kind === 'mixed')) {
    const text = capitalize(
      pickVariant(
        spellSeed,
        longSteadySpellPhrases(kind, words.day(start), words.clock(start), words.clock(spell.end), amount, spell.openEnded, unsure),
      ),
    );
    return { text, unsure };
  }

  let when = `${from} do ${words.clock(spell.end)}`;
  if (spell.steps.length === 1) when = words.around(start);
  else if (spell.openEnded) when = from;
  const text = capitalize(pickVariant(spellSeed, singleSpellPhrases(spellNoun(spell), when, amount, unsure, kind)));
  return { text, unsure };
}

type SentencePart = Pick<RainOutlook, 'text' | 'unsure'>;

/** A start by the hourly forecast is known to the hour only, also where the ten-minute steps have eaten into that hour. */
function namedStart({ start, steps: [first] }: Spell, now: number) {
  return first.hourStart && first.hourStart.getTime() > now ? first.hourStart : start;
}

/** Moves a time to the full ten minutes: the radar has no finer step, and "8:43" would promise one. */
function toTenMinutes(time: Date, now: number, timeZone: string) {
  const minute = Number(formatClock(time, timeZone).slice(-2));
  const rounded = time.getTime() + (Math.round(minute / 10) * 10 - minute) * MINUTE_MS;
  return new Date(rounded < now ? rounded + 10 * MINUTE_MS : rounded);
}

/**
 * Rain due within ten minutes gets no time. It was still ten minutes away in the next radar picture in 89 % of cases,
 * so the clock in the sentence ran ahead of it. Within half an hour it did come in 62 to 85 %. Under 60 % the start
 * came within 20 minutes of the named time in 33 to 42 % of cases, so there is no time either.
 */
function startTime({ start }: Spell, certainty: ReturnType<typeof startCertainty>, words: ReturnType<typeof clockWords>) {
  if (start.getTime() <= words.now + 10 * MINUTE_MS) return 'Každou chvíli';
  return certainty === 'possible' ? 'V příštích dvou hodinách' : capitalize(words.around(start));
}

/** Rain that is the first thing to come and that the short-range source sees, so its start is known to ten minutes. */
function describeStart(spell: Spell, words: ReturnType<typeof clockWords>, seed: string): SentencePart {
  const { kind, stormLater } = startKind(spell);
  const certainty = startCertainty(spell);
  const brief = spell.end.getTime() - spell.start.getTime() <= SHORT_SHOWER_MS;
  const limits = { rain: RAIN_LIMITS, storm: RAIN_LIMITS, snow: SNOW_LIMITS }[kind as 'rain' | 'storm' | 'snow'];
  const isHeavy = limits != null && spell.peakMmPerHour >= limits.heavy;
  const when = startTime(spell, certainty, words);

  if (brief) {
    // Showers this short came in 45 % of cases, whatever the probability.
    return { text: pickVariant(`${seed}:${kind}:${when}`, briefStartPhrases(when, kind)), unsure: true };
  }

  const known = certainty !== 'possible' || isConfirmed(spell);
  const rest = known ? endAndAmount(spell, words, kind) : '.';
  return { text: `${when} ${startPhrase(kind, certainty, isHeavy)}${rest}${stormLater ? STORM_LATER : ''}`, unsure: !known };
}

/** The end and the amount need more than a guess: a later hour of the forecast that is likely to be wet. */
function isConfirmed(spell: Spell) {
  return spell.steps.some((step) => !isShort(step) && (step.probability ?? 0) >= HOUR_LIMITS.likely);
}

function endAndAmount(spell: Spell, words: ReturnType<typeof clockWords>, kind: PrecipKind) {
  const end = spell.openEnded ? '' : `, ${kind === 'storm' ? 'skončit by měla' : 'přestat by mělo'} ${words.around(spell.end)}`;
  const amount = amountText(spell, MIN_MM_FOR_OWN_SENTENCE);
  return `${end}.${amount ? ` Spadne ${amount}.` : ''}`;
}

/**
 * `covered` are the ten-minute steps from the first doubtful hour on. Rain may come in it, though no ten minutes of it
 * are likely to be wet: it did every second time, so "nejspíš bez deště" would be as wrong as a time. Rain that the
 * hourly forecast expects right behind the steps is the same rain. A start of its own would move away with every
 * radar picture.
 */
function describeDoubt(covered: RainStep[], next: Spell | undefined, words: ReturnType<typeof clockWords>, seed: string): SentencePart {
  const kind = stepKind(covered.find((step) => stepKind(step) === 'storm') ?? covered[0]);
  const soon = `V příštích dvou hodinách ${startPhrase(kind, 'possible')}`;
  if (!next) return { text: `${soon}.`, unsure: true };
  if (next.start.getTime() <= stepEnd(covered.at(-1)!) + MAX_PAUSE_MS) {
    const known = isConfirmed(next);
    const totalMm = sumMm([...new Set([...covered, ...next.counted])]);
    return { text: `${soon}${known ? endAndAmount({ ...next, totalMm }, words, kind) : '.'}`, unsure: !known };
  }
  const then = describeSpell(next, words, `${seed}:then`);
  return { text: `${soon}. ${then.text}`, unsure: then.unsure };
}

function likeliestStep(steps: RainStep[]) {
  const shownChance = (step: RainStep) => step.hourProbability ?? step.probability ?? -1;
  const step = steps.reduce((best, candidate) => (shownChance(candidate) > shownChance(best) ? candidate : best));
  return { step, probability: shownChance(step) };
}

/**
 * No hour has enough rain to name it. The chance belongs to one hour and the sentence to all of them, so a percentage
 * would read as too small: with a best hour of 15 to 40 %, some hour was wet in 59 % of 3,411 cases, and in 76 % with a
 * better one. In nine of ten of those it never rained for more than three hours in a row.
 */
function describeDry(
  steps: RainStep[],
  hoursAhead: number,
  words: ReturnType<typeof clockWords>,
  seed: string,
): SentencePart & Pick<RainOutlook, 'wet'> {
  const cold = steps.some((step) => step.temperature != null && step.temperature <= COLD_ENOUGH_FOR_SNOW);
  const without = cold ? 'beze srážek' : 'bez deště';
  const span = formatHoursSpan(hoursAhead, true);
  const { step, probability } = likeliestStep(steps);
  if (probability < BONE_DRY_PROBABILITY) {
    return { text: pickVariant(`${seed}:bone:${cold}`, dryBonePhrases(span, without, cold)), wet: false, unsure: false };
  }
  if (probability < NOTABLE_PROBABILITY) {
    return { text: pickVariant(`${seed}:clear:${cold}`, dryClearPhrases(span, without)), wet: false, unsure: false };
  }

  const kind = stepKind(step);
  const verb = kind === 'rain' || kind === 'storm' ? null : START_VERBS[kind];
  if (probability < HOUR_LIMITS.likely) {
    const whenPart = words.part(step.time);
    return { text: pickVariant(`${seed}:maybe:${kind}:${whenPart}`, dryMaybeShowerPhrases(span, without, verb, whenPart)), wet: false, unsure: false };
  }
  return { text: pickVariant(`${seed}:likely:${kind}:${cold}`, dryLikelyUnclearPhrases(hoursAhead, verb, cold)), wet: true, unsure: true };
}

/** Without a gauge it takes a confident step, or two wet ones in a row, to say that it rains right now. */
function stepsSayItRains([current, next]: RainStep[]) {
  if (!isWet(current)) return false;
  if (current.probability != null) return current.probability >= RAINING_NOW_PROBABILITY;
  return next != null && isWet(next);
}

function stepsSuspectRain([current]: RainStep[]) {
  return isShort(current) && isWet(current) && (current.probability ?? 0) >= MAYBE_RAINING_NOW_PROBABILITY;
}

/**
 * One sentence that answers "will it rain, and when" for the next 24 hours.
 * It only words what it is given: which source fills `steps` is decided by the caller.
 */
export function rainOutlook({
  steps: allSteps,
  currentRain = null,
  now,
  timeZone = DEFAULT_TIME_ZONE,
}: {
  /** In time order and without overlaps; see `joinRainSteps`. */
  steps: RainStep[];
  /** What the nearest gauges measure. A dry gauge beats a forecast of rain for this moment, and a wet one beats a dry forecast. */
  currentRain?: { state?: string; observedMm60?: number | null } | null;
  now: number;
  timeZone?: string;
}): RainOutlook | null {
  const steps = allSteps.filter((step) => stepEnd(step) > now && step.time.getTime() < now + OUTLOOK_HOURS * HOUR_MS);
  const hoursAhead = steps.length ? Math.min(OUTLOOK_HOURS, Math.floor((stepEnd(steps.at(-1)!) - now) / HOUR_MS)) : 0;
  if (hoursAhead < 2) return null;

  const words = clockWords(now, timeZone);
  const baseSeed = `${dayKey(new Date(now), timeZone)}:${hoursAhead}`;
  const measured = currentRain?.state === 'raining';
  const raining =
    measured ||
    currentRain?.state === 'probably-raining' ||
    (currentRain?.state !== 'not-raining' && stepsSayItRains(steps));
  const mayBeRaining = currentRain?.state === 'maybe-raining' || stepsSuspectRain(steps);

  if (raining || mayBeRaining) {
    const intensity = Math.max(mmPerHour(steps[0]), currentRain?.observedMm60 ?? 0);
    const kind = stepKind({ ...steps[0], mm: intensity, minutes: 60 });
    const verb = NOW_VERBS[kind];
    const start = measured ? capitalize(verb) : `${raining ? 'Nejspíš' : 'Právě teď možná'} ${verb}`;
    const rainingNow = { wet: true, unsure: !raining, nowMmPerHour: raining ? intensity : null, maybeNow: raining ? null : verb };
    const current = findSpells(steps).find((spell) => spell.start.getTime() <= now + HOUR_MS);
    const nowSeed = `${baseSeed}:now:${kind}`;
    if (!current) return { text: pickVariant(nowSeed, nowEndingSoonPhrases(start, kind)), ...rainingNow };
    const storm = kind !== 'storm' && spellKind(current.steps) === 'storm' ? STORM_LATER : '';
    if (current.openEnded) {
      return { text: `${pickVariant(nowSeed, nowOpenEndedPhrases(start, formatHoursSpan(hoursAhead, false), kind))}${storm}`, ...rainingNow };
    }
    const rest = amountText(current, MIN_MM_FOR_OWN_SENTENCE);
    return { text: `${pickVariant(nowSeed, nowWithEndPhrases(start, words.around(current.end), rest, kind))}${storm}`, ...rainingNow };
  }

  // Not raining, so whatever the step in progress promised did not come.
  const notNow = { nowMmPerHour: null, maybeNow: null };
  const ahead = steps.slice(1);
  const spells = findSpells(ahead);
  const [next, ...later] = spells;
  const doubtful = next && isShort(next.steps[0]) ? undefined : ahead.find((step) => isShort(step) && step.hourMayBeWet);
  if (doubtful) {
    const covered = ahead.filter((step) => isShort(step) && step.time >= doubtful.time);
    return { ...describeDoubt(covered, next, words, `${baseSeed}:doubt`), ...notNow, wet: true };
  }
  if (!next) return { ...describeDry(steps, hoursAhead, words, `${baseSeed}:dry`), ...notNow };

  // Summarize 3+ separate spells instead of reporting only the first one.
  if (spells.length >= 3 && !isShort(next.steps[0])) {
    const kind = spellKind(spells.flatMap((spell) => spell.steps));
    const totalMm = spells.reduce((sum, spell) => sum + spell.totalMm, 0);
    const totalAmount = totalMm >= 1 && kind !== 'snow' ? `asi ${formatRainAmount(totalMm)}` : null;
    const firstWhen = words.around(namedStart(next, now));
    const nightSpells = spells.filter((spell) => dayPartLabel(hourOfDay(namedStart(spell, now), timeZone)) === 'v noci').length;
    const isMostlyNight = nightSpells * 2 >= spells.length;
    const unsure = spells.every((spell) => spell.probability != null && spell.probability < HOUR_LIMITS.likely);
    const text = pickVariant(`${baseSeed}:multi:${kind}:${spells.length}`, intermittentShowersPhrases(firstWhen, totalAmount, kind, isMostlyNight));
    return { text, unsure, ...notNow, wet: true };
  }

  const first = isShort(next.steps[0])
    ? describeStart(next, words, `${baseSeed}:start`)
    : describeSpell(next, words, `${baseSeed}:spell1`);
  const heavier = later.find((spell) => spell.totalMm >= 2 && spell.totalMm >= next.totalMm * 3);
  if (!heavier) return { ...first, ...notNow, wet: true };
  const second = describeSpell(heavier, words, `${baseSeed}:spell2`);
  return { text: `${first.text} ${second.text}`, unsure: first.unsure && second.unsure, ...notNow, wet: true };
}

/**
 * The icon next to the sentence. A measurement decides for both of them. Without one the sentence looks at the next
 * ten minutes and the consensus code at the whole hour, so the icon said drizzle over a promise of a dry night.
 */
export function currentWeatherCode({ code, temperature, rainState, outlook }: {
  code: number | null | undefined;
  temperature: number | null | undefined;
  rainState?: string;
  outlook: RainOutlook | null;
}) {
  if (code == null || !outlook) return code;
  const isMeasured = rainState != null && rainState !== 'unknown' && rainState !== 'maybe-raining';
  if (isMeasured) return outlook.nowMmPerHour === null ? code : withIntensity(code, outlook.nowMmPerHour);
  const hour = { weatherCode: code, temperature: temperature ?? null, precipMm: outlook.nowMmPerHour ?? 0, precipProb: null };
  return hourWeatherCode(hour, outlook.nowMmPerHour !== null);
}

/** The words under the icon. They must not deny the rain that the sentence next to them calls possible. */
export function currentWeatherLabel(label: string, code: number | null | undefined, outlook: RainOutlook | null) {
  return outlook?.maybeNow && !isWetCode(code) ? `${label}, možná ${outlook.maybeNow}` : label;
}
