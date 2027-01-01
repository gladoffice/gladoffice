// SPDX-License-Identifier: Apache-2.0
import { flushSync, mount, unmount } from 'svelte'
import { documentEdits } from '@gladoffice/platform/document-edits'
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import {
  MUSIC_EXTENSION,
  MUSIC_MIME,
  groupReport,
  isMusicPackage,
  keepsSounds,
  loadVoiceCheck,
  measureRanges,
  type InterchangeNote,
  type MixNote,
  MusicFileError,
  parseMusicFile,
  openMusicFile,
  serialize,
  soundTags,
  type MusicDoc,
} from '@gladoffice/music-core'
import {
  isPlatformCancellation,
  type EditorCapture,
  type EditorContext,
  type EditorHandle,
  type OfficeFile,
} from '@gladoffice/platform'
import { LibraryFiles } from '@gladoffice/music-library/files'
import { showToast } from '@gladoffice/ui/toast-bus'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { playbackReporter } from '@gladoffice/platform/playback'
import { untilAborted, wholePercents } from '@gladoffice/platform/worker-task'
import MusicEditor from './MusicEditor.svelte'
import { audioExportFormats, type AudioFormat } from './audio-formats'
import { createLazyMusicAgentSurface, type LazyMusicAgentSurface } from './agent/lazy'
import { isSilent, starterScore } from './starter'
import { MusicController } from './controller.svelte'
import { Player } from './player.svelte'
import { dropFinalStop, loadStrings, playFailed, translate, type MusicMessage } from './strings'
import { AUDIO_EXPORTS, EXPORT_FORMATS, SAVE_FORMATS, SCORE_IMPORT_EXTENSIONS } from './formats'
import './music.css'
import './chords.css'
import './piano.css'
import './zoom.css'
import './track-controls.css'
import './cursor.css'

const SCORE_EXPORTS = new Set(['pdf', 'svg', 'png'])
const IMPORT_TYPES = SCORE_IMPORT_EXTENSIONS.map((ext) => '.' + ext)
const sourceBase = (name: string) => name.replace(/\.[^.]+$/, '')
/** The format as the export status names it: the menu's own name, not translated. */
const FORMAT_NAMES: Record<string, string> = { musicxml: 'MusicXML', mid: 'MIDI', ogg: 'Ogg' }

/**
 * From this size a .gladmusic file is checked in the import Worker: the check takes about 0.4 s a
 * 100 KB, and most songs are far shorter than the Worker's own start is worth (quality.md,
 * Malformed files).
 */
const LONG_SCORE = 100 * 1024
const isLong = (bytes: Uint8Array) => bytes.length >= LONG_SCORE && typeof Worker !== 'undefined'

