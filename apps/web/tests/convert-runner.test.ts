// SPDX-License-Identifier: Apache-2.0
import { unzipSync } from 'fflate'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { EditorKind, SaveFormat } from '@gladoffice/platform'
import type { ConversionTarget, targetsFor } from '@gladoffice/platform/conversions'
import { NewerFormatError } from '@gladoffice/platform/newer-format'

type ConversionChoice = ReturnType<typeof targetsFor>[number]

/** what happened, in order: the runner's painted progress, hosts opened and removed */
const events: string[] = []
// the shell's English words (its rune module needs the Svelte compiler)
vi.mock('../src/i18n/runtime.svelte', async () => {
  const { en } = await import('../src/i18n/en')
  return {
    currentLang: () => 'en',
    t: (key: keyof typeof en, params: Record<string, string> = {}) =>
      en[key].replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? ''),
  }
})
const nextPaint = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@gladoffice/platform/yield-to-main', () => ({ nextPaint }))

interface FakeHost {
  name: string
  kind: EditorKind
  pageEditor: boolean
  save: ReturnType<typeof vi.fn>
  exportAs: ReturnType<typeof vi.fn>
}
const hosts: FakeHost[] = []
/** how a fake editor answers; each test may change it */
let behaviour: {
  saveFormats: SaveFormat[]
  exportFormats: SaveFormat[]
  save?: (format: string) => Promise<unknown>
  exportAs?: (format: string) => Promise<unknown>
} = { saveFormats: [], exportFormats: [] }
const format = (id: string): SaveFormat => ({ id, extensions: [id], mimeType: 'x/y' })
const openHidden = vi.hoisted(() => vi.fn())
vi.mock('../src/hidden-editor', async (original) => ({
  ...(await original<typeof import('../src/hidden-editor')>()),
  openHidden,
}))
vi.mock('../src/page-editors', () => ({
  pageEditors: { audio: async () => ({ mountEditor: vi.fn() }) },
}))
const convertPictures = vi.hoisted(() => vi.fn())
vi.mock('@gladoffice/image-editor/batch', async (original) => ({
  ...(await original<typeof import('@gladoffice/image-editor/batch')>()),
  convertPictures,
  pictureReasons: async () => () => 'unreadable',
}))
vi.mock('@gladoffice/image-editor/loss-text', () => ({
  lossText: async (loses: string[]) => `not kept: ${loses}`,
}))
const pictureToPdf = vi.hoisted(() => vi.fn(async () => new TextEncoder().encode('%PDF-1.7')))
vi.mock('@gladoffice/pdf/picture-pdf', () => ({ pictureToPdf }))
const svgToPdf = vi.hoisted(() => vi.fn(async (): Promise<Uint8Array | null> => null))
vi.mock('@gladoffice/svg/io/batch-pdf', () => ({ svgToPdf }))

const { convertFiles, convertedOutput, noteList } = await import('../src/convert/runner')

const target = (over: Partial<ConversionTarget> & { id: string }): ConversionTarget => ({
  ext: over.id,
  via: 'export',
  ...over,
})
const job = (name: string, choice?: ConversionChoice) => ({
  file: new File([new Uint8Array([1, 2])], name),
  ...(choice ? { choice } : {}),
})
const docsPdf: ConversionChoice = { kind: 'docs', target: target({ id: 'pdf' }) }

// the deck makers bring the artboard's code, whose first transform on a loaded machine takes most
// of a test's time, and a rune module, their words
beforeAll(async () => {
  vi.stubGlobal('$state', (value: unknown) => value)
  await import('../src/convert/outline')
  vi.unstubAllGlobals()
}, 120_000)

afterEach(() => vi.unstubAllGlobals())

