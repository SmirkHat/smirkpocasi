import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ClientOnly } from '@tanstack/react-router'
import { IconAlertTriangleFilled, IconChevronDownFilled } from '@/components/ui/icons'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTab } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { AppPage, PageHeader } from '../components/AppChrome'
import BenchmarkTable, { STICKY_CELL, TABLE_CLASS } from '../components/BenchmarkTable'
import BenchmarkLeadChart, { leadChartRows } from '../components/charts/BenchmarkLeadChart'
import BenchmarkTargetChart, { rowsByLead } from '../components/charts/BenchmarkTargetChart'
import { EmptyNote } from '../components/StatusScreen'
import { icons } from '../components/WeatherIcons'
import { useBenchmark, useBenchmarkTarget } from '../hooks/useBenchmark'
import type { BenchmarkReport, BenchmarkSource, TargetReport } from '../hooks/useBenchmark'
import type { BenchmarkDataset, BenchmarkField } from '../server/benchmark/config'
import {
  BASELINE_COLOR,
  BASELINE_SOURCE,
  CONTEXT_LINE_COLOR,
  FIELD_META,
  FULL_CONSENSUS_SOURCE,
  REFERENCE_SOURCE,
  SERIES_COLORS,
  formatCount,
  formatNumber,
  toggleHighlight,
} from '../utils/benchmarkFormat'
import type { Highlight } from '../utils/benchmarkFormat'
import { benchmarkSummary, hasEnoughData, rankedSources } from '../utils/benchmarkSummary'
import { formatDateTime, formatFullDate } from '../utils/formatters'
import { DEFAULT_TIME_ZONE, WET_HOUR_MM, pragueDayKey } from '../utils/hourlyForecast'
import { keepTogether } from '../utils/typography'
import { parsePragueTime } from '../utils/weatherMath'

// Until live numbers can be ranked, the archive with months behind it is the better first view.
const LIVE_READY_MS = 14 * 86_400_000
const STALE_AFTER_MS = 12 * 3_600_000
const TARGET_DAYS = 14
const TARGET_HOURS = [0, 3, 6, 9, 12, 15, 18, 21]
const DEFAULT_TARGET_HOUR = 15
const DEFAULT_HIGHLIGHTED_SOURCES = 3

/** On a phone the filters are lines of one box, from a tablet up each is a box of its own. */
const FILTERS_CLASS = 'max-sm:divide-y max-sm:divide-border max-sm:rounded-lg max-sm:bg-foreground/7 sm:flex sm:gap-2'

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
}) {
  return (
    <label className="relative flex h-11 min-w-0 items-center text-base text-muted-foreground sm:h-9 sm:rounded-lg sm:bg-foreground/7 sm:text-sm sm:hover:bg-foreground/9">
      <span className="pointer-events-none absolute left-3.5 sm:left-3">{label}</span>
      {/* Under its own label, so that the whole line opens it and the ring goes around all of it. */}
      <select
        className="size-full min-w-0 appearance-none rounded-lg pr-9 text-foreground [text-align-last:right] focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-ring sm:w-auto sm:[text-align-last:left]"
        style={{ paddingLeft: `calc(${label.length}ch + 1rem)` }}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <IconChevronDownFilled className="pointer-events-none absolute right-3 size-4" aria-hidden="true" />
    </label>
  )
}

function Choice<Value extends string>({ label, value, onChange, options }: {
  label: string
  value: Value
  onChange: (value: Value) => void
  options: { value: Value; label: string }[]
}) {
  return (
    <Tabs value={value} onValueChange={onChange}>
      <TabsList aria-label={label} className="w-full sm:w-fit">
        {options.map((option) => (
          <TabsTab key={option.value} value={option.value}>{option.label}</TabsTab>
        ))}
      </TabsList>
    </Tabs>
  )
}

