import type { SoilMoisture } from '../server/soil'

export function SoilMoistureCard({ soil }: { soil?: SoilMoisture | null }) {
  if (!soil) return null
  const date = new Date(soil.date).toLocaleDateString('cs-CZ', { timeZone: 'UTC' })
  return (
    <section aria-label="Půdní vláha" className="space-y-2 border-t border-border px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold">Půdní vláha do 40 cm</h3>
        <span className="text-lg font-semibold tabular-nums">{String(soil.value).replace('.', ',')} {soil.unit}</span>
      </div>
      <p className="text-sm">
        Katastrální území {soil.name} · <time dateTime={soil.date}>{date}</time>
      </p>
      <p className="max-w-prose text-sm text-pretty text-muted-foreground">
        Odhad pro střed katastru ukazuje, kolik procent využitelné vodní kapacity půdy (VVK) je k dispozici rostlinám.
      </p>
      <p className="text-xs leading-relaxed text-muted-foreground">
        ČZU a ČHMÚ · <a className="underline underline-offset-2" href="https://agropocasi.cz/">www.agropocasi.cz</a>
        {' · '}<a className="underline underline-offset-2" href={`https://vdp.cuzk.gov.cz/vdp/ruian/katastralniuzemi/${soil.ku}`}>RÚIAN © ČÚZK</a>
        {' '}(<a className="underline underline-offset-2" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>)
      </p>
    </section>
  )
}
