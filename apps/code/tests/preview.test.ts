// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { previewDocument, previewKindFor, printDocument, svgImageUrl } from '../src/preview'
import { syntaxFor } from '../src/languages'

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

  it('previews Markdown, HTML and SVG only', () => {
    expect(previewKindFor('a.markdown')).toBe('markdown')
    expect(previewKindFor('a.html')).toBe('html')
    expect(previewKindFor('a.svg')).toBe('svg')
    expect(previewKindFor('a.json')).toBeNull()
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