beforeEach(() => {
  events.length = 0
  hosts.length = 0
  vi.clearAllMocks()
  behaviour = { saveFormats: [], exportFormats: [format('pdf')] }
  nextPaint.mockImplementation(async () => void events.push('paint'))
  openHidden.mockImplementation(
    async (
      file: { name: string },
      kind: EditorKind,
      options: { pageEditor?: unknown; lang: string },
    ) => {
      events.push(`open ${file.name}`)
      const host: FakeHost = {
        name: file.name,
        kind,
        pageEditor: !!options.pageEditor,
        save: vi.fn(
          async (id: string) =>
            (await behaviour.save?.(id)) ?? {
              id: 'x',
              name: `out.${id}`,
              bytes: new Uint8Array([7]),
              mimeType: 'audio/mpeg',
              lastModified: 1,
            },
        ),
        exportAs: vi.fn(
          async (id: string) =>
            (await behaviour.exportAs?.(id)) ?? {
              id: 'x',
              name: `out.${id}`,
              bytes: new TextEncoder().encode(`${file.name}→${id}`),
              mimeType: 'application/pdf',
              lastModified: 1,
              notices: ['Some fonts could not be downloaded'],
            },
        ),
      }
      hosts.push(host)
      return {
        notes: ['an alert'],
        save: host.save,
        exportAs: host.exportAs,
        saveFormats: () => behaviour.saveFormats,
        exportFormats: async () => behaviour.exportFormats,
        dispose: async () => {
          await new Promise((wait) => setTimeout(wait, 5))
          events.push(`removed ${file.name}`)
        },
      }
    },
  )
})

it('files convert one at a time with "3 of 20" progress', async () => {
  const progress = vi.fn((current: number, total: number, name: string) =>
    events.push(`progress ${current} of ${total} ${name}`),
  )
  const jobs = Array.from({ length: 20 }, (_, i) => job(`f${i + 1}.docx`, docsPdf))
  const result = await convertFiles(jobs, { progress })
  expect(result.files).toHaveLength(20)
  expect(result.skipped).toEqual([])
  expect(progress).toHaveBeenCalledWith(3, 20, 'f3.docx')
  // the progress paints before that file is read
  const third = events.indexOf('progress 3 of 20 f3.docx')
  expect(events.slice(third, third + 3)).toEqual([
    'progress 3 of 20 f3.docx',
    'paint',
    'open f3.docx',
  ])
})

it('a file no kind opens is skipped with its reason', async () => {
  const result = await convertFiles([job('data.bin'), job('a.docx', docsPdf)])
  expect(result.skipped).toEqual([{ name: 'data.bin', reason: 'Cannot be converted' }])
  expect(result.files.map((file) => file.name)).toEqual(['a.pdf'])
  expect(openHidden).toHaveBeenCalledTimes(1)
})

it('Cancel stops after the current file and exports nothing', async () => {
  const cancel = new AbortController()
  let opened = 0
  const progress = () => {
    // Cancel pressed while the second file converts
    if (++opened === 2) queueMicrotask(() => cancel.abort())
  }
  const jobs = ['a', 'b', 'c', 'd'].map((stem) => job(`${stem}.docx`, docsPdf))
  const result = await convertFiles(jobs, { signal: cancel.signal, progress })
  expect(result.canceled).toBe(true)
  // the current file finished; no other started
  expect(openHidden).toHaveBeenCalledTimes(2)
  expect(events).toContain('removed b.docx')
})

it('a single result is exported as itself and several as converted.zip', async () => {
  expect(await convertedOutput([])).toBeNull()
  const single = await convertedOutput([
    { name: 'a.pdf', bytes: new Uint8Array([1]), mimeType: 'application/pdf' },
  ])
  expect(single).toMatchObject({ name: 'a.pdf', mimeType: 'application/pdf' })
  const csv = new TextEncoder().encode('a,b\r\n'.repeat(200))
  const zip = await convertedOutput([
    { name: 'a.pdf', bytes: new Uint8Array([1, 2, 3]), mimeType: 'application/pdf' },
    { name: 'b.csv', bytes: csv, mimeType: 'text/csv' },
  ])
  expect(zip).toMatchObject({ name: 'converted.zip', mimeType: 'application/zip' })
  const methods: Record<string, number> = {}
  const entries = unzipSync(zip!.bytes, {
    filter: (entry) => {
      methods[entry.name] = entry.compression
      return true
    },
  })
  expect(Object.keys(entries)).toEqual(['a.pdf', 'b.csv'])
  expect(entries['b.csv']).toEqual(csv)
  // already-compressed outputs are stored, others deflated
  expect(methods).toEqual({ 'a.pdf': 0, 'b.csv': 8 })
})