/** False too where the Worker itself fails: the page then finds out. */
async function opensInWorker(bytes: Uint8Array): Promise<boolean> {
  try {
    await (await import('./import-score')).checkInWorker(bytes)
    return true
  } catch {
    return false
  }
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

/** The example song: Pachelbel's Canon from the music library, fetched when asked for. */
const EXAMPLE_PIECE = 'classical-pachelbel-canon'
async function exampleScore(): Promise<{ doc: MusicDoc; bytes: Uint8Array }> {
  const text = await new LibraryFiles().piece(EXAMPLE_PIECE)
  return { doc: parseMusicFile(text), bytes: new TextEncoder().encode(text) }
}

/** The music editor, mounted directly in the shell page. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle & { showAccompaniment: () => boolean }> {
  let original = context.file
  const [strings, audioFormats] = await Promise.all([
    loadStrings(context.lang),
    audioExportFormats(),
  ])
  const exportFormats = EXPORT_FORMATS.filter(
    (format) => !AUDIO_EXPORTS.has(format.id) || audioFormats.includes(format.id as AudioFormat),
  )
  let initialReport: InterchangeNote[] = []
  let initialMix: MixNote[] = []
  let importedName: string | undefined
  // a score opened from .midi writes MIDI back as .midi (docs/spec/music.md, Editor wiring)
  const midiExtension = /\.midi$/i.test(original?.name ?? '') ? 'midi' : 'mid'
  let deriveName = !original
  let doc: MusicDoc
  /**
   * a file of a newer minor version: read-only until Save As, which writes this version's
   * file (docs/spec/music/editor.md, Files of a newer version)
   */
  let readOnly = false
  /** a package with sampled instruments: read-only for that reason (music.md, Instrument sounds as data) */
  let packaged = false
  if (original) {
    try {
      if (/\.(musicxml|mxl|msc[xz]|midi?|abc)$/i.test(original.name)) {
        // the converters load on use, in the import Worker (quality.md, Budgets)
        const { importInWorker } = await import('./import-score')
        const result = await importInWorker(original)
        doc = result.doc
        initialReport = result.report
        initialMix = result.mix
        importedName = `${sourceBase(original.name)}.${MUSIC_EXTENSION}`
        original = undefined
      } else {
        // a package with samples, and the check of kept sounds, load on use (format-ops.md,
        // Kept instrument sounds)
        packaged = isMusicPackage(original.bytes)
        const away = isLong(original.bytes)
        const opened = packaged
          ? (await import('@gladoffice/music-core/package')).readMusicPackage(original.bytes)
          : away
            ? await (await import('./import-score')).openInWorker(original)
            : await openMusicFile(original.bytes)
        doc = opened.doc
        // the Worker loaded this check for itself only
        if (away && keepsSounds(doc)) await loadVoiceCheck()
        readOnly = !!opened.newer || packaged
      }
    } catch (error) {
      throw new Error(
        translate(strings, 'notMusic', {
          name: context.file!.name,
          // the XML part limit (docs/spec/quality.md, Malformed files) in the UI language
          reason:
            error instanceof Error && error.name === 'PartTooLargeError'
              ? translate(strings, 'partTooLarge', {
                  limit: (error as Error & { limit: number }).limit / 1024 / 1024,
                })
              : // another file's JSON: plain words, not the parser's field names
                error instanceof MusicFileError && error.path === 'format'
                ? translate(strings, 'notGladmusic')
                : error instanceof Error
                  ? error.message
                  : String(error),
        }),
        { cause: error },
      )
    }
  } else doc = starterScore(translate(strings, 'untitledTitle'))
  let name =
    importedName ?? original?.name ?? nameFor(doc.meta.title, translate(strings, 'untitledTitle'))
  /**
   * whether the song is a file of its own: an opened or saved .gladmusic file shows its file
   * name in the tab, anything else (new, imported, a library piece) its name alone
   * (docs/spec/music/editor.md, New song › One name)
   */
  let ownFile = !!original && (!context.unsaved || !!context.named)
  const tabName = () => (ownFile ? name : sourceBase(name))
  let untitledId: string = crypto.randomUUID()
  let edited = !!importedName
  /** the running export's or import's Cancel (docs/spec/music.md, Interchange) */
  let running: AbortController | null = null
  const controller = new MusicController(doc)
  // a song opened with its recording holds it at once, before its strip loads
  // (music/reference.md): another tab's Remove must not delete it meanwhile
  let disposed = false
  if (doc.reference)
    void import('./reference/recording').then(
      ({ watchRecording }) => disposed || watchRecording(controller),
    )
  /** the scores Save has read back and found to open (by identity: each step is a new one) */
  const readBack = new WeakSet<MusicDoc>()
  controller.readOnly = readOnly
  if (packaged) controller.notice = 'sampledFile'
  const player = new Player()
  let agent: LazyMusicAgentSurface | undefined

  // the score's revision for the shell: one more on every step, an undo and a redo included
  // (docs/spec/shell.md, Save state); an imported score is a change from the file opened
  controller.edits = documentEdits(context, importedName ? 1 : 0)
  controller.onChange = (next) => {
    edited = true
    props.unsaved = true
    if (deriveName) {
      const derived = nameFor(next.meta.title, translate(strings, 'untitledTitle'))
      if (derived !== name) {
        name = derived
        context.onTitle(tabName())
      }
    }
    player.render(next)
  }
  controller.onStep = (from, to) => player.moveTo(from, to)
  player.render(doc, 0)

  async function showReport(report: InterchangeNote[], mix: MixNote[] = []): Promise<void> {
    if (!report.length && !mix.length) return
    const current = props.strings
    // a note repeated bar by bar is one line with its measures (music/interchange.md)
    const groups = groupReport(report)
    const lines = groups.slice(0, 50).map((note) =>
      translate(current, 'reportLine', {
        kind: translate(current, note.kind === 'dropped' ? 'reportDropped' : 'reportApproximated'),
        location: [
          note.part,
          note.measures.length === 1
            ? translate(current, 'reportMeasure', { n: note.measures[0]! })
            : note.measures.length
              ? translate(current, 'reportMeasures', { list: measureRanges(note.measures) })
              : undefined,
        ]
          .filter(Boolean)
          .join(', '),
        what: note.what,
        // a note about the whole file has no place: "Dropped: …"
      }).replace(' — : ', ': '),
    )
    if (groups.length > 50) lines.push(translate(current, 'reportMore', { n: groups.length - 50 }))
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
    await context.platform.dialogs.alert(lines.join('\n'), translate(current, 'interchangeReport'))
  }

  // an audio export of a score that makes no sound says so (Transport), unless the
  // reference recording goes into it (music/reference.md, Export)
  const silentAudio = () =>
    isSilent(controller.doc) && !(controller.doc.reference && player.referenceMix !== 'score')

  /**
   * The export as a file. `step` hears an audio export's steps for the status line: the
   * share rendered so far, then encoding and the share encoded where the encoder counts it;
   * aborting `signal` stops it (docs/spec/music.md, Interchange). `stems`: a ZIP of a file
   * per track in this sound format instead (music/interchange.md, Stems).
   */
  async function exportAs(
    format: string,
    bits: 16 | 24 = 16,
    step?: (next: { progress: number } | 'encoding' | { encoded: number }) => void,
    signal?: AbortSignal,
    stems?: { muted: boolean },
  ): Promise<OfficeFile & { infoDropped?: string[]; notices?: string[]; lowered?: string }> {
    const descriptor = exportFormats.find((entry) => entry.id === format)
    if (!descriptor) throw new Error(`Unsupported export format ${format}`)
    // the song fields an audio export leaves out: its format cannot hold them
    let dropped: string[] = []
    let bytes: Uint8Array
    let zipped = false
    let lowered: string | undefined
    if (stems) {
      const { stemsZip } = await untilAborted(import('./stems'), signal)
      const doc = $state.snapshot(controller.doc) as MusicDoc
      const zip = await stemsZip(doc, {
        format: format as AudioFormat,
        bits,
        ...stems,
        lang: props.lang,
        strings: props.strings,
        progress: wholePercents((share) => step?.({ progress: share })),
        ...(signal ? { signal } : {}),
      })
      if (!zip) throw new Error(translate(props.strings, 'nothingToPlay'))
      ;({ bytes, dropped, lowered } = zip)
      zipped = true
    } else if (format === 'musicxml' || format === 'abc' || format === 'mid' || format === 'midi') {
      // the score as it is now: the converters load on first use, off the first open
      const doc = $state.snapshot(controller.doc) as MusicDoc
      const { exportNotation } = await untilAborted(import('./import-score'), signal)
      const result = exportNotation(doc, format === 'midi' ? 'mid' : format)
      bytes = result.bytes
      // the file goes out while the report is read: an agent's export has a deadline
      void showReport(result.report)
    } else if (SCORE_EXPORTS.has(format)) {
      const { exportScore, scorePagePngs } = await untilAborted(import('./score-export'), signal)
      // characters no font could draw are never left out silently: the report lists them
      let missing = ''
      const doc = $state.snapshot(controller.doc) as MusicDoc
      const options = {
        lang: props.lang,
        strings: props.strings,
        // the export follows the score's Show accompaniment tracks and Show tempo
        accompaniment: props.accompaniment,
        tempo: props.showTempo,
        // the share of the systems drawn, a new whole percent only
        progress: wholePercents((share) => step?.({ progress: share })),
        missing: (chars: string) => (missing = chars),
        ...(signal ? { signal } : {}),
      }
      if (format === 'png') {
        // the PDF's pages: one PNG, or a zip of one a page (interchange.md, Score PDF and image)
        const pages = await untilAborted(scorePagePngs(doc, options), signal)
        if (pages.length > 1) {
          const { zipSync } = await import('fflate')
          const stem = sourceBase(name)
          bytes = zipSync(
            Object.fromEntries(
              pages.map((page, i) => [`${stem}-${i + 1}.png`, [page, { level: 0 }]]),
            ),
          )
          zipped = true
        } else bytes = pages[0]!
      } else bytes = await untilAborted(exportScore(doc, format as 'pdf', options), signal)
      if (missing) void showReport([{ kind: 'dropped', what: [...missing].join(' ') }])
    } else {
      // the export handle (Batch Convert, an agent) has no status line: the words go in the error
      if (silentAudio()) throw new Error(translate(props.strings, 'nothingToPlay'))
      // a new whole percent only
      // slow practice never reaches a file: the song is rendered again at its own tempo
      const full = player.speed === 1 ? player : new Player()
      let buffer
      try {
        if (full !== player) full.render(controller.doc, 0)
        buffer = await full.current(
          wholePercents((share) => step?.({ progress: share })),
          signal,
        )
      } finally {
        if (full !== player) full.dispose()
      }
      // the reference recording, when File › Export asks for it (music/reference.md, Export)
      const reference = controller.doc.reference
      if (reference && player.referenceMix !== 'score') {
        buffer = await (
          await import('./reference/recording')
        ).exportWithReference(reference, buffer, player.referenceMix)
        signal?.throwIfAborted()
      }
      if (format === 'wav') {
        // on use, never in the first open (kindBuild music, onUseAfterOpen)
        const { encodeWav } = await untilAborted(import('@gladoffice/music-core/wav'), signal)
        bytes = encodeWav([buffer.left, buffer.right], buffer.sampleRate, bits)
      } else {
        step?.('encoding')
        await nextPaint()
        // on use, like the WAV writer
        const { encodeAudio } = await untilAborted(import('./audio-encode'), signal)
        bytes = await encodeAudio(buffer, format as AudioFormat, {
          ...(signal ? { signal } : {}),
          progress: (share) => step?.({ encoded: share }),
        })
      }
      // the song's metadata in the file's own tags (interchange.md, Song metadata), through
      // the one writer of sound files with Info: what the format cannot hold is left out and
      // named
      const { writeSoundInfo } = await import('@gladoffice/audio-core/sound-write')
      const tagged = writeSoundInfo(bytes, soundTags(controller.doc.meta), { toSource: false })
      bytes = tagged.bytes
      dropped = tagged.dropped
    }
    signal?.throwIfAborted()
    return {
      id: crypto.randomUUID(),
      name: `${sourceBase(name)}${stems ? '-stems' : ''}.${zipped ? 'zip' : format === 'mid' ? midiExtension : format}`,
      bytes,
      mimeType: zipped ? 'application/zip' : descriptor.mimeType,
      lastModified: Date.now(),
      ...(lowered ? { lowered } : {}),
      // returned to every caller: the toolbar's note, a live export's `infoDropped`
      ...(dropped.length
        ? {
            infoDropped: dropped,
            notices: [translate(props.strings, 'infoDropped', { fields: dropped.join(', ') })],
          }
        : {}),
    }
  }

  // showing the accompaniment is remembered per document in this browser (One score)
  const accompanimentKey = `gladoffice.music.accompaniment:${original?.id ?? untitledId}`
  const storedAccompaniment = readLocalPref(accompanimentKey) !== 'off'
  // so is showing the opening tempo mark, off by default (Tempo in the transport)
  const tempoKey = `gladoffice.music.tempoMark:${original?.id ?? untitledId}`
  const storedTempo = readLocalPref(tempoKey) === 'on'
  const props = $state({
    /**
     * quick access's Save (docs/spec/shell.md, Quick access): an edit no save holds yet, or
     * a score never saved (the starter, an import, a library copy the shell says exists
     * nowhere yet), which has content from the start
     */
    unsaved: edited || !original || !!context.unsaved,
    /** a failed import, export or example: the status line shows it (docs/spec/quality.md) */
    failure: (readOnly ? { key: controller.notice } : null) as MusicMessage | null,
    /** an export or import in progress: the status line shows it (docs/spec/music.md, Interchange) */
    busy: null as MusicMessage | null,
    accompaniment: storedAccompaniment,
    showTempo: storedTempo,
    newSong: !context.file,
    onShowTempo(show: boolean) {
      props.showTempo = show
      writeLocalPref(tempoKey, show ? 'on' : 'off')
    },
    onAccompaniment(show: boolean) {
      props.accompaniment = show
      writeLocalPref(accompanimentKey, show ? 'on' : 'off')
    },
    controller,
    player,
    strings,
    lang: context.lang,
    onOpen: () => context.request?.('open'),
    onSave: () => context.request?.('save'),
    onSaveAs: () => context.request?.('save-as'),
    audioFormats,
    // the shell's music library at its route (docs/spec/music-library.md, Shell)
    musicLibrary: { href: '#/music-lib', open: () => context.request?.('music-library') },
    async onImport() {
      // an export or import already running: Import starts nothing (Editor wiring)
      if (props.busy) return
      let source: OfficeFile | undefined
      // Cancel beside the status stops the conversion (Editor wiring)
      let abort: AbortController | undefined
      try {
        ;[source] = await context.platform.files.open({ accept: IMPORT_TYPES, record: false })
        if (!source || props.busy) return
        props.failure = null
        props.busy = { key: 'importing', params: { name: source.name } }
        abort = running = new AbortController()
        // the step paints before the conversion
        await nextPaint()
        abort.signal.throwIfAborted()
        const { importInWorker } = await import('./import-score')
        const result = await importInWorker(source, abort.signal)
        abort.signal.throwIfAborted()
        props.busy = null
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
          ownFile = false
          controller.replace(result.doc)
          context.onTitle(tabName())
        }
        await showReport(result.report, result.mix)
      } catch (error) {
        if (!isPlatformCancellation(error))
          props.failure = {
            key: 'importFailed',
            params: {
              name: source?.name ?? '',
              // the message adds its own full stop
              reason: dropFinalStop(error instanceof Error ? error.message : String(error)),
            },
            error,
          }
      } finally {
        if (abort && running === abort) {
          props.busy = null
          running = null
        }
      }
    },
    async onExport(format: string, bits?: 16 | 24, stems?: { muted: boolean }) {
      // an import running: the export starts nothing (Editor wiring)
      if (props.busy?.key === 'importing') return
      // a second export while one runs joins it: it starts nothing and says so
      if (props.busy) {
        props.busy = { ...props.busy, key: 'exportStill' }
        return
      }
      if (!stems && (format === 'wav' || AUDIO_EXPORTS.has(format)) && silentAudio()) {
        props.failure = { key: 'nothingToPlay' }
        return
      }
      const name = FORMAT_NAMES[format] ?? format.toUpperCase()
      props.failure = null
      props.busy = { key: 'exporting', params: { format: name } }
      const still = () => props.busy?.key === 'exportStill'
      // Cancel beside the status stops this export (Interchange)
      const abort = (running = new AbortController())
      try {
        // the status paints before the score is rendered or encoded
        await nextPaint()
        abort.signal.throwIfAborted()
        const file = await exportAs(
          format,
          bits,
          (next) => {
            if (!props.busy) return
            props.busy =
              next === 'encoding'
                ? { key: still() ? 'exportStill' : 'exportEncoding', params: { format: name } }
                : 'encoded' in next
                  ? { ...props.busy, progress: next.encoded }
                  : { ...props.busy, progress: next.progress }
          },
          abort.signal,
          stems,
        )
        const { infoDropped, notices: _notices, lowered, ...written } = file
        // the song's fields this format cannot hold, named in the status line once the file
        // is written (a cancelled save writes nothing, so says nothing)
        if (!(await context.exportFile(written))) return
        if (infoDropped?.length)
          props.failure = { key: 'infoDropped', params: { fields: infoDropped.join(', ') } }
        if (lowered) showToast(lowered, 'info')
      } catch (error) {
        if (!isPlatformCancellation(error))
          props.failure = {
            key: 'exportFailed',
            params: { reason: error instanceof Error ? error.message : String(error) },
            error,
          }
      } finally {
        props.busy = null
        running = null
      }
    },
    onCancel: () => running?.abort(),
    async onOpenExample() {
      let example: Awaited<ReturnType<typeof exampleScore>>
      try {
        example = await exampleScore()
      } catch (error) {
        props.failure = {
          key: 'exampleFailed',
          params: { reason: error instanceof Error ? error.message : String(error) },
          error,
        }
        return
      }
      // the example opens in its own tab, named after the piece and unedited
      if (context.openNew)
        context.openNew({
          id: crypto.randomUUID(),
          name: nameFor(example.doc.meta.title, translate(props.strings, 'untitledTitle')),
          bytes: example.bytes,
          mimeType: MUSIC_MIME,
          lastModified: Date.now(),
        })
      else controller.replace(example.doc)
    },
  })
  const app = mount(MusicEditor, { target: container, props })
  // behind another tab the score rests (docs/spec/shell.md, Background tabs rest)
  player.front = context.front?.front ?? true
  const unwatchFront = context.front?.watch((front) => (player.front = front))
  // the shell's tab shows a speaker while the song sounds, and controls it (docs/spec/shell.md,
  // Tabs › Playing, Playback control on the tab); the position is polled while it sounds
  // A first Play that still prepares its audio is silent; once the tab shows the song
  // (sounding or paused), a wait for audio (a resume, a seek, a render running behind) keeps
  // it as playing, so the tab's control and its focus stay.
  let shown = false
  const sound = playbackReporter(context.onPlaying, () => {
    const playing = player.playing && (!player.waiting || shown)
    shown = playing || player.paused
    return {
      playing,
      paused: player.paused,
      position: player.position(),
      length: player.duration,
      seekable: player.duration > 0,
    }
  })
  // an export stops with the tab: closing it asks first (shell.md, Long actions)
  let busy: string | null = null
  const stopSounding = $effect.root(() => {
    $effect(() => {
      void [player.playing, player.waiting, player.paused, player.at, player.duration]
      sound.update()
    })
    $effect(() => {
      const format = props.busy?.params?.format
      const message =
        format === undefined
          ? controller.taking
          : translate(props.strings, 'closeStopsExport', { format: String(format) })
      if (message === busy) return
      busy = message
      context.onBusy?.(busy)
    })
  })
  context.onTitle(tabName())
  if (importedName) controller.edits.tell()
  // the newer file is never saved over: the first Save asks where (Save As)
  if (readOnly) context.onSaveAsFirst?.()
  if (initialReport.length || initialMix.length) {
    flushSync()
    void showReport(initialReport, initialMix)
  }

  // The agent surface exists only for a shell-minted mount session (docs/spec/music.md); it
  // loads with the first agent call.
  if (context.agentSessionId) {
    flushSync()
    agent = createLazyMusicAgentSurface(
      controller,
      player,
      () => props.strings,
      context.agentHost?.readAttachment?.bind(context.agentHost),
    )
  }

  return {
    async save(options): Promise<EditorCapture> {
      const captured = controller.edits.rev
      // a recovery copy of a read-only file is the file itself; a user's save is a Save As
      // (onSaveAsFirst) and writes this version's file
      if (original && (readOnly ? options?.background : !edited))
        return { ...original, rev: captured }
      // never a file that does not open again: a save, and a background recovery copy, read
      // it back once per state (a step's score is a new object); a refused recovery copy
      // leaves the shell's last one in place (format-ops.md, setBar)
      const doc = controller.doc
      let bytes: Uint8Array
      try {
        bytes = serialize(doc)
        if (!readBack.has(doc)) {
          // a hidden page may be gone the next moment, and nobody waits for it
          const away = options?.background && !document.hidden && isLong(bytes)
          if (!(away && (await opensInWorker(bytes)))) await openMusicFile(bytes)
          readBack.add(doc)
        }
      } catch (error) {
        throw new Error(translate(props.strings, 'scoreNotSaved'), { cause: error })
      }
      return {
        id: original?.id ?? untitledId,
        name,
        bytes,
        mimeType: MUSIC_MIME,
        lastModified: Date.now(),
        rev: captured,
      }
    },
    saveFormats: () => SAVE_FORMATS,
    // the tab's playback control (docs/spec/shell.md, Playback control on the tab)
    playback(command) {
      if (command.action === 'pause') player.pause()
      else if (command.action === 'stop') player.stop()
      else if (command.action === 'seek') player.seek(command.position)
      else if (player.playing) return
      // as the toolbar's Play (Transport)
      else if (isSilent(controller.doc) && !controller.doc.reference)
        props.failure = { key: 'nothingToPlay' }
      else
        void player.play().catch((error: unknown) => {
          if (!player.error)
            void playFailed(error, props.lang, player, (said) => (props.failure = said))
        })
    },
    saved(file: OfficeFile, savedRev?: number) {
      if (readOnly) {
        // saved as this version's file: editable from now on
        readOnly = controller.readOnly = false
        if (props.failure?.key === controller.notice) props.failure = null
      }
      original = file
      name = file.name
      ownFile = true
      deriveName = false
      // a change made while the shell wrote the file is not in it, an undo included
      edited =
        savedRev === undefined
          ? new TextDecoder().decode(serialize(controller.doc)) !==
            new TextDecoder().decode(file.bytes)
          : savedRev !== controller.edits.rev
      props.unsaved = edited
    },
    exportFormats: () => exportFormats,
    exportAs: (format: string) => exportAs(format),
    // the new-song card, while it shows, keeps the focus the shell hands over
    focus: () =>
      (
        container.querySelector<HTMLElement>('.music-new-song [aria-pressed="true"]') ??
        container.querySelector<HTMLElement>('.music-score')
      )?.focus(),
    undo: () => controller.undo(),
    redo: () => controller.redo(),
    // the file is edited in another window (docs/spec/shell.md, Same file in several windows)
    setReadOnly: (locked) => void (controller.lockedElsewhere = locked),
    setLang(lang: string) {
      props.lang = lang
      void loadStrings(lang).then((next) => {
        if (props.lang === lang) props.strings = next
      })
    },
    setTheme() {
      // chrome follows the shared tokens; the score is always black on white paper
    },
    ...(agent ? { agent } : {}),
    /** whether the score shows the accompaniment, for the PDF and image export */
    showAccompaniment: () => props.accompaniment,
    dispose() {
      agent?.dispose()
      unwatchFront?.()
      stopSounding()
      sound.dispose()
      if (busy) context.onBusy?.(null)
      player.dispose()
      disposed = true
      controller.referenceWatch?.close()
      void unmount(app)
    },
  }
}
