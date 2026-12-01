// SPDX-License-Identifier: Apache-2.0
// Search engines (docs/spec/styles-site.md): the sitemaps and the JSON-LD.
import { describe, expect, it } from 'vitest'
import { SITEMAP_BYTES, SITEMAP_URLS, jsonLdHtml, styleJsonLd, styleSitemap } from '../src/lib/seo'

describe('search engines', () => {
  it('a language sitemap lists its home, list pages, calendar, families, sub-categories and styles with every alternate', () => {
    const ids = Array.from({ length: 1200 }, (_, i) => `style-${i}`)
    const subs: [string, string][] = [
      ['painting', 'oil'],
      ['painting', 'ink'],
    ]
    const families: [string, number][] = [
      ['painting', 2],
      ['printmaking', 1],
    ]
    const xml = styleSitemap('zh', 'https://gladoffice.com/', ids, undefined, subs, families)
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
    expect(locs.length).toBe(25 + 1 + 3 + 2 + 1200)
    expect(locs).toContain('https://gladoffice.com/zh/styles/c/painting')
    expect(locs).toContain('https://gladoffice.com/zh/styles/c/painting/page/2')
    expect(locs).toContain('https://gladoffice.com/zh/styles/c/printmaking')
    expect(xml).toContain(
      '<xhtml:link rel="alternate" hreflang="ja" href="https://gladoffice.com/ja/styles/c/painting"/>',
    )
    expect(locs).toContain('https://gladoffice.com/zh/styles/c/painting/ink')
    expect(xml).toContain(
      '<xhtml:link rel="alternate" hreflang="x-default" href="https://gladoffice.com/styles/c/painting/oil"/>',
    )
    expect(locs).toContain('https://gladoffice.com/zh/styles/calendar')
    expect(locs[0]).toBe('https://gladoffice.com/zh/styles/')
    expect(locs[1]).toBe('https://gladoffice.com/zh/styles/page/2')
    expect(locs).toContain('https://gladoffice.com/zh/styles/style-7')
    expect(xml).toContain(
      '<xhtml:link rel="alternate" hreflang="x-default" href="https://gladoffice.com/styles/style-7"/>',
    )
    expect(xml).toContain(
      '<xhtml:link rel="alternate" hreflang="zh-Hant" href="https://gladoffice.com/zh-TW/styles/style-7"/>',
    )
    // ten times the catalogue still fits one file
    const big = styleSitemap('en', 'https://gladoffice.com/', [...ids, ...ids, ...ids, ...ids])
    expect(big.match(/<loc>/g)!.length).toBeLessThan(SITEMAP_URLS)
    expect(Buffer.byteLength(big) * 2.5).toBeLessThan(SITEMAP_BYTES)
  })

  it('the JSON-LD names the style and its breadcrumbs, and no text can end its element', () => {
    const html = jsonLdHtml(
      styleJsonLd({
        name: 'Woodcut </script><b>',
        alternateName: ['Linocut'],
        description: 'Bold black',
        url: 'https://gladoffice.com/styles/woodcut',
        lang: 'en',
        image: 'https://img0.gladoffice.com/woodcut--still.webp',
        home: { name: 'GladOffice Styles', url: 'https://gladoffice.com/styles/' },
        family: { name: 'Printmaking', url: 'https://gladoffice.com/styles/page/9#f-printmaking' },
        sub: {
          name: 'Relief print',
          url: 'https://gladoffice.com/styles/c/printmaking/relief-print',
        },
      }),
    )
    expect(html).not.toContain('</script><b>')
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(
      (m) => JSON.parse(m[1]!),
    )
    expect(blocks[0]).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'DefinedTerm',
      name: 'Woodcut </script><b>',
      inLanguage: 'en',
      inDefinedTermSet: { url: 'https://gladoffice.com/styles/' },
    })
    expect(blocks[1].itemListElement.map((i: { name: string }) => i.name)).toEqual([
      'GladOffice Styles',
      'Printmaking',
      'Relief print',
      'Woodcut </script><b>',
    ])
    expect(blocks[1].itemListElement.map((i: { position: number }) => i.position)).toEqual([
      1, 2, 3, 4,
    ])
  })
})
