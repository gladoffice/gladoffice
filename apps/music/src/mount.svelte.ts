// SPDX-License-Identifier: Apache-2.0
import { flushSync, mount, unmount } from 'svelte'
import {
  MUSIC_EXTENSION,
  MUSIC_MIME,
  encodeWav,
  importMusicXml,
  importMidi,
  exportMusicXml,
  exportMidi,
  importAbc,
  exportAbc,
  type InterchangeNote,
  type MixNote,
  type ImportResult,
  parseMusicFile,
  serialize,
  type MusicDoc,
} from '@gladoffice/music-core'
import {
  isPlatformCancellation,
  type EditorContext,
  type EditorHandle,
  type OfficeFile,
  type SaveFormat,
} from '@gladoffice/platform'
import MusicEditor from './MusicEditor.svelte'
import { audioExportFormats, encodeAudio } from './audio-encode'
import { createMusicAgentSurface } from './agent/surface'
import { starterScore } from './starter'
import { MusicController } from './controller.svelte'
import { Player } from './player.svelte'
import { loadStrings, translate } from './strings'
import './music.css'

const SAVE_FORMATS: SaveFormat[] = [
  { id: MUSIC_EXTENSION, extensions: [MUSIC_EXTENSION], mimeType: MUSIC_MIME },
]
const EXPORT_FORMATS: SaveFormat[] = [
  { id: 'musicxml', extensions: ['musicxml'], mimeType: 'application/vnd.recordare.musicxml+xml' },
  { id: 'mid', extensions: ['mid'], mimeType: 'audio/midi' },
  { id: 'abc', extensions: ['abc'], mimeType: 'text/vnd.abc' },
  { id: 'wav', extensions: ['wav'], mimeType: 'audio/wav' },
  { id: 'mp3', extensions: ['mp3'], mimeType: 'audio/mpeg' },
  { id: 'ogg', extensions: ['ogg'], mimeType: 'audio/ogg' },
  { id: 'flac', extensions: ['flac'], mimeType: 'audio/flac' },
  { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' },
  { id: 'svg', extensions: ['svg'], mimeType: 'image/svg+xml' },
  { id: 'png', extensions: ['png'], mimeType: 'image/png' },
]
const AUDIO_EXPORTS = new Set(['mp3', 'ogg', 'flac'])
const SCORE_EXPORTS = new Set(['pdf', 'svg', 'png'])
const IMPORT_TYPES = ['.musicxml', '.xml', '.mxl', '.mid', '.midi', '.abc']
const sourceBase = (name: string) => name.replace(/\.[^.]+$/, '')

async function importScore(file: OfficeFile): Promise<ImportResult> {
  const options = { title: sourceBase(file.name) }
  if (/\.abc$/i.test(file.name)) return importAbc(file.bytes, options)
  return /\.midi?$/i.test(file.name)
    ? importMidi(file.bytes, options)
    : importMusicXml(file.bytes, options)
}

/** A file name from a score's title, for a score not yet saved. */
function nameFor(title: string, fallback: string): string {
  // characters file systems refuse, control characters included
  const base = [...title]
    .map((c) => (c < ' ' || '\\/:*?"<>|'.includes(c) ? ' ' : c))
    .join('')
    .trim()
    .slice(0, 80)
  return `${base || fallback}.${MUSIC_EXTENSION}`
}

/** The example song, loaded only when asked for. */
async function exampleScore(): Promise<{ doc: MusicDoc; bytes: Uint8Array }> {
  const text = (await import('../../../fixtures/music/morning-light.gladmusic?raw')).default
  return { doc: parseMusicFile(text), bytes: new TextEncoder().encode(text) }
}

/** The music editor, mounted directly in the shell page. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  let original = context.file
  const [strings, audioFormats] = await Promise.all([
    loadStrings(context.lang),
    audioExportFormats(),
  ])
  const exportFormats = EXPORT_FORMATS.filter(
    (format) =>
      !AUDIO_EXPORTS.has(format.id) || audioFormats.includes(format.id as 'mp3' | 'ogg' | 'flac'),
  )
  let initialReport: InterchangeNote[] = []
  let initialMix: MixNote[] = []
  let importedName: string | undefined
  let deriveName = !original
  let doc: MusicDoc
  if (original) {
    try {
      if (/\.(musicxml|mxl|midi?|abc)$/i.test(original.name)) {
        const result = await importScore(original)
        doc = result.doc
        initialReport = result.report
        initialMix = result.mix
        importedName = `${sourceBase(original.name)}.${MUSIC_EXTENSION}`
        original = undefined
      } else doc = parseMusicFile(original.bytes)
    } catch (error) {
      throw new Error(
        translate(strings, 'notMusic', {
          name: context.file!.name,
          reason: error instanceof Error ? error.message : String(error),
        }),
        { cause: error },
      )
    }
  } else doc = starterScore(translate(strings, 'untitledTitle'))
  let name =
    importedName ?? original?.name ?? nameFor(doc.meta.title, translate(strings, 'untitledTitle'))
  let untitledId: string = crypto.randomUUID()
  let edited = !!importedName
  const controller = new MusicController(doc)
  const player = new Player()
  let agent: ReturnType<typeof createMusicAgentSurface> | undefined

  controller.onChange = (next) => {
    edited = true
    context.onDirty(true)
    if (deriveName) {
      const derived = nameFor(next.meta.title, translate(strings, 'untitledTitle'))
      if (derived !== name) context.onTitle((name = derived))
    }
    player.render(next)
  }
  player.render(doc, 0)

  async function showReport(report: InterchangeNote[], mix: MixNote[] = []): Promise<void> {
    if (!report.length && !mix.length) return
    const current = props.strings
    const lines = report.slice(0, 50).map((note) =>
      translate(current, 'reportLine', {
        kind: translate(current, note.kind === 'dropped' ? 'reportDropped' : 'reportApproximated'),
        location: [
          note.part,
          note.measure === undefined
            ? undefined
            : translate(current, 'reportMeasure', { n: note.measure }),
        ]
          .filter(Boolean)
          .join(', '),
        what: note.what,
      }),
    )
    if (report.length > 50) lines.push(translate(current, 'reportMore', { n: report.length - 50 }))
    // the default mix an import set: information, after the deviations
    if (mix.length) {
      if (lines.length) lines.push('')
      lines.push(translate(current, 'reportMix'))
      for (const note of mix)
        lines.push(
          translate(current, 'reportMixLine', {
            part: note.track,
            pan: note.pan.toFixed(2),
            gain: note.gainDb.toFixed(1),
            send: note.reverbSend.toFixed(2),
          }),
        )
    }
    await context.platform.dialogs.alert(
      `${translate(current, 'interchangeReport')}\n\n${lines.join('\n')}`,
    )
  }

  async function exportAs(format: string, bits: 16 | 24 = 16): Promise<OfficeFile> {
    const descriptor = exportFormats.find((entry) => entry.id === format)
    if (!descriptor) throw new Error(`Unsupported export format ${format}`)
    let bytes: Uint8Array
    if (format === 'musicxml') {
      const result = exportMusicXml($state.snapshot(controller.doc))
      bytes = new TextEncoder().encode(result.text)
      await showReport(result.report)
    } else if (format === 'abc') {
      const result = exportAbc($state.snapshot(controller.doc))
      bytes = new TextEncoder().encode(result.text)
      await showReport(result.report)
    } else if (format === 'mid') {
      const result = exportMidi($state.snapshot(controller.doc))
      bytes = result.bytes
      await showReport(result.report)
    } else if (SCORE_EXPORTS.has(format)) {
      const { exportScore } = await import('./score-export')
      bytes = await exportScore($state.snapshot(controller.doc), format as 'pdf', {
        lang: props.lang,
        strings: props.strings,
        accompaniment: props.exportAccompaniment,
      })
    } else {
      const buffer = await player.current()
      bytes =
        format === 'wav'
          ? encodeWav([buffer.left, buffer.right], buffer.sampleRate, bits)
          : await encodeAudio(buffer, format as 'mp3' | 'ogg' | 'flac')
    }
    return {
      id: crypto.randomUUID(),
      name: `${sourceBase(name)}.${format}`,
      bytes,
      mimeType: descriptor.mimeType,
      lastModified: Date.now(),
    }
  }

  // the score view is remembered per document in this browser (docs/spec/music.md, Full score)
  const viewKey = `gladoffice-music-view:${original?.id ?? untitledId}`
  // the full score unless this document was last edited in the melody score
  let storedView: 'melody' | 'full' = 'full'
  try {
    if (localStorage.getItem(viewKey) === 'melody') storedView = 'melody'
  } catch {
    // storage blocked: the full score
  }
  const props = $state({
    view: storedView,
    /** score PDF and images include the auto accompaniment tracks (on by default) */
    exportAccompaniment: true,
    onExportAccompaniment() {
      props.exportAccompaniment = !props.exportAccompaniment
    },
    onView(view: 'melody' | 'full') {
      props.view = view
      try {
        localStorage.setItem(viewKey, view)
      } catch {
        // storage blocked: the choice lasts while the tab is open
      }
    },
    controller,
    player,
    strings,
    lang: context.lang,
    aiAvailable: false,
    onAi() {
      const selectionId = agent!.captureSelection()
      context.agentHost!.requestAgent({
        requestId: crypto.randomUUID(),
        sessionId: context.agentSessionId!,
        intent: 'compose',
        ...(selectionId ? { selectionId } : {}),
      })
    },
    onOpen: () => context.request?.('open'),
    onSave: () => context.request?.('save'),
    onSaveAs: () => context.request?.('save-as'),
    audioFormats,
    // the shell's music library (docs/spec/music-library.md, Shell)
    onMusicLibrary: () => context.request?.('music-library'),
    async onImport() {
      let source: OfficeFile | undefined
      try {
        ;[source] = await context.platform.files.open({ accept: IMPORT_TYPES, record: false })
        if (!source) return
        const result = await importScore(source)
        const file: OfficeFile = {
          id: crypto.randomUUID(),
          name: `${sourceBase(source.name)}.${MUSIC_EXTENSION}`,
          bytes: serialize(result.doc),
          mimeType: MUSIC_MIME,
          lastModified: Date.now(),
        }
        if (context.openNew) context.openNew(file)
        else {
          original = undefined
          deriveName = false
          untitledId = file.id
          name = file.name
          controller.replace(result.doc)
          context.onTitle(name)
        }
        await showReport(result.report, result.mix)
      } catch (error) {
        if (!isPlatformCancellation(error))
          await context.platform.dialogs.alert(
            translate(props.strings, 'importFailed', {
              name: source?.name ?? '',
              reason: error instanceof Error ? error.message : String(error),
            }),
          )
      }
    },
    async onExport(format: string, bits?: 16 | 24) {
      try {
        await context.exportFile(await exportAs(format, bits))
      } catch (error) {
        if (!isPlatformCancellation(error))
          await context.platform.dialogs.alert(
            translate(props.strings, 'exportFailed', {
              reason: error instanceof Error ? error.message : String(error),
            }),
          )
      }
    },
    async onOpenExample() {
      const example = await exampleScore()
      // the example opens in its own tab, named and unedited
      if (context.openNew)
        context.openNew({
          id: crypto.randomUUID(),
          name: 'Morning Light.gladmusic',
          bytes: example.bytes,
          mimeType: MUSIC_MIME,
          lastModified: Date.now(),
        })
      else controller.replace(example.doc)
    },
  })
  const app = mount(MusicEditor, { target: container, props })
  context.onTitle(name)
  if (importedName) context.onDirty(true)
  if (initialReport.length || initialMix.length) {
    flushSync()
    void showReport(initialReport, initialMix)
  }

  // The agent surface exists only for a shell-minted mount session (docs/spec/music.md).
  if (context.agentSessionId) {
    flushSync()
    agent = createMusicAgentSurface(controller)
  }

  return {
    async save(): Promise<OfficeFile> {
      if (original && !edited) return original
      return {
        id: original?.id ?? untitledId,
        name,
        bytes: serialize(controller.doc),
        mimeType: MUSIC_MIME,
        lastModified: Date.now(),
      }
    },
    saveFormats: () => SAVE_FORMATS,
    saved(file: OfficeFile) {
      original = file
      name = file.name
      deriveName = false
      // a change made while the shell wrote the file is not in it
      edited =
        new TextDecoder().decode(serialize(controller.doc)) !== new TextDecoder().decode(file.bytes)
    },
    exportFormats: () => exportFormats,
    exportAs: (format: string) => exportAs(format),
    focus: () => container.querySelector<HTMLElement>('.music-score')?.focus(),
    undo: () => controller.undo(),
    redo: () => controller.redo(),
    setLang(lang: string) {
      props.lang = lang
      void loadStrings(lang).then((next) => {
        if (props.lang === lang) props.strings = next
      })
    },
    setTheme() {
      // chrome follows the shared tokens; the score is always black on white paper
    },
    setAi(available) {
      props.aiAvailable = available && !!agent && !!context.agentHost
    },
    ...(agent ? { agent } : {}),
    dispose() {
      agent?.dispose()
      player.dispose()
      void unmount(app)
    },
  }
}
