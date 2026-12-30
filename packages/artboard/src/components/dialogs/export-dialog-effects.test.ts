// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What the Export dialog's options do to the file written (docs/spec/editors.md, Design,
// Exports; docs/spec/conversions.md): Transparent background, the current page or scene
// against all, HTML's Export as and Exact layout, and Report on GitHub after a failure.
// The pictures and HTML themselves are read back in e2e/web/artboard-export.nightly.spec.ts.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { unzipSync } from 'fflate'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument, Page } from '../../types'
import { createDocument, createPage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import ExportDialog from './ExportDialog.svelte'

const saved = vi.hoisted(() => ({
  files: [] as { blob: Blob; name: string }[],
  fail: null as Error | null,
  /** what the tab says it is doing, first to last */
  busy: [] as (string | null)[],
}))
vi.mock('../config', () => ({
  getEditorConfig: () => ({
    saveExport: async (blob: Blob, name: string) => {
      if (saved.fail) throw saved.fail
      saved.files.push({ blob, name })
      return true
    },
    onBusy: (message: string) => {
      saved.busy.push(message)
      return () => void saved.busy.push(null)
    },
  }),
}))
// fonts are not what these tests are about
vi.mock('../overlays.svelte', async (original) => ({
  ...(await original<object>()),
  confirmExportFonts: async () => true,
  confirmReplacedFonts: async () => true,
}))
// jsdom draws no pictures: each page drawn is recorded with the background it was given
const drawn = vi.hoisted(
  () => [] as { background: Page['background']; id: string; type?: string }[],
)
vi.mock('../../export/rasterize', async (original) => ({
  ...(await original<object>()),
  rasterizePage: async (page: Page, _w: number, _h: number, opts: { format?: string }) => {
    drawn.push({ background: page.background, id: page.id, type: opts.format })
    return new Blob([`picture of ${page.id}`], { type: 'image/png' })
  },
}))
// the HTML writer: which kind and layout it was asked for
const html = vi.hoisted(() => [] as { kind: string; exact: boolean }[])
vi.mock('../../export/html/bundle', () => ({
  exportHtml: async (_doc: unknown, kind: string, opts: { exact: boolean }) => {
    html.push({ kind, exact: opts.exact })
    return new Blob(['<html></html>'], { type: 'text/html' })
  },
}))
const report = vi.hoisted(() => ({ copy: vi.fn() }))
vi.mock('@gladoffice/platform/error-report', () => ({
  canCopyEditorError: () => true,
  copyEditorError: report.copy,
}))

beforeAll(() => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve() }),
  })
})
beforeEach(() => {
  saved.files.length = 0
  saved.fail = null
  drawn.length = 0
  html.length = 0
  report.copy.mockClear()
})
afterEach(() => {
  ui.dialog = null
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

/** two pages, red and green; the editor on the second */
function twoPages(extra: Partial<ArtboardDocument> = {}) {
  const doc = createDocument({ width: 400, height: 300 })
  doc.name = 'Two'
  doc.pages = [createPage('#ff0000'), createPage('#00ff00')]
  editor.loadDoc({ ...doc, ...extra })
  editor.setPageIndex(1)
  return editor.doc
}

async function openDialog() {
  render(ExportDialog)
  ui.dialog = 'export'
  flushSync()
  await tick()
}
/** a control by its coverage id (docs/testing/coverage.md) */
const control = <T extends HTMLElement = HTMLButtonElement>(id: string) => {
  const found = document.querySelector<T>(`dialog [data-command="${id}"]`)
  if (!found) throw new Error(`no control ${id}`)
  return found
}
const click = async (id: string) => {
  await fireEvent.click(control(id))
  await tick()
}
const exportNow = async () => {
  await click('dialog.export.Export')
  await vi.waitFor(() => expect(ui.dialog).toBe(null))
}

it('the tab is busy while an export runs', async () => {
  twoPages()
  await openDialog()
  saved.busy.length = 0
  await exportNow()
  expect(saved.busy).toEqual(['Exporting…', null])
  // a failed one ends it too
  saved.fail = new Error('The disk is full')
  await openDialog()
  await click('dialog.export.Export')
  await vi.waitFor(() => expect(saved.busy).toEqual(['Exporting…', null, 'Exporting…', null]))
})

it('Transparent background writes the PNG without the page background', async () => {
  twoPages()
  await openDialog()
  await exportNow()
  await openDialog()
  await click('dialog.export.transparent')
  await exportNow()
  expect(drawn.map((d) => d.background)).toEqual(['#00ff00', 'transparent'])
  expect(saved.files.map((f) => f.name)).toEqual(['Two.png', 'Two.png'])
  // the document itself keeps its colours
  expect(editor.doc.pages.map((p) => p.background)).toEqual(['#ff0000', '#00ff00'])
})

it('Copy this page as an image copies it without its background when Transparent is on', async () => {
  twoPages()
  const written: Record<string, Promise<Blob>>[] = []
  vi.stubGlobal(
    'ClipboardItem',
    class {
      constructor(public items: Record<string, Promise<Blob>>) {
        written.push(items)
      }
    },
  )
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { write: async () => {} },
  })
  await openDialog()
  await click('dialog.export.transparent')
  await click('dialog.export-footer.Copy this page as an image')
  await vi.waitFor(() => expect(ui.dialog).toBe(null))
  expect(await (await written[0]!['image/png']!).text()).toBe(
    `picture of ${editor.doc.pages[1]!.id}`,
  )
  expect(drawn).toEqual([{ background: 'transparent', id: editor.doc.pages[1]!.id, type: 'png' }])
  // nothing was saved as a file
  expect(saved.files).toEqual([])
})

