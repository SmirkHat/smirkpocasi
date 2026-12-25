import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FieldSources, byValue, iconEntries, sourceCount } from './FieldSources'

const model = (id: string, value: number | null, url = 'https://open-meteo.com/') => ({ id, name: id, value, url })

describe('sources of a value', () => {
  it('takes one short line however many sources there are', () => {
    const sources = Array.from({ length: 21 }, (_, i) => model(`Model ${i}`, i))
    const html = renderToStaticMarkup(<FieldSources label="Vlhkost" sources={sources} formatValue={(v) => `${v} %`} />)
    expect(html).toContain('21 zdrojů')
    expect(html).not.toContain('Model 3')
    expect(html.match(/<img/g)).toHaveLength(1)
  })

  it('shows nothing for a value without sources', () => {
    expect(renderToStaticMarkup(<FieldSources label="Tlak" sources={[]} />)).toBe('')
  })

  it('shows one icon of each website, three at most', () => {
    const sources = [model('a', 1), model('b', 2), model('yr', 3, 'https://www.yr.no/x'), model('w', 4, 'https://wttr.in/'), model('c', 5, 'https://chmi.cz/')]
    expect(iconEntries(sources).map((entry) => entry.id)).toEqual(['b', 'yr', 'w'])
  })

  it('lists the highest value first and sources without one last', () => {
    expect(byValue([model('none', null), model('low', 1), model('high', 9)]).map((entry) => entry.id)).toEqual(['high', 'low', 'none'])
  })

  it('counts in Czech', () => {
    expect([1, 2, 4, 5, 21].map(sourceCount)).toEqual(['1 zdroj', '2 zdroje', '4 zdroje', '5 zdrojů', '21 zdrojů'])
  })
})
