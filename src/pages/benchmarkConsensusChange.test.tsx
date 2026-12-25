import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { PROVIDERS } from '../config/providers'
import BenchmarkPage, { ArchiveConsensusNote } from './BenchmarkPage'

const answer = vi.hoisted(() => ({ consensusChangedAt: null as number | null }))
// The page opens on temperature and on all months.
vi.mock('../hooks/useBenchmark', () => ({
  useBenchmark: ({ dataset, field, station, month }) => ({
    data: {
      enabled: true,
      filter: { dataset, field, station, month },
      status: { firstSnapshot: 1_793_000_000, lastSnapshot: 1_798_000_000, snapshots: 9, livePairs: 9, archivePairs: 0, lastRun: null, lastErrors: [], consensusChangedAt: answer.consensusChangedAt },
      stations: [], months: [], buckets: [], groups: [{ id: 'short', label: 'Do 24 h' }], sources: [], unavailable: [],
    },
    loading: false,
    error: null,
  }),
  useBenchmarkTarget: () => ({ data: null, loading: false, error: null }),
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }) => children,
  ClientOnly: ({ fallback }) => fallback,
  useNavigate: () => () => undefined,
  useRouterState: () => '/',
  useLocation: () => ({ pathname: '/benchmark' }),
}))

function page(changedAt: number | null) {
  answer.consensusChangedAt = changedAt
  return renderToString(<BenchmarkPage />).replace(/<[^>]*>/g, '').replace(/\u00a0/g, ' ')
}

it('says since when the consensus is another one, by the date in the data', () => {
  expect(page(Date.parse('2026-12-27T23:20:00Z') / 1000)).toContain('Od 28. 12. 2026 počítáme konsenzus přesněji, a tak proti němu ostatní zdroje vycházejí hůř než dřív')
  expect(page(null)).not.toContain('počítáme konsenzus přesněji')
})

it('says that the consensus of the archive is not the one of the website', () => {
  const note = 'Konsenzus archivu tvoří každý měsíc stejných deset modelů, aby šly měsíce porovnat. Na webu dnes některé z nich nahradily novější.'
  expect(renderToString(<ArchiveConsensusNote />)).toContain(note)
  expect(page(null)).not.toContain('Konsenzus archivu')
})

it('tells the run of C-LAEF in the forecast from its ensemble, which is only measured', () => {
  const single = PROVIDERS.find(({ id }) => id === 'claef')!
  expect(single.enabled).toBe(true)
  const text = page(null)
  expect(text).toContain('ansámbl C-LAEF: GeoSphere Austria')
  expect(text).toContain(`Do předpovědi na webu zatím nevstupují. Jednotlivý běh C-LAEF, v tabulce „${single.name}“, v ní už je.`)
})
