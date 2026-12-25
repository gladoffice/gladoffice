// SPDX-License-Identifier: Apache-2.0
// The toolbar and status bar around the text: find, wrap, preview, syntax,
// cursor position, encoding and line endings.
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { EditorView } from '@codemirror/view'
import { EditorState } from '@codemirror/state'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { mountEditor } from '../src/index'
import { setEditorErrorHandler } from '@gladoffice/platform/error-report'
import { en, loadStrings, searchPhrases } from '../src/strings'
import { MARKUP_LIMITS } from '@gladoffice/markdown-docx/off-thread'

const save = vi.fn(async (file: OfficeFile) => file)
const alert = vi.fn(async (_message: string) => {})
let exportFile: ReturnType<typeof vi.fn<(file: OfficeFile) => Promise<boolean>>> = vi.fn(
  async (_file: OfficeFile) => true,
)
const context = (file?: OfficeFile): EditorContext => ({
  file,
  lang: 'en',
  platform: {
    files: { save },
    dialogs: { alert },
  } as unknown as EditorContext['platform'],
  onDirty: vi.fn(),
  onTitle: vi.fn(),
  request: vi.fn(),
  exportFile,
})
const file = (name: string, bytes: Uint8Array | string): OfficeFile => ({
  id: 'f1',
  name,
  bytes: typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes,
  mimeType: 'text/plain',
  lastModified: 1,
})

async function open(original?: OfficeFile) {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, context(original))
  const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
  const status = () => host.querySelector('.code-status')!.textContent!.replace(/\s+/g, ' ')
  // an icon button is named by its aria-label, a menu button by its text
  const button = (name: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('.code-toolbar button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name,
    )!
  // the syntax menu's button, named after the current syntax
  const syntaxButton = () => host.querySelector<HTMLButtonElement>('[data-code-syntax]')!
  return { host, handle, view, status, button, syntaxButton }
}

// jsdom lays nothing out when CodeMirror scrolls to a match.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect ??= () => new DOMRect()

afterEach(() => document.body.replaceChildren())