it('output names are unique', async () => {
  const result = await convertFiles([
    job('a.docx', docsPdf),
    job('A.doc', docsPdf),
    job('a.md', docsPdf),
  ])
  expect(result.files.map((file) => file.name)).toEqual(['a.pdf', 'A-2.pdf', 'a-3.pdf'])
})

it("each file's hidden host is removed before the next one opens", async () => {
  await convertFiles([job('a.docx', docsPdf), job('b.docx', docsPdf)])
  expect(events.filter((event) => !event.startsWith('paint'))).toEqual([
    'open a.docx',
    'removed a.docx',
    'open b.docx',
    'removed b.docx',
  ])
})

it('a Save As target calls save with agent and the chosen settings', async () => {
  behaviour.saveFormats = [format('mp3')]
  const choice = { kind: 'audio' as const, target: target({ id: 'mp3', via: 'save' }) }
  const result = await convertFiles([job('voice.wav', choice)], {
    settings: { bitrate: 128, quality: 80 },
  })
  expect(hosts[0]).toMatchObject({ kind: 'audio', pageEditor: true })
  expect(hosts[0]!.save).toHaveBeenCalledWith('mp3', { quality: 80, bitrate: 128 })
  expect(result.files[0]).toMatchObject({ name: 'voice.mp3', notes: ['an alert'] })
  // the editor no longer offers it: skipped with its reason
  behaviour.saveFormats = [format('wav')]
  expect((await convertFiles([job('voice.wav', choice)])).skipped).toEqual([
    { name: 'voice.wav', reason: 'MP3 is not offered for this file' },
  ])
})

it('an Export target calls exportAs', async () => {
  const choice = { kind: 'slides' as const, target: target({ id: 'pdf' }) }
  const result = await convertFiles([job('deck.pptx', choice)])
  expect(hosts[0]).toMatchObject({ kind: 'slides', pageEditor: false })
  expect(hosts[0]!.exportAs).toHaveBeenCalledWith('pdf')
  expect(hosts[0]!.save).not.toHaveBeenCalled()
  expect(result.files[0]).toMatchObject({
    name: 'deck.pdf',
    notes: ['an alert', 'Some fonts could not be downloaded'],
  })
  expect(new TextDecoder().decode(result.files[0]!.bytes)).toBe('deck.pptx→pdf')
})

it("the files' notes reach the page once each, with how many times they were given", async () => {
  const result = await convertFiles([job('a.pptx', docsPdf), job('b.pptx', docsPdf)])
  expect(result.notes).toEqual([
    { text: 'an alert', count: 2 },
    { text: 'Some fonts could not be downloaded', count: 2 },
  ])
  // no notes: an empty list
  expect(
    noteList([{ name: 'x.pdf', bytes: new Uint8Array(), mimeType: 'application/pdf' }]),
  ).toEqual([])
  // in the order first said; the same text twice in one file counts twice
  expect(
    noteList([
      { name: 'a.ogg', bytes: new Uint8Array(), mimeType: 'audio/ogg', notes: ['Opus', 'Opus'] },
      { name: 'b.webm', bytes: new Uint8Array(), mimeType: 'video/webm', notes: ['WebM'] },
      { name: 'c.ogg', bytes: new Uint8Array(), mimeType: 'audio/ogg', notes: ['Opus'] },
    ]),
  ).toEqual([
    { text: 'Opus', count: 3 },
    { text: 'WebM', count: 1 },
  ])
})

it('an Export target is asked for at once, whatever the export list says while opening', async () => {
  // an island's list may not have come yet: the export is not checked against it
  behaviour.exportFormats = []
  const result = await convertFiles([job('matrix.docx', docsPdf)])
  expect(hosts[0]!.exportAs).toHaveBeenCalledWith('pdf')
  expect(result.files.map((file) => file.name)).toEqual(['matrix.pdf'])
  // an export the editor does not offer comes back unsupported: skipped with that reason
  const { HiddenEditorError } = await import('../src/hidden-editor')
  openHidden.mockImplementationOnce(async () => ({
    notes: [],
    saveFormats: () => [],
    exportFormats: async () => [],
    exportAs: async () => {
      throw new HiddenEditorError('unsupported', 'This editor cannot do that yet.')
    },
    save: vi.fn(),
    dispose: async () => {},
  }))
  expect((await convertFiles([job('matrix.docx', docsPdf)])).skipped).toEqual([
    { name: 'matrix.docx', reason: 'PDF is not offered for this file' },
  ])
  // a Save As list not sent yet: the save is asked for anyway
  behaviour.saveFormats = []
  const csv = { kind: 'sheets' as const, target: target({ id: 'csv', via: 'save' }) }
  expect((await convertFiles([job('matrix.xlsx', csv)])).files[0]).toMatchObject({
    name: 'matrix.csv',
  })
})

