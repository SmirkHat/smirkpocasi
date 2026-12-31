import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { StatusScreen } from './StatusScreen'

vi.mock('./AppChrome', () => ({ AppPage: ({ children }) => children }))

const FACE = 'href="/logo.svg#smirk"'
const screen = (kind: 'not-found' | 'error' | 'crash') => renderToStaticMarkup(<StatusScreen kind={kind} title="Nadpis" description="Popis" />)

describe('pages that have nothing to show', () => {
  it('smirk at a wrong address and keep a straight face when something failed', () => {
    expect(screen('not-found')).toContain(FACE)
    expect(screen('error')).not.toContain(FACE)
    expect(screen('crash')).not.toContain(FACE)
  })

  it('say what happened in one heading', () => {
    for (const kind of ['not-found', 'error', 'crash'] as const) expect(screen(kind).match(/<h1[^>]*>([^<]*)</)?.[1]).toBe('Nadpis')
  })
})
