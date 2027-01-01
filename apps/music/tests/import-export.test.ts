// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { parseMusicFile, serialize } from '@gladoffice/music-core'
import { starterScore } from '../src/starter'
import { mountEditor } from '../src/mount.svelte'
import { Player } from '../src/player.svelte'
import { MusicController } from '../src/controller.svelte'
import { en } from '../src/strings'
import { setEditorErrorHandler } from '@gladoffice/platform/error-report'

const converters = vi.hoisted(() => ({
  importMusicXml: vi.fn(),
  importMidi: vi.fn(),
  exportMusicXml: vi.fn(),
  exportMidi: vi.fn(),
  importAbc: vi.fn(),
  exportAbc: vi.fn(),
}))
vi.mock('@gladoffice/music-core', async (original) => ({
  ...(await original<typeof import('@gladoffice/music-core')>()),
  ...converters,
}))
const audio = vi.hoisted(() => ({
  MP3_EXPORT_ENABLED: true,
  audioExportFormats: vi.fn(async () => ['mp3', 'ogg', 'flac']),
  encodeAudio: vi.fn(
    async (
      _buffer?: unknown,
      _format?: unknown,
      _options?: { signal?: AbortSignal; progress?: (share: number) => void },
    ) => new Uint8Array([42]),
  ),
}))
vi.mock('../src/audio-encode', () => audio)
vi.mock('../src/audio-formats', () => audio)
const scoreExport = vi.hoisted(() => ({
  exportScore: vi.fn(async () => new Uint8Array([37])),
  scorePagePngs: vi.fn(async () => [new Uint8Array([137, 80, 78, 71])]),
}))
vi.mock('../src/score-export', () => scoreExport)
const wavModule = vi.hoisted(() => ({ encodeWav: vi.fn() }))
vi.mock('@gladoffice/music-core/wav', async (original) => {
  const real = await original<typeof import('@gladoffice/music-core/wav')>()
  wavModule.encodeWav.mockImplementation(real.encodeWav)
  return { ...real, encodeWav: wavModule.encodeWav }
})
const handles: EditorHandle[] = []
// a wait covers real work: the score draws in the frames an export waits for, and Vite transforms
// the importer on first use (4 s at load 30, where vi.waitFor gives up after 1 s by default)
const settle = <T>(check: () => T | Promise<T>) => vi.waitFor(check, { timeout: 30_000 })
afterEach(() => {
  handles.splice(0).forEach((handle) => handle.dispose())
  document.body.replaceChildren()
  vi.clearAllMocks()
})
const file = (name: string): OfficeFile => ({
  id: 'source',
  name,
  bytes: new Uint8Array([1, 2, 3]),
  mimeType: '',
  lastModified: 1,
})
function score() {
  const doc = starterScore('Imported')
  doc.sections[0]!.bars = doc.sections[0]!.bars.slice(0, 1)
  return doc
}
async function editor(input?: OfficeFile, newTab = true) {
  const host = document.body.appendChild(document.createElement('div'))
  const context: EditorContext = {
    file: input ?? { ...file('song.gladmusic'), bytes: serialize(score()) },
    lang: 'en',
    platform: {
      files: { open: vi.fn(async () => []) },
      dialogs: { alert: vi.fn(async () => {}) },
    } as unknown as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onBusy: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    ...(newTab ? { openNew: vi.fn() } : {}),
  }
  const handle = await mountEditor(host, context)
  handles.push(handle)
  flushSync()
  /** the File menu's items, those of File › Export with `submenu` */
  function items(submenu = false): HTMLButtonElement[] {
    host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    const list = () => [
      ...host.querySelectorAll<HTMLButtonElement>('[role=menuitem], [role=menuitemcheckbox]'),
    ]
    if (!submenu) return list()
    list()
      .find((button) => button.textContent?.trim() === 'Export')!
      .click()
    flushSync()
    return list()
  }
  /** a File menu item, or a File › Export item */
  async function click(label: string) {
    const find = (submenu: boolean) =>
      items(submenu).find((button) => button.textContent?.trim() === label)
    let button = find(false)
    if (!button) {
      host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
      flushSync()
      button = find(true)
    }
    expect(button, label).toBeDefined()
    button!.click()
    flushSync()
  }
  return { host, context, handle, click, items }
}