it('pictures go to the picture batch with quality and resize', async () => {
  convertPictures.mockImplementation(async () => ({
    files: [{ name: 'ignored.webp', bytes: new Uint8Array([5]), mimeType: 'image/webp' }],
    skipped: [],
    canceled: false,
  }))
  const resize = { mode: 'fit' as const, width: 800, height: 600 }
  const choice = { kind: 'image' as const, target: target({ id: 'webp', via: 'picture-batch' }) }
  const result = await convertFiles([job('photo.png', choice)], {
    settings: { quality: 70, resize },
  })
  const [files, options] = convertPictures.mock.calls[0]!
  expect((files as File[]).map((file) => file.name)).toEqual(['photo.png'])
  expect(options).toMatchObject({ target: 'webp', quality: 70, resize })
  expect(result.files[0]).toMatchObject({ name: 'photo.webp', mimeType: 'image/webp' })
  expect(openHidden).not.toHaveBeenCalled()
  // a picture the batch cannot read is skipped with its reason
  convertPictures.mockResolvedValueOnce({
    files: [],
    skipped: [{ name: 'photo.png', reason: 'unreadable' }],
    canceled: false,
  })
  expect((await convertFiles([job('photo.png', choice)])).skipped).toEqual([
    { name: 'photo.png', reason: 'unreadable' },
  ])
})

it('an animation converted to a still picture says so', async () => {
  const choice = { kind: 'image' as const, target: target({ id: 'png', via: 'picture-batch' }) }
  convertPictures.mockResolvedValueOnce({
    files: [{ name: 'a.png', bytes: new Uint8Array(1), mimeType: 'image/png', animated: true }],
    skipped: [],
    canceled: false,
  })
  const { notes, skipped } = await convertFiles([job('a.gif', choice)])
  expect(skipped).toEqual([])
  expect(notes.map(({ text }) => text)).toEqual(['not kept: frames'])
})

it('pictures to PDF go to the PDF editor with the page size and margin', async () => {
  const choice = { kind: 'image' as const, target: target({ id: 'pdf', via: 'pictures-to-pdf' }) }
  const result = await convertFiles([job('scan.jpg', choice)], {
    settings: { pdf: { pageSize: 'a4', margin: 15 } },
  })
  expect(pictureToPdf).toHaveBeenCalledWith(expect.objectContaining({ name: 'scan.jpg' }), {
    pageSize: 'a4',
    margin: 15,
  })
  expect(result.files[0]).toMatchObject({ name: 'scan.pdf', mimeType: 'application/pdf' })
})

it('an SVG goes into the PDF as vectors, or as a picture with a note where they would differ', async () => {
  const choice = { kind: 'svg' as const, target: target({ id: 'pdf', via: 'pictures-to-pdf' }) }
  svgToPdf.mockResolvedValueOnce(new Uint8Array([7]))
  const paper = { pageSize: 'a4' as const, margin: 15 }
  const result = await convertFiles([job('a.svg', choice), job('b.svg', choice)], {
    settings: { pdf: paper },
  })
  expect(svgToPdf).toHaveBeenCalledWith(expect.any(String), 'a.svg', paper)
  expect(result.files[0]).toMatchObject({ name: 'a.pdf', bytes: new Uint8Array([7]) })
  expect(result.files[0]!.notes).toBeUndefined()
  expect(pictureToPdf).toHaveBeenCalledTimes(1)
  expect(result.files[1]!.notes).toEqual([expect.stringContaining('as a picture')])
})

