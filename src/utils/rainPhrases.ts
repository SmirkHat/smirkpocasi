export type PrecipKind = 'drizzle' | 'rain' | 'snow' | 'mixed' | 'freezing' | 'storm';
export type StartCertainty = 'possible' | 'likely' | 'certain';

/** Deterministic variant picker (FNV-1a): same forecast situation always yields the same sentence. */
export function pickVariant<T>(seed: string, variants: readonly T[]): T {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return variants[(hash >>> 0) % variants.length];
}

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

/** 1. Bone dry (< 5 %) */
export function dryBonePhrases(span: string, without: string, cold: boolean): string[] {
  const shared = [
    `${span} úplně ${without}.`,
    `${span} zcela ${without}, žádné srážky na obzoru.`,
    `${span} ${without}, venku se dá plánovat bez obav.`,
    `${span} ${without} a v klidu.`,
    `Žádné srážky na cestě — ${span.toLowerCase()} ${without}.`,
    `V příštích hodinách ${without}, obloha nic nechystá.`,
  ];
  if (cold) return shared;
  return [
    ...shared,
    `${span} ${without}, deštník zůstane v klidu doma.`,
    `${span} ani kapka — počasí zůstane suché.`,
  ];
}

/** 2. Very likely dry (5–14 %) */
export function dryClearPhrases(span: string, without: string): string[] {
  return [
    `${span} ${without}.`,
    `${span} by mělo zůstat ${without}.`,
    `${span} nejspíš ${without}, srážky se nečekají.`,
    `Vypadá to, že ${span.toLowerCase()} zůstane ${without}.`,
    `${span} ${without} — modely nic vážného nevidí.`,
    `Srážky se nečekají, ${span.toLowerCase()} ${without}.`,
    `${span} klidné počasí ${without}.`,
  ];
}

/** 3. Mostly dry, 15–39 % chance with the likeliest day part */
export function dryMaybeShowerPhrases(
  span: string,
  without: string,
  verb: string | null,
  whenPart: string | null,
): string[] {
  const action = verb ?? 'sprchnout';
  const part = whenPart ? `${whenPart} ` : '';
  const fallbackAction = verb ? `krátce bude ${verb}` : 'krátce sprchne';
  return [
    `${span} většinou ${without}, ${part}ale může krátce ${action}.`,
    `Většinou ${without}, jen ${part}je malá šance, že ${fallbackAction}.`,
    `${span} hlavně ${without}, ${part}se ale může objevit rychlá přeháňka.`,
    `Spíš zůstane ${without}, jen ${part}může lehce ${action}.`,
    `${span} většinou ${without}, ale ${part}nelze vyloučit krátkou přeháňku.`,
    `Převážně ${without}, jen ${part}to může na chvíli ${action}.`,
    `${span} spíš ${without}, ${part}ale může přejít slabá přeháňka.`,
    `Celkově ${without}, jen ${part}může krátce ${action}.`,
  ];
}

/** 4. 40 %+ without a clear window */
export function dryLikelyUnclearPhrases(hoursAhead: number, verb: string | null, cold: boolean): string[] {
  const shower = verb ? `bude krátce ${verb}` : 'krátce sprchne';
  const noun = verb ? 'krátké srážky' : 'krátká přeháňka';
  const shared = [
    `V příštích ${hoursAhead} hodinách nejspíš ${shower}, není ale jasné kdy.`,
    `Během příštích ${hoursAhead} hodin se pravděpodobně objeví ${noun}, přesný čas se ale zatím nedá říct.`,
    `V dalších ${hoursAhead} hodinách nejspíš ${shower}, modely se ale neshodnou na čase.`,
    `Během příštích ${hoursAhead} hodin to vypadá, že ${shower}, čas je ale zatím otevřený.`,
    `V příštích ${hoursAhead} hodinách je slušná šance, že ${shower}, i když není jasné kdy přesně.`,
    `Někde v příštích ${hoursAhead} hodinách nejspíš ${shower}, konkrétní hodinu ale data ještě neukazují.`,
  ];
  if (cold || verb === 'sněžit' || verb === 'padat mrznoucí déšť') return shared;
  return [
    ...shared,
    `Deštník se může hodit — v příštích ${hoursAhead} hodinách nejspíš ${shower}, jen není jisté kdy.`,
  ];
}