it('music imports notation into a new gladmusic tab and shows its report', async () => {
  const report = Array.from({ length: 53 }, (_, i) => ({
    kind: 'dropped' as const,
    part: 'Piano',
    measure: i + 1,
    // different notes: a repeated one is grouped into one line
    what: `trill ${i + 1}`,
  }))
  const mix = [
    {
      track: 'Piano 1',
      pan: 0.1,
      gainDb: 0,
      reverbSend: 0.3,
      seat: 'solo, staff 1 of 2; full level',
    },
    {
      track: 'Piano 2',
      pan: -0.1,
      gainDb: 0,
      reverbSend: 0.3,
      seat: 'solo, staff 2 of 2; full level',
    },
  ]
  converters.importMusicXml.mockResolvedValue({ doc: score(), report, mix })
  const app = await editor()
  vi.mocked(app.context.platform.files.open).mockResolvedValue([file('Sonata.mxl')])
  await app.click('Import…')
  // the importing step paints first (Editor wiring)
  await settle(() => expect(app.context.openNew).toHaveBeenCalledOnce())
  expect(app.context.platform.files.open).toHaveBeenCalledWith({
    accept: ['.musicxml', '.xml', '.mxl', '.mscz', '.mscx', '.mid', '.midi', '.abc'],
    record: false,
  })
  expect(converters.importMusicXml).toHaveBeenCalledWith(new Uint8Array([1, 2, 3]), {
    title: 'Sonata',
  })
  const output = vi.mocked(app.context.openNew!).mock.calls[0]![0]
  expect(output.name).toBe('Sonata.gladmusic')
  expect(output.id).not.toBe('source')
  expect(parseMusicFile(output.bytes).meta.title).toBe('Imported')
  await settle(() => expect(app.context.platform.dialogs.alert).toHaveBeenCalledOnce())
  const text = vi.mocked(app.context.platform.dialogs.alert).mock.calls[0]![0]
  expect(text).toContain('Dropped — Piano, measure 1: trill 1')
  expect(text).toContain('and 3 more')
  expect(text).not.toContain('measure 51:')
  // the default mix follows the deviations, as information
  expect(text.indexOf('Default mix')).toBeGreaterThan(text.indexOf('and 3 more'))
  expect(text).toContain('Piano 2: pan -0.10, level 0.0 dB, reverb 0.30')
})

it.each(['musicxml', 'mxl', 'mscz', 'mscx', 'mid', 'midi', 'abc'])(
  'music direct imports save gladmusic under the source basename with a fresh id',
  async (extension) => {
    converters.importMusicXml.mockResolvedValue({ doc: score(), report: [], mix: [] })
    converters.importMidi.mockReturnValue({ doc: score(), report: [], mix: [] })
    converters.importAbc.mockReturnValue({ doc: score(), report: [], mix: [] })
    const { context, handle } = await editor(file(`Piece.${extension}`))
    const saved = await handle.save()
    expect(saved.name).toBe('Piece.gladmusic')
    expect(saved.id).not.toBe('source')
    expect(saved.mimeType).toBe('application/vnd.gladoffice.music+json')
    expect(parseMusicFile(saved.bytes).meta.title).toBe('Imported')
    expect(context.onDirty).toHaveBeenCalledWith(true)
  },
)

/** A Worker that runs import-worker.ts's own handler on this thread, for the Open tests. */
function fakeImportWorker() {
  const urls: string[] = []
  class FakeWorker {
    onmessage: ((event: MessageEvent) => void) | null = null
    onerror = null
    onmessageerror = null
    private importer: boolean
    private terminated = false
    constructor(url: URL | string) {
      // the score's render Worker is constructed too; it answers nothing here
      this.importer = /import-worker/.test(String(url))
      if (this.importer) urls.push(String(url))
    }
    postMessage(data: { name: string; bytes: Uint8Array; own?: boolean }) {
      if (!this.importer) return
      void import('../src/import-worker').then(async ({ convert }) => {
        const answer = await convert(data)
        if (!this.terminated) this.onmessage?.({ data: answer } as MessageEvent)
      })
    }
    terminate() {
      this.terminated = true
    }
  }
  vi.stubGlobal('Worker', FakeWorker)
  return { urls }
}

it('opening a notation file converts it in the import Worker', async () => {
  const worker = fakeImportWorker()
  try {
    converters.importMidi.mockReturnValue({ doc: score(), report: [], mix: [] })
    const { handle } = await editor(file('Piece.mid'))
    expect(worker.urls).toHaveLength(1)
    expect(worker.urls[0]).toMatch(/\/import-worker\.ts\b/)
    expect(converters.importMidi).toHaveBeenCalledWith(new Uint8Array([1, 2, 3]), {
      title: 'Piece',
    })
    const saved = await handle.save()
    expect(saved.name).toBe('Piece.gladmusic')
    expect(parseMusicFile(saved.bytes).meta.title).toBe('Imported')
  } finally {
    vi.unstubAllGlobals()
  }
})

it('a notation file opened through the Worker names the XML part limit', async () => {
  fakeImportWorker()
  try {
    const { PartTooLargeError } = await import('@gladoffice/platform/zip-parts')
    converters.importMusicXml.mockImplementation(() => {
      throw new PartTooLargeError('score.xml', 99 * 1024 * 1024, 64 * 1024 * 1024)
    })
    await expect(editor(file('Big.mxl'))).rejects.toThrow(
      '“Big.mxl” could not be opened as a music score: one of its parts is larger than 64 MB',
    )
  } finally {
    vi.unstubAllGlobals()
  }
})

