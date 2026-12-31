import { useId, useLayoutEffect, useRef, useState } from 'react';
import { IconAlertTriangleFilled, IconChevronDownFilled, IconChevronRightFilled, IconExternalLinkFilled, IconXFilled } from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import { formatDateTime } from '../utils/formatters';
import { DEFAULT_TIME_ZONE } from '../utils/hourlyForecast';
import { warningStart } from '../utils/warningStart';

type Warning = {
  id: string;
  event?: string;
  headline?: string;
  severity: string;
  onset?: string | null;
  expires?: string | null;
  description?: string | null;
  instruction?: string | null;
  areas?: string[];
  web?: string | null;
};

// ČHMÚ sends the yellow level as Moderate in the CAP feed.
const LEVELS = {
  Extreme: { name: 'Extrémní stupeň', color: 'text-level-3', rank: 3 },
  Severe: { name: 'Vysoký stupeň', color: 'text-level-2', rank: 2 },
  Moderate: { name: 'Nízký stupeň', color: 'text-level-1', rank: 1 },
};
const NO_LEVEL = { name: null, color: 'text-slate-200', rank: 0 };
const WARNINGS_PAGE = 'https://vystrahy-cr.chmi.cz/';

function warningLevel(warning: Warning) {
  return LEVELS[warning.severity] ?? NO_LEVEL;
}

function startOf(warning: Warning) {
  return Date.parse(warning.onset) || 0;
}

function dateInText(value: string) {
  return formatDateTime(value, DEFAULT_TIME_ZONE).replaceAll(' ', '\u00a0');
}

function validity(warning: Warning) {
  return [
    warning.onset ? `od ${dateInText(warning.onset)}` : null,
    warning.expires ? `do ${dateInText(warning.expires)}` : null,
  ].filter(Boolean).join(' ');
}

function DetailSection({ title, text }: { title: string; text?: string | null }) {
  if (!text) return null;
  return (
    <details className="group warning-section border-t border-foreground/10">
      <summary className="flex min-h-12 list-none items-center justify-between gap-3 rounded-sm font-medium focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
        {title}
        <IconChevronDownFilled aria-hidden="true" className="size-4 text-foreground/60 transition-transform duration-(--t-base) group-open:rotate-180" />
      </summary>
      <p className="motion-fade pb-4 text-[0.9375rem] leading-relaxed whitespace-pre-line">{text}</p>
    </details>
  );
}

type WarningProps = { warning: Warning; attribution?: string | null };

function WarningDetail({ warning, attribution, onClose }: WarningProps & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const level = warningLevel(warning);
  // ČHMÚ separates the forecast from its consequences with a blank line.
  const [forecast, ...impacts] = (warning.description || '').trim().split(/\r?\n\s*\r?\n/);

  useLayoutEffect(() => {
    const el = dialog.current;
    if (window.innerWidth > document.documentElement.clientWidth) el.setAttribute('data-gutter', '');
    el.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      className="on-page motion-rise fixed inset-x-0 top-auto bottom-0 mx-auto w-full max-w-lg overflow-hidden rounded-t-3xl border border-border bg-popover p-0 text-popover-foreground backdrop:bg-black/50 sm:inset-y-0 sm:my-auto sm:rounded-3xl"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex shrink-0 items-start justify-between gap-2 px-5 pt-5 pb-4 sm:px-6 sm:pt-6">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-medium">
              <IconAlertTriangleFilled aria-hidden="true" className={cn('shrink-0 size-5', level.color)} />
              {level.name ? `${level.name} nebezpečí` : 'Výstraha ČHMÚ'}
            </p>
            <h2 id={titleId} className="mt-2 text-2xl leading-tight font-semibold tracking-tight text-balance">{warning.headline || warning.event}</h2>
            <p className="mt-1 text-sm text-foreground/80 tabular-nums">{validity(warning)}</p>
          </div>
          <button type="button" aria-label="Zavřít výstrahu" onClick={() => dialog.current?.close()} className="-mt-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-full hover:bg-foreground/10 focus-visible:outline-2">
            <IconXFilled aria-hidden="true" className="size-5" />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] [scrollbar-width:thin] sm:px-6">
          {forecast ? <p className="mb-5 leading-relaxed text-pretty whitespace-pre-line">{forecast}</p> : null}
          <DetailSection title="Možné dopady" text={impacts.join('\n\n')} />
          <DetailSection title="Doporučení ČHMÚ" text={warning.instruction} />
          <DetailSection title="Kde výstraha platí" text={warning.areas?.join('\n')} />
          <footer className="border-t border-foreground/10 pt-1">
            <a className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-medium hover:underline focus-visible:outline-2" href={warning.web || WARNINGS_PAGE} rel="noreferrer" target="_blank">
              Výstraha na webu ČHMÚ <IconExternalLinkFilled aria-hidden="true" className="size-4" />
            </a>
            {attribution ? <p className="text-xs text-pretty text-foreground/75">{attribution}</p> : null}
          </footer>
        </div>
      </div>
    </dialog>
  );
}

function WarningRow({ warning, attribution, now }: WarningProps & { now: number }) {
  const [open, setOpen] = useState(false);
  const level = warningLevel(warning);
  const time = warningStart(warning.onset, now) ?? (warning.expires ? `do ${dateInText(warning.expires)}` : null);

  return (
    <li className="before:mr-3.5 before:ml-10 before:block before:bg-foreground/15 not-first:before:h-px min-[23rem]:before:ml-12.5">
      <button
        type="button"
        data-warning={warning.id}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="flex min-h-14 w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-foreground/5 active:bg-foreground/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring min-[23rem]:gap-3 min-[23rem]:px-3.5"
      >
        <IconAlertTriangleFilled aria-hidden="true" className={cn('shrink-0 size-5 min-[23rem]:size-6', level.color)} />
        <span className="min-w-0 flex-1">
          <span className="block leading-snug font-semibold">{warning.headline || warning.event}</span>
          <span className="block text-sm text-pretty text-foreground/85 tabular-nums max-[23rem]:text-[0.8125rem]">{[level.name, time].filter(Boolean).join(' · ')}</span>
        </span>
        <IconChevronRightFilled aria-hidden="true" className="size-4 shrink-0 text-foreground/60" />
      </button>
      {open ? <WarningDetail warning={warning} attribution={attribution} onClose={() => setOpen(false)} /> : null}
    </li>
  );
}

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

export default function WarningBanner({ warnings, attribution, now }: { warnings: Warning[]; attribution?: string | null; now: number }) {
  if (!warnings?.length) return null;
  const sorted = [...warnings].sort((a, b) => warningLevel(b).rank - warningLevel(a).rank || startOf(a) - startOf(b));

  return (
    <section aria-label="Výstrahy ČHMÚ" className="motion-rise overflow-hidden rounded-2xl bg-(--sky-surface)/45 text-foreground">
      <ul>
        {sorted.map((warning) => <WarningRow key={warning.id} warning={warning} attribution={attribution} now={now} />)}
      </ul>
    </section>
  );
}
