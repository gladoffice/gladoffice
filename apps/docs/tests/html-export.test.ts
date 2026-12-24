// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Standalone HTML export: editing chrome is dropped, review wrappers are
 * flattened to their accepted text, authored attributes survive, and the
 * output carries no app class names (jsdom resolves inline styles only, so
 * the cascade itself is exercised on the real app).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { dataUrlBytes, toBase64 } from '@gladoffice/platform/base64'
import { jpegMetadata, jpegOrientation } from '@gladoffice/ooxml-repair/jpeg'
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { buildStandaloneHtml, htmlExportFiles, resolveContent } from '../src/renderer/html-export'

function mount(html: string): HTMLElement {
  const root = document.createElement('div')
  root.className = 'doc-page ProseMirror'
  root.innerHTML = html
  document.body.appendChild(root)
  return root
}

describe('buildStandaloneHtml', () => {
  it("a photo's camera data stays out of the HTML file and the website folder", async () => {
    const photo = unzipSync(
      readFileSync(
        resolve(__dirname, '../../../packages/ooxml-repair/tests/fixtures/hidden-data.docx'),
      ),
    )['word/media/photo.jpg']!
    expect(jpegMetadata(photo)?.kinds).toContain('GPS')
    const root = mount(`<p><img src="data:image/jpeg;base64,${toBase64(photo)}"></p>`)
    for (const format of ['single', 'folder'] as const) {
      const files = await htmlExportFiles(buildStandaloneHtml(root, { title: 'T' }), '', format)
      const src = /<img[^>]*src="([^"]+)"/.exec(files.get('index.html') as string)![1]!
      const jpeg = format === 'single' ? dataUrlBytes(src) : (files.get(src) as Uint8Array)
      expect(jpegMetadata(jpeg)).toBeNull()
      expect(jpegOrientation(jpeg)).toBe(jpegOrientation(photo))
    }
  })
  it('Docs HTML formats carry CSS and SVG picture resources', async () => {
    const image =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
    const root = mount(
      `<p style="background-image:url('${image}')">Picture ground</p><svg xmlns="http://www.w3.org/2000/svg"><image href="${image}" width="1" height="1"/></svg>`,
    )
    for (const format of ['single', 'folder'] as const) {
      const files = await htmlExportFiles(
        buildStandaloneHtml(root, { title: 'Pictures' }),
        '',
        format,
      )
      const html = files.get('index.html') as string
      const output = new DOMParser().parseFromString(html, 'text/html')
      const href = output.querySelector('image')!.getAttribute('href')!
      expect(href).toMatch(format === 'single' ? /^data:image\/png;base64,/ : /^assets\//)
      expect(output.querySelector('p')!.getAttribute('style')).toContain(href)
      if (format === 'folder') expect(files.get(href)).toBeInstanceOf(Uint8Array)
    }
  })
  it('HTML export maps Word styles to blockquote, pre/code, em, strong and cite', () => {
    const root = mount(
      '<h2 data-style="Heading2">Head</h2>' +
        '<p data-style="Quote">Said</p><p data-style="Zitat">Gesagt</p>' +
        '<p data-style="HTMLPreformatted">let a = 1</p>' +
        '<p data-style="Caption">Figure 1</p><p data-style="Title">Doc</p>' +
        '<p>A <span data-style="HTMLCode">x()</span> <span data-style="Emphasis">e</span> ' +
        '<span data-style="Strong">s</span> <span data-style="BookTitle">Book</span> ' +
        '<span data-style="Custom">c</span></p><p data-style="Custom">Own</p>',
    )
    const styles = new Map([
      ['Zitat', { styleId: 'Zitat', name: 'Quote', type: 'paragraph' as const }],
      ['Custom', { styleId: 'Custom', name: 'Custom', type: 'paragraph' as const }],
    ])
    const out = buildStandaloneHtml(root, { title: 'T', styles })
    expect(out).toMatch(/<h2[^>]*>Head<\/h2>/)
    expect(out).toContain('<blockquote>Said</blockquote><blockquote>Gesagt</blockquote>')
    expect(out).toContain('<pre><code>let a = 1</code></pre>')
    expect(out).toContain('<p class="caption">Figure 1</p><p class="title">Doc</p>')
    expect(out).toContain(
      '<p>A <code>x()</code> <em>e</em> <strong>s</strong> <cite>Book</cite> <span>c</span></p>',
    )
    expect(out).toContain('<p>Own</p>')
    // the user agent's own margins and faces never reach the export
    expect(out).toMatch(/blockquote,pre\{margin:0;padding:0\}/)
  })

  it('drops widgets and tracked deletions, unwraps comments and insertions', () => {
    const root = mount(
      '<p class="doc-p">Hello <span class="doc-comment">noted</span> ' +
        '<span class="doc-ins">added</span><span class="doc-del">gone</span>' +
        '<span class="ProseMirror-widget">⚑</span></p>' +
        '<div class="page-gap">page 2</div>',
    )
    const out = buildStandaloneHtml(root, { title: 'T' })
    expect(out).toContain('<p>Hello noted added</p>')
    expect(out).not.toContain('gone')
    expect(out).not.toContain('⚑')
    expect(out).not.toContain('page 2')
    expect(out).not.toMatch(/class="doc-/)
  })

  it('keeps links, images, table spans and inline widths', () => {
    const root = mount(
      '<p><a href="https://x.test" class="doc-link">x</a>' +
        '<img src="data:image/png;base64,AAAA" alt="pic" style="width:120px;height:40px"></p>' +
        '<table class="doc-table"><tbody><tr><td colspan="2" style="width:200px">c</td></tr></tbody></table>',
    )
    const out = buildStandaloneHtml(root, { title: 'T', textWidthPx: 600 })
    expect(out).toMatch(/<a href="https:\/\/x.test"[^>]*>x<\/a>/)
    expect(out).toMatch(/<img src="data:image\/png;base64,AAAA" alt="pic" width="120" height="40"/)
    expect(out).toMatch(/<td colspan="2" style="[^"]*width:200px/)
    expect(out).toContain('max-width:600px')
    expect(out).toMatch(/^<!DOCTYPE html>/)
  })

  it('Docs HTML export opens an outside link in a new tab and keeps bookmarks in the page', () => {
    const root = mount(
      '<p><a href="https://x.test/a?b=1&amp;c=2" class="doc-link">web</a> ' +
        '<a href="HTTP://y.test" class="doc-link">caps</a> ' +
        '<a href="#intro" class="doc-link">bookmark</a> ' +
        '<a href="mailto:a@x.test" class="doc-link">mail</a></p>',
    )
    const out = buildStandaloneHtml(root, { title: 'T' })
    const links = [...new DOMParser().parseFromString(out, 'text/html').querySelectorAll('a')]
    const attrs = (a: HTMLAnchorElement) => [a.getAttribute('target'), a.getAttribute('rel')]
    expect(links.map(attrs)).toEqual([
      ['_blank', 'noopener noreferrer'],
      ['_blank', 'noopener noreferrer'],
      [null, null],
      [null, null],
    ])
    expect(out.match(/target=/g)).toHaveLength(2)
  })

  it('Docs HTML export writes a link the allowlist refuses without an href', () => {
    // the editor renders a refused target (relative path, file:, UNC) as a link without href
    const root = mount('<p><a class="doc-link" title="../report.pdf">report</a> end</p>')
    const out = buildStandaloneHtml(root, { title: 'T' })
    expect(out).toMatch(/<a[^>]*>report<\/a>/)
    expect(out).not.toContain('href=')
    expect(out).not.toContain('../report.pdf')
  })

  it('exports tab leaders as a border, not the on-screen glyph run', () => {
    const root = mount(
      '<p class="doc-p has-tab-stops">Intro<span class="doc-tab doc-tab-leader-dot" ' +
        'style="tab-size:400px">\t</span>5</p>',
    )
    const out = buildStandaloneHtml(root, { title: 'T' })
    expect(out).toMatch(/<span style="[^"]*border-bottom:1px dotted currentColor[^"]*">\t<\/span>5/)
    expect(out).not.toMatch(/\.{3}/)
  })

  it('escapes text and restores lifted screen-only classes', () => {
    const wrap = document.createElement('div')
    wrap.className = 'workspace page-dark'
    document.body.appendChild(wrap)
    const root = document.createElement('div')
    root.innerHTML = '<p>a &lt; b &amp; "c"</p>'
    wrap.appendChild(root)
    const out = buildStandaloneHtml(root, { title: 'A & B' })
    expect(out).toContain('<p>a &lt; b &amp; &quot;c&quot;</p>')
    expect(out).toContain('<title>A &amp; B</title>')
    expect(wrap.classList.contains('page-dark')).toBe(true)
  })
})

describe('resolveContent', () => {
  it('resolves strings, escapes, attr() and the ordered counter', () => {
    const el = document.createElement('p')
    el.setAttribute('data-marker', '(a)')
    expect(resolveContent('attr(data-marker) "\\00a0"', el)).toBe('(a) ')
    expect(resolveContent('"•"', el)).toBe('•')
    expect(resolveContent('none', el)).toBe('')
    const list = document.createElement('div')
    for (let i = 0; i < 3; i++) {
      const li = document.createElement('p')
      li.className = 'doc-li doc-li-ordered'
      list.appendChild(li)
    }
    expect(resolveContent('counter(doc-ol) "."', list.children[2])).toBe('3.')
  })

  it('emits the replacement character instead of throwing on out-of-range escapes', () => {
    const el = document.createElement('p')
    expect(resolveContent('"\\FFFFFF "', el)).toBe('�')
    expect(resolveContent('"\\110000 "', el)).toBe('�')
    expect(resolveContent('"\\D800 "', el)).toBe('�')
    expect(resolveContent('"\\41 "', el)).toBe('A')
  })
})