it('Current page writes the page in view alone, All writes every page in one ZIP', async () => {
  const doc = twoPages()
  await openDialog()
  expect(control('dialog.export.Current page').getAttribute('aria-pressed')).toBe('true')
  await exportNow()
  expect(drawn.map((d) => d.id)).toEqual([doc.pages[1]!.id])
  expect(saved.files[0]!.name).toBe('Two.png')

  drawn.length = 0
  await openDialog()
  await click('dialog.export.pages-all')
  await click('dialog.export.Current page')
  await exportNow()
  expect(drawn.map((d) => d.id)).toEqual([doc.pages[1]!.id])

  drawn.length = 0
  await openDialog()
  await click('dialog.export.pages-all')
  await exportNow()
  expect(drawn.map((d) => d.id)).toEqual(doc.pages.map((p) => p.id))
  const zip = saved.files.at(-1)!
  expect(zip.name).toBe('Two-png.zip')
  expect(Object.keys(unzipSync(new Uint8Array(await zip.blob.arrayBuffer())))).toHaveLength(2)
})

it('Current scene in a video writes the scene in view alone', async () => {
  const doc = twoPages({ kind: 'video' })
  await openDialog()
  // a video opens on its whole video; a picture of the current scene is one switch away
  await click('export.png')
  expect(control('dialog.export.pages-all').getAttribute('aria-pressed')).toBe('true')
  await click('dialog.export.Current scene')
  expect(control('dialog.export.Current scene').getAttribute('aria-pressed')).toBe('true')
  await exportNow()
  expect(drawn.map((d) => d.id)).toEqual([doc.pages[1]!.id])
  expect(saved.files.map((f) => f.name)).toEqual(['Two.png'])
})

it("HTML's Export as writes Slides, Website, App or Pages", async () => {
  twoPages()
  for (const [label, kind] of [
    ['Slides', 'deck'],
    ['Website', 'site'],
    ['App', 'app'],
    ['Pages', 'design'],
  ] as const) {
    await openDialog()
    await click('export.html')
    await click(`dialog.export-html.${label}`)
    expect(control(`dialog.export-html.${label}`).getAttribute('aria-pressed')).toBe('true')
    await exportNow()
    expect(html.at(-1)!.kind).toBe(kind)
    document.body.replaceChildren()
  }
  expect(html.map((h) => h.kind)).toEqual(['deck', 'site', 'app', 'design'])
})

it('Exact layout asks the HTML writer for the fixed layout', async () => {
  twoPages({ kind: 'site' })
  editor.doc.pages[0]!.autoLayout = { direction: 'vertical' } as never
  await openDialog()
  await click('export.html')
  await exportNow()
  await openDialog()
  await click('export.html')
  const box = control<HTMLInputElement>('dialog.export.exact-layout')
  await fireEvent.click(box)
  expect(box.checked).toBe(true)
  await exportNow()
  expect(html).toEqual([
    { kind: 'site', exact: false },
    { kind: 'site', exact: true },
  ])
})

it('Report on GitHub after a failed export reports that failure', async () => {
  twoPages()
  saved.fail = new Error('disk full')
  await openDialog()
  await click('dialog.export.Export')
  await vi.waitFor(() =>
    expect(document.querySelector('dialog')?.textContent).toContain('Export failed: disk full'),
  )
  expect(ui.dialog).toBe('export')
  await click('dialog.export-footer.Report on GitHub')
  expect(report.copy).toHaveBeenCalledWith(saved.fail)
})
