// SPDX-License-Identifier: Apache-2.0
// The Notebook viewer (docs/spec/viewers.md, Notebook).
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { PDFDocument } from 'pdf-lib'
import { afterEach, expect, test, vi } from 'vitest'
import { ansiHtml } from '../src/ansi'
import { mountEditor } from '../src/index'
import { parseNotebook } from '../src/nbformat'
import { notebookPdf } from '../src/pdf'
import { notebookPy } from '../src/py'
import { cellsHtml, loadTools } from '../src/render'

HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const notebook = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { language: 'python', name: 'python3' } },
  cells: [
    {
      cell_type: 'markdown',
      metadata: {},
      source: ['# Title\n', 'Some *text* <script>window.ran = 1</script>'],
    },
    {
      cell_type: 'code',
      execution_count: 1,
      metadata: {},
      source: 'import math\nprint(math.pi)',
      outputs: [{ output_type: 'stream', name: 'stdout', text: ['3.14159\n'] }],
    },
    {
      cell_type: 'code',
      execution_count: 2,
      metadata: {},
      source: 'plot()',
      outputs: [
        {
          output_type: 'display_data',
          metadata: {},
          data: { 'image/png': PNG, 'text/plain': '<Figure>' },
        },
        {
          output_type: 'display_data',
          metadata: {},
          data: {
            'application/javascript': 'window.ran = 2',
            'application/vnd.jupyter.widget-view+json': { model_id: 'x' },
            'text/plain': 'Widget',
          },
        },
        {
          output_type: 'execute_result',
          execution_count: 2,
          metadata: {},
          data: {
            'text/html':
              '<table><tr><td>1</td></tr></table><script>window.ran = 3</script><img src="https://x/p.png">',
            'text/plain': 'table',
          },
        },
      ],
    },
    {
      cell_type: 'code',
      execution_count: 3,
      metadata: {},
      source: 'int("x")',
      outputs: [
        {
          output_type: 'error',
          ename: 'ValueError',
          evalue: 'invalid literal',
          traceback: [
            '\u001b[0;31mValueError\u001b[0m: invalid <literal>',
            '\u001b[1;32mdone\u001b[0m',
          ],
        },
      ],
    },
  ],
}

const ipynb = (value: unknown, name = 'analysis.ipynb'): OfficeFile => ({
  id: 'n',
  name,
  bytes: new TextEncoder().encode(JSON.stringify(value)),
  mimeType: 'application/x-ipynb+json',
  lastModified: 1,
})

function context(file: OfficeFile): EditorContext {
  return {
    file,
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    onOpenFailed: vi.fn(),
  }
}

let container: HTMLElement
afterEach(() => container?.remove())

test('cells render in order with their execution counts', async () => {
  const parsed = parseNotebook(JSON.stringify(notebook))
  const html = await cellsHtml(parsed, await loadTools(parsed.language), 'view')
  const order = ['<h1>Title</h1>', 'In [1]:', '3.14159', 'In [2]:', 'Out[2]:', 'In [3]:']
  const at = order.map((piece) => html.indexOf(piece))
  expect(at.every((i) => i >= 0)).toBe(true)
  expect([...at].sort((a, b) => a - b)).toEqual(at)
  // the code is highlighted
  expect(html).toContain('<span class="tok-keyword">import</span>')
})

test("a Markdown cell keeps no class, id or style of its own on the app's page", async () => {
  const tools = await loadTools('python')
  const html = await tools.markdown(
    '<p class="gladoffice-dialog-primary" id="app-root" style="color:red">Click</p>',
  )
  expect(html).toBe('<p>Click</p>')
})

