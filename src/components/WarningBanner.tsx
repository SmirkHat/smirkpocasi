import { useId, useState } from 'react';
import { HiChevronDown, HiExclamationTriangle } from 'react-icons/hi2';
import { cn } from '@/lib/utils';
import { formatDateTime } from '../utils/formatters';
import { DEFAULT_TIME_ZONE } from '../utils/hourlyForecast';
import { warningStart } from '../utils/warningStart';

/**
 * Names and colours of the levels as ČHMÚ publishes them. Its CAP feed sends yellow as Moderate.
 * https://www.chmi.cz/predpoved-pocasi/napoveda-k-vystrazne-strance
 */
const LEVELS = {
  Extreme: { name: 'extrémní stupeň', text: 'text-level-3', box: 'border-level-3 bg-level-3/20' },
  Severe: { name: 'vysoký stupeň', text: 'text-level-2', box: 'border-level-2/80 bg-level-2/15' },
  Moderate: { name: 'nízký stupeň', text: 'text-level-1', box: 'border-level-1/40 bg-level-1/7' },
};
const WARNINGS_PAGE = 'https://vystrahy-cr.chmi.cz/';
/** Notices below the lowest level have none. */
const NO_LEVEL = { name: null, text: 'text-muted-foreground', box: 'border-border bg-card' };

function warningLevel(warning) {
  return LEVELS[warning.severity] ?? NO_LEVEL;
}

const SEVERITY_ORDER = ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'];

function severityRank(warning) {
  const rank = SEVERITY_ORDER.indexOf(warning.severity);
  return rank < 0 ? SEVERITY_ORDER.length : rank;
}

function startOf(warning) {
  return Date.parse(warning.onset) || 0;
}

/** "Region (town1, town2, …)" → keep region + a few towns when the list is long. */
function formatWarningArea(area) {
  const match = String(area || '').match(/^(.+?)\s*\((.+)\)\s*$/u);
  if (!match) return area;
  const [, region, citiesRaw] = match;
  const cities = citiesRaw.split(',').map((part) => part.trim()).filter(Boolean);
  if (cities.length <= 4) return area;
  return `${region} (${cities.slice(0, 3).join(', ')} +${cities.length - 3})`;
}

function warningName(warning) {
  return warning.headline || warning.event;
}

const lowercased = (text: string) => text[0].toLowerCase() + text.slice(1);

/** The level of the worst one, and when those start that are not in force yet. How long a single one lasts once it is. */
function levelAndTimes(sorted, now: number) {
  const [worst] = sorted;
  const starts = sorted.flatMap((warning) => {
    const start = warningStart(warning.onset, now);
    return start ? [sorted.length === 1 ? start : `${lowercased(warningName(warning))} ${start}`] : [];
  });
  const end = sorted.length === 1 && !starts.length && worst.expires ? `do ${dateInText(worst.expires)}` : null;
  return [warningLevel(worst).name, ...starts, end].filter(Boolean).join(', ');
}

/** By the clock of Prague, like the start in the title: the warnings are for Czech districts. A date never breaks in the middle. */
function dateInText(value) {
  return formatDateTime(value, DEFAULT_TIME_ZONE).replaceAll(' ', '\u00a0');
}

function validity(warning) {
  return [
    warning.onset ? `od ${dateInText(warning.onset)}` : null,
    warning.expires ? `do ${dateInText(warning.expires)}` : null,
  ]
    .filter(Boolean)
    .join(' ');
}

function WarningDetail({ warning }) {
  const areas = (warning.areas || []).slice(0, 4).map(formatWarningArea);
  return (
    <li className="flex flex-col gap-1 border-t border-border/70 pt-3 text-sm">
      <p className="font-semibold">{warningName(warning)}</p>
      {warningLevel(warning).name ? (
        <p className="flex items-center gap-2">
          <span className={cn('size-2.5 rounded-full bg-current', warningLevel(warning).text)} aria-hidden="true" />
          {warningLevel(warning).name} nebezpečí
        </p>
      ) : null}
      <p>{validity(warning)}</p>
      {warning.description ? <p className="text-muted-foreground">{warning.description}</p> : null}
      {areas.length ? (
        <p className="text-muted-foreground">
          {areas.join(', ')}
          {warning.areas.length > 4 ? '…' : ''}
        </p>
      ) : null}
      {warning.web ? (
        <a className="self-start py-1 underline underline-offset-2" href={warning.web} rel="noreferrer" target="_blank">
          Podrobnosti na webu ČHMÚ
        </a>
      ) : null}
    </li>
  );
}

/**
 * Silence reads as "no warning in force", so a failed load has to be said. It is no warning itself, hence the plain
 * text, and it lies in the empty strip above the hero, so nothing moves when it comes or goes.
 */
export function MissingWarnings() {
  return (
    <div className="relative mx-auto h-0 w-full max-w-6xl">
      <p className="absolute inset-x-4 top-0 z-1 truncate text-xs leading-4 text-muted-foreground sm:inset-x-6 sm:top-1 lg:inset-x-8">
        <a
          className="underline underline-offset-2 before:absolute before:-top-3 before:-bottom-3 before:left-0 before:w-28"
          href={WARNINGS_PAGE}
          rel="noreferrer"
          target="_blank"
        >
          Výstrahy ČHMÚ
        </a>{' '}
        se teď nepodařilo načíst.
      </p>
    </div>
  );
}

/**
 * One line, however many warnings there are; the details open under it. It stands between the current weather and
 * everything that is said about the coming hours. Above the hero it pushed the name and the temperature down when it
 * came, a layout shift of 0.12 on a phone.
 */
export default function WarningBanner({ warnings, attribution, now }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  if (!warnings?.length) return null;

  const sorted = [...warnings].sort((a, b) => severityRank(a) - severityRank(b) || startOf(a) - startOf(b));
  const [worst] = sorted;
  const level = warningLevel(worst);
  const names = sorted.map(warningName).join(', ');
  const title = sorted.length === 1 ? `Výstraha: ${names}` : `${sorted.length} ${sorted.length < 5 ? 'výstrahy' : 'výstrah'}: ${names}`;

  return (
    <section aria-label="Výstrahy ČHMÚ" className="pt-3 lg:pt-4">
      <div className={cn('rounded-xl border', level.box)}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-12 w-full items-center gap-2.5 rounded-xl px-3.5 py-2 text-left outline-none transition-colors hover:bg-foreground/7 active:bg-foreground/14 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <HiExclamationTriangle className={cn('size-5 shrink-0', level.text)} aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-sm font-semibold">{title}</span>
            {/* As long as it needs to be: a name whose start is cut off reads as in force. */}
            <span className="block text-xs text-pretty text-muted-foreground">{levelAndTimes(sorted, now)}</span>
          </span>
          <HiChevronDown className={cn('size-5 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-180')} aria-hidden="true" />
        </button>
        {open ? (
          <div id={panelId} className="anim-unfold">
            <div className="px-3.5 pb-3">
              <ul className="flex flex-col gap-3">
                {sorted.map((warning) => (
                  <WarningDetail key={warning.id} warning={warning} />
                ))}
              </ul>
              {attribution ? <p className="mt-3 text-xs text-muted-foreground">{attribution}</p> : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
