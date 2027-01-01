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
import { describe, expect, it, vi } from 'vitest'
import {
  buildBookHtml,
  buildStandaloneHtml,
  htmlExportFiles,
  resolveContent,
} from '../src/renderer/html-export'

function mount(html: string): HTMLElement {
  const root = document.createElement('div')
  root.className = 'doc-page ProseMirror'
  root.innerHTML = html
  document.body.appendChild(root)
  return root
}

it('Docs exports repeating rows as headers in HTML and EPUB', () => {
  const root = mount(
    '<table><tr data-repeat-header="1"><th colspan="2">Area</th></tr><tr data-repeat-header="1"><td>City</td><td>District</td></tr><tr data-repeat-header="0"><td>Oslo</td><td>West</td></tr></table>',
  )
  for (const html of [buildStandaloneHtml(root, { title: 'Places' }), buildBookHtml(root, {})]) {
    const page = new DOMParser().parseFromString(html, 'text/html')
    expect([...page.querySelectorAll('th')].map((cell) => cell.textContent)).toEqual([
      'Area',
      'City',
      'District',
    ])
    expect(page.querySelectorAll('td')).toHaveLength(2)
  }
  root.remove()
})

describe('buildStandaloneHtml', () => {
  it('keeps the emphasis marks of Chinese and Japanese text', () => {
    const root = mount(
      '<p>See <span style="text-emphasis-style: filled dot; text-emphasis-position: under right">重要</span></p>',
    )
    const html = buildStandaloneHtml(root, { title: 'Marks' })
    expect(html).toMatch(
      /text-emphasis-style:filled dot;text-emphasis-position:under right[^>]*>重要/,
    )
    root.remove()
  })
  it('what a crop cuts off a picture stays out of the HTML file and the book', () => {
    const whole = 'data:image/png;base64,V0hPTEU='
    const root = mount(
      `<p><img alt="Chart" src="${whole}" style="width:50px;object-view-box:inset(0.00% 50.00% 0.00% 25.00%)"></p>`,
    )
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,S0VQVA==',
    )
    const img = root.querySelector('img')!
    Object.defineProperties(img, { naturalWidth: { value: 400 }, naturalHeight: { value: 80 } })
    for (const html of [buildStandaloneHtml(root, { title: 'T' }), buildBookHtml(root, {})]) {
      expect(html).toContain('src="data:image/png;base64,S0VQVA=="')
      expect(html).not.toContain(whole)
    }
    expect(drawImage).toHaveBeenCalledWith(img, 100, 0, 100, 80, 0, 0, 100, 80)
    // a picture with a paragraph of its own lies larger behind a window
    img.setAttribute('style', 'position:absolute;left:-25px;top:0px;width:100px;height:20px')
    const window = document.createElement('span')
    window.className = 'doc-img-crop-viewport'
    const frame = document.createElement('span')
    frame.setAttribute('style', 'display:inline-block;width:50px;height:20px')
    img.replaceWith(frame)
    frame.append(window)
    window.append(img)
    drawImage.mockClear()
    const block = buildStandaloneHtml(root, { title: 'T' })
    expect(block).not.toContain(whole)
    expect(block).toMatch(/<img[^>]* width="50" height="20"[^>]*width:50px;height:20px/)
    expect(drawImage).toHaveBeenCalledWith(img, 100, 0, 200, 80, 0, 0, 200, 80)
    // one that cannot be cut is left out, not written whole
    drawImage.mockImplementation(() => {
      throw new Error('not decoded')
    })
    const without = buildStandaloneHtml(root, { title: 'T' })
    expect(without).toContain('alt="Chart"')
    expect(without).not.toContain('src=')
    vi.restoreAllMocks()
    root.remove()
  })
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
        '<p data-style="HTMLPreformatted">let a = 1</p><p data-style="SourceCode">  b()</p>' +
        '<p data-style="Caption">Figure 1</p><p data-style="Title">Doc</p>' +
        '<p>A <span data-style="HTMLCode">x()</span> <span data-style="Emphasis">e</span> ' +
        '<span data-style="Strong">s</span> <span data-style="BookTitle">Book</span> ' +
        '<span data-style="Custom">c</span></p><p data-style="Custom">Own</p>',
    )
    const styles = new Map([
      ['Zitat', { styleId: 'Zitat', name: 'Quote', type: 'paragraph' as const }],
      ['Custom', { styleId: 'Custom', name: 'Custom', type: 'paragraph' as const }],
      ['SourceCode', { styleId: 'SourceCode', name: 'Source Code', type: 'paragraph' as const }],
    ])
    const out = buildStandaloneHtml(root, { title: 'T', styles })
    expect(out).toMatch(/<h2[^>]*>Head<\/h2>/)
    expect(out).toContain('<blockquote>Said</blockquote><blockquote>Gesagt</blockquote>')
    expect(out).toContain('<pre><code>let a = 1</code></pre><pre><code>  b()</code></pre>')
    expect(out).toContain('<p class="caption">Figure 1</p><p class="title">Doc</p>')
    expect(out).toContain(
      '<p>A <code>x()</code> <em>e</em> <strong>s</strong> <cite>Book</cite> <span>c</span></p>',
    )
    expect(out).toContain('<p>Own</p>')
    // the user agent's own margins and faces never reach the export
    expect(out).toMatch(/blockquote,pre\{margin:0;padding:0\}/)
  })

  it('drops what the editor marks as its own and what the walk leaves out, unwraps comments and insertions', () => {
    const root = mount(
      '<p class="doc-p">Hello <span class="doc-comment">noted</span> ' +
        '<span class="doc-ins">added</span><span class="doc-del">gone</span>' +
        '<span class="ProseMirror-widget" data-not-exported>⚑</span></p>' +
        '<div class="ProseMirror-widget page-gap" data-not-exported>page 2</div>',
    )
    const leftOut = new Map<Node, string[]>([[root.querySelector('.doc-del')!, []]])
    const out = buildStandaloneHtml(root, { title: 'T', leftOut })
    expect(out).toContain('<p>Hello noted added</p>')
    expect(out).not.toContain('gone')
    expect(out).not.toContain('⚑')
    expect(out).not.toContain('page 2')
    expect(out).not.toMatch(/class="doc-/)
  })

  it('Toggle Field Codes exports the result, not the code', () => {
    const root = mount(
      '<p>Kept<span class="ProseMirror-widget doc-field-code" data-not-exported>CODE</span>' +
        '<span class="doc-field-result-hidden" style="display:none">result</span></p>',
    )
    expect(buildStandaloneHtml(root, { title: 'T' })).toContain('<p>Keptresult</p>')
  })

  it('a table of contents line keeps its text with a drawn leader, and no editor hint or author', () => {
    const root = mount(
      '<div class="doc-toc-line" title="Ctrl+Click"><span class="doc-toc-title">Intro</span>' +
        `<span class="doc-toc-dots">${'.'.repeat(220)}</span><span class="doc-toc-page">3</span></div>` +
        '<table><tbody><tr class="row-rev-ins" title="Ann"><td>new</td></tr></tbody></table>',
    )
    const out = buildStandaloneHtml(root, { title: 'T' })
    expect(out).toMatch(/Intro<\/span><span style="flex:1[^"]*dotted[^"]*"><\/span><span[^>]*>3</)
    expect(out).not.toMatch(/\.{3}|Ctrl|Ann/)
    expect(buildBookHtml(root, {})).toMatch(/Intro<\/span> <span[^>]*>3</)
  })

  it('the Original view exports the insertions it hides', () => {
    const root = mount('<p>A <span class="doc-ins">new</span></p>')
    root.classList.add('rev-display-original')
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = '.rev-display-original .doc-ins{display:none}'
    expect(buildStandaloneHtml(root, { title: 'T' })).toContain('<p>A new</p>')
    style.remove()
  })

  const note = (id: string, text: string, kind: 'footnote' | 'endnote' = 'footnote') => ({
    kind,
    id,
    label: kind === 'endnote' ? 'vii' : '7',
    text,
  })
  const mark = (kind: string, id: string, shown: string) =>
    `<sup class="doc-note-ref" data-note-ref="${id}" data-note-kind="${kind}">${shown}</sup>`

  it('lists the notes after the text, linked with their marks, which have the numbers of the list', () => {
    const root = mount(
      `<p>One${mark('footnote', '1', '*')}` +
        ` two${mark('endnote', '1', 'i')} again${mark('footnote', '1', '*')} lost${mark('footnote', '9', '3')}</p>`,
    )
    const notes = [note('1', 'First\n<second>'), note('1', 'The end', 'endnote')]
    const page = new DOMParser().parseFromString(
      buildStandaloneHtml(root, { title: 'T', notes }),
      'text/html',
    )
    const items = [...page.querySelectorAll('.doc > ol.notes > li')]
    expect(items.map((li) => li.textContent)).toEqual(['7. First<second>', 'vii. The end'])
    for (const item of items) {
      const back = item.querySelector('a')!.getAttribute('href')!.slice(1)
      expect(page.querySelectorAll(`[id="${back}"]`)).toHaveLength(1)
      expect(page.getElementById(back)!.querySelector('a')!.getAttribute('href')).toBe(
        `#${item.id}`,
      )
    }
    // a mark whose note the document does not have stays a plain number
    expect(page.querySelector('.doc > p')!.textContent).toBe('One7 twovii again7 lost3')
    expect(page.querySelectorAll('.doc > p a')).toHaveLength(3)
  })

  it('a mark drawn without its number, as in a caption, is written with it', () => {
    const root = mount(
      '<div>Figure 1<span data-note-ref="1" data-note-kind="footnote"></span> site</div>',
    )
    const out = buildBookHtml(root, { notes: [note('1', 'First')] })
    expect(out).toContain(
      'Figure 1<span id="ref-footnote-1"><a href="#note-footnote-1"><sup>7</sup></a></span> site',
    )
    expect(out).toContain('<a href="#ref-footnote-1">7</a>. First</li>')
  })

  it('a note mark in a link does not cut it, and links reach their bookmarks', () => {
    const root = mount(
      `<p><a href="#here">linked${mark('footnote', '1', '1')} tail</a></p>` +
        '<p data-idx="1" data-bookmarks="here there">Target</p>' +
        '<table data-idx="2"><tbody><tr><td>Cell</td></tr></tbody></table>',
    )
    const notes = [note('1', 'First')]
    const targets = new Map([
      ['1', ['here', '_Toc1']],
      ['2', ['_Ref2']],
    ])
    const out = buildStandaloneHtml(root, { title: 'T', notes, targets })
    expect(out).toMatch(/<span id="_Ref2"><\/span><table/)
    const page = new DOMParser().parseFromString(out, 'text/html')
    expect(page.querySelector('.doc a')!.textContent).toBe('linked7 tail')
    for (const name of ['ref-footnote-1', 'here', 'there', '_Toc1', '_Ref2'])
      expect(page.querySelectorAll(`[id="${name}"]`)).toHaveLength(1)
    expect(page.getElementById('here')!.parentElement!.textContent).toBe('Target')
  })

  it('a page reference has the number the layout computed', () => {
    const root = mount(
      '<p>Page <span class="doc-field-cached" data-not-exported style="display:none">3</span>' +
        '<span class="ProseMirror-widget doc-field-result">12</span></p>',
    )
    expect(buildStandaloneHtml(root, { title: 'T' })).toMatch(/Page <span[^>]*>12<\/span><\/p>/)
  })

  it('a numbered heading, drawn as a list item, is a heading element', () => {
    const root = mount(
      '<div class="doc-li" data-marker="1" role="heading" aria-level="1">Intro</div><div class="doc-li" data-marker="1.">Item</div>',
    )
    expect(buildBookHtml(root, {})).toMatch(/^<h1[^>]*>Intro<\/h1><div[^>]*>Item<\/div>$/)
  })

  it('a book keeps relative sizes and leaves face, line height and width to the reader', () => {
    const root = mount(
      '<h1 style="margin:0;font-size:30px;font-family:Arial;line-height:2;color:red;width:300px">Head</h1>' +
        '<p style="margin:0">Text <span style="direction:ltr;unicode-bidi:isolate">abc</span></p>',
    )
    root.style.fontSize = '20px'
    root.style.direction = 'rtl'
    const out = buildBookHtml(root, {})
    // top level, so that Heading 1 starts a chapter
    expect(out).toMatch(
      /^<h1 dir="rtl" style="[^"]*">Head<\/h1><p dir="rtl">Text <span dir="ltr">abc<\/span><\/p>$/,
    )
    expect(out).toContain('font-size:1.5em')
    expect(out).toContain('color:')
    expect(out).not.toMatch(/font-family|line-height|width|px/)
  })

  it('a book hangs a drawn list number at its width, and lays no vertical block on a page', () => {
    const root = mount(
      '<div><span style="display:inline-block;min-width:24px;margin-left:-24px">•</span>Item</div>' +
        '<p style="writing-mode:vertical-rl;transform:translate(9px, 9px);margin:-40px 8px 30px 0">縦</p>' +
        '<p style="margin:240px 0 0">Set far down</p>',
    )
    const [item, down, far] = new DOMParser().parseFromString(buildBookHtml(root, {}), 'text/html')
      .body.children
    expect(item!.firstElementChild!.getAttribute('style')).toContain('min-width:24px')
    expect(down!.getAttribute('style')).toBe('margin:0px 8px 0px 0px')
    expect(far!.getAttribute('style')).toContain('margin:96px 0px 0px 0px')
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

  it('says a chart once, by its alternative text, and keeps a decorative picture silent', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>12</text></svg>'
    const root = mount(
      `<div data-alt="Sales rise">${svg}${svg}</div><div data-decorative="1">${svg}</div>` +
        `<div>${svg}</div><p><img src="data:image/png;base64,AAAA" alt=""></p>`,
    )
    const page = new DOMParser().parseFromString(
      buildStandaloneHtml(root, { title: 'T' }),
      'text/html',
    )
    expect(
      [...page.querySelectorAll('svg')].map((each) =>
        ['role', 'aria-label', 'aria-hidden'].map((name) => each.getAttribute(name)),
      ),
    ).toEqual([
      ['img', 'Sales rise', null],
      [null, null, 'true'],
      [null, null, 'true'],
      [null, null, null],
    ])
    expect(page.querySelector('img')!.getAttribute('alt')).toBe('')
    root.remove()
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

it('a stop that hangs at a line of the page has its width in the page’s own lines elsewhere', () => {
  const stop = '<span class="doc-cjkshrink doc-cjkhang" style="letter-spacing:-16px">。</span>'
  const out = buildStandaloneHtml(mount(`<p>登记${stop}谢谢</p>`), { title: 'T' })
  expect(out).toContain('<p>登记。谢谢</p>')
})

it('a label the stylesheet marks as its own is not written, a list’s number is', () => {
  const computed = window.getComputedStyle.bind(window)
  const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
    if (!pseudo) return computed(el)
    // jsdom has no pseudo-elements: the rule's declarations on an element of their own
    const drawn = document.body.appendChild(document.createElement('span'))
    const label = el.getAttribute(pseudo === '::before' ? 'data-marker' : 'data-label')
    const own = computed(drawn)
    return new Proxy(own, {
      get: (style, key) => {
        if (key === 'content') return label ? `"${label}"` : 'none'
        if (key === 'getPropertyValue')
          return (name: string) =>
            name === '--not-exported'
              ? pseudo === '::after'
                ? '1'
                : ''
              : own.getPropertyValue(name)
        return Reflect.get(style, key)
      },
    })
  })
  const root = mount('<p data-marker="1." data-label="Page Break">Item</p>')
  const out = buildStandaloneHtml(root, { title: 'T' })
  spy.mockRestore()
  expect(out).toMatch(/<p><span[^>]*>1\.<\/span>Item<\/p>/)
  expect(out).not.toContain('Page Break')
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