it('a sheet becomes chart slides, a CSV as it is, a workbook through its CSV', async () => {
  const { readGlad } = await import('@gladoffice/artboard/export/glad-package')
  const choice = { kind: 'sheets' as const, target: target({ id: 'glad', via: 'outline-deck' }) }
  const csv = 'Town,People\nLyon,5\nNice,3'
  behaviour.save = async () => ({ bytes: new TextEncoder().encode(csv), mimeType: 'text/csv' })
  const result = await convertFiles([job('towns.xlsx', choice)])
  expect(hosts[0]!.save.mock.calls[0]![0]).toBe('csv')
  const deck = await readGlad(result.files[0]!.bytes)
  expect(deck.pages[1]!.elements.map((el) => el.type)).toEqual(['text', 'chart'])
})

it('a deck or a document becomes a website or a video, named for it', async () => {
  const { readGlad, writeGlad } = await import('@gladoffice/artboard/export/glad-package')
  const { outlineContent, outlineDeck } = await import('@gladoffice/artboard/agent/outline-content')
  const markdown = '# Plan\n\n## Why\n\n- one'
  const deck = await writeGlad(outlineDeck(outlineContent(markdown, 'plan')!))
  behaviour.exportFormats = [format('glad')]
  behaviour.exportAs = async () => ({ bytes: deck, mimeType: 'application/vnd.gladoffice' })
  const turned = (kind: 'slides' | 'docs', id: string) => ({
    kind,
    target: target({ id, file: 'glad', via: kind === 'docs' ? 'outline-deck' : 'deck-turn' }),
  })
  behaviour.save = async () => ({
    bytes: new TextEncoder().encode(markdown),
    mimeType: 'text/markdown',
  })
  const result = await convertFiles([
    job('talk.pptx', turned('slides', 'site')),
    job('plan.docx', turned('docs', 'video')),
  ])
  expect(result.files.map((file) => file.name)).toEqual(['talk-site.glad', 'plan-video.glad'])
  const kinds = await Promise.all(result.files.map(async (f) => (await readGlad(f.bytes)).kind))
  expect(kinds).toEqual(['site', 'video'])
})

it('a video becomes a presentation, and says what it leaves out', async () => {
  const { readGlad, writeGlad } = await import('@gladoffice/artboard/export/glad-package')
  const { outlineContent, outlineDeck } = await import('@gladoffice/artboard/agent/outline-content')
  const { deckTurn } = await import('@gladoffice/artboard/agent/deck-turn')
  const video = deckTurn(outlineDeck(outlineContent('# Plan\n\n## Why\n\n- one', 'plan')!), 'video')
  video.captions = { cues: [{ id: 'c', start: 0, end: 900, text: 'Hello' }] }
  const choice = {
    kind: 'design' as const,
    target: target({ id: 'deck', file: 'glad', via: 'deck-turn' }),
  }
  const film = {
    ...job('film.glad', choice),
    file: new File([(await writeGlad(video)) as BlobPart], 'film.glad'),
  }
  const result = await convertFiles([film])
  expect(result.files.map((file) => file.name)).toEqual(['film-deck.glad'])
  expect(result.notes.map(({ text }) => text)).toEqual([
    'Audio tracks, captions and the film look are not in the presentation',
  ])
  const deck = await readGlad(result.files[0]!.bytes)
  expect([deck.kind, deck.pages.length]).toEqual(['deck', video.pages.length])
})

it('a document becomes a presentation through its Markdown', async () => {
  const { readGlad } = await import('@gladoffice/artboard/export/glad-package')
  const choice = { kind: 'docs' as const, target: target({ id: 'glad', via: 'outline-deck' }) }
  const markdown = new TextEncoder().encode('# Plan\n\n## Why\n\n- one\n\n![x](x.png)')
  behaviour.save = async () => ({ bytes: markdown, mimeType: 'text/markdown' })
  const result = await convertFiles([job('plan.docx', choice)])
  expect(hosts[0]!.save.mock.calls[0]![0]).toBe('md')
  expect(result.files[0]!.name).toBe('plan.glad')
  // Docs' own notes stay beside it
  expect(result.notes.map(({ text }) => text)).toEqual([
    'an alert',
    'The pictures of the document are not on the slides',
  ])
  const deck = await readGlad(result.files[0]!.bytes)
  expect(deck.pages.map((page) => page.role)).toEqual(['title', 'content'])
})

