// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Export dialog's page range (docs/spec/video.md, 4): a video exports whole.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument } from '../../types'
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import { ui } from '../uiState.svelte'
import ExportDialog from './ExportDialog.svelte'
import { lastToast } from '../../../dev/src/toasts'

const config = vi.hoisted(() => ({
  saveExport: vi.fn(async () => true),
  toPptx: undefined as import('../config').EditorConfig['toPptx'],
}))
const { saveExport } = config
/** the pages each writer was handed: [format, page ids, page indexes] */
const handed = vi.hoisted(() => [] as [string, string[], number[] | undefined][])
const ids = (doc: ArtboardDocument) => doc.pages.map((p) => p.id)
vi.mock('../config', () => ({ getEditorConfig: () => config }))
// the packers themselves are tested in export/html/{astro,hugo}.test.ts; the writers in their own tests
vi.mock('../../export/dialog-exports', async (original) => ({
  ...(await original<typeof import('../../export/dialog-exports')>()),
  projectExport: async (framework: string, _doc: ArtboardDocument, name: string) => ({
    blob: new Blob([], { type: 'application/zip' }),
    file: `${name}-${framework}.zip`,
  }),
  pagePicture: async (doc: ArtboardDocument, index: number) => {
    handed.push(['png', ids(doc), [index]])
    return new Blob()
  },
  pagesZip: async (
    doc: ArtboardDocument,
    name: string,
    _picture: unknown,
    _hooks: unknown,
    pages: number[],
  ) => {
    handed.push(['png', ids(doc), pages])
    return { blob: new Blob(), file: `${name}.zip` }
  },
  svgExport: async (doc: ArtboardDocument, name: string, pages: number[]) => {
    handed.push(['svg', ids(doc), pages])
    return { blob: new Blob(), file: `${name}.svg` }
  },
}))
vi.mock('../../export/pdf', () => ({
  exportPdf: async (
    doc: ArtboardDocument,
    o: { pageIndexes?: number[]; onPictureTexts?: (texts: string[]) => void },
  ) => {
    handed.push(['pdf', ids(doc), o.pageIndexes])
    o.onPictureTexts?.(['0', 'North'])
    return new Blob()
  },
}))
const notice = vi.hoisted(() => ({ answer: undefined as (() => Promise<string>) | undefined }))
vi.mock('@gladoffice/pdf-text/picture-notice', async (original) => {
  const { pictureNotice } = await original<typeof import('@gladoffice/pdf-text/picture-notice')>()
  return {
    pictureNotice: (...told: Parameters<typeof pictureNotice>) =>
      (notice.answer ?? (() => pictureNotice(...told)))(),
  }
})
vi.mock('../../export/handouts', () => ({
  exportHandouts: async (doc: ArtboardDocument, o: { pages?: number[] }) => {
    handed.push(['handouts', ids(doc), o.pages])
    return new Blob()
  },
}))
/** the video being made: its abort signal, and how to end it */
const running: { signal?: AbortSignal; finish?: () => void } = {}
vi.mock('../../export/video', () => ({
  VideoUnsupportedError: Error,
  exportVideo: (
    _doc: unknown,
    _opts: unknown,
    ctx: { signal: AbortSignal; onProgress: (d: number, t: number, r: boolean) => void },
  ) =>
    new Promise((resolve, reject) => {
      running.signal = ctx.signal
      ctx.onProgress(1, 10, false)
      ctx.signal.addEventListener('abort', () =>
        reject(new DOMException('Cancelled', 'AbortError')),
      )
      running.finish = () =>
        resolve({ blob: new Blob(), ext: 'mp4', notes: [], simplified: [], skipped: [] })
    }),
}))

afterEach(() => {
  config.toPptx = undefined
  ui.dialog = null
  document.body.replaceChildren()
})