/** A part of the page for those who want to know more. */
function Disclosure({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <details className={cn('group text-sm', className)}>
      <summary className="press-row flex min-h-11 list-none items-center gap-1.5 text-muted-foreground hover:text-foreground hover:no-underline [&::-webkit-details-marker]:hidden">
        {title}
        <IconChevronDownFilled className="size-4 shrink-0 transition-transform duration-(--t-base) ease-(--ease-out) group-open:rotate-180" aria-hidden="true" />
      </summary>
      {children}
    </details>
  )
}

/** Out to the edges of its card, so that a table wider than the screen visibly goes on. */
function WideTable({ children }: { children: ReactNode }) {
  return <div className="-mx-4 sm:-mx-5">{children}</div>
}

/** Above everything else: numbers that no longer grow must not pass for current ones. */
function StoppedAlert({ lastSnapshot }: { lastSnapshot: number | null }) {
  if (lastSnapshot === null || Date.now() - lastSnapshot * 1000 <= STALE_AFTER_MS) return null
  return (
    <Alert variant="warning">
      <IconAlertTriangleFilled aria-hidden="true" />
      <AlertTitle>Sběr se zastavil</AlertTitle>
      <AlertDescription>Poslední snímek je starší než 12 hodin, nová data nepřibývají.</AlertDescription>
    </Alert>
  )
}

/** The day the consensus got more accurate. Everybody else is measured against it, so they seem to have got worse. */
function ConsensusChange({ changedAt, field, month }: { changedAt: number | null; field: BenchmarkField; month: string }) {
  // Its wind is the same as before.
  if (!changedAt || field === 'wind') return null
  const date = new Date(changedAt * 1000)
  if (month && month < pragueDayKey(date).slice(0, 7)) return null
  return (
    <p className="max-w-3xl text-sm text-pretty text-muted-foreground">
      Od&nbsp;{formatFullDate(date, DEFAULT_TIME_ZONE).replaceAll(' ', '\u00a0')} je konsenzus přesnější, proto ostatní zdroje proti němu vycházejí hůř.
    </p>
  )
}

export function ArchiveConsensusNote() {
  return (
    <p className="max-w-3xl text-sm text-pretty text-muted-foreground">
      Konsenzus archivu tvoří každý měsíc stejných deset modelů, aby šly měsíce porovnat. Na webu dnes některé z nich nahradily novější.
    </p>
  )
}

function StatusLine({ report, dataset }: { report: BenchmarkReport; dataset: BenchmarkDataset }) {
  const { status } = report
  const asDate = (epochSeconds: number) => formatDateTime(new Date(epochSeconds * 1000).toISOString())

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-pretty text-muted-foreground">
        {dataset === 'live'
          ? status.firstSnapshot === null
            ? 'Sběr právě začíná, první snímek se ještě ukládá.'
            : `Měření běží od ${asDate(status.firstSnapshot)}. Poslední snímek ${asDate(status.lastSnapshot as number)}, celkem ${formatCount(status.livePairs)} porovnaných hodnot.`
          : `Starší běhy modelů z archivu Open-Meteo proti stanicím ČHMÚ, celkem ${formatCount(status.archivePairs)} porovnaných hodnot.`}
      </p>
      {status.lastErrors.length ? (
        <Alert variant="warning">
          <IconAlertTriangleFilled aria-hidden="true" />
          <AlertTitle>Poslední sběr hlásil chyby: {status.lastErrors.length}</AlertTitle>
          <AlertDescription>{status.lastErrors[0]}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}

function LegendItem({ color, thin, children }: { color: string; thin?: boolean; children: ReactNode }) {
  return (
    <li className="flex items-center gap-1.5">
      <span className={cn('w-4 rounded-full', thin ? 'h-px' : 'h-0.5')} style={{ background: color }} aria-hidden="true" />
      {children}
    </li>
  )
}

function Legend({ sources, highlights, measured }: { sources: { id: string; name: string }[]; highlights: Highlight[]; measured?: string | null }) {
  const names = new Map(sources.map((source) => [source.id, source.name]))
  const baseline = names.get(BASELINE_SOURCE)
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
      {measured ? <LegendItem color="var(--foreground)"><span className="font-medium text-foreground">Naměřeno {measured}</span></LegendItem> : null}
      {highlights.filter(({ id }) => names.has(id)).map(({ id, slot }) => (
        <LegendItem key={id} color={SERIES_COLORS[slot]}>{names.get(id)}</LegendItem>
      ))}
      {baseline ? <LegendItem color={BASELINE_COLOR}>{baseline}</LegendItem> : null}
      <LegendItem color={CONTEXT_LINE_COLOR} thin>ostatní zdroje</LegendItem>
    </ul>
  )
}

/** The numbers of a chart. Its first column stays when the rest scrolls. */
function ValuesTable({ corner, columns, rows, foot }: {
  corner: string
  columns: { id: string; name: string }[]
  rows: { label: string; values: string[] }[]
  foot?: ReactNode
}) {
  return (
    <Disclosure title="Hodnoty z&nbsp;grafu v&nbsp;tabulce">
      <WideTable>
        <Table className={TABLE_CLASS}>
          <TableHeader>
            <TableRow>
              <TableHead className={STICKY_CELL}>{corner}</TableHead>
              {columns.map(({ id, name }) => (
                <TableHead key={id} className="text-right">{name}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ label, values }) => (
              <TableRow key={label}>
                <TableCell className={STICKY_CELL}>{label}</TableCell>
                {values.map((value, index) => (
                  <TableCell key={columns[index].id} className="text-right">{value}</TableCell>
                ))}
              </TableRow>
            ))}
            {foot}
          </TableBody>
        </Table>
      </WideTable>
    </Disclosure>
  )
}

