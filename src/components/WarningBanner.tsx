import { useId, useState } from 'react';
import { IconAlertTriangleFilled, IconChevronDownFilled } from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import { formatDateTime } from '../utils/formatters';
import { DEFAULT_TIME_ZONE } from '../utils/hourlyForecast';
import { warningStart } from '../utils/warningStart';

/**
 * Names and colours of the levels as ČHMÚ publishes them. Its CAP feed sends yellow as Moderate.
 * https://www.chmi.cz/predpoved-pocasi/napoveda-k-vystrazne-strance
 */
const LEVELS = {
  Extreme: { name: 'extrémní stupeň', badge: 'bg-level-3', tint: 'bg-level-3/18' },
  Severe: { name: 'vysoký stupeň', badge: 'bg-level-2', tint: 'bg-level-2/14' },
  Moderate: { name: 'nízký stupeň', badge: 'bg-level-1', tint: 'bg-level-1/12' },
};
const WARNINGS_PAGE = 'https://vystrahy-cr.chmi.cz/';
/** Notices below the lowest level have none. */
const NO_LEVEL = { name: null, badge: 'bg-muted-foreground', tint: 'bg-foreground/5' };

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

function WarningDetail({ warning, isOnly }) {
  const areas = (warning.areas || []).slice(0, 4).map(formatWarningArea);
  return (
    <li className="flex flex-col gap-1 border-t border-border py-3 text-sm first:border-0 first:pt-0">
      {/* The title above names a single one already. */}
      {isOnly ? null : <p className="text-base leading-snug font-semibold">{warningName(warning)}</p>}
      {warningLevel(warning).name ? (
        <p className="flex items-center gap-2">
          <span className={cn('size-2 rounded-full', warningLevel(warning).badge)} aria-hidden="true" />
          {warningLevel(warning).name} nebezpečí
        </p>
      ) : null}
      <p>{validity(warning)}</p>
      {warning.description ? <p className="text-pretty text-muted-foreground">{warning.description}</p> : null}
      {areas.length ? (
        <p className="text-pretty text-muted-foreground">
          {areas.join(', ')}
          {warning.areas.length > 4 ? '…' : ''}
        </p>
      ) : null}
      {warning.web ? (
        <a className="self-start rounded-sm py-1 underline underline-offset-2" href={warning.web} rel="noreferrer" target="_blank">
          Podrobnosti na webu ČHMÚ
        </a>
      ) : null}
    </li>
  );
}

/** Silence reads as "no warning in force", so a failed load has to be said. It is no warning itself, hence the plain text. */
export function MissingWarnings() {
  return (
    <>
      <a className="underline underline-offset-2" href={WARNINGS_PAGE} rel="noreferrer" target="_blank">
        Výstrahy ČHMÚ
      </a>{' '}
      se teď nepodařilo načíst
    </>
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
    // On its own dark ground: the colour of the sky can be the very colour of the level.
    <section aria-label="Výstrahy ČHMÚ" className="on-page motion-rise overflow-hidden rounded-2xl bg-background text-foreground">
      <div className={level.tint}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
          className="flex w-full items-start gap-3 rounded-2xl p-2.5 pr-3.5 text-left hover:bg-foreground/5 active:bg-foreground/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <span className={cn('mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg text-background', level.badge)} aria-hidden="true">
            <IconAlertTriangleFilled className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-3 text-base leading-snug font-semibold">{title}</span>
            {/* As long as it needs to be: a name whose start is cut off reads as in force. */}
            <span className="block text-sm text-pretty text-muted-foreground">{levelAndTimes(sorted, now)}</span>
          </span>
          <IconChevronDownFilled className={cn('mt-0.5 size-5 shrink-0 text-muted-foreground transition-transform duration-(--t-base) ease-(--ease-out)', open && 'rotate-180')} aria-hidden="true" />
        </button>
        {open ? (
          // In line with the title, past its icon.
          <div id={panelId} className="motion-panel pt-1.5 pr-3.5 pb-3 pl-14.5">
            <ul>
              {sorted.map((warning) => (
                <WarningDetail key={warning.id} warning={warning} isOnly={sorted.length === 1} />
              ))}
            </ul>
            {attribution ? <p className="text-xs text-pretty text-muted-foreground">{attribution}</p> : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
