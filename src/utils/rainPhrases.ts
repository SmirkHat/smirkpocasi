export type PrecipKind = 'drizzle' | 'rain' | 'snow' | 'mixed' | 'freezing' | 'storm';
export type StartCertainty = 'possible' | 'likely' | 'certain';

export function formatHoursSpan(hoursAhead: number, nominative = false): string {
  if (hoursAhead < 5) return nominative ? `Další ${hoursAhead} hodiny` : `další ${hoursAhead} hodiny`;
  return nominative ? `Dalších ${hoursAhead} hodin` : `dalších ${hoursAhead} hodin`;
}

export function dayPartLabel(hour: number): string {
  if (hour < 5) return 'v noci';
  if (hour < 9) return 'ráno';
  if (hour < 12) return 'dopoledne';
  if (hour < 17) return 'odpoledne';
  if (hour < 22) return 'večer';
  return 'v noci';
}

export const NOW_VERBS: Record<PrecipKind, string> = {
  drizzle: 'mrholí',
  rain: 'prší',
  snow: 'sněží',
  mixed: 'prší se sněhem',
  freezing: 'padá mrznoucí déšť',
  // The rain is what a gauge or the radar sees; thunder comes from the forecast alone.
  storm: 'prší, může i hřmět',
};

export const START_VERBS: Record<Exclude<PrecipKind, 'storm'>, string> = {
  drizzle: 'mrholit',
  rain: 'pršet',
  snow: 'sněžit',
  mixed: 'pršet se sněhem',
  freezing: 'padat mrznoucí déšť',
};

export function briefStart(when: string, kind: PrecipKind) {
  if (kind === 'storm') return `${when} může přijít krátká bouřka.`;
  const verb = kind === 'rain' ? 'sprchnout' : START_VERBS[kind];
  return `${when} může krátce ${verb}.`;
}

export function intermittentShowers(firstWhen: string, amount: string | null, kind: PrecipKind, unsure: boolean) {
  const subject: Record<PrecipKind, string> = {
    rain: 'přeháňky',
    snow: 'sněhové přeháňky',
    mixed: 'přeháňky se sněhem',
    drizzle: 'občasné mrholení',
    storm: 'přeháňky s bouřkami',
    freezing: 'občasný mrznoucí déšť',
  };
  const total = amount ? `, celkem ${amount}` : '';
  const warning = kind === 'freezing' ? ' Pozor na náledí.' : '';
  return `${unsure ? 'možná ' : ''}${subject[kind]}, poprvé ${firstWhen}${total}.${warning}`;
}