it('a long .gladmusic file is checked in the Worker, a short one on the page', async () => {
  const worker = fakeImportWorker()
  try {
    const own = (bytes: Uint8Array): OfficeFile => ({ ...file('Own.gladmusic'), bytes })
    const song = score()
    const short = await editor(own(serialize(song)))
    expect(worker.urls).toEqual([])
    expect((await short.handle.save()).name).toBe('Own.gladmusic')

    song.extensions = { test: { note: 'long '.repeat(25_000) } }
    const text = new TextDecoder().decode(serialize(song))
    const long = await editor(own(new TextEncoder().encode(text)))
    expect(worker.urls).toHaveLength(1)
    const saved = await long.handle.save()
    expect(saved.name).toBe('Own.gladmusic')
    expect(parseMusicFile(saved.bytes)).toEqual(parseMusicFile(text))

    // a refusal says the same as on the page: another file's JSON, and where a field is wrong
    const other = new TextEncoder().encode(JSON.stringify({ hello: 'x'.repeat(120_000) }))
    const refusal = await editor(own(other)).catch((error: Error) => error)
    expect(refusal).toBeInstanceOf(Error)
    vi.stubGlobal('Worker', undefined)
    const onPage = await editor(own(other)).catch((error: Error) => error)
    expect((refusal as Error).message).toBe((onPage as Error).message)
    expect((refusal as Error).message).not.toMatch(/format:/)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('the recovery copy of a long score is read back in the Worker, a short one on the page', async () => {
  const worker = fakeImportWorker()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  /** an import, as its first recovery copy is written and not the file it came from */
  const imported = async (long: boolean, spoil?: (doc: ReturnType<typeof score>) => void) => {
    const doc = score()
    if (long) doc.extensions = { test: { note: 'long '.repeat(25_000) } }
    spoil?.(doc)
    converters.importMidi.mockReturnValue({ doc, report: [], mix: [] })
    const { handle } = await editor(file('Piece.mid'))
    worker.urls.length = 0
    return handle
  }
  try {
    const short = await imported(false)
    await short.save({ background: true })
    expect(worker.urls).toEqual([])

    const long = await imported(true)
    const copy = await long.save({ background: true })
    expect(worker.urls).toHaveLength(1)
    expect(copy.bytes).toEqual((await long.save()).bytes)
    // once for each state of the score
    await long.save({ background: true })
    expect(worker.urls).toHaveLength(1)

    // a hidden page may be gone the next moment
    const behind = await imported(true)
    hidden.mockReturnValue(true)
    await behind.save({ background: true })
    expect(worker.urls).toEqual([])
    hidden.mockReturnValue(false)

    const spoilt = await imported(true, (doc) => {
      doc.sections[0]!.bars[0]!.tempoAt = [{ at: 9999, bpm: 90 }]
    })
    await expect(spoilt.save({ background: true })).rejects.toThrow(en.scoreNotSaved)
    expect(worker.urls).toHaveLength(1)

    const alone = await imported(true)
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          throw new Error('no such file')
        }
      },
    )
    expect((await alone.save({ background: true })).bytes).toEqual(copy.bytes)
  } finally {
    hidden.mockRestore()
    vi.unstubAllGlobals()
  }
})

it('a score opened from .midi exports MIDI as .midi', async () => {
  const { importMidi, exportMidi } =
    await vi.importActual<typeof import('@gladoffice/music-core')>('@gladoffice/music-core')
  const bytes = new Uint8Array(
    readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        '../../../e2e/fixtures/conversion-matrix/matrix.mid',
      ),
    ),
  )
  converters.importMidi.mockImplementationOnce(importMidi)
  const app = await editor({ ...file('Piece.midi'), bytes })
  const expected = { name: 'Piece.midi', mimeType: 'audio/midi' }
  converters.exportMidi.mockImplementationOnce(exportMidi)
  const output = await app.handle.exportAs!('mid')
  expect(output).toMatchObject(expected)
  expect(new TextDecoder().decode(output.bytes.subarray(0, 4))).toBe('MThd')
  const expectedFile = { ...expected, bytes: output.bytes }
  converters.exportMidi.mockImplementationOnce(exportMidi)
  expect(await app.handle.exportAs!('midi')).toMatchObject(expectedFile)

  converters.exportMidi.mockImplementationOnce(exportMidi)
  const paint = holdFrames()
  try {
    await app.click('MIDI…')
    expect(app.context.exportFile).not.toHaveBeenCalled()
    await paint()
    expect(app.context.exportFile).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining(expectedFile),
    )
  } finally {
    vi.unstubAllGlobals()
  }
  // a .mid source keeps .mid
  converters.importMidi.mockImplementationOnce(importMidi)
  converters.exportMidi.mockImplementationOnce(exportMidi)
  const mid = await editor({ ...file('Other.mid'), bytes })
  expect((await mid.handle.exportAs!('mid')).name).toBe('Other.mid')
})

