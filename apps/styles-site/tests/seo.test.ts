// SPDX-License-Identifier: Apache-2.0
// Search engines (docs/spec/styles-site.md): the sitemaps and the JSON-LD.
import { describe, expect, it } from 'vitest'
import { metaDescription, textWidth } from '../src/lib/meta-description'
import { SITEMAP_BYTES, SITEMAP_URLS, jsonLdHtml, styleJsonLd, styleSitemap } from '../src/lib/seo'
import { fill, stringsFor } from '../src/lib/strings'
import { SITE_LANGS } from '../src/lib/types'
import { pageErrors, readPage, siteErrors } from '../../../tools/site-head-audit.mjs'

describe('descriptions', () => {
  it('a long description keeps the whole sentences a results page shows, at least the first', () => {
    const [a, b, c] = ['A'.repeat(99) + '. ', 'B'.repeat(59) + '. ', 'C'.repeat(59) + '.']
    expect(metaDescription(a + b + c, 'en')).toBe((a + b).trim())
    expect(metaDescription('Short. Text.', 'en')).toBe('Short. Text.')
    expect(metaDescription(`${'A'.repeat(200)}. B.`, 'en')).toBe(`${'A'.repeat(200)}.`)
    // an East Asian character is two wide, and its full stop has no space after it
    expect(textWidth('中文a')).toBe(5)
    expect(metaDescription(`${'中'.repeat(50)}。${'文'.repeat(50)}。`, 'zh')).toBe(
      `${'中'.repeat(50)}。`,
    )
    // Thai has no full stop: cut at its space
    const thai = metaDescription(Array(10).fill('ก'.repeat(30)).join(' '), 'th')
    expect(thai).toBe(`${Array(5).fill('ก'.repeat(30)).join(' ')}…`)
    // where it has a question mark, that ends a sentence as in every language
    const question = 'เปิดไฟล์ PDF ได้อย่างไร?'
    expect(metaDescription(`${question} ${Array(5).fill('ก'.repeat(30)).join(' ')}`, 'th')).toBe(
      question,
    )
  })

  it('the full stop of an ordinal ends no sentence in a language that writes one', () => {
    for (const [lang, name] of [
      ['de', 'Literaturströmungen des 19. Jahrhunderts'],
      ['cs', 'Umění 19. Století'],
      ['pl', 'Plakaty z lat 80. XX wieku'],
    ] as const) {
      const text = `${name}: ${'farba, '.repeat(18)}font.`
      expect(metaDescription(`${text} ${text}`, lang)).toBe(text)
    }
    // a year ends one, and so does a short number in the other languages
    const next = `${'N'.repeat(165)}.`
    expect(metaDescription(`Bilder von 1848. ${next}`, 'de')).toBe('Bilder von 1848.')
    expect(metaDescription(`Từ thế kỷ 16. ${next}`, 'vi')).toBe('Từ thế kỷ 16.')
  })

  it('a further page of a list keeps its page number, however long the description', () => {
    const long = `${'a'.repeat(165)}.`
    expect(metaDescription(long, 'id', 'Halaman 2 dari 24')).toBe(`${long} Halaman 2 dari 24.`)
    // the last sentence makes room for it
    const [a, b] = ['A'.repeat(99) + '.', 'B'.repeat(60) + '.']
    expect(metaDescription(`${a} ${b}`, 'en')).toBe(`${a} ${b}`)
    expect(metaDescription(`${a} ${b}`, 'en', 'Page 2 of 24')).toBe(`${a} Page 2 of 24.`)
    // with the full stop its language writes
    expect(metaDescription('中文。', 'zh', '第2页')).toBe('中文。第2页。')
    expect(metaDescription('हिन्दी।', 'hi', 'पेज 2')).toBe('हिन्दी। पेज 2।')
  })

  it('the pages of a list have different descriptions in every language', () => {
    for (const lang of SITE_LANGS) {
      const s = stringsFor(lang)
      for (const text of [s.homeDescription, s.familyDescription]) {
        const own = [undefined, 2, 3].map((n) =>
          metaDescription(
            fill(text, { count: '1,134', name: 'N'.repeat(30) }),
            lang,
            n ? fill(s.pageOf, { n, total: 24 }) : undefined,
          ),
        )
        expect(new Set(own).size, `${lang}: ${own[1]}`).toBe(3)
      }
    }
  })
})