it('a conversion that takes too long is skipped with that reason', async () => {
  const { HiddenEditorError } = await import('../src/hidden-editor')
  openHidden.mockRejectedValueOnce(new HiddenEditorError('timeout'))
  openHidden.mockRejectedValueOnce(new HiddenEditorError('failed', 'The file is damaged.'))
  openHidden.mockRejectedValueOnce(new HiddenEditorError('failed'))
  const result = await convertFiles(['a', 'b', 'c'].map((stem) => job(`${stem}.docx`, docsPdf)))
  expect(result.skipped.map((entry) => entry.reason)).toEqual([
    'The conversion took too long',
    'The file is damaged.',
    'This file could not be opened',
  ])
})

it("an engine's English words for a damaged or newer file give way to the page's own", async () => {
  const { HiddenEditorError } = await import('../src/hidden-editor')
  const said = {
    'a.pptx': 'zip: end of central directory not found',
    'b.pptx': 'pptx: missing ppt/presentation.xml',
    'c.xlsx': 'invalid Zip archive: Could not find EOCD',
    'd.xlsx': 'specified file not found in archive',
    'e.xls': 'Unable to read the workbook: Cannot detect file format',
    'f.glad': 'Not a valid .glad design file: not a GladOffice package',
    'g.glad': new NewerFormatError({ format: 'glad', fileSchema: 9, appSchema: 6 }).message,
    'h.pptx': 'zip: encrypted entries are not supported',
  }
  for (const message of Object.values(said))
    openHidden.mockRejectedValueOnce(new HiddenEditorError('failed', message))
  const result = await convertFiles(Object.keys(said).map((name) => job(name, docsPdf)))
  const damaged = (format: string) => `This file is damaged or is not in ${format} format`
  expect(result.skipped.map((entry) => entry.reason)).toEqual([
    damaged('PPTX'),
    damaged('PPTX'),
    damaged('XLSX'),
    damaged('XLSX'),
    damaged('XLS'),
    damaged('GLAD'),
    'This file was made with a newer version of GladOffice. Update GladOffice to open it.',
    said['h.pptx'],
  ])
})

it("an Export target passes the chosen settings and reports the export's progress", async () => {
  openHidden.mockImplementationOnce(async (file: { name: string }, kind: EditorKind) => {
    const host: FakeHost = {
      name: file.name,
      kind,
      pageEditor: false,
      save: vi.fn(),
      exportAs: vi.fn(async (id: string, onProgress?: (done: number, total?: number) => void) => {
        onProgress?.(1, 4)
        onProgress?.(4, 4)
        return { id: 'x', name: `out.${id}`, bytes: new Uint8Array([1]), mimeType: 'video/mp4' }
      }),
    }
    hosts.push(host)
    return {
      notes: [],
      ...host,
      saveFormats: () => [],
      exportFormats: async () => [],
      dispose: async () => {},
    }
  })
  const mp4 = {
    kind: 'slides' as const,
    target: target({ id: 'mp4', options: 'video', needs: 'video-encoder' }),
  }
  vi.stubGlobal('VideoEncoder', class {})
  const fileProgress = vi.fn()
  const result = await convertFiles([job('deck.pptx', mp4), job('b.docx', docsPdf)], {
    fileProgress,
    // a value that is not one of the choices takes the start value
    settings: { export: { video: { resolution: 720, fps: 24 }, gif: { width: 360 } } },
  })
  expect(hosts[0]!.exportAs).toHaveBeenCalledWith('mp4', fileProgress, {
    resolution: 720,
    fps: 30,
    videoQuality: 'high',
    perPage: 5,
  })
  expect(fileProgress.mock.calls).toEqual([
    [1, 4],
    [4, 4],
  ])
  // a target without an option group: no settings
  expect(hosts[1]!.exportAs).toHaveBeenCalledWith('pdf', fileProgress)
  expect(result.files.map((file) => file.name)).toEqual(['deck.mp4', 'b.pdf'])
  // a group nobody chose for: its start values
  const gif = { kind: 'svg' as const, target: target({ id: 'gif', options: 'gif' }) }
  await convertFiles([job('wave.svg', gif)])
  expect(hosts[2]!.exportAs).toHaveBeenCalledWith('gif', undefined, {
    width: 720,
    fps: 15,
    perPage: 5,
  })
})