const pagesChoice = async (kind: 'video' | undefined) => {
  const doc = createDocument({ width: 1920, height: 1080 })
  editor.loadDoc({
    ...doc,
    ...(kind ? { kind } : {}),
    pages: [doc.pages[0]!, createPage('#ffffff')],
  })
  render(ExportDialog)
  ui.dialog = 'export'
  flushSync()
  await fireEvent.click(document.querySelector('[title="Export as Video"]')!)
  await tick()
  const pressed = (label: RegExp) =>
    [...document.querySelectorAll('button')]
      .find((b) => label.test(b.textContent ?? ''))
      ?.getAttribute('aria-pressed')
  return { all: pressed(/^All \(2\)$/), current: pressed(/^Current (page|scene)$/) }
}

it('choosing Video in a video document picks all its scenes', async () => {
  expect(await pagesChoice('video')).toEqual({ all: 'true', current: 'false' })
})

it('a design exports its current page by default', async () => {
  expect(await pagesChoice(undefined)).toEqual({ all: 'false', current: 'true' })
})

const openOn = async (kind: 'site' | 'video' | undefined) => {
  const doc = createDocument({ name: 'Project', width: 1920, height: 1080 })
  if (kind === 'site')
    doc.pages[0]!.autoLayout = {
      direction: 'column',
      gap: 0,
      padding: { t: 0, r: 0, b: 0, l: 0 },
      align: 'start',
      justify: 'start',
    }
  editor.loadDoc({
    ...doc,
    ...(kind ? { kind } : {}),
    pages: [doc.pages[0]!, createPage('#ffffff')],
  })
  render(ExportDialog)
  ui.dialog = 'export'
  flushSync()
  await tick()
}
const text = () => document.querySelector('dialog')?.textContent ?? ''
const pressed = (label: RegExp) =>
  [...document.querySelectorAll('button')]
    .find((b) => label.test(b.textContent ?? ''))
    ?.getAttribute('aria-pressed')

it('a video document opens Export on Video with all its scenes', async () => {
  await openOn('video')
  expect(text()).toContain('Frame rate')
  expect(pressed(/^All \(2\)$/)).toBe('true')
})

it('a design still opens Export on PNG', async () => {
  await openOn(undefined)
  expect(text()).not.toContain('Frame rate')
  expect(text()).toContain('Quality')
})

it('Seconds per page is offered for a design but not in a video document', async () => {
  await openOn('video')
  expect(text()).not.toContain('Seconds per page')
  ui.dialog = null
  document.body.replaceChildren()
  await openOn(undefined)
  await fireEvent.click(document.querySelector('[title="Export as Video"]')!)
  await tick()
  expect(text()).toContain('Seconds per page')
})

it('the Export button sits in the dialog fixed footer', async () => {
  await openOn(undefined)
  const footer = document.querySelector('dialog .modal-footer')
  expect(footer?.querySelector('button')?.textContent?.trim()).toBe('Export')
  // the options scroll above it
  expect(document.querySelector('dialog .modal-body')?.textContent).toContain('PNG')
})

it('closing the dialog while a video exports does not cancel it', async () => {
  await openOn('video')
  await cancelsOnlyByCancel()
})

it('closing the dialog while slides become video clips does not cancel them', async () => {
  const toPptx = vi.fn()
  config.toPptx = toPptx
  const fade = {
    effect: 'fade',
    duration: 400,
    delay: 0,
    trigger: 'auto',
    order: 0,
    at: 300,
  } as const
  editor.loadDoc({
    ...createDocument({ width: 1920, height: 1080 }),
    kind: 'deck',
    pages: [
      {
        ...createPage('#ffffff'),
        timeline: { length: 1000, segments: [{ start: 0 }, { start: 500 }] },
        elements: [{ ...createShape({}), animation: fade }],
      },
    ],
  })
  render(ExportDialog)
  ui.dialog = 'export'
  flushSync()
  const choice = await vi.waitFor(() => {
    const box = document.querySelector<HTMLInputElement>('[data-testid="export-slide-clips"]')
    expect(box).not.toBeNull()
    return box!
  })
  await fireEvent.click(choice)
  await cancelsOnlyByCancel()
  expect(toPptx).not.toHaveBeenCalled()
})