describe('the head audit', () => {
  const SITE = 'https://gladoffice.com'
  const page = (
    path: string,
    lang: string,
    description: string,
    more = '',
    change = (html: string) => html,
  ) => {
    const url = SITE + path
    const image = `${SITE}/og-image.png`
    const shared = { 'og:url': url, 'og:description': description, 'og:image': image }
    const own = {
      ...shared,
      'og:type': 'website',
      'og:site_name': 'GladOffice',
      'og:locale': lang === 'de' ? 'de_DE' : 'en_US',
      'og:title': 'Page',
      'og:image:alt': 'Picture',
      'og:image:width': '1200',
      'og:image:height': '630',
      'twitter:card': 'summary_large_image',
      'twitter:title': 'Page',
      'twitter:description': description,
      'twitter:image': image,
      description,
    }
    const metas = Object.entries(own).map(([k, v]) => `<meta property="${k}" content="${v}">`)
    const en = SITE + path.replace('/de/', '/')
    const html = `<html lang="${lang}"><head><title>Page ${path}</title>${metas.join('')}
<link rel="canonical" href="${url}"><link rel="alternate" hreflang="en" href="${en}">
<link rel="alternate" hreflang="de" href="${en.replace(SITE, `${SITE}/de`)}"><link rel="alternate" hreflang="x-default" href="${en}">
</head><body><h1>Page</h1>${more}</body></html>`
    return readPage(path, change(html))
  }
  const graph = (url: string, inLanguage: string) =>
    `<script type="application/ld+json">${JSON.stringify([
      { '@context': 'https://schema.org', '@type': 'TechArticle', url: SITE + url, inLanguage },
    ]).slice(1, -1)}</script>`
  const audit = (pages: ReturnType<typeof page>[], locs = pages.map((p) => SITE + p.path)) =>
    siteErrors({
      pages,
      sitemaps: { 'sitemap-x.xml': locs },
      follow: (path) => (path === '/old' ? 'redirects' : undefined),
    }).map(([check, path]) => `${check} ${path}`)
  const english = page('/a', 'en', 'An English description that is long enough.')
  const german = 'Eine deutsche Beschreibung, die lang genug ist.'

  it('finds nothing on sound pages', () => {
    expect(audit([english, page('/de/a', 'de', german)])).toEqual([])
  })
  it('finds a copied description, a second heading, a moved link, a false claim and a page in no sitemap', () => {
    const wrong = page(
      '/de/a',
      'de',
      english.meta.description![0]!,
      `<h1>Two</h1><a href="/old">x</a><script type="application/ld+json">
{"@context":"https://schema.org","url":"${SITE}/de/a","aggregateRating":{}}</script>`,
    )
    expect(audit([english, wrong], [`${SITE}/a`]).sort()).toEqual([
      'JSON-LD /de/a',
      'internal links /de/a',
      'language /de/a',
      'one h1 /de/a',
      'sitemap /de/a',
    ])
  })
  it('finds a page without its language list, its JSON-LD, its locale or its picture', () => {
    const text = 'An English description that is long enough.'
    const checks = (more: string, change?: (html: string) => string, path = '/docs/a') =>
      pageErrors(page(path, path.startsWith('/de/') ? 'de' : 'en', text, more, change)).map(
        ([check]) => check,
      )
    const own = graph('/docs/a', 'en')
    expect(checks(own)).toEqual([])
    expect(checks(own, (html) => html.replace(/<link rel="alternate"[^>]*>/g, ''))).toEqual([
      'hreflang',
    ])
    expect(checks('')).toEqual(['JSON-LD'])
    expect(checks(graph('/docs/b', 'en'))).toEqual(['JSON-LD'])
    expect(checks(graph('/docs/a', 'fr'))).toEqual(['JSON-LD'])
    expect(checks(own, (html) => html.replace('en_US', 'de_DE'))).toEqual(['sharing data'])
    expect(checks(own, (html) => html.replaceAll('og-image', 'og-imag'))).toEqual(['sharing data'])
    // only Help has pages in English under another language's bar, and they are checked too
    const english = (html: string) =>
      html
        .replace(/(rel="canonical" href="[^"]*)\/de\//, '$1/')
        .replace(/(og:url" content="[^"]*)\/de\//, '$1/')
        .replace('de_DE', 'en_US')
        .replace(/<link rel="alternate"[^>]*>/g, '')
    expect(checks(graph('/help/a', 'en'), english, '/de/help/a')).toEqual([])
    expect(checks('', english, '/de/help/a')).toEqual(['JSON-LD'])
    expect(checks(graph('/styles/a', 'en'), english, '/de/styles/a')).toContain('canonical')
  })
  it('reads an entity once', () => {
    expect(readPage('/a', '<title>&#38;lt;&nbsp;b</title></head>').titles).toEqual(['&lt;\u00a0b'])
  })
})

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