function CurveTable({ report, field, highlights }: { report: BenchmarkReport; field: BenchmarkField; highlights: Highlight[] }) {
  const rows = leadChartRows(report, field)
  if (!rows.length) return null
  const ids = new Set([...highlights.map((entry) => entry.id), BASELINE_SOURCE])
  const shown = report.sources.filter((source) => ids.has(source.id))
  return (
    <ValuesTable
      corner="Předstih"
      columns={shown}
      rows={rows.map((row) => ({
        label: String(row.label),
        values: shown.map((source) => formatNumber(row[source.id] as number | null, field === 'wind' ? 1 : 2)),
      }))}
    />
  )
}

// With one point Recharts ignores dot={false} and paints white dots that match no legend entry.
const MIN_POINTS_FOR_LINE = 2

/** Said where the chart would be. */
function NoChart({ children }: { children: ReactNode }) {
  return <p className="flex min-h-40 items-center justify-center px-4 text-center text-sm text-balance text-muted-foreground">{children}</p>
}

function TooFewPoints() {
  return <NoChart>Pro graf zatím nemáme dost měření.</NoChart>
}

function measuredText(report: TargetReport) {
  return report.observed === null ? null : `${formatNumber(report.observed, 1)}\u00a0${FIELD_META[report.field].unit}`
}

function TargetTable({ report, highlights }: { report: TargetReport; highlights: Highlight[] }) {
  const ids = new Set(highlights.map((entry) => entry.id))
  const shown = report.series.filter((entry) => ids.has(entry.id))
  return (
    <ValuesTable
      corner="Předstih"
      columns={shown}
      rows={rowsByLead(report.series).map((row) => ({ label: `${row.leadHours} h`, values: shown.map((entry) => formatNumber(row[entry.id] ?? null, 1)) }))}
      foot={
        <TableRow>
          <TableCell className={STICKY_CELL}>Naměřeno</TableCell>
          <TableCell colSpan={Math.max(shown.length, 1)} className="text-right font-medium">
            {measuredText(report) ?? 'zatím nezveřejněno'}
          </TableCell>
        </TableRow>
      }
    />
  )
}

function targetDays() {
  const now = Date.now()
  return Array.from({ length: TARGET_DAYS }, (_, index) => {
    const key = pragueDayKey(new Date(now - index * 86_400_000))
    const [, month, day] = key.split('-')
    return { value: key, label: `${Number(day)}. ${Number(month)}.` }
  })
}