/** export, try to close the dialog, then press the progress row's Cancel */
async function cancelsOnlyByCancel() {
  running.signal = undefined as AbortSignal | undefined
  const exportButton = document.querySelector<HTMLButtonElement>('dialog .modal-footer button')!
  await fireEvent.click(exportButton)
  const signal = await vi.waitFor(() => {
    expect(running.signal).toBeDefined()
    return running.signal!
  })
  expect(document.querySelector('[data-video-progress]')).not.toBeNull()
  // Escape (the dialog's cancel), the close button
  document.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }))
  await fireEvent.click(document.querySelector('dialog [data-close]')!)
  flushSync()
  expect(ui.dialog).toBe('export')
  expect(signal.aborted).toBe(false)
  // the progress row's Cancel stops it
  const cancel = [...document.querySelectorAll('[data-video-progress] button')].find(
    (b) => b.textContent?.trim() === 'Cancel',
  )!
  await fireEvent.click(cancel)
  expect(signal.aborted).toBe(true)
  // and says so
  await vi.waitFor(() => expect(lastToast()?.text).toBe('Export cancelled'))
}

it('a PDF says which words are in the page picture only', async () => {
  fontsLoaded()
  await openOn(undefined)
  await fireEvent.click(document.querySelector('[data-export-format="pdf"]')!)
  await tick()
  await fireEvent.click(document.querySelector('dialog .modal-footer button')!)
  await vi.waitFor(() =>
    expect(lastToast()?.text).toBe(
      'Exported. Search and copy do not find this text in the PDF, as it is part of the page image: "North", "0"',
    ),
  )
})

it('a PDF is saved before the words for its notice are asked for, and without them too', async () => {
  fontsLoaded()
  saveExport.mockClear()
  let savedFirst = false
  notice.answer = async () => {
    savedFirst = saveExport.mock.calls.length === 1
    throw new TypeError('Failed to fetch dynamically imported module')
  }
  await openOn(undefined)
  await fireEvent.click(document.querySelector('[data-export-format="pdf"]')!)
  await tick()
  await fireEvent.click(document.querySelector('dialog .modal-footer button')!)
  await vi.waitFor(() => expect(ui.dialog).toBeNull())
  notice.answer = undefined
  expect(savedFirst).toBe(true)
  expect(lastToast()?.text).toBe('Exported')
})

it('HyperFrames and Remotion sit under For developers at the end of the formats', async () => {
  await openOn('video')
  const titles = [...document.querySelectorAll<HTMLElement>('[data-export-format]')].map(
    (b) => b.dataset.exportFormat,
  )
  const dev = [
    ...document.querySelectorAll<HTMLElement>('[data-developer-formats] [data-export-format]'),
  ].map((b) => b.dataset.exportFormat)
  expect(dev).toEqual(['hyperframes', 'remotion'])
  expect(titles.slice(-2)).toEqual(['hyperframes', 'remotion'])
  expect(titles).toContain('png')
  expect(document.querySelector('[data-developer-formats]')?.textContent).toContain(
    'For developers',
  )
})

it.each([
  ['an Astro', 'astro'],
  ['a Hugo', 'hugo'],
])('a website exports %s project from For developers', async (_, framework) => {
  await openOn('site')
  const group = document.querySelector('[data-developer-formats]')!
  expect(group.textContent).toContain('For developers')
  const tiles = [...group.querySelectorAll<HTMLElement>('[data-export-format]')]
  expect(tiles.map((tile) => tile.dataset.exportFormat)).toEqual(['astro', 'hugo'])
  await fireEvent.click(document.querySelector('[data-export-format="html"]')!)
  expect(text()).toContain('Exact layout')
  await fireEvent.click(tiles.find((tile) => tile.dataset.exportFormat === framework)!)
  expect(text()).not.toContain('Exact layout')
  expect(text()).not.toContain('Quality')
  expect(pressed(/^All \(2\)$/)).toBeUndefined()
  await fireEvent.click(document.querySelector('dialog .modal-footer button')!)
  await vi.waitFor(() => expect(ui.dialog).toBeNull())
  expect(saveExport).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'application/zip' }),
    `Project-${framework}.zip`,
  )
})