describe('Code & Text chrome', () => {
  it('shows the cursor position and follows it', async () => {
    const { view, status, handle } = await open(file('a.txt', 'one\ntwo\nthree'))
    expect(status()).toContain('Ln 1, Col 1')
    view.dispatch({ selection: { anchor: 6 } })
    flushSync()
    expect(status()).toContain('Ln 2, Col 3')
    handle.dispose()
  })

  it('cursor and File menu shortcuts follow a live language switch', async () => {
    const { host, status, handle } = await open(file('a.txt', 'one'))
    handle.setLang!('fr')
    // The dictionary's first fetch is a module import, which takes seconds on a loaded
    // machine; wait for it, so the waitFor below times only the editor's update.
    await loadStrings('fr')
    await vi.waitFor(() => expect(status()).toContain('L 1, col 1'))
    flushSync()
    expect(status()).toContain('L 1, col 1')
    host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    expect(host.querySelector('.gladoffice-file-menu-panel')!.textContent).toContain('Ctrl+Maj+S')
    handle.setLang!('de')
    await loadStrings('de')
    await vi.waitFor(() => expect(status()).toContain('Zeile 1, Spalte 1'))
    flushSync()
    expect(status()).toContain('Zeile 1, Spalte 1')
    expect(host.querySelector('.gladoffice-file-menu-panel')!.textContent).toContain('Strg+O')
    handle.dispose()
  }, 30_000)

  it('names the encoding, byte-order mark and line endings', async () => {
    const utf16 = await open(
      file('w.txt', new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x0d, 0x00, 0x0a, 0x00])),
    )
    expect(utf16.status()).toContain('UTF-16 LE BOM')
    expect(utf16.status()).toContain('CRLF')
    utf16.handle.dispose()
    const plain = await open(file('u.txt', 'a\nb'))
    expect(plain.status()).toContain('UTF-8')
    expect(plain.status()).not.toContain('BOM')
    expect(plain.status()).toContain('LF')
    plain.handle.dispose()
  })

  it('wrap is a pressed/unpressed toggle that wraps the text', async () => {
    const { host, button, handle } = await open(file('a.txt', 'x'))
    const wrap = button('Wrap lines')
    expect(wrap.getAttribute('aria-pressed')).toBe('false')
    wrap.click()
    flushSync()
    expect(wrap.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('.cm-content')!.classList.contains('cm-lineWrapping')).toBe(true)
    handle.dispose()
  })

  it('find opens the search panel', async () => {
    const source = 'red blue red'
    const { host, button, handle, view } = await open(file('a.txt', source))
    expect(host.querySelector('.cm-search')).toBeNull()
    button('Find').click()
    flushSync()
    const input = host.querySelector<HTMLInputElement>('.cm-search input[name="search"]')!
    input.focus()
    input.value = 'red'
    input.dispatchEvent(new Event('change', { bubbles: true }))
    const next = host.querySelector<HTMLButtonElement>('.cm-search button[name="next"]')!
    next.click()
    expect(view.state.selection.main).toMatchObject({ from: 0, to: 3 })
    next.click()
    expect(view.state.selection.main).toMatchObject({ from: 9, to: 12 })
    expect(view.state.doc.toString()).toBe(source)
    handle.dispose()
  })

  it('find and replace is literal unless it is a regular expression', async () => {
    const { host, button, handle, view } = await open(file('a.txt', 'a X b\\n c'))
    button('Find').click()
    flushSync()
    const set = (name: string, value: string | boolean) => {
      const input = host.querySelector<HTMLInputElement>(`.cm-search [name="${name}"]`)!
      if (typeof value === 'boolean') input.checked = value
      else input.value = value
      input.dispatchEvent(new Event('change', { bubbles: true }))
    }
    const all = () =>
      host.querySelector<HTMLButtonElement>('.cm-search button[name="replaceAll"]')!.click()
    set('search', 'X')
    set('replace', 'C:\\new\\table')
    all()
    expect(view.state.doc.toString()).toBe('a C:\\new\\table b\\n c')
    set('search', 'b\\n')
    set('replace', 'd')
    all()
    expect(view.state.doc.toString()).toBe('a C:\\new\\table d c')
    // a regular expression keeps its line ends and tabs
    set('re', true)
    set('search', ' d ')
    set('replace', '\\n')
    all()
    expect(view.state.doc.toString()).toBe('a C:\\new\\table\nc')
    handle.dispose()
  })

  it('Find takes a selection of several lines, also when it opens again', async () => {
    const { host, button, handle, view } = await open(file('a.txt', 'one\ntwo\nx\none\ntwo\n'))
    const input = (name: string) =>
      host.querySelector<HTMLInputElement>(`.cm-search [name="${name}"]`)!
    const replaceLines = (text: string) => {
      view.dispatch({ selection: { anchor: 0, head: 7 } })
      button('Find').click()
      flushSync()
      expect(input('search').value).toBe('one\\ntwo')
      input('replace').value = text
      input('replace').dispatchEvent(new Event('change', { bubbles: true }))
      host.querySelector<HTMLButtonElement>('.cm-search button[name="replaceAll"]')!.click()
    }
    replaceLines('C:\\new')
    expect(view.state.doc.toString()).toBe('C:\\new\nx\nC:\\new\n')
    host.querySelector<HTMLButtonElement>('.cm-search button[name="close"]')!.click()
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'one\ntwo\n' } })
    replaceLines('Z')
    expect(view.state.doc.toString()).toBe('Z\n')
    handle.dispose()
  })

  it('the search panel speaks the interface language', async () => {
    const { host, view, button, handle } = await open(file('a.txt', 'x'))
    button('Find').click()
    flushSync()
    const panel = host.querySelector('.cm-search')!
    // the dictionary's words, not CodeMirror's built-in lower-case English
    expect(panel.textContent).toContain('Match case')
    expect(panel.textContent).toContain('Replace all')
    expect(view.state.phrase('replaced $ matches', 3)).toBe('Replaced 3 matches')
    // every word CodeMirror's search and go-to-line panels ask for has a dictionary entry
    const source = readFileSync(
      fileURLToPath(import.meta.resolve('@codemirror/search')).replace(/[^/\\]+$/, 'index.js'),
      'utf8',
    )
    const asked = [...source.matchAll(/phrase\((?:view, )?"([^"]+)"/g)].map((m) => m[1])
    expect(asked.length).toBeGreaterThan(10)
    expect(asked.filter((p) => !(p! in searchPhrases(en)))).toEqual([])
    handle.dispose()
  })

  it('preview is a toggle only for previewable files', async () => {
    const md = await open(file('a.md', '# A'))
    const preview = md.button('Preview')
    expect(preview.getAttribute('aria-pressed')).toBe('true')
    expect(md.host.querySelector('.code-preview')).not.toBeNull()
    preview.click()
    flushSync()
    expect(md.host.querySelector('.code-preview')).toBeNull()
    md.handle.dispose()
    const txt = await open(file('a.txt', 'x'))
    expect(txt.button('Preview')).toBeUndefined()
    txt.handle.dispose()
  })

  it('an HTML file over the preview limit shows the too-large notice, not a frame', async () => {
    // a lower limit stands in for a 16 MiB page, which jsdom would take minutes to sanitise
    const limits = MARKUP_LIMITS as { maxChars: number }
    const maxChars = limits.maxChars
    limits.maxChars = 64
    try {
      for (const name of ['page.html', 'map.svg']) {
        const big = name.endsWith('svg') ? `<svg>${'<g/>'.repeat(20)}</svg>` : '<p>x</p>'.repeat(10)
        const { host, handle } = await open(file(name, big))
        flushSync()
        expect(host.querySelector('.code-preview-notice')?.textContent).toContain(
          'This file is too large to preview',
        )
        expect(host.querySelector('.code-preview iframe, .code-preview img')).toBeNull()
        handle.dispose()
      }
      const small = await open(file('page.html', '<p>x</p>'))
      flushSync()
      expect(small.host.querySelector('.code-preview iframe')).not.toBeNull()
      small.handle.dispose()
    } finally {
      limits.maxChars = maxChars
    }
  })

  it('the toolbar buttons are the shared icon buttons', async () => {
    const { host, button, handle } = await open(file('a.md', '# A'))
    for (const name of ['Find', 'Wrap lines', 'Check spelling', 'Preview']) {
      const tool = button(name)
      expect(tool.classList.contains('gladoffice-tool-button')).toBe(true)
      expect(tool.title.startsWith(name)).toBe(true)
      expect(tool.querySelector('svg')).not.toBeNull()
      expect(tool.textContent?.trim()).toBe('')
    }
    // the Outline and syntax menus are the shared menu bar's buttons
    expect(button('Outline').classList.contains('gladoffice-menubar-button')).toBe(true)
    expect(
      host.querySelector('[data-code-syntax]')!.classList.contains('gladoffice-menubar-button'),
    ).toBe(true)
    handle.dispose()
  })

  it('the syntax menu picks the syntax', async () => {
    const { host, status, syntaxButton, handle } = await open(file('notes', 'x'))
    expect(syntaxButton().textContent?.trim()).toBe('Plain text')
    expect(status()).toContain('Plain text')
    syntaxButton().click()
    flushSync()
    const menu = host.querySelector<HTMLElement>('.gladoffice-menu')!
    const rows = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')]
    // the check mark is its own span; the row's name is the text after it
    const name = (row: HTMLElement) => row.textContent!.replace('✓', '').trim()
    expect(name(rows[0]!)).toBe('Plain text')
    expect(rows[0]!.getAttribute('aria-checked')).toBe('true')
    rows.find((row) => name(row) === 'JSON')!.click()
    flushSync()
    expect(host.querySelector('.gladoffice-menu')).toBeNull()
    expect(status()).toContain('JSON')
    expect(syntaxButton().textContent?.trim()).toBe('JSON')
    handle.dispose()
    const md = await open(file('a.md', '# A'))
    expect(md.syntaxButton().textContent?.trim()).toBe('Markdown')
    md.handle.dispose()
  })

  it('File › Print prints from a sandboxed frame that cannot run script', async () => {
    const { host, handle } = await open(file('a.md', '# Printed'))
    host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    const item = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) =>
      b.textContent?.startsWith('Print…'),
    )!
    expect(item).toBeDefined()
    item.click()
    await vi.waitFor(() => expect(document.querySelector('iframe.code-print')).not.toBeNull())
    const frame = document.querySelector<HTMLIFrameElement>('iframe.code-print')!
    expect(frame.getAttribute('sandbox')).toBe('allow-modals allow-same-origin')
    expect(frame.srcdoc).toContain('<h1>Printed</h1>')
    handle.dispose()
  })

  it('closing one editor leaves the print frame of another in the same page', async () => {
    const printed = await open(file('a.md', '# Printed'))
    const other = await open(file('b.md', '# Other'))
    printed.host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    ;[...printed.host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find((b) => b.textContent?.startsWith('Print…'))!
      .click()
    await vi.waitFor(() => expect(document.querySelector('iframe.code-print')).not.toBeNull())
    other.handle.dispose()
    expect(document.querySelector('iframe.code-print')).not.toBeNull()
    printed.handle.dispose()
    expect(document.querySelector('iframe.code-print')).toBeNull()
  })

  it("the preview frame is on the content origin, never the app's", async () => {
    // docs/spec/architecture.md, Outside content: its page runs only its own script (its
    // policy), and the document's own CSP says script-src 'none'
    const { host, handle } = await open(file('a.md', '# A'))
    const frame = host.querySelector<HTMLIFrameElement>('.code-preview iframe')!
    expect(frame.getAttribute('sandbox')!.split(/\s+/)).not.toContain('allow-same-origin')
    expect(frame.getAttribute('src')).toMatch(/^http:\/\/localhost:\d+\/show\.html$/)
    expect(frame.hasAttribute('srcdoc')).toBe(false)
    handle.dispose()
  })

  /**
   * `exportFile` answering `answer`, and its first call: the conversion takes seconds when the
   * suites run in parallel, so the tests wait for the call itself, within the test's limit
   */
  function exportSpy(answer: (file: OfficeFile) => Promise<boolean>): Promise<OfficeFile> {
    return new Promise((called) => {
      exportFile = vi.fn(async (file: OfficeFile) => {
        called(file)
        return answer(file)
      })
    })
  }

  /** File › Export as Word… on a Markdown file */
  async function exportWord(name = 'report.md') {
    const md = await open(file(name, '# Report\n\n- one\n'))
    md.host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    const item = [...md.host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) =>
      b.textContent?.startsWith('Export as Word…'),
    )!
    item.click()
    return md
  }

  it('File › Export as Word hands a .docx of a Markdown file to the shell export', async () => {
    save.mockClear()
    const exported = exportSpy(async () => true)
    const md = await exportWord()
    const docx = await exported
    expect(exportFile).toHaveBeenCalledTimes(1)
    expect(docx.name).toBe('report.docx')
    expect(docx.mimeType).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    expect([...docx.bytes.subarray(0, 2)]).toEqual([0x50, 0x4b])
    // an export is not a save: no picker of the editor's own, no recent file
    expect(save).not.toHaveBeenCalled()
    md.handle.dispose()
    // plain text has no Word export
    const txt = await open(file('a.txt', 'x'))
    txt.host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    expect(txt.host.textContent).not.toContain('Export as Word')
    txt.handle.dispose()
  }, 30_000)

  // File › Export as EPUB hands an .epub of a Markdown file to the shell export
  it('Markdown exports as EPUB', async () => {
    save.mockClear()
    const exported = exportSpy(async () => true)
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
    const md = await open(file('book.md', `# One\n\nFirst.\n\n# Two\n\nSecond ![dot](${png}).\n`))
    md.host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    ;[...md.host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find((b) => b.textContent?.startsWith('Export as EPUB…'))!
      .click()
    const epub = await exported
    expect(exportFile).toHaveBeenCalledTimes(1)
    expect(epub.name).toBe('book.epub')
    expect(epub.mimeType).toBe('application/epub+zip')
    // a stored mimetype first, then a file per chapter
    const zip = new TextDecoder('latin1').decode(epub.bytes)
    expect(zip.slice(30, 58)).toBe('mimetypeapplication/epub+zip')
    expect(new Set(zip.match(/OEBPS\/chapter-\d+\.xhtml/g))).toEqual(
      new Set(['OEBPS/chapter-1.xhtml', 'OEBPS/chapter-2.xhtml']),
    )
    // the picture is inside the book
    expect(zip).toMatch(/OEBPS\/images\/\d+\.png/)
    // each chapter holds its own text, and the second one shows the picture
    const parts = unzipSync(epub.bytes)
    const one = strFromU8(parts['OEBPS/chapter-1.xhtml']!)
    const two = strFromU8(parts['OEBPS/chapter-2.xhtml']!)
    expect(one).toContain('First.')
    expect(one).not.toContain('Second')
    expect(two).toContain('Second')
    expect(two).toMatch(/<img[^>]+src="images\/\d+\.png"/)
    expect(save).not.toHaveBeenCalled()
    md.handle.dispose()
    // plain text has no EPUB export
    const txt = await open(file('a.txt', 'x'))
    txt.host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    expect(txt.host.textContent).not.toContain('Export as EPUB')
    txt.handle.dispose()
  }, 30_000)

  it('File › Export as Word cancelled at the destination is not an error', async () => {
    alert.mockClear()
    const exported = exportSpy(async () => false)
    const md = await exportWord()
    await exported
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(alert).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    md.handle.dispose()
  }, 30_000)

  it('a failed Word export shows its error with Report on GitHub', async () => {
    alert.mockClear()
    const handler = vi.fn()
    setEditorErrorHandler(handler)
    const failure = Object.assign(new Error('Disk full'), { stack: 'Error: Disk full\n    at w' })
    const exported = exportSpy(async () => {
      throw failure
    })
    try {
      const md = await exportWord()
      await exported
      const status = await vi.waitFor(() => {
        const shown = md.host.querySelector('.code-status [role="alert"]')
        expect(shown?.textContent).toContain('Disk full')
        return shown!
      })
      expect(alert).not.toHaveBeenCalled()
      const copy = [...status.querySelectorAll('button')].find(
        (b) => b.textContent === 'Report on GitHub',
      )!
      copy.click()
      expect(handler).toHaveBeenCalledWith({
        message: 'Disk full',
        stack: failure.stack,
        editor: 'code',
      })
      md.handle.dispose()
    } finally {
      setEditorErrorHandler(undefined)
    }
  }, 30_000)

  it('saving under a new name switches the preview and syntax to match', async () => {
    const { host, handle } = await open()
    expect(host.querySelector('.code-preview')).toBeNull()
    handle.saved?.({ ...file('notes.md', '# Notes'), id: 'n1' })
    flushSync()
    await vi.waitFor(() => expect(host.querySelector('.code-preview')).not.toBeNull())
    expect(host.querySelector('[data-code-syntax]')!.textContent?.trim()).toBe('Markdown')
    expect((await handle.save()).name).toBe('notes.md')
    handle.dispose()
  })

  it('spelling is off for code and can be turned on', async () => {
    const { host, button, handle } = await open(file('notes.txt', 'teh'))
    const content = host.querySelector('.cm-content')!
    expect(content.getAttribute('spellcheck')).toBe('false')
    const spelling = button('Check spelling')
    expect(spelling.getAttribute('aria-pressed')).toBe('false')
    spelling.click()
    flushSync()
    expect(spelling.getAttribute('aria-pressed')).toBe('true')
    expect(content.getAttribute('spellcheck')).toBe('true')
    handle.dispose()
  })

  it('a Markdown outline lists the headings and jumps to one', async () => {
    const { host, button, status, handle } = await open(
      file('doc.md', '# Title\n\ntext\n\n## Part two\n\nmore\n'),
    )
    button('Outline').click()
    flushSync()
    const entries = [
      ...host.querySelectorAll<HTMLButtonElement>('.gladoffice-menu [role="menuitem"]'),
    ]
    expect(entries.map((e) => e.textContent?.trim())).toEqual(['Title', 'Part two'])
    // indented by level
    expect(entries[1]!.style.paddingInlineStart).toBe('22px')
    entries[1]!.click()
    flushSync()
    expect(status()).toContain('Ln 5, Col 1')
    expect(host.querySelector('.gladoffice-menu')).toBeNull()
    handle.dispose()
    const txt = await open(file('a.txt', 'x'))
    expect(txt.button('Outline')).toBeUndefined()
    txt.handle.dispose()
  })

  it('a keystroke does not copy the document; the outline follows after the pause', async () => {
    const { host, view, button, handle } = await open(file('doc.md', '# One\n'))
    const slice = vi.spyOn(EditorState.prototype, 'sliceDoc')
    // CodeMirror's own extensions slice short ranges; a copy of the whole text has no range
    const wholeCopies = () => slice.mock.calls.filter((range) => range.length === 0).length
    try {
      view.dispatch({ changes: { from: 2, to: 5, insert: 'Two' } })
      view.dispatch({ changes: { from: 5, insert: 'x' } })
      flushSync()
      expect(wholeCopies()).toBe(0)
      await vi.waitFor(() => expect(wholeCopies()).toBe(1))
      flushSync()
      button('Outline').click()
      flushSync()
      const entries = [...host.querySelectorAll('.gladoffice-menu [role="menuitem"]')]
      expect(entries.map((e) => e.textContent?.trim())).toEqual(['Twox'])
      expect(new TextDecoder().decode((await handle.save()).bytes)).toBe('# Twox\n')
    } finally {
      slice.mockRestore()
      handle.dispose()
    }
  })

  it("the outline goes to a heading's own line in a mixed file", async () => {
    // mostly LF: the CRLF breaks are lines of the LF file too
    const { host, button, status, handle } = await open(
      file('doc.md', '# Title\r\n\r\ntext\n\n## Part two\n'),
    )
    button('Outline').click()
    flushSync()
    const entries = [
      ...host.querySelectorAll<HTMLButtonElement>('.gladoffice-menu [role="menuitem"]'),
    ]
    expect(entries.map((e) => e.textContent?.trim())).toEqual(['Title', 'Part two'])
    entries[1]!.click()
    flushSync()
    expect(status()).toContain('Ln 5, Col 1')
    handle.dispose()
  })

  it('a new document is UTF-8 plain text', async () => {
    const { status, handle } = await open()
    expect(status()).toContain('UTF-8')
    expect(status()).toContain('Plain text')
    handle.dispose()
  })
})

it('a print request targets only its Code editor and excludes hidden document content', async () => {
  const active = await open(file('active.txt', 'ACTIVE_DOCUMENT'))
  const hidden = await open(file('hidden.txt', 'PRIVATE_BACKGROUND_DOCUMENT'))
  hidden.host.hidden = true
  try {
    active.host.dispatchEvent(
      new CustomEvent('gladoffice-print-request', { cancelable: true, bubbles: true }),
    )
    await vi.waitFor(() => expect(document.querySelectorAll('iframe.code-print')).toHaveLength(1))
    const printed = document.querySelector<HTMLIFrameElement>('iframe.code-print')!
    expect(printed.srcdoc).toContain('ACTIVE_DOCUMENT')
    expect(printed.srcdoc).not.toContain('PRIVATE_BACKGROUND_DOCUMENT')
  } finally {
    active.handle.dispose()
    hidden.handle.dispose()
  }
})