it('an MP4 written as WebM is named .webm and keeps its notice', async () => {
  openHidden.mockImplementationOnce(async (file: { name: string }, kind: EditorKind) => {
    const host: FakeHost = {
      name: file.name,
      kind,
      pageEditor: false,
      save: vi.fn(),
      exportAs: vi.fn(async () => ({
        id: 'x',
        name: 'deck.webm',
        bytes: new Uint8Array([1]),
        mimeType: 'video/webm',
        notices: ['Exported. This browser cannot write MP4, so the video was saved as WebM.'],
      })),
    }
    hosts.push(host)
    return {
      notes: [],
      ...host,
      saveFormats: () => [],
      exportFormats: async () => [],
      dispose: async () => {},
    }
  })
  const mp4 = {
    kind: 'slides' as const,
    target: target({ id: 'mp4', options: 'video', needs: 'video-encoder' }),
  }
  vi.stubGlobal('VideoEncoder', class {})
  const result = await convertFiles([job('deck.pptx', mp4)])
  expect(result.files[0]).toMatchObject({
    name: 'deck.webm',
    mimeType: 'video/webm',
    notes: ['Exported. This browser cannot write MP4, so the video was saved as WebM.'],
  })
})

it('a video target is skipped where the browser has no video encoder', async () => {
  expect(typeof (globalThis as { VideoEncoder?: unknown }).VideoEncoder).toBe('undefined')
  const webm = {
    kind: 'svg' as const,
    target: target({ id: 'webm', options: 'video', needs: 'video-encoder' }),
  }
  const gif = { kind: 'svg' as const, target: target({ id: 'gif', options: 'gif' }) }
  const result = await convertFiles([job('wave.svg', webm), job('wave.svg', gif)])
  expect(result.skipped).toEqual([{ name: 'wave.svg', reason: 'This browser cannot write video' }])
  // skipped before its editor opened; GIF needs no encoder
  expect(openHidden).toHaveBeenCalledTimes(1)
  expect(result.files.map((file) => file.name)).toEqual(['wave.gif'])
})

it('a page-image zip keeps its .zip name', async () => {
  const zipOut = (id: string) => async () => ({
    id: 'x',
    name: `out.${id}`,
    bytes: new Uint8Array([0x50, 0x4b]),
    mimeType: 'application/zip',
  })
  openHidden.mockImplementation(async () => ({
    notes: [],
    saveFormats: () => [],
    exportFormats: async () => [],
    exportAs: zipOut('jpeg'),
    save: vi.fn(),
    dispose: async () => {},
  }))
  const jpg = {
    kind: 'pdf' as const,
    target: target({ id: 'jpeg', ext: 'jpg', options: 'images' }),
  }
  const result = await convertFiles([
    job('deck.pdf', jpg),
    job('deck.pdf', jpg),
    job('deck-jpg.pdf', jpg),
  ])
  expect(result.files.map((file) => file.name)).toEqual([
    'deck-jpg.zip',
    'deck-jpg-2.zip',
    'deck-jpg-jpg.zip',
  ])
})

it('a dotLottie keeps its own .lottie name', async () => {
  openHidden.mockImplementation(async () => ({
    notes: [],
    saveFormats: () => [],
    exportFormats: async () => [],
    exportAs: async () => ({
      id: 'x',
      name: 'loader.lottie',
      bytes: new Uint8Array([0x50, 0x4b]),
      mimeType: 'application/zip',
    }),
    save: vi.fn(),
    dispose: async () => {},
  }))
  const lottie = {
    kind: 'svg' as const,
    target: target({ id: 'dotlottie', ext: 'lottie' }),
  }
  const result = await convertFiles([job('loader.svg', lottie), job('loader.svg', lottie)])
  expect(result.files.map((file) => file.name)).toEqual(['loader.lottie', 'loader-2.lottie'])
})

