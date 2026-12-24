import { useId, useState } from 'react';
import { HiChevronDown, HiExclamationTriangle } from 'react-icons/hi2';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { formatDateTime } from '../utils/formatters';

const severityVariant = {
  Extreme: 'error',
  Severe: 'error',
  Moderate: 'warning',
  Minor: 'secondary',
};

/** CAP severity is always English enum — show Czech labels in UI. */
const severityLabel = {
  Extreme: 'Extrémní',
  Severe: 'Vysoké',
  Moderate: 'Střední',
  Minor: 'Nízké',
  Unknown: 'Neznámé',
};

const SEVERITY_ORDER = ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'];

function severityRank(warning) {
  const rank = SEVERITY_ORDER.indexOf(warning.severity);
  return rank < 0 ? SEVERITY_ORDER.length : rank;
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

function validity(warning) {
  return [
    warning.onset ? `od ${formatDateTime(warning.onset)}` : null,
    warning.expires ? `do ${formatDateTime(warning.expires)}` : null,
  ]
    .filter(Boolean)
    .join(' ');
}

function WarningDetail({ warning }) {
  const areas = (warning.areas || []).slice(0, 4).map(formatWarningArea);
  return (
    <li className="flex flex-col gap-1 border-t border-border/70 pt-3 text-sm">
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        {warningName(warning)}
        <Badge variant={severityVariant[warning.severity] || 'warning'}>
          {severityLabel[warning.severity] || warning.severity}
        </Badge>
      </p>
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

/** One line above everything else, however many warnings there are; the details open under it. */
export default function WarningBanner({ warnings, attribution }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  if (!warnings?.length) return null;

  const sorted = [...warnings].sort((a, b) => severityRank(a) - severityRank(b));
  const [worst] = sorted;
  const severe = worst.severity === 'Extreme' || worst.severity === 'Severe';
  const title = sorted.length === 1 ? `Výstraha: ${warningName(worst)}` : `${sorted.length} ${sorted.length < 5 ? 'výstrahy' : 'výstrah'}: ${sorted.map(warningName).join(', ')}`;

  return (
    <section aria-label="Výstrahy ČHMÚ" className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6 lg:px-8">
      <div className={cn('rounded-xl border bg-card', severe ? 'border-destructive/60' : 'border-warning/50')}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-12 w-full items-center gap-2.5 rounded-xl px-3.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <HiExclamationTriangle className={cn('size-5 shrink-0', severe ? 'text-destructive' : 'text-warning')} aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-sm font-semibold">{title}</span>
            {sorted.length === 1 ? <span className="block text-xs text-muted-foreground">{validity(worst)}</span> : null}
          </span>
          <HiChevronDown className={cn('size-5 shrink-0 text-muted-foreground', open && 'rotate-180')} aria-hidden="true" />
        </button>
        {open ? (
          <div id={panelId} className="px-3.5 pb-3">
            <ul className="flex flex-col gap-3">
              {sorted.map((warning) => (
                <WarningDetail key={warning.id} warning={warning} />
              ))}
            </ul>
            {attribution ? <p className="mt-3 text-xs text-muted-foreground">{attribution}</p> : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
