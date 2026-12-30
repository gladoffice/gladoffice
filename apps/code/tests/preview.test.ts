// SPDX-License-Identifier: Apache-2.0
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  markdownSource,
  parseDelimited,
  previewDocument,
  previewKindFor,
  printDocument,
  svgImageUrl,
} from '../src/preview'
import { syntaxFor } from '../src/languages'
import { loadMath } from '../src/math'
import { diagramBlocks, diagramBlocksIn } from '../src/diagrams'
import { MARKUP_LIMITS, lexMarkdownOffThread } from '@gladoffice/markdown-docx/off-thread'

// KaTeX's font files as the page fetches them (math.ts); here, a few bytes each
beforeAll(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(new Uint8Array([119, 79, 70, 50]))),
  )
})

describe('syntax and preview choice', () => {
  it('picks a syntax from the file name', () => {
    expect(syntaxFor('notes.md')).toBe('markdown')
    expect(syntaxFor('page.HTM')).toBe('html')
    expect(syntaxFor('logo.svg')).toBe('xml')
    expect(syntaxFor('app.tsx')).toBe('typescript')
    expect(syntaxFor('config.yml')).toBe('yaml')
    expect(syntaxFor('script.py')).toBe('python')
    expect(syntaxFor('README')).toBe('plain')
  })

  it('previews Markdown, HTML, SVG, CSV and TSV only', () => {
    expect(previewKindFor('a.markdown')).toBe('markdown')
    expect(previewKindFor('a.html')).toBe('html')
    expect(previewKindFor('a.svg')).toBe('svg')
    expect(previewKindFor('a.csv')).toBe('table')
    expect(previewKindFor('a.tsv')).toBe('table')
    expect(previewKindFor('a.json')).toBeNull()
    expect(previewKindFor('a.txt')).toBeNull()
  })
})

describe('previews', () => {
  it('leaves YAML front matter out of the rendered Markdown', () => {
    const page = previewDocument('markdown', '---\ntitle: Notes\ntags: [a]\n---\n\n# Body\n')
    expect(page).toContain('<h1>Body</h1>')
    expect(page).not.toContain('title: Notes')
    expect(page).not.toContain('<hr')
    // A rule later in the text is still a rule.
    expect(previewDocument('markdown', 'Text\n\n---\n\nMore')).toContain('<hr')
  })

  it('renders Markdown without scripts or remote requests', () => {
    const page = previewDocument(
      'markdown',
      '# Title\n\n<script>alert(1)</script><img src=x onerror=alert(1)>',
    )
    expect(page).toContain('<h1>Title</h1>')
    expect(page).not.toContain('<script>alert')
    expect(page).not.toContain('onerror')
    expect(page).toContain("default-src 'none'")
  })

  it('wraps HTML in a policy that forbids scripts and network', () => {
    const page = previewDocument('html', '<p>hi</p><script>parent.x = 1</script>')
    expect(page.indexOf('Content-Security-Policy')).toBeLessThan(page.indexOf('<p>hi</p>'))
    expect(page).toContain("script-src 'none'")
  })

  it('an HTML preview or print cannot navigate away with a meta refresh', () => {
    const httpEquiv = (page: string) =>
      [
        ...new DOMParser().parseFromString(page, 'text/html').querySelectorAll('meta[http-equiv]'),
      ].map((meta) => meta.getAttribute('http-equiv'))
    for (const meta of [
      '<meta http-equiv="refresh" content="0;url=https://example.com/">',
      '<META HTTP-EQUIV=Refresh CONTENT="0; URL=https://example.com/">',
      '<meta content="0;url=https://example.com/?a>b" http-equiv="refresh">',
      '<meta http-equiv="&#114;efresh" content="0;url=https://example.com/">',
      '<noscript><meta http-equiv="refresh" content="0;url=https://example.com/"></noscript>',
    ]) {
      const html = `<html><head>${meta}<title>T</title></head><body><p>hi</p></body></html>`
      for (const page of [previewDocument('html', html), printDocument('page.html', html)]) {
        expect(httpEquiv(page)).toEqual(['Content-Security-Policy'])
        expect(page).toContain('<p>hi</p>')
      }
    }
    // Ordinary markup and its attributes are kept.
    expect(previewDocument('html', '<p class="a" lang="fr">hi</p>')).toContain(
      '<p class="a" lang="fr">hi</p>',
    )
  })

  it('sanitises SVG into an image', () => {
    const url = svgImageUrl(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect onclick="x()" width="5" height="5"/></svg>',
    )
    const svg = decodeURIComponent(url.replace(/^data:image\/svg\+xml;charset=utf-8,/, ''))
    expect(url.startsWith('data:image/svg+xml')).toBe(true)
    expect(svg).toContain('<rect')
    expect(svg).not.toContain('script')
    expect(svg).not.toContain('onclick')
  })
})