function TargetSection({ field, station, stations, highlights }: { field: BenchmarkField; station: string; stations: BenchmarkReport['stations']; highlights: Highlight[] }) {
  const days = useMemo(targetDays, [])
  const [day, setDay] = useState(days[0].value)
  const [hour, setHour] = useState(String(DEFAULT_TARGET_HOUR))
  const [ownStation, setOwnStation] = useState(stations[0].id)
  const selectedStation = station || ownStation
  const valid = parsePragueTime(`${day}T${hour.padStart(2, '0')}:00`).getTime() / 1000
  const target = useBenchmarkTarget({ station: selectedStation, valid, field })

  return (
    <Card>
      <CardHeader>
        <CardTitle render={<h2 />}>Jak se předpověď blížila ke skutečnosti</CardTitle>
        <CardDescription className="max-w-3xl text-pretty">
          Co zdroje říkaly o&nbsp;jedné hodině. Vodorovná čára je skutečnost, komerční zdroje chybí.
        </CardDescription>
      </CardHeader>
      <CardPanel>
        <div className={cn('mb-4', FILTERS_CLASS)}>
          {station ? null : (
            <FilterSelect
              label="Stanice"
              value={ownStation}
              onChange={setOwnStation}
              options={stations.map((entry) => ({ value: entry.id, label: entry.name }))}
            />
          )}
          <FilterSelect label="Den" value={day} onChange={setDay} options={days} />
          <FilterSelect
            label="Hodina"
            value={hour}
            onChange={setHour}
            options={TARGET_HOURS.map((value) => ({ value: String(value), label: `${value}:00` }))}
          />
        </div>
        {target.data?.series.length ? (
          <>
            {rowsByLead(target.data.series).length < MIN_POINTS_FOR_LINE ? (
              <TooFewPoints />
            ) : (
              <>
                <BenchmarkTargetChart report={target.data} highlights={highlights} />
                <Legend sources={target.data.series.filter(({ id }) => id !== BASELINE_SOURCE)} highlights={highlights} measured={measuredText(target.data)} />
              </>
            )}
            <TargetTable report={target.data} highlights={highlights} />
          </>
        ) : (
          <NoChart>{target.loading ? 'Načítání…' : target.error ?? 'Pro tuhle hodinu zatím nejsou uložené předpovědi.'}</NoChart>
        )}
      </CardPanel>
    </Card>
  )
}

function Methodology() {
  return (
    <Disclosure title="Jak se to měří" className="rounded-2xl bg-card px-4 py-1 sm:px-5">
      <div className="flex max-w-3xl flex-col gap-3 pt-1 pb-4 leading-relaxed text-pretty text-muted-foreground">
        <p>
          Čtyřikrát denně uložíme předpovědi pro 18 stanic ČHMÚ a&nbsp;3 stanice SHMÚ a&nbsp;později je porovnáme s&nbsp;měřením. Předstih je doba od uložení k&nbsp;předpovězenému času.
        </p>
        <p>
          <strong className="font-medium text-foreground">Chyba</strong>: průměrná odchylka. <strong className="font-medium text-foreground">Proti konsenzu</strong>: totéž vůči konsenzu otevřených zdrojů, na stejných stanicích a&nbsp;časech. <strong className="font-medium text-foreground">Zkreslení</strong>: přestřeluje (+), nebo podstřeluje (−).
        </p>
        <p>
          <strong className="font-medium text-foreground">Dosah</strong>: jak daleko zdroj předpovídá. <strong className="font-medium text-foreground">Dohled</strong>: jak daleko drží teplotu do 2 °C, vítr do 5 km/h a&nbsp;ETS srážek aspoň 0,2. Včerejšek je odhad „bude jako včera“.
        </p>
        <p>
          Srážky hodnotíme po šesti hodinách, déšť je od 0,5 mm, při 2 °C a&nbsp;méně je nehodnotíme. ETS 0 je náhodný tip, 1 dokonalá předpověď.
        </p>
        <p>
          Komerční zdroje běží jen na dvou stanicích dvakrát denně. Prvních 14 dní je pořadí orientační.
        </p>
        <p>
          DWD MOSMIX se ladí na měření právě těchto stanic, proto ho ukazujeme i&nbsp;jen z&nbsp;okolních. DWD ICON zpočátku přebírá ICON-D2. AROME pokrývá jen západ republiky.
        </p>
      </div>
    </Disclosure>
  )
}

