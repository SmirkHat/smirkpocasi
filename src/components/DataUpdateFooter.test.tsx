import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { DataUpdateFooter } from './DataUpdateFooter'

vi.mock('@tanstack/react-router', () => ({ Link: ({ children }) => children }))

it('credits ECMWF in the words its terms ask for, with its site and the licence', () => {
  const html = renderToString(<DataUpdateFooter now={Date.now()} />)
  expect(html).toContain('This service is based on data and products of the European Centre for Medium-Range Weather Forecasts (ECMWF)')
  expect(html).toContain('https://www.ecmwf.int/')
  expect(html).toContain('https://creativecommons.org/licenses/by/4.0/')
  expect(html).toContain('Data upravujeme')
  expect(html).toContain('ECMWF neodpovídá')
})
