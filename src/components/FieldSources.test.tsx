import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PROVIDERS } from '../config/providers'
import { FieldSources, SourceFavicon, byValue, iconEntries, sourceCount } from './FieldSources'
import { sourceMarks, sourcePublisher } from './sourceMarks'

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

  it('identifies every Open-Meteo model by its publisher even when its URL is missing', () => {
    const models = PROVIDERS.filter((provider) => provider.endpoint || provider.model)
    expect(models.length).toBeGreaterThan(15)
    for (const { id, name } of models) {
      const html = renderToStaticMarkup(<SourceFavicon sourceId={id} name={name} className="size-5" />)
      expect(html, id).toContain('<img')
      expect(html, id).not.toMatch(/<svg|open-meteo|duckduckgo/i)
    }
    expect(['aicon', 'claef', 'icon_eu_eps_mean', 'dmi_harmonie', 'icon_seamless', 'icon_d2', 'arpege', 'ecmwf_aifs'].map(sourcePublisher))
      .toEqual(['dwd', 'geosphere', 'dwd', 'dmi', 'dwd', 'dwd', 'meteofrance', 'ecmwf'])
  })

  it('uses publisher website icons and links them to the publisher', () => {
    for (const [id, mark] of Object.entries(sourceMarks)) {
      const html = renderToStaticMarkup(<SourceFavicon sourceId={id} className="size-5" />)
      expect(html).toContain(`href="${mark.url}"`)
      expect(html).toContain(`src="${mark.icon}"`)
      if (mark.icon.startsWith('https://')) {
        expect(new URL(mark.icon).origin).toBe(new URL(mark.url).origin)
      } else {
        const bytes = readFileSync(new URL(`../../public${mark.icon}`, import.meta.url))
        expect(bytes.subarray(0, 4).toString('hex'), id).toBe(mark.icon.endsWith('.ico') ? '00000100' : '89504e47')
      }
    }
  })

  it('groups models by agency and keeps every contribution in the count', () => {
    const sources = ['aladin', 'chmi-P1PRUZ01', 'icon_d2', 'aicon', 'ecmwf_ifs', 'claef', 'dmi_harmonie'].map((id) => model(id, 5))
    const html = renderToStaticMarkup(<FieldSources label="Teplota" sources={sources} />)
    expect(html.match(/data-publisher="[^"]+"/g)).toEqual(['data-publisher="chmi"', 'data-publisher="dwd"', 'data-publisher="dmi"'])
    expect(html).not.toContain('<a ')
    expect(html).toContain('7 zdrojů')
    expect(html).not.toContain('open-meteo.com')
  })

  it('shows one icon of each website, three at most', () => {
    const sources = [model('a', 1), model('b', 2), model('yr', 3, 'https://www.yr.no/x'), model('w', 4, 'https://wttr.in/'), model('c', 5, 'https://chmi.cz/')]
    expect(iconEntries(sources).map((entry) => entry.id)).toEqual(['b', 'yr', 'w'])
  })

  it('uses the working icons for data hosts and groups aliases without losing the source count', () => {
    const sources = [
      model('ČHMÚ', 1, 'https://opendata.chmi.cz/'),
      model('ALADIN', 2, 'https://www.chmi.cz/'),
      model('SMHI', 3, 'https://opendata.smhi.se/'),
      model('Pirate Weather', 4, 'https://pirateweather.net/'),
    ]
    const html = renderToStaticMarkup(<FieldSources label="Teplota" sources={sources} />)
    expect(html).toContain('4 zdroje')
    expect(html.match(/ip3\/[^"]+/g)).toEqual(['ip3/www.chmi.cz.ico', 'ip3/www.smhi.se.ico', 'ip3/docs.pirateweather.net.ico'])
  })

  it('keeps a decorative initial without a usable URL and a named way to close the dialog', () => {
    const html = renderToStaticMarkup(<FieldSources label="Tlak" sources={[model('ČHMÚ', 1, 'invalid')]} />)
    expect(html).not.toContain('<img')
    expect(html).toContain('data-initial="Č"')
    expect(html).not.toContain('>Č</span>')
    expect(html).toContain('aria-label="Tlak: 1 zdroj"')
    expect(html).toContain('aria-label="Zavřít zdroje"')
    expect(html).toMatch(/popoverTargetAction="hide"/i)
  })

  it('lists the highest value first and sources without one last', () => {
    expect(byValue([model('none', null), model('low', 1), model('high', 9)]).map((entry) => entry.id)).toEqual(['high', 'low', 'none'])
  })

  it('counts in Czech', () => {
    expect([1, 2, 4, 5, 21].map(sourceCount)).toEqual(['1 zdroj', '2 zdroje', '4 zdroje', '5 zdrojů', '21 zdrojů'])
  })
})