it('the Export dialog names the file as Save As names the document', async () => {
  await openOn('site')
  ui.dialog = null
  flushSync()
  // still untitled: the first page's title, as the first save suggests
  editor.mapDocument((doc) => {
    doc.name = editor.untitledName
    doc.pages[0]!.elements = [createText({ text: 'Smoke text one', fontSize: 60 })]
  })
  ui.dialog = 'export'
  flushSync()
  await tick()
  await fireEvent.click(document.querySelector('[data-export-format="astro"]')!)
  await fireEvent.click(document.querySelector('dialog .modal-footer button')!)
  await vi.waitFor(() => expect(ui.dialog).toBeNull())
  expect(saveExport).toHaveBeenLastCalledWith(expect.anything(), 'Smoke text one-astro.zip')
})

it('the HTML export of a website lists pictures without alt text and still exports', async () => {
  await openOn('site')
  ui.dialog = null
  flushSync()
  editor.mapDocument((doc) => {
    doc.pages[0]!.name = 'Home'
    doc.pages[0]!.elements = [
      createImage({ name: 'Harbour photo' }),
      createImage({ alt: '' }),
      createImage({ alt: 'Boats at dawn' }),
    ]
  })
  ui.dialog = 'export'
  flushSync()
  await tick()
  const notice = () => document.querySelector('[data-export-missing-alt]')?.textContent?.trim()
  // a picture format describes no picture
  await fireEvent.click(document.querySelector('[data-export-format="png"]')!)
  expect(notice()).toBeUndefined()
  await fireEvent.click(document.querySelector('[data-export-format="html"]')!)
  expect(notice()).toBe('Pictures without alt text: Home: Harbour photo')
  await fireEvent.click(document.querySelector('[data-export-format="astro"]')!)
  expect(notice()).toBe('Pictures without alt text: Home: Harbour photo')
  // a notice, never blocking: Export runs (the Astro packer is mocked above)
  await fireEvent.click(document.querySelector('dialog .modal-footer button')!)
  await vi.waitFor(() => expect(ui.dialog).toBeNull())
  expect(saveExport).toHaveBeenLastCalledWith(expect.anything(), 'Project-astro.zip')
})

/** jsdom has no FontFaceSet: every font loaded */
const fontsLoaded = () =>
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve() }),
  })
/** Export as `format` with the Pages choice `range`; `hidden`: the hidden slides too */
const exportAs = async (format: string, range: RegExp | null, hidden = false) => {
  ui.dialog = 'export'
  flushSync()
  await tick()
  await fireEvent.click(document.querySelector(`[data-export-format="${format}"]`)!)
  const button = [...document.querySelectorAll('button')].find((b) =>
    range?.test(b.textContent ?? ''),
  )
  if (button) await fireEvent.click(button)
  if (hidden) await fireEvent.click(document.querySelector('[data-testid="export-hidden"]')!)
  await fireEvent.click(document.querySelector('dialog .modal-footer button')!)
  await vi.waitFor(() => expect(ui.dialog).toBeNull())
}

it('PowerPoint export names unembedded fonts alongside other losses', async () => {
  config.toPptx = async (_doc, left) => {
    left?.push('Test Sans')
    return { bytes: new Uint8Array(), skipped: 1 }
  }
  await openOn(undefined)
  await exportAs('pptx', null)
  expect(lastToast()?.text).toBe(
    'Exported. Not embedded, so other devices may show another font: Test Sans. 1 elements could not be exported to PowerPoint',
  )
})

