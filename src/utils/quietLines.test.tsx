import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { QuietLines } from '../components/QuietLines'
import { pickQuietLines, quotesDanger, type QuietLine } from './quietLines'

const line = (kind: QuietLine['kind']): QuietLine => ({ kind, text: kind })
const kinds = (offered: Array<QuietLine | null>) => pickQuietLines(offered).map(({ kind }) => kind)

it('shows nothing on an ordinary day', () => {
  expect(kinds([])).toEqual([])
  expect(kinds([null, null])).toEqual([])
  expect(renderToStaticMarkup(<QuietLines lines={[]} />)).toBe('')
})

it('keeps two lines: first what can hurt or cost something, then the useful, then the nice', () => {
  const offered = [line('snow'), null, line('windscreen'), line('river'), line('inversion')]
  expect(kinds(offered)).toEqual(['river', 'windscreen'])
  expect(offered[0]).toEqual(line('snow'))
  expect(kinds([line('season'), line('inversion')])).toEqual(['inversion', 'season'])
  expect(kinds([line('windscreen'), line('plants'), line('avalanche')])).toEqual(['avalanche', 'plants'])
})

it('opens the source of a line that has one and leaves the others plain', () => {
  const credit = { text: 'Horská služba ČR, vydáno 24. 12. 7:28', url: 'https://www.horskasluzba.cz' }
  const html = renderToStaticMarkup(
    <QuietLines lines={[{ kind: 'avalanche', text: 'Krkonoše: 1. stupeň z 5.', details: { quote: 'Text beze změny.', credit } }, line('plants')]} />,
  )
  expect(html.match(/<details/g)).toHaveLength(1)
  expect(html).toContain('<blockquote')
  expect(html).toContain(`href="${credit.url}"`)
})

it('knows a quoted danger to people from what is useful or nice', () => {
  expect(quotesDanger([line('windscreen'), line('avalanche')])).toBe(true)
  expect(quotesDanger([line('river')])).toBe(true)
  expect(quotesDanger([line('plants'), line('snow')])).toBe(false)
})