it('Cancel before the WAV writer has loaded encodes nothing', async () => {
  const paint = holdFrames()
  try {
    const app = await editor()
    const status = () =>
      app.host.querySelector('.music-message')?.textContent?.trim().replace(/\s+/g, ' ') ?? null
    let rendered = false
    // Cancel lands as the render hands over, before the WAV writer's import settles
    vi.spyOn(Player.prototype, 'current').mockImplementationOnce(async () => {
      flushSync()
      app.host.querySelector<HTMLButtonElement>('.music-status button.music-cancel')!.click()
      rendered = true
      return { left: new Float32Array(4), right: new Float32Array(4), sampleRate: 48000 }
    })
    await app.click('WAV (16-bit)…')
    await settle(async () => {
      await paint()
      expect(rendered).toBe(true)
    })
    await settle(() => {
      flushSync()
      expect(status()).toBeNull()
    })
    expect(wavModule.encodeWav).not.toHaveBeenCalled()
    expect(app.context.exportFile).not.toHaveBeenCalled()
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it('music export menu writes every format through the shell', async () => {
  converters.exportMusicXml.mockReturnValue({ text: '<score-partwise/>', report: [] })
  converters.exportMidi.mockReturnValue({ bytes: new Uint8Array([77, 84, 104, 100]), report: [] })
  converters.exportAbc.mockReturnValue({ text: 'X:1\nK:C\n', report: [] })
  const app = await editor()
  expect(app.handle.exportFormats!().map((f) => f.id)).toEqual([
    'musicxml',
    'mid',
    'midi',
    'abc',
    'wav',
    'mp3',
    'ogg',
    'flac',
    'pdf',
    'svg',
    'png',
  ])
  const items = app.items(true).map((b) => b.textContent?.trim())
  expect(items).toContain('Ogg (Opus)…')
  expect(items).toContain('MP3…')
  app.host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
  flushSync()
  for (const [label, ext, mime] of [
    ['MusicXML…', 'musicxml', 'application/vnd.recordare.musicxml+xml'],
    ['MIDI…', 'mid', 'audio/midi'],
    ['ABC…', 'abc', 'text/vnd.abc'],
    ['WAV (16-bit)…', 'wav', 'audio/wav'],
    ['WAV (24-bit)…', 'wav', 'audio/wav'],
    ['MP3…', 'mp3', 'audio/mpeg'],
    ['Ogg (Opus)…', 'ogg', 'audio/ogg'],
    ['FLAC (lossless)…', 'flac', 'audio/flac'],
    ['PDF score…', 'pdf', 'application/pdf'],
    ['Score image (SVG)…', 'svg', 'image/svg+xml'],
    ['Score image (PNG)…', 'png', 'image/png'],
  ]) {
    vi.mocked(app.context.exportFile).mockClear()
    await app.click(label!)
    await settle(() => expect(app.context.exportFile).toHaveBeenCalledOnce())
    const output = vi.mocked(app.context.exportFile).mock.calls[0]![0]
    expect(output).toMatchObject({ name: `song.${ext}`, mimeType: mime })
    if (ext === 'wav')
      expect(new DataView(output.bytes.buffer).getUint16(34, true)).toBe(
        label!.includes('24') ? 24 : 16,
      )
    if (ext === 'musicxml') expect(new TextDecoder().decode(output.bytes)).toBe('<score-partwise/>')
    if (ext === 'abc') expect(new TextDecoder().decode(output.bytes)).toBe('X:1\nK:C\n')
  }
  for (const format of [
    'musicxml',
    'mid',
    'midi',
    'abc',
    'mp3',
    'ogg',
    'flac',
    'pdf',
    'svg',
    'png',
  ])
    expect((await app.handle.exportAs!(format)).name).toBe(`song.${format}`)
  expect(audio.encodeAudio).toHaveBeenCalledWith(expect.anything(), 'flac', expect.anything())
  // the score prints with its accompaniment tracks unless the option is turned off
  for (const format of ['pdf', 'svg'])
    expect(scoreExport.exportScore).toHaveBeenCalledWith(
      expect.objectContaining({ meta: expect.anything() }),
      format,
      expect.objectContaining({ lang: 'en', accompaniment: true }),
    )
  expect(scoreExport.exportScore).not.toHaveBeenCalledWith(
    expect.anything(),
    'png',
    expect.anything(),
  )
  expect(scoreExport.scorePagePngs).toHaveBeenCalledWith(
    expect.objectContaining({ meta: expect.anything() }),
    expect.objectContaining({ lang: 'en', accompaniment: true }),
  )
  const option = app
    .items(true)
    .find((b) => b.textContent?.includes('Score exports include accompaniment'))!
  expect(option.getAttribute('aria-checked')).toBe('true')
  option.click()
  flushSync()
  expect(
    app
      .items(true)
      .find((b) => b.getAttribute('role') === 'menuitemcheckbox')!
      .getAttribute('aria-checked'),
  ).toBe('false')
  await app.handle.exportAs!('pdf')
  expect(scoreExport.exportScore).toHaveBeenLastCalledWith(
    expect.anything(),
    'pdf',
    expect.objectContaining({ accompaniment: false }),
  )
})

it("music score image (PNG) is the PDF's pages: one PNG, or a zip of one a page", async () => {
  const app = await editor()
  const one = await app.handle.exportAs!('png')
  expect(one).toMatchObject({ name: 'song.png', mimeType: 'image/png' })
  expect([...one.bytes]).toEqual([137, 80, 78, 71])
  const pages = [new Uint8Array([137, 80, 78, 71, 1]), new Uint8Array([137, 80, 78, 71, 2])]
  scoreExport.scorePagePngs.mockResolvedValueOnce(pages)
  const zip = await app.handle.exportAs!('png')
  expect(zip).toMatchObject({ name: 'song.zip', mimeType: 'application/zip' })
  const { unzipSync } = await import('fflate')
  expect(unzipSync(zip.bytes)).toEqual({ 'song-1.png': pages[0], 'song-2.png': pages[1] })
  // a bridge client reads from the format list that PNG may come as a zip
  expect(app.handle.exportFormats!().find((format) => format.id === 'png')?.extensions).toEqual([
    'png',
    'zip',
  ])
})

it('File › Export is a submenu with every format and the accompaniment option', async () => {
  const app = await editor()
  const main = app.items()
  const labels = main.map((b) => b.textContent?.trim())
  // the formats live in the submenu: no disabled heading, no format in the main list
  expect(labels).toContain('Import…')
  expect(labels).not.toContain('MusicXML…')
  expect(main.some((b) => b.disabled)).toBe(false)
  const exportItem = main.find((b) => b.textContent?.trim() === 'Export')!
  expect(exportItem.getAttribute('aria-haspopup')).toBe('menu')
  app.host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
  flushSync()
  const sub = app
    .items(true)
    .filter((b) => !main.includes(b))
    .map((b) => b.textContent?.trim())
  expect(sub).toEqual(
    expect.arrayContaining([
      'MusicXML…',
      'MIDI…',
      'ABC…',
      'WAV (16-bit)…',
      'WAV (24-bit)…',
      'PDF score…',
      'Score image (SVG)…',
      'Score image (PNG)…',
      expect.stringContaining('Score exports include accompaniment'),
    ]),
  )
  expect(sub.at(-1)).toContain('Score exports include accompaniment')
})

it('music import cancellation and failure preserve the current score', async () => {
  const app = await editor()
  const before = await app.handle.save()
  await app.click('Import…')
  await settle(() => expect(app.context.platform.files.open).toHaveBeenCalledOnce())
  expect(app.context.openNew).not.toHaveBeenCalled()
  vi.mocked(app.context.platform.files.open).mockResolvedValue([file('broken.mid')])
  converters.importMidi.mockImplementation(() => {
    throw new Error('Invalid MIDI header')
  })
  await app.click('Import…')
  await settle(() =>
    expect(app.host.querySelector('.music-message')?.textContent).toContain('Try another'),
  )
  expect((await app.handle.save()).bytes).toEqual(before.bytes)
})

it('a failed import shows its error in the status line with Report on GitHub', async () => {
  const handler = vi.fn()
  setEditorErrorHandler(handler)
  try {
    const app = await editor()
    vi.mocked(app.context.platform.files.open).mockResolvedValue([file('broken.mid')])
    const failure = Object.assign(new Error('Invalid MIDI header'), {
      stack: 'Error: Invalid MIDI header\n    at importMidi (music.js:1:1)',
    })
    converters.importMidi.mockImplementation(() => {
      throw failure
    })
    await app.click('Import…')
    const copy = await settle(() => {
      const button = [
        ...app.host.querySelectorAll<HTMLButtonElement>('.music-message button'),
      ].find((candidate) => candidate.textContent === 'Report on GitHub')
      expect(button).toBeDefined()
      return button!
    })
    expect(app.host.querySelector('.music-message')?.textContent).toContain('Invalid MIDI header')
    copy.click()
    expect(handler).toHaveBeenCalledWith({
      message: 'Invalid MIDI header',
      stack: failure.stack,
      editor: 'music',
    })
    expect(app.context.platform.dialogs.alert).not.toHaveBeenCalled()
  } finally {
    setEditorErrorHandler(undefined)
  }
})

it('replaces the score when the host cannot open a new tab and displays export reports', async () => {
  converters.importMidi.mockReturnValue({ doc: score(), report: [], mix: [] })
  converters.exportMidi.mockReturnValue({
    bytes: new Uint8Array([1]),
    report: [{ kind: 'approximated', what: 'velocity' }],
  })
  const app = await editor(undefined, false)
  vi.mocked(app.context.platform.files.open).mockResolvedValue([file('Replacement.mid')])
  await app.click('Import…')
  await settle(() => expect(app.context.onTitle).toHaveBeenCalledWith('Replacement'))
  expect((await app.handle.save()).id).not.toBe('source')
  await app.handle.exportAs!('mid')
  expect(app.context.platform.dialogs.alert).toHaveBeenCalledWith(
    expect.stringContaining('velocity'),
    'Conversion report',
  )
})

it('a score PDF whose fonts lack characters names them in the conversion report', async () => {
  const app = await editor()
  const alert = app.context.platform.dialogs.alert
  await app.handle.exportAs!('pdf')
  expect(alert).not.toHaveBeenCalled()
  scoreExport.exportScore.mockImplementationOnce(async (...args: unknown[]) => {
    ;(args[2] as { missing(chars: string): void }).missing('ܫܠ')
    return new Uint8Array([1])
  })
  // the file goes out all the same
  expect([...(await app.handle.exportAs!('pdf')).bytes]).toEqual([1])
  await settle(() =>
    expect(alert).toHaveBeenCalledExactlyOnceWith('Dropped: ܫ ܠ', 'Conversion report'),
  )
})

it('music conversion report groups a repeated note into one line with its measures, under its own title', async () => {
  converters.exportMidi.mockReturnValue({
    bytes: new Uint8Array([1]),
    report: Array.from({ length: 28 }, (_, i) => ({
      kind: 'dropped' as const,
      part: 'Verse',
      measure: i + 1,
      what: 'chord symbols dropped',
    })),
  })
  const app = await editor()
  await app.handle.exportAs!('mid')
  expect(app.context.platform.dialogs.alert).toHaveBeenCalledOnce()
  const [text, title] = vi.mocked(app.context.platform.dialogs.alert).mock.calls[0]!
  expect(title).toBe('Conversion report')
  expect(text.split('\n')).toEqual(['Dropped — Verse, measures 1–28: chord symbols dropped'])
})

it('music File › Export offers what an audio export writes of the reference, score only by default', async () => {
  const doc = score()
  doc.reference = {
    name: 'take.wav',
    hash: 'a'.repeat(64),
    size: 10,
    offsetMs: 0,
    volume: 1,
    muted: false,
  }
  const app = await editor({ ...file('song.gladmusic'), bytes: serialize(doc) })
  // a checkbox item leaves File › Export open, so the open menu is read again
  const checked = () => {
    const open = [...app.host.querySelectorAll<HTMLElement>('[role=menuitemcheckbox]')]
    return (open.length ? open : app.items(true))
      .filter((item) => item.getAttribute('aria-checked') === 'true')
      .map((item) => item.textContent!.replace('✓', '').trim())
      .filter((label) => label.startsWith('Audio:'))
  }
  const pick = (label: string) => {
    const item = [...app.host.querySelectorAll<HTMLElement>('[role=menuitemcheckbox]')].find(
      (button) => button.textContent!.replace('✓', '').trim() === label,
    )
    item!.click()
    flushSync()
  }
  expect(checked()).toEqual(['Audio: score only'])
  pick('Audio: score + reference')
  expect(checked()).toEqual(['Audio: score + reference'])
  pick('Audio: reference only')
  expect(checked()).toEqual(['Audio: reference only'])
})

it('leaves out audio formats this browser cannot encode and keeps the example song', async () => {
  audio.audioExportFormats.mockResolvedValueOnce([])
  const app = await editor()
  const labels = app.items(true).map((button) => button.textContent?.trim())
  expect(labels).toContain('MusicXML…')
  expect(labels).not.toContain('Ogg (Opus)…')
  expect(labels).not.toContain('FLAC (lossless)…')
  expect(app.host.querySelector('.music-toolbar [title*="WAV"]')).toBeNull()
  expect(labels).toContain(en.openExample)
})

/** Frames run only when the test says so, so the order around nextPaint is visible. */
function holdFrames(): () => Promise<void> {
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.push(callback)
    return frames.length
  })
  return async () => {
    for (const frame of frames.splice(0)) frame(0)
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

it('music export shows its status before the render and clears it after', async () => {
  const paint = holdFrames()
  try {
    const app = await editor()
    const status = () => app.host.querySelector('.music-message')?.textContent?.trim() ?? null
    let statusAtWork: string | null = 'not called'
    audio.encodeAudio.mockImplementationOnce(async () => {
      statusAtWork = status()
      // an MPEG frame header: an MP3 that holds the title, so no field is named as left out
      return new Uint8Array([0xff, 0xfb, 0x90, 0x64, ...new Array(60).fill(0)])
    })
    await app.click('MP3…')
    expect(status()).toBe('Exporting MP3…')
    expect(audio.encodeAudio).not.toHaveBeenCalled()
    await paint()
    await settle(() => expect(app.context.exportFile).toHaveBeenCalledOnce())
    expect(statusAtWork).toBe('Encoding MP3…')
    expect(audio.encodeAudio).toHaveBeenCalledOnce()
    await settle(() => {
      flushSync()
      expect(status()).toBeNull()
    })
  } finally {
    vi.unstubAllGlobals()
  }
})

it('music export failure replaces the busy status with the failure', async () => {
  const paint = holdFrames()
  try {
    const app = await editor()
    const status = () => app.host.querySelector('.music-message')?.textContent?.trim() ?? null
    scoreExport.exportScore.mockImplementationOnce(async () => {
      expect(status()).toBe('Exporting PDF…')
      throw new Error('no pages')
    })
    await app.click('PDF score…')
    expect(status()).toBe('Exporting PDF…')
    await paint()
    await settle(() => {
      flushSync()
      expect(status()).toContain('Could not export this song: no pages.')
    })
    expect(app.context.exportFile).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('music export tells the shell closing would stop it, until it ends', async () => {
  const paint = holdFrames()
  try {
    const app = await editor()
    let busyAtWork: unknown = 'not called'
    audio.encodeAudio.mockImplementationOnce(async () => {
      busyAtWork = vi.mocked(app.context.onBusy!).mock.calls.at(-1)?.[0]
      return new Uint8Array([42])
    })
    await app.click('MP3…')
    expect(app.context.onBusy).toHaveBeenLastCalledWith(
      'The MP3 export is still running. Closing the tab stops it, and no file is saved.',
    )
    await paint()
    await settle(() => expect(app.context.exportFile).toHaveBeenCalledOnce())
    expect(busyAtWork).toContain('The MP3 export is still running.')
    await settle(() => {
      flushSync()
      expect(app.context.onBusy).toHaveBeenLastCalledWith(null)
    })
  } finally {
    vi.unstubAllGlobals()
  }
})

it("music audio export shows the render's progress and then the encoding step", async () => {
  const paint = holdFrames()
  try {
    const app = await editor()
    const status = () => app.host.querySelector('.music-message')?.textContent?.trim() ?? null
    const seen: (string | null)[] = []
    vi.spyOn(Player.prototype, 'current').mockImplementationOnce(async (progress) => {
      progress?.(0.4)
      flushSync()
      seen.push(status())
      progress?.(0.404)
      progress?.(1)
      flushSync()
      seen.push(status())
      return { left: new Float32Array(4), right: new Float32Array(4), sampleRate: 48000 }
    })
    audio.encodeAudio.mockImplementationOnce(async () => {
      seen.push(status())
      return new Uint8Array([42])
    })
    await app.click('MP3…')
    await settle(async () => {
      await paint()
      expect(app.context.exportFile).toHaveBeenCalledOnce()
    })
    // the encoding step painted before the encoder ran
    expect(seen.map((text) => text?.replace(/\s+/g, ' '))).toEqual([
      'Exporting MP3… 40%',
      'Exporting MP3… 100%',
      'Encoding MP3…',
    ])
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it('a second music export joins the running one and says so', async () => {
  const paint = holdFrames()
  try {
    const app = await editor()
    const status = () =>
      app.host.querySelector('.music-message')?.textContent?.trim().replace(/\s+/g, ' ') ?? null
    let finish!: () => void
    vi.spyOn(Player.prototype, 'current').mockImplementationOnce(async (progress) => {
      progress?.(0.25)
      await new Promise<void>((resolve) => (finish = resolve))
      return { left: new Float32Array(4), right: new Float32Array(4), sampleRate: 48000 }
    })
    await app.click('WAV (16-bit)…')
    await paint()
    await settle(() => expect(finish).toBeDefined())
    flushSync()
    expect(status()).toBe('Exporting WAV… 25%')
    // the second export starts nothing and says the first one is still running
    await app.click('PDF score…')
    flushSync()
    expect(status()).toBe('Still exporting WAV… 25%')
    expect(scoreExport.exportScore).not.toHaveBeenCalled()
    finish()
    await settle(() => expect(app.context.exportFile).toHaveBeenCalledOnce())
    await settle(() => {
      flushSync()
      expect(status()).toBeNull()
    })
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it('a music export shows its percentage and Cancel stops it without writing', async () => {
  const paint = holdFrames()
  try {
    const app = await editor()
    const status = () =>
      app.host.querySelector('.music-message')?.textContent?.trim().replace(/\s+/g, ' ') ?? null
    let waiting = false
    vi.spyOn(Player.prototype, 'current').mockImplementationOnce(async (progress, signal) => {
      progress?.(0.4)
      waiting = true
      // the render waits until the export is cancelled
      return new Promise((_, reject) =>
        signal?.addEventListener('abort', () => reject(signal.reason)),
      )
    })
    await app.click('MP3…')
    await paint()
    await settle(() => expect(waiting).toBe(true))
    flushSync()
    expect(status()).toBe('Exporting MP3… 40%')
    const cancel = [...app.host.querySelectorAll<HTMLButtonElement>('.music-status button')].find(
      (button) => button.textContent?.trim() === 'Cancel',
    )
    expect(cancel).toBeDefined()
    cancel!.click()
    await settle(() => {
      flushSync()
      expect(status()).toBeNull()
    })
    expect(audio.encodeAudio).not.toHaveBeenCalled()
    expect(app.context.exportFile).not.toHaveBeenCalled()
    expect(app.context.onBusy).toHaveBeenLastCalledWith(null)
    expect(app.host.querySelector('.music-status button.music-cancel')).toBeNull()
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it('Cancel during a music encode terminates the encoder and writes nothing', async () => {
  const paint = holdFrames()
  try {
    const app = await editor()
    const status = () =>
      app.host.querySelector('.music-message')?.textContent?.trim().replace(/\s+/g, ' ') ?? null
    vi.spyOn(Player.prototype, 'current').mockImplementationOnce(async () => ({
      left: new Float32Array(4),
      right: new Float32Array(4),
      sampleRate: 48000,
    }))
    let encoding = false
    audio.encodeAudio.mockImplementationOnce(
      (
        _buffer: unknown,
        _format: unknown,
        options?: { signal?: AbortSignal; progress?: (share: number) => void },
      ) => {
        options?.progress?.(0.4)
        encoding = true
        return new Promise<Uint8Array<ArrayBuffer>>((_, reject) =>
          options?.signal?.addEventListener('abort', () => reject(options.signal!.reason)),
        )
      },
    )
    await app.click('FLAC (lossless)…')
    await settle(async () => {
      await paint()
      expect(encoding).toBe(true)
    })
    flushSync()
    expect(status()).toBe('Encoding FLAC… 40%')
    app.host.querySelector<HTMLButtonElement>('.music-status button.music-cancel')!.click()
    await settle(() => {
      flushSync()
      expect(status()).toBeNull()
    })
    expect(app.context.exportFile).not.toHaveBeenCalled()
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it('a music score export shows its percentage and Cancel stops it without writing', async () => {
  const paint = holdFrames()
  try {
    const app = await editor()
    const status = () =>
      app.host.querySelector('.music-message')?.textContent?.trim().replace(/\s+/g, ' ') ?? null
    let drawing = false
    let signal: AbortSignal | undefined
    scoreExport.exportScore.mockImplementationOnce(((
      _doc: unknown,
      _format: unknown,
      options: { progress?: (share: number) => void; signal?: AbortSignal },
    ) => {
      options.progress?.(0.4)
      signal = options.signal
      drawing = true
      // the layout waits until the export is cancelled
      return new Promise((_, reject) =>
        options.signal?.addEventListener('abort', () => reject(options.signal!.reason)),
      )
    }) as never)
    await app.click('PDF score…')
    expect(status()).toBe('Exporting PDF…')
    await settle(async () => {
      await paint()
      expect(drawing).toBe(true)
    })
    flushSync()
    expect(status()).toBe('Exporting PDF… 40%')
    app.host.querySelector<HTMLButtonElement>('.music-status button.music-cancel')!.click()
    expect(signal?.aborted).toBe(true)
    await settle(() => {
      flushSync()
      expect(status()).toBeNull()
    })
    expect(app.context.exportFile).not.toHaveBeenCalled()
    expect(app.host.querySelector('.music-status button.music-cancel')).toBeNull()
    expect(app.context.onBusy).toHaveBeenLastCalledWith(null)
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it('a music import shows its step and Cancel leaves the score and its history unchanged', async () => {
  const paint = holdFrames()
  const replace = vi.spyOn(MusicController.prototype, 'replace')
  try {
    // without a new tab the import replaces the score: the riskier case
    const app = await editor(undefined, false)
    const status = () =>
      app.host.querySelector('.music-message')?.textContent?.trim().replace(/\s+/g, ' ') ?? null
    // a first import, to reach the controller, then an edit: one history step
    converters.importMidi.mockReturnValueOnce({ doc: score(), report: [], mix: [] })
    vi.mocked(app.context.platform.files.open).mockResolvedValueOnce([file('first.mid')])
    await app.click('Import…')
    await settle(async () => {
      await paint()
      expect(replace).toHaveBeenCalledOnce()
    })
    const controller = replace.mock.contexts[0] as MusicController
    expect(controller.apply([{ op: 'setGlobal', bpm: 97 }])).not.toHaveProperty('failure')
    flushSync()
    const steps = controller.latestSteps(10)
    const before = (await app.handle.save()).bytes
    // the second import converts until it is cancelled
    let converting = false
    converters.importMidi.mockImplementationOnce(() => {
      converting = true
      return new Promise(() => {})
    })
    vi.mocked(app.context.platform.files.open).mockResolvedValueOnce([file('tune.mid')])
    await app.click('Import…')
    await settle(() => {
      flushSync()
      expect(status()).toBe('Importing “tune.mid”…')
    })
    // the step paints before the conversion starts
    expect(converting).toBe(false)
    await settle(async () => {
      await paint()
      expect(converting).toBe(true)
    })
    flushSync()
    expect(status()).toBe('Importing “tune.mid”…')
    app.host.querySelector<HTMLButtonElement>('.music-status button.music-cancel')!.click()
    await settle(() => {
      flushSync()
      expect(status()).toBeNull()
    })
    await paint()
    expect(app.host.querySelector('.music-status button.music-cancel')).toBeNull()
    expect(replace).toHaveBeenCalledOnce()
    expect(controller.latestSteps(10)).toEqual(steps)
    expect((await app.handle.save()).bytes).toEqual(before)
    expect(app.context.platform.dialogs.alert).not.toHaveBeenCalled()
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it('the music status live region is there before its first message', async () => {
  const app = await editor()
  const live = app.host.querySelectorAll('.music-status [role="status"]')
  expect(live).toHaveLength(1)
  expect(live[0]!.textContent?.trim()).toBe('')
})

it('an import failure names every import format and has one full stop', async () => {
  const app = await editor()
  vi.mocked(app.context.platform.files.open).mockResolvedValue([file('corrupt.mid')])
  converters.importMidi.mockImplementation(() => {
    throw new Error('MIDI header MThd is missing; choose a Standard MIDI File.')
  })
  await app.click('Import…')
  await settle(() =>
    expect(app.host.querySelector('.music-message')?.textContent).toContain(
      'Could not import “corrupt.mid”: MIDI header MThd is missing; choose a Standard MIDI File. Try another MusicXML, MIDI or ABC file.',
    ),
  )
})

it('an empty score exports no silent audio', async () => {
  const empty = score()
  empty.tracks = empty.tracks.filter((t) => t.kind === 'notes')
  for (const bar of empty.sections[0]!.bars) bar.notes = {}
  const app = await editor({ ...file('empty.gladmusic'), bytes: serialize(empty) })
  await app.click('WAV (16-bit)…')
  await settle(() =>
    expect(app.host.querySelector('.music-message')?.textContent).toBe(
      'There are no notes to play yet.',
    ),
  )
  expect(app.context.exportFile).not.toHaveBeenCalled()
  // the export handle (Batch Convert, an agent) refuses it with the same words
  await expect(app.handle.exportAs!('wav')).rejects.toThrow('There are no notes to play yet.')
  // a score export still works
  const paint = holdFrames()
  try {
    await app.click('PDF score…')
    await settle(async () => {
      await paint()
      expect(app.context.exportFile).toHaveBeenCalledOnce()
    })
  } finally {
    vi.unstubAllGlobals()
  }
})

it("the tab's Play says an empty score has no notes instead of playing silence", async () => {
  const play = vi.spyOn(Player.prototype, 'play')
  try {
    const empty = score()
    empty.tracks = empty.tracks.filter((t) => t.kind === 'notes')
    for (const bar of empty.sections[0]!.bars) bar.notes = {}
    const app = await editor({ ...file('empty.gladmusic'), bytes: serialize(empty) })
    app.handle.playback!({ action: 'play' })
    flushSync()
    expect(app.host.querySelector('.music-message')?.textContent).toBe(
      'There are no notes to play yet.',
    )
    expect(play).not.toHaveBeenCalled()
  } finally {
    play.mockRestore()
  }
})