describe('printing', () => {
  it('prints the rendered page for Markdown, HTML and SVG, and the text for anything else', () => {
    expect(printDocument('notes.md', '# Title')).toContain('<h1>Title</h1>')
    expect(printDocument('page.html', '<p>Hi</p>')).toContain('<p>Hi</p>')
    expect(printDocument('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>')).toContain(
      '<img src="data:image/svg+xml',
    )
    const code = printDocument('app.ts', 'if (a < b) x()')
    expect(code).toContain('<pre>if (a &lt; b) x()</pre>')
    expect(code).toContain('<title>app.ts</title>')
    // Nothing printed can run script or load from the network.
    for (const page of [code, printDocument('notes.md', '<script>x</script>')]) {
      expect(page).toContain("script-src 'none'")
      expect(page).not.toContain('<script>')
    }
  })
})

describe('CSV and TSV previews', () => {
  it('a CSV preview is a table, quoted fields kept whole', () => {
    expect(previewKindFor('data.csv')).toBe('table')
    expect(previewKindFor('data.TSV')).toBe('table')
    expect(parseDelimited('a,b\n"x, y","say ""hi"""\n1,"two\nlines"')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['1', 'two\nlines'],
    ])
    // semicolons when the first line has more of them; tabs for TSV
    expect(parseDelimited('a;b\r\n1,5;2\r\n')).toEqual([
      ['a', 'b'],
      ['1,5', '2'],
    ])
    // a separator in a quoted field is text, also after a line break in it
    expect(parseDelimited('"Doe; Ann; Bo",1\r\n')).toEqual([['Doe; Ann; Bo', '1']])
    expect(parseDelimited('"a\nb";"c";2,5\r\n')).toEqual([['a\nb', 'c', '2,5']])
    expect(parseDelimited('a\tb\n1\t2', true)).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
    const html = previewDocument('table', 'Name,Note\nAda,<b>hi</b>')
    expect(html).toContain('<th>Name</th>')
    expect(html).toContain('<td>&lt;b&gt;hi&lt;/b&gt;</td>')
    expect(html).toContain("script-src 'none'")
  })

  it('a wide CSV preview stops at the cell budget, not only at the row limit', () => {
    expect(parseDelimited('a,b,c\n1,2,3\n4,5,6\n7,8,9', false, Infinity, 7)).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
      ['4'],
    ])
    const row = Array.from({ length: 1000 }, (_, i) => `c${i}`).join(',')
    const wide = Array.from({ length: 1000 }, () => row).join('\n')
    const html = previewDocument('table', wide)
    expect(html.split('<td>').length - 1).toBeLessThanOrEqual(100_000)
    expect(html).toContain('<th>c999</th>')
  })

  it('printing a CSV prints every row, past the preview limits', () => {
    const row = (r: number) => Array.from({ length: 1000 }, (_, i) => `r${r}c${i}`).join(',')
    const text = Array.from({ length: 101 }, (_, r) => row(r)).join('\n')
    const html = printDocument('wide.csv', text)
    expect(html).toContain('<td>r100c999</td>')
    expect(html.split('<tr>').length - 1).toBe(101)
  })
})

describe('the Markdown preview off the page', () => {
  const text = [
    '---',
    'title: front matter',
    '---',
    '# Notes',
    '',
    'Some *text*, $x^2$ and a [link](https://example.com).',
    '',
    '$$',
    '\\int_0^1 x\\,dx',
    '$$',
    '',
    '- one',
    '- two',
    '',
    '```mermaid',
    'graph TD; A-->B',
    '```',
  ].join('\n')

  it('the preview of normal Markdown is the same from worker tokens', async () => {
    const tokens = await lexMarkdownOffThread(markdownSource(text))
    expect(previewDocument('markdown', text, { tokens })).toBe(previewDocument('markdown', text))
    const math = await loadMath()
    const withMath = await lexMarkdownOffThread(markdownSource(text), { math: true })
    expect(previewDocument('markdown', text, { math, tokens: withMath })).toBe(
      previewDocument('markdown', text, { math }),
    )
    expect(diagramBlocksIn(tokens)).toEqual(diagramBlocks(markdownSource(text)))
  })

  it('refuses a preview over the limits', async () => {
    await expect(
      lexMarkdownOffThread('x'.repeat(MARKUP_LIMITS.maxChars + 1)),
    ).rejects.toMatchObject({ reason: 'too-large' })
  })
})
