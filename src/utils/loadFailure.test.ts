import { describe, expect, it } from 'vitest'
import { badAnswer, failureMessage } from './loadFailure'

describe('failureMessage', () => {
  it('never passes on what the browser says', async () => {
    const unreadable = await new Response('<html>').json().catch((error) => error)
    const messages = [new TypeError('Failed to fetch'), new TypeError('Load failed'), unreadable, new DOMException('signal timed out', 'TimeoutError'), null]
    expect(messages.map(failureMessage)).toEqual([
      'Server není dostupný, nejspíš chybí připojení k internetu.',
      'Server není dostupný, nejspíš chybí připojení k internetu.',
      'Server poslal nečitelnou odpověď.',
      'Server neodpověděl včas.',
      'Načtení se nepodařilo.',
    ])
  })

  it('keeps the texts that the app wrote itself', () => {
    expect(failureMessage(badAnswer({ status: 502 }))).toBe('Server odpověděl chybou 502.')
  })
})
