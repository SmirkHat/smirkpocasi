import type { ForeignAvalancheReport } from '@/server/foreignAvalanche'
import { formatDateTime } from '@/utils/formatters'

export function ForeignAvalanche({ data, now }: { data: ForeignAvalancheReport | null; now: number }) {
  if (!data || !(Date.parse(data.from) <= now && now < Date.parse(data.until))) return null
  return (
    <section className="space-y-1 border-t border-border px-4 py-4 text-sm sm:px-5">
      <h3 className="font-semibold">Lavinové nebezpečí · {data.country} · {data.province}</h3>
      <p>{data.region} · nejvyšší stupeň v oblasti za dobu platnosti <strong>{data.maximum} z 5</strong></p>
      <p>Platí od {formatDateTime(data.from, data.timeZone)} do {formatDateTime(data.until, data.timeZone)}.</p>
      <p>Stupeň se může lišit podle výšky a denní doby. Před túrou si přečtěte{' '}
        <a className="underline" href={data.url}>celou předpověď {data.provider}</a>.
      </p>
      <p className="text-xs text-muted-foreground">
        Výpočet maxima z předpovědi {data.provider} vydané {formatDateTime(data.publishedAt, data.timeZone)} ·{' '}
        <a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
        {' · '}<a className="underline" href="https://regions.avalanches.org/">Hranice EAWS (CC0)</a>
      </p>
    </section>
  )
}