/** 5. Currently precipitating, ending very soon */
export function nowEndingSoonPhrases(start: string, kind: PrecipKind): string[] {
  const stop = kind === 'snow' ? 'přestat sypat' : kind === 'freezing' ? 'přestat padat' : 'přestat';
  return [
    `${start}, ale brzy by mělo ${stop}.`,
    `${start}, za chvíli by ale mělo ${stop}.`,
    `${start}, srážky už ale slábnou a brzy ustanou.`,
    `${start}, ale brzy se to má uklidnit.`,
    `${start}, jen na chvíli — brzy by mělo ${stop}.`,
    `${start}, podle dat už to ale brzy skončí.`,
  ];
}

/** 6. Currently precipitating until end of outlook */
export function nowOpenEndedPhrases(start: string, spanLower: string, kind: PrecipKind): string[] {
  const extra = kind === 'freezing' ? ' Pozor na kluzké povrchy.' : '';
  return [
    `${start} a ${spanLower} to nejspíš nepřestane.${extra}`,
    `${start} a vypadá to na delší dobu — ${spanLower} to jen tak neustane.${extra}`,
    `${start} a srážky vydrží nejméně ${spanLower}.${extra}`,
    `${start}, zlepšení se zatím neblíží ani v dalších hodinách.${extra}`,
    `${start} a minimálně ${spanLower} se to nemá změnit.${extra}`,
    `${start} a vytrvá to nejspíš ještě ${spanLower}.${extra}`,
  ];
}

/** 7. Currently precipitating with a known end */
export function nowWithEndPhrases(
  start: string,
  aroundEnd: string,
  restAmount: string | null,
  kind: PrecipKind,
): string[] {
  const amount = restAmount ? ` Ještě spadne ${restAmount}.` : '';
  const freezeNote = kind === 'freezing' ? ' Pozor, může to klouzat.' : '';
  const stop = kind === 'snow' ? 'přestat sněžit' : 'přestat';
  const after = kind === 'rain' || kind === 'drizzle' || kind === 'storm' ? 'po dešti' : 'po srážkách';
  return [
    `${start}, ${stop} by mělo ${aroundEnd}.${amount}${freezeNote}`,
    `${start}, ale ${aroundEnd} by už mělo být ${after}.${amount}${freezeNote}`,
    `${start} — vydržet by to mělo až ${aroundEnd}.${amount}${freezeNote}`,
    `${start}, ${aroundEnd} se to ale má uklidnit.${amount}${freezeNote}`,
    `${start}, srážky by měly ustat ${aroundEnd}.${amount}${freezeNote}`,
    `${start}, ale ${aroundEnd} by to mělo pomalu skončit.${amount}${freezeNote}`,
    `${start}, ${stop} by mělo ${aroundEnd}, pak bude klid.${amount}${freezeNote}`,
  ];
}

/** 8. Brief shower coming soon (≤ 30 min) */
export function briefStartPhrases(when: string, kind: PrecipKind): string[] {
  if (kind === 'storm') {
    return [
      `${when} může přijít krátká bouřka.`,
      `${when} se může přehnat rychlá bouřka.`,
      `${when} hrozí krátká bouřka, dlouho by ale trvat neměla.`,
      `${when} může na chvíli zabouřit a zapršet.`,
      `${when} může přejít svižná bouřka.`,
    ];
  }
  const verb = kind === 'rain' ? 'sprchnout' : START_VERBS[kind];
  const briefClause = verb === 'sprchnout' ? 'sprchne' : `bude ${verb}`;
  return [
    `${when} může krátce ${verb}.`,
    `${when} to vypadá na rychlou přeháňku.`,
    `${when} může na pár minut ${verb}.`,
    `${when} se může přehnat krátká přeháňka.`,
    `${when} může krátce ${verb}, dlouho by to ale trvat nemělo.`,
    `${when} je šance, že na chvíli ${briefClause}.`,
    `${when} může lehce a krátce ${verb}.`,
  ];
}