it('Cancel during a long export disposes the host at once and exports nothing', async () => {
  const cancel = new AbortController()
  let given: AbortSignal | undefined
  openHidden.mockImplementationOnce(
    async (_file: unknown, _kind: unknown, options: { signal?: AbortSignal }) => {
      given = options.signal
      return {
        notes: [],
        saveFormats: () => [],
        exportFormats: async () => [],
        // the real host rejects a running export at once on abort
        exportAs: () =>
          new Promise((_resolve, reject) => {
            options.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            )
            queueMicrotask(() => cancel.abort())
          }),
        save: vi.fn(),
        dispose: async () => void events.push('disposed'),
      }
    },
  )
  const gif = { kind: 'slides' as const, target: target({ id: 'gif', options: 'gif' }) }
  const result = await convertFiles([job('deck.pptx', gif), job('b.docx', docsPdf)], {
    signal: cancel.signal,
  })
  expect(given).toBe(cancel.signal)
  expect(result).toMatchObject({ canceled: true, files: [], skipped: [] })
  expect(events).toContain('disposed')
  expect(openHidden).toHaveBeenCalledTimes(1)
})

/** the picture batch answering after `ms`, its one file named by the target */
function slowPictures(ms: (name: string) => number, running: { now: number; most: number }) {
  convertPictures.mockImplementation(async (files: File[], options: { target: string }) => {
    const name = files[0]!.name
    events.push(`picture ${name}`)
    running.most = Math.max(running.most, ++running.now)
    await new Promise((done) => setTimeout(done, ms(name)))
    running.now--
    if (name.startsWith('bad'))
      return { files: [], skipped: [{ name, reason: 'unreadable' }], canceled: false }
    return {
      files: [{ name: 'ignored', bytes: new Uint8Array([1]), mimeType: `image/${options.target}` }],
      skipped: [],
      canceled: false,
    }
  })
}
const toWebp = { kind: 'image' as const, target: target({ id: 'webp', via: 'picture-batch' }) }

it('pictures convert in parallel while hidden editors stay one at a time', async () => {
  const running = { now: 0, most: 0 }
  slowPictures(() => 15, running)
  const jobs = [
    job('a.docx', docsPdf),
    job('p1.png', toWebp),
    job('p2.png', toWebp),
    job('b.docx', docsPdf),
    job('p3.png', toWebp),
  ]
  const progress = vi.fn()
  const result = await convertFiles(jobs, { progress, concurrency: 2 })
  expect(running.most).toBe(2)
  // the hosts never overlap
  const hostEvents = events.filter((event) => /^(open|removed) /.test(event))
  expect(hostEvents).toEqual(['open a.docx', 'removed a.docx', 'open b.docx', 'removed b.docx'])
  // a picture runs beside the first host
  expect(events.indexOf('picture p1.png')).toBeLessThan(events.indexOf('removed a.docx'))
  // progress counts the files started: it only grows and ends at the total
  expect(progress.mock.calls.map(([current]) => current)).toEqual([1, 2, 3, 4, 5])
  // a picture that starts while a document converts keeps the document's name on the line
  expect(progress.mock.calls[1]).toEqual([2, 5, 'a.docx'])
  expect(result.files.map((file) => file.name)).toEqual([
    'a.pdf',
    'p1.webp',
    'p2.webp',
    'b.pdf',
    'p3.webp',
  ])
})

it('results and skipped files keep the input order in a parallel run', async () => {
  const running = { now: 0, most: 0 }
  // the first pictures take longest, so they finish last
  slowPictures((name) => 40 - Number(name.replace(/\D/g, '')) * 5, running)
  const jobs = [
    job('x1.png', toWebp),
    job('bad2.png', toWebp),
    job('x3.png', toWebp),
    job('data.bin'),
    job('x5.png', toWebp),
    job('x5.jpg', toWebp),
  ]
  const result = await convertFiles(jobs, { concurrency: 4 })
  expect(running.most).toBeGreaterThan(1)
  expect(result.files.map((file) => file.name)).toEqual([
    'x1.webp',
    'x3.webp',
    'x5.webp',
    'x5-2.webp',
  ])
  expect(result.skipped).toEqual([
    { name: 'bad2.png', reason: 'unreadable' },
    { name: 'data.bin', reason: 'Cannot be converted' },
  ])
})
