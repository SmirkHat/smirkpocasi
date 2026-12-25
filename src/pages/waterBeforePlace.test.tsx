import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import HydroPage from './HydroPage'

// Leaflet needs a window as soon as it is imported.
vi.mock('../components/HydroMap', () => ({ default: () => null }))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }) => children,
  ClientOnly: ({ fallback }) => fallback,
  useNavigate: () => () => undefined,
  useRouterState: () => '/hydro',
}))

it('says that rivers are loading, not that there are none, until the place is known', () => {
  const page = renderToString(<HydroPage />)
  expect(page).not.toContain('Stavy řek teď chybí')
  expect(page).toContain('Načítají se stavy řek')
})