function defaultHighlights(report: BenchmarkReport, field: BenchmarkField) {
  const preferred = [REFERENCE_SOURCE, FULL_CONSENSUS_SOURCE]
  const present = new Set(report.sources.map((source) => source.id))
  const best = rankedSources(report.sources, field, 'short')
    .map((source) => source.id)
    // Its line would hide under DWD ICON, which is the same numbers for as long as ICON-D2 reaches.
    .filter((id) => id !== BASELINE_SOURCE && id !== 'icon_d2' && !preferred.includes(id))
    .slice(0, DEFAULT_HIGHLIGHTED_SOURCES)
  return [...preferred.filter((id) => present.has(id)), ...best].reduce<Highlight[]>(toggleHighlight, [])
}

export default function BenchmarkPage() {
  const [dataset, setDataset] = useState<BenchmarkDataset>('live')
  const [chosenField, setField] = useState<BenchmarkField>('temperature')
  const [station, setStation] = useState('')
  const [month, setMonth] = useState('')
  const [group, setGroup] = useState('short')
  const [highlights, setHighlights] = useState<Highlight[] | null>(null)
  const datasetChosen = useRef(false)

  const { data, loading, error } = useBenchmark({ dataset, field: chosenField, station, month })
  const report = data && data.enabled ? (data as BenchmarkReport) : null
  // Until the next report comes, the old one stays with its own words: its numbers say nothing about another quantity.
  const field = report?.filter.field ?? chosenField

  useEffect(() => {
    // A report for the previous filter may still be on screen while the next one loads.
    if (!report || report.filter.dataset !== dataset) return
    const { firstSnapshot, archivePairs } = report.status
    const liveIsYoung = firstSnapshot === null || Date.now() - firstSnapshot * 1000 < LIVE_READY_MS
    if (!datasetChosen.current && dataset === 'live' && liveIsYoung && archivePairs > 0) {
      datasetChosen.current = true
      setDataset('archive')
      return
    }
    datasetChosen.current = true
    if (report.sources.length) setHighlights((current) => current ?? defaultHighlights(report, field))
  }, [report, dataset, field])

  const chooseDataset = (next: BenchmarkDataset) => {
    datasetChosen.current = true
    setMonth('')
    setDataset(next)
  }
  const shown = highlights ?? []
  const meta = FIELD_META[field]
  const summary = report ? benchmarkSummary(report, field, group) : null
  const probability = report?.probability?.find((score) => score.id === group)
  const fewData = (report?.sources ?? []).filter((source) => source.groups[group].n > 0 && !hasEnoughData(source, group))
  const table = (sources: BenchmarkSource[]) => (
    <WideTable>
      <BenchmarkTable
        sources={sources}
        field={field}
        group={group}
        highlights={shown}
        onToggleHighlight={(id) => setHighlights(toggleHighlight(shown, id))}
      />
    </WideTable>
  )

  return (
    <AppPage>
      <PageHeader
        title="Přesnost zdrojů"
        description="Předpovědi porovnané s&nbsp;měřením stanic ČHMÚ a&nbsp;SHMÚ."
        backTo="/"
      />

      {error ? <div role="alert"><EmptyNote title="Výsledky se nepodařilo načíst" description={error} /></div> : null}

      {data && !data.enabled ? (
        <EmptyNote
          Icon={icons.fog}
          face
          title="Benchmark na tomhle serveru neběží"
          description={(data as { error?: string }).error ?? 'Sběr se zapíná na serveru s\u00a0trvalým úložištěm proměnnou BENCHMARK_DATA_DIR.'}
        />
      ) : null}

      {!data && loading ? <p className="min-h-96 text-sm text-muted-foreground">Načítám srovnání…</p> : null}

      {report ? (
        <div className={cn('flex flex-col gap-4 transition-opacity duration-(--t-base) ease-(--ease-out)', loading && 'opacity-60')}>
          <StoppedAlert lastSnapshot={report.status.lastSnapshot} />
          {summary ? <p className="max-w-3xl text-lg leading-snug font-medium text-pretty">{keepTogether(summary)}</p> : null}

          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Choice<BenchmarkField> label="Veličina" value={chosenField} onChange={setField} options={(Object.keys(FIELD_META) as BenchmarkField[]).map((id) => ({ value: id, label: FIELD_META[id].label }))} />
              <Choice label="Předstih" value={group} onChange={setGroup} options={report.groups.map(({ id, label }) => ({ value: id, label }))} />
            </div>
            <div className={FILTERS_CLASS}>
              <FilterSelect
                label="Data"
                value={dataset}
                onChange={(value) => chooseDataset(value as BenchmarkDataset)}
                options={[
                  { value: 'live', label: 'Živý sběr, všechny zdroje' },
                  { value: 'archive', label: 'Archiv, jen modely Open-Meteo' },
                ]}
              />
              <FilterSelect
                label="Stanice"
                value={station}
                onChange={setStation}
                options={[{ value: '', label: 'Všechny' }, ...report.stations.map((entry) => ({ value: entry.id, label: entry.name }))]}
              />
              <FilterSelect
                label="Období"
                value={month}
                onChange={setMonth}
                options={[{ value: '', label: 'Celé' }, ...report.months.map((entry) => ({ value: entry, label: entry }))]}
              />
            </div>
          </div>

          {field === 'rain' && report.stations.find((entry) => entry.id === station)?.country === 'sk' ? (
            <p className="max-w-3xl text-sm text-pretty text-muted-foreground">
              Slovenské stanice neměří hodinové úhrny srážek, takže se pro ně déšť nehodnotí. Teplota a&nbsp;vítr k&nbsp;dispozici jsou.
            </p>
          ) : null}

          {dataset === 'live' ? (
            <ConsensusChange changedAt={report.status.consensusChangedAt} field={field} month={month} />
          ) : (
            <ArchiveConsensusNote />
          )}

          {probability && dataset === 'live' && field === 'rain' ? (
            <Card>
              <CardHeader>
                <CardTitle render={<h2 />}>Pravděpodobnost srážek za hodinu</CardTitle>
                <CardDescription className="max-w-3xl text-pretty">
                  Brierovo skóre je průměrná čtvercová chyba pravděpodobnosti. Nula je nejlepší, jednička nejhorší.
                  Obě předpovědi hodnotíme ve stejných hodinách a&nbsp;se stejným předstihem, jen při teplotě nad 2&nbsp;°C.
                  Měření poskytují stanice ČHMÚ v&nbsp;Praze-Ruzyni a&nbsp;Brně-Tuřanech.
                </CardDescription>
              </CardHeader>
              <CardPanel>
                <dl className="flex flex-wrap gap-x-8 gap-y-2 tabular-nums">
                  <div><dt>Foreca</dt><dd className="text-xl font-medium">{formatNumber(probability.foreca, 4)}</dd></div>
                  <div><dt>Konsenzus SmirkPočasí</dt><dd className="text-xl font-medium">{formatNumber(probability.consensus, 4)}</dd></div>
                </dl>
                <p className="mt-3 text-sm text-muted-foreground">
                  Z&nbsp;{formatCount(probability.n)} porovnání připadá {formatCount(probability.wet)} na hodiny, kdy spadlo
                  alespoň {formatNumber(WET_HOUR_MM, 1)}&nbsp;mm srážek. Foreca do konsenzu nevstupuje.
                </p>
                <a className="mt-2 inline-block text-sm font-medium underline" href="https://www.foreca.com/">Powered by Foreca</a>
              </CardPanel>
            </Card>
          ) : null}

          {report.sources.length === 0 ? (
            <EmptyNote
              title="Zatím není s&nbsp;čím porovnávat"
              description={
                dataset === 'live'
                  ? 'Předpovědi se ukládají. První výsledky přibudou, jakmile nastane předpovězený čas a\u00a0stanice zveřejní měření, obvykle do několika hodin.'
                  : 'Archiv se doplňuje na pozadí, jeden měsíc jedné stanice zhruba za půl minuty.'
              }
            />
          ) : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle render={<h2 />}>Pořadí</CardTitle>
                  <CardDescription className="max-w-3xl text-pretty">
                    {field === 'rain'
                      ? 'Seřazeno podle ETS: jak dobře zdroj trefuje déšť oproti náhodě.'
                      : 'Seřazeno podle chyby oproti konsenzu otevřených zdrojů, na stejných stanicích a\u00a0předstizích.'}{' '}
                    Puntík zvýrazní zdroj v&nbsp;grafech.
                  </CardDescription>
                </CardHeader>
                <CardPanel>
                  {table(report.sources.filter((source) => !fewData.includes(source)))}
                  {fewData.length ? (
                    <Disclosure className="mt-2" title={`Zdroje s malým počtem měření (${fewData.length})`}>{table(fewData)}</Disclosure>
                  ) : null}
                  {report.unavailable.length ? (
                    <p className="mt-3 text-xs text-pretty text-muted-foreground">Bez dat, zdroj neodpověděl: {report.unavailable.join(', ')}.</p>
                  ) : null}
                </CardPanel>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle render={<h2 />}>{field === 'rain' ? 'Jak úspěšnost klesá s\u00a0předstihem' : 'Jak chyba roste s\u00a0předstihem'}</CardTitle>
                  <CardDescription className="max-w-3xl text-pretty">
                    {field === 'rain' ? 'Svisle ETS, výš je lépe.' : `Svisle průměrná chyba v\u00a0${meta.unit}, níž je lépe.`} Přerušovaná čára je hranice dohledu: {keepTogether(meta.limitLabel)}.
                  </CardDescription>
                </CardHeader>
                <CardPanel className="pb-2 sm:pb-3">
                  {leadChartRows(report, field).length < MIN_POINTS_FOR_LINE ? (
                    <TooFewPoints />
                  ) : (
                    <>
                      <ClientOnly fallback={<div className="h-80" />}>
                        <BenchmarkLeadChart report={report} field={field} highlights={shown} />
                      </ClientOnly>
                      <Legend sources={report.sources} highlights={shown} />
                    </>
                  )}
                  <div className="mt-2"><CurveTable report={report} field={field} highlights={shown} /></div>
                </CardPanel>
              </Card>
            </>
          )}

          {dataset === 'live' ? (
            <ClientOnly fallback={null}>
              <TargetSection field={field} station={station} stations={report.stations} highlights={shown} />
            </ClientOnly>
          ) : null}

          <StatusLine report={report} dataset={dataset} />
          <Methodology />

          {report.sources.some(({ id }) => id === 'meteofrance_point') ? (
            <p className="text-sm">Zdroj bodové předpovědi: <a className="underline" href="https://meteofrance.com/">Météo-France</a>.</p>
          ) : null}
          {report.sources.some(({ id }) => id === 'meteopress_point') ? (
            <p className="text-sm">Zdroj bodové předpovědi: <a className="underline" href="https://www.meteopress.cz/">Meteopress</a>.</p>
          ) : null}

          <p className="max-w-3xl text-xs leading-relaxed text-pretty text-muted-foreground">
            Měření: ČHMÚ (opendata.chmi.cz) a&nbsp;SHMÚ Open Data (CC BY 4.0, opendata.shmu.sk). Předpověď MOSMIX: Deutscher Wetterdienst (CC BY 4.0, opendata.dwd.de), ansámbl C-LAEF: GeoSphere Austria (CC BY 4.0, data.hub.geosphere.at). Do předpovědi na webu zatím nevstupují. Jednotlivý běh C-LAEF, v&nbsp;tabulce „GeoSphere C-LAEF“, v&nbsp;ní už je. Archiv: Open-Meteo Previous Runs (CC BY 4.0). Výsledky platí jen pro tyto stanice a&nbsp;období.
          </p>
        </div>
      ) : null}
    </AppPage>
  )
}