test('an attachment name with a stray % still opens', async () => {
  const tools = await loadTools('python')
  const html = await tools.markdown('![chart](attachment:50%.png) ![a b](attachment:a%20b.png)', {
    '50%.png': { 'image/png': PNG },
    'a b.png': { 'image/png': PNG },
  })
  expect(html.match(/src="data:image\/png;base64,/g)).toHaveLength(2)
})

test('nbformat 3 is upgraded on reading', () => {
  const parsed = parseNotebook(
    JSON.stringify({
      nbformat: 3,
      metadata: {},
      worksheets: [
        {
          cells: [
            { cell_type: 'heading', level: 2, source: 'Intro' },
            {
              cell_type: 'code',
              language: 'python',
              input: ['1 + 1'],
              prompt_number: 4,
              outputs: [
                { output_type: 'pyout', prompt_number: 4, text: ['2'], png: PNG },
                { output_type: 'stream', stream: 'stderr', text: 'warn' },
              ],
            },
          ],
        },
      ],
    }),
  )
  expect(parsed.language).toBe('python')
  expect(parsed.cells[0]).toMatchObject({ type: 'markdown', source: '## Intro' })
  expect(parsed.cells[1]).toMatchObject({ type: 'code', source: '1 + 1', executionCount: 4 })
  expect(parsed.cells[1]!.outputs).toEqual([
    { type: 'data', data: { 'text/plain': '2', 'image/png': PNG }, executionCount: 4 },
    { type: 'stream', name: 'stderr', text: 'warn' },
  ])
})

test('a picture output shows and a script output never runs', async () => {
  container = document.createElement('div')
  document.body.append(container)
  const handle = await mountEditor(container, context(ipynb(notebook)))
  const picture = container.querySelector<HTMLImageElement>('img.nb-picture')!
  expect(picture.getAttribute('src')).toBe(`data:image/png;base64,${PNG}`)
  expect(container.innerHTML).not.toContain('<script')
  expect(container.innerHTML).not.toContain('window.ran')
  expect((window as { ran?: number }).ran).toBeUndefined()
  // the JavaScript and widget output shows its plain text only
  expect(container.textContent).toContain('Widget')
  // HTML output: sanitized, in a frame on the content origin, never the app's, that loads
  // nothing from outside (docs/spec/architecture.md, Outside content)
  const frame = container.querySelector<HTMLIFrameElement>('iframe.nb-html')!
  expect(frame.getAttribute('sandbox')).not.toMatch(/allow-same-origin/)
  expect(frame.getAttribute('src')).toMatch(/^http:\/\/localhost:\d+\/show\.html$/)
  expect(frame.hasAttribute('srcdoc')).toBe(false)
  expect(frame.dataset.nbPage).toContain('<td>1</td>')
  expect(frame.dataset.nbPage).not.toMatch(/<script|https:\/\/x/)
  expect(handle.saveFormats!().map((f) => f.id)).toEqual(['html', 'pdf', 'py'])
  handle.dispose()
})

test('ANSI colours in an error become styled text', async () => {
  expect(ansiHtml('\u001b[0;31mValueError\u001b[0m: bad <x>')).toBe(
    '<span class="ansi-red">ValueError</span>: bad &lt;x&gt;',
  )
  expect(ansiHtml('\u001b[1;32mok\u001b[39m!\u001b[0m')).toBe(
    '<span class="ansi-green ansi-bold">ok</span><span class="ansi-bold">!</span>',
  )
  const parsed = parseNotebook(JSON.stringify(notebook))
  const html = await cellsHtml(parsed, await loadTools('python'), 'view')
  expect(html).toContain('<pre class="nb-text nb-error"><span class="ansi-red">ValueError</span>')
})

test('Save As PY joins the code with cell markers', () => {
  expect(notebookPy(parseNotebook(JSON.stringify(notebook)))).toBe(
    [
      '# %% [markdown]',
      '# # Title',
      '# Some *text* <script>window.ran = 1</script>',
      '',
      '# %%',
      'import math',
      'print(math.pi)',
      '',
      '# %%',
      'plot()',
      '',
      '# %%',
      'int("x")',
      '',
    ].join('\n'),
  )
})

test('Save As HTML is one page without outside references', async () => {
  container = document.createElement('div')
  const handle = await mountEditor(container, context(ipynb(notebook)))
  const saved = await handle.save({ format: 'html' })
  expect(saved.name).toBe('analysis.html')
  const page = new TextDecoder().decode(saved.bytes)
  expect(page.startsWith('<!doctype html>')).toBe(true)
  expect(page).toContain("default-src 'none'")
  expect(page).not.toMatch(/<script|<link|<iframe|src="(?!data:)/i)
  expect(page).not.toContain('https://x')
  expect(page).toContain(`src="data:image/png;base64,${PNG}"`)
  expect(page).toContain('<td>1</td>')
  expect(page.match(/<html/g)).toHaveLength(1)
  handle.dispose()
})

test('Save As PDF writes the cells', async () => {
  const parsed = parseNotebook(JSON.stringify(notebook))
  const bytes = await notebookPdf(parsed, 'analysis', await loadTools('python'), {
    standardFonts: true,
  })
  const pdf = await PDFDocument.load(bytes)
  expect(pdf.getPageCount()).toBe(1)
  expect(pdf.getTitle()).toBe('analysis')
})

test('a file that is not a notebook reports the failure', async () => {
  const ctx = context({ ...ipynb({}), bytes: new TextEncoder().encode('not json') })
  await expect(mountEditor(document.createElement('div'), ctx)).rejects.toThrow()
  expect(ctx.onOpenFailed).toHaveBeenCalledWith(
    'This file is not a Jupyter notebook that can be read',
    // not a browser limit (platform EditorContext.onOpenFailed)
    false,
  )
})