it('every export leaves hidden slides out unless asked; the current page always goes out', async () => {
  fontsLoaded()
  const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
  const pages = [doc.pages[0]!, { ...createPage('#ffffff'), hidden: true }, createPage('#ffffff')]
  editor.loadDoc({ ...doc, kind: 'deck', pages })
  editor.pageIndex = 1
  render(ExportDialog)
  handed.length = 0
  await exportAs('png', /^Current page$/)
  await exportAs('png', /^All \(2\)$/)
  await exportAs('pdf', /^All \(2\)$/)
  await exportAs('svg', /^All \(2\)$/)
  await exportAs('handouts', null)
  await exportAs('pdf', /^All \(2\)$/, true)
  // the choice is for that export only
  await exportAs('handouts', null)
  expect(handed.map(([format, , indexes]) => [format, indexes])).toEqual([
    ['png', [1]],
    ['png', [0, 2]],
    ['pdf', [0, 2]],
    ['svg', [0, 2]],
    ['handouts', [0, 2]],
    ['pdf', [0, 1, 2]],
    ['handouts', [0, 2]],
  ])
  // a deck without hidden slides has no such switch
  ui.dialog = 'export'
  editor.loadDoc({ ...doc, kind: 'deck', pages: [doc.pages[0]!, createPage('#ffffff')] })
  flushSync()
  await tick()
  await fireEvent.click(document.querySelector('[data-export-format="pdf"]')!)
  expect(document.querySelector('[data-testid="export-hidden"]')).toBeNull()
}, 60_000)

it('PNG, PDF and SVG leave generated pages out, and Current page is the last designed one', async () => {
  fontsLoaded()
  await openOn('site')
  ui.dialog = null
  flushSync()
  editor.standard.setSwitches({ article: true, lists: true })
  await vi.waitFor(() => expect(editor.doc.pages.some((p) => p.generated)).toBe(true), {
    timeout: 20_000,
  })
  const designed = editor.doc.pages.filter((p) => !p.generated).map((p) => p.id)
  expect(designed).toHaveLength(2)
  // the editor shows a generated page
  editor.pageIndex = editor.doc.pages.length - 1
  handed.length = 0
  await exportAs('png', /^Current page$/)
  await exportAs('png', /^All \(2\)$/)
  await exportAs('pdf', /^All \(2\)$/)
  await exportAs('svg', /^Current page$/)
  expect(handed).toEqual([
    ['png', designed, [1]],
    ['png', designed, [0, 1]],
    ['pdf', designed, [0, 1]],
    ['svg', designed, [1]],
  ])
  // a website has no PowerPoint tile
  expect(document.querySelector('[data-export-format="pptx"]')).toBeNull()
}, 60_000)

it('the keyboard focus stays in the footer while a video is made and after Cancel', async () => {
  await openOn('video')
  const button = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('.modal-footer button')].find(
      (b) => b.textContent!.trim() === name,
    )
  const footer = document.querySelector('.modal-footer [role="group"]')
  button('Export')!.focus()
  await fireEvent.click(button('Export')!)
  await vi.waitFor(() => expect(button('Cancel')).toBeDefined())
  // on the footer, not on Cancel: Enter still held on Export must not press it
  expect(document.activeElement).toBe(footer)
  button('Cancel')!.focus()
  await fireEvent.click(button('Cancel')!)
  await vi.waitFor(() => expect(button('Export')?.disabled).toBe(false))
  expect(document.activeElement).toBe(footer)
  // a focus the user has put elsewhere meanwhile stays there
  await fireEvent.click(button('Export')!)
  await vi.waitFor(() => expect(button('Cancel')).toBeDefined())
  const close = document.querySelector<HTMLElement>('[data-close]')!
  close.focus()
  await fireEvent.click(button('Cancel')!)
  await vi.waitFor(() => expect(button('Export')?.disabled).toBe(false))
  expect(document.activeElement).toBe(close)
})

it('the chosen format says it is pressed', async () => {
  await openOn('video')
  const state = (id: string) =>
    document.querySelector(`[data-export-format="${id}"]`)!.getAttribute('aria-pressed')
  expect([state('video'), state('gif')]).toEqual(['true', 'false'])
})