/** 9. Long steady spell (≥ 5 h) with correct Czech grammatical gender */
export function longSteadySpellPhrases(
  kind: Extract<PrecipKind, 'rain' | 'snow' | 'mixed'>,
  dayPrefix: string,
  startClock: string,
  endClock: string,
  amount: string | null,
  openEnded: boolean,
  unsure: boolean,
): string[] {
  const maybe = unsure ? 'možná ' : '';
  const amt = amount ? `, napadne ${amount}` : '';
  const from = `${dayPrefix}zhruba od ${startClock}`;
  const fromExact = `${dayPrefix}od ${startClock}`;
  const noun = kind === 'snow' ? 'sněžení' : kind === 'mixed' ? 'déšť se sněhem' : 'déšť';
  const steady = kind === 'snow' ? 'vytrvalé sněžení' : `vytrvalý ${noun}`;
  const longer = kind === 'snow' ? 'delší sněžení' : `delší ${noun}`;
  const steadier = kind === 'snow' ? 'vytrvalejší sněžení' : `vytrvalejší ${noun}`;
  const action = kind === 'snow' ? 'se rozsněží na delší dobu' : 'se rozprší na delší dobu';
  if (openEnded) {
    return [
      `${maybe}${steady} ${from} a jen tak nepřestane${amt}.`,
      `${maybe}${longer} ${from}, vydrží až do konce výhledu${amt}.`,
      `${maybe}${fromExact} ${action}${amt}.`,
      `${maybe}čekej ${steadier} ${from}${amt}.`,
    ];
  }
  return [
    `${maybe}${steady} ${from} až do ${endClock}${amt}.`,
    `${maybe}${longer} ${from} do ${endClock}${amt}.`,
    `${maybe}srážky na delší dobu: ${noun} ${from} až do ${endClock}${amt}.`,
    `${maybe}${fromExact} ${action}, ustat má až kolem ${endClock}${amt}.`,
  ];
}

/** 10. Multiple separate showers (3+ spells) */
export function intermittentShowersPhrases(
  firstWhen: string,
  totalAmount: string | null,
  kind: PrecipKind,
  isMostlyNight: boolean,
): string[] {
  const amt = totalAmount ? `, dohromady ${totalAmount}` : '';
  const span = isMostlyNight ? 'V noci' : 'Během dne';
  if (kind === 'snow') {
    return [
      `${span} se budou vracet sněhové přeháňky, první ${firstWhen}.`,
      `Občasné sněžení s pauzami, začít má ${firstWhen}.`,
      `Proměnlivo se sněhovými přeháňkami — první přijdou ${firstWhen}.`,
      `Sněžit bude na etapy, poprvé ${firstWhen}.`,
    ];
  }
  if (kind === 'storm') {
    return [
      `${span} se může objevit víc bouřek a přeháněk, první ${firstWhen}${amt}.`,
      `Proměnlivé a bouřkové počasí — první vlna přijde ${firstWhen}${amt}.`,
      `Přeháňky a bouřky na etapy, první ${firstWhen}${amt}.`,
      `Klidné chvíle se budou střídat s bouřkami, poprvé ${firstWhen}${amt}.`,
    ];
  }
  const wetNote = isMostlyNight ? 's pauzami' : 'přes den s pauzami';
  return [
    `Přeháňky, které se budou vracet — první ${firstWhen}${amt}.`,
    `Občasný déšť ${wetNote}, poprvé ${firstWhen}${amt}.`,
    `Srážky na etapy: první přeháňka ${firstWhen}, pak přijdou další${amt}.`,
    `Proměnlivo s občasnými přeháňkami, začne to ${firstWhen}${amt}.`,
    `Střídání sucha a přeháněk, první dorazí ${firstWhen}${amt}.`,
  ];
}

/** 11. Single ordinary hourly spell (avoids accusative mismatches with feminine nouns like `bouřky`) */
export function singleSpellPhrases(
  noun: string,
  when: string,
  amount: string | null,
  unsure: boolean,
  kind: PrecipKind,
): string[] {
  const maybe = unsure ? 'možná ' : '';
  const amt = amount ? `, ${amount}` : '';
  const freeze = kind === 'freezing' ? ' Pozor na náledí.' : '';
  const verb = unsure ? 'se mohou objevit' : 'dorazí';
  const comes = kind === 'storm' ? verb : unsure ? 'může přijít' : 'přijde';
  return [
    `${maybe}${noun} ${when}${amt}.${freeze}`,
    `${when} ${comes} ${noun}${amt}.${freeze}`,
    `${maybe}${noun} — ${when}${amt}.${freeze}`,
  ];
}

/** 12. Short heavy downpour / severe storm (≤ 2 h, heavy) */
export function heavyBurstPhrases(when: string, amount: string | null, kind: PrecipKind): string[] {
  const amt = amount ? ` (${amount})` : '';
  if (kind === 'storm') {
    return [
      `${when} může udeřit silná bouřka s lijákem${amt}.`,
      `${when} se chystá prudká bouřka${amt}.`,
      `${when} přijde výrazná bouřka s prudkým deštěm${amt}.`,
    ];
  }
  return [
    `${when} přijde krátký, ale vydatný liják${amt}.`,
    `${when} se spustí prudký déšť${amt}.`,
    `${when} se dá čekat silný liják${amt}.`,
  ];
}
