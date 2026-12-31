// SPDX-License-Identifier: Apache-2.0
/**
 * The Audio editor kind (docs/spec/audio.md): opens a sound file, or starts an empty
 * stereo 48 kHz document, in a normal tab with the shared File menu and Quick access.
 */
import { mount, unmount } from 'svelte'
import type {
  EditorCapture,
  EditorContext,
  EditorHandle,
  OfficeFile,
  SaveFormat,
} from '@gladoffice/platform'
import { AudioDoc, keepSourceMedia } from '@gladoffice/audio-core'
import { hasScore, isGladsoundBytes, onlyGladsound } from '@gladoffice/audio-core/score-bytes'
import type { ProjectInfo, ProjectWarning } from '@gladoffice/audio-core/project'
import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import type { EncodingId, HowWritten } from '@gladoffice/audio-core/sound-write'
import type { RecoverySource } from '@gladoffice/audio-core/recovery-source'
import AudioEditor from './AudioEditor.svelte'
import { duckingFields } from './Track.svelte'
import Opening from './Opening.svelte'
import { createLazyAudioAgentSurface } from './agent/lazy'
import { AudioController } from './controller.svelte'
import { asRecorded } from '@gladoffice/audio-core/recorded'
import {
  ACCEPT,
  availableFormats,
  BITRATES,
  FORMATS,
  formatOf,
  isProject,
  isProjectFormat,
  WRITES,
  type FormatId,
} from './formats'
import { stringsFor, text, uiLang, type Key } from './i18n'
import { documentEdits } from '@gladoffice/platform/document-edits'
import type { ExportSettings } from '@gladoffice/platform/export-settings'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { playbackReporter } from '@gladoffice/platform/playback'
import { sameBytes } from '@gladoffice/platform/same-bytes'
import { withBeat } from '@gladoffice/platform/with-beat'

function pickFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = ACCEPT
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.oncancel = () => resolve(null)
    input.click()
  })
}

const base = (name: string) => name.replace(/\.[^.]+$/, '')

/**
 * a label alone is saved into a WAV and a FLAC; an MP3 or an Ogg keeps labels too, but is never
 * encoded again for them alone (docs/spec/audio.md, Labels)
 */
const holdsLabels = (encoding: EncodingId | undefined) => /^(?:wav|flac)/.test(encoding ?? '')

type TagParts = (typeof import('./sound-info'))['soundInfoParts']
let tagParts: TagParts | undefined
/** a document whose mix is all of it, for a recovery copy: every setting counts */
const onePlainTrack = (doc: AudioDoc): boolean => {
  const [track, ...others] = doc.tracks
  return (
    !others.length &&
    (!track || (asRecorded(track) && !track.solo && !track.colour && !hasScore([track]))) &&
    !onlyGladsound(doc)
  )
}
/** a document a sound file holds only the mix of, for a save (docs/spec/shell.md, Save as type) */
const onlyMixed = (tracks: AudioDoc['tracks']): boolean =>
  tracks.filter((track) => track.clips.length).length > 1 || hasScore(tracks)

/**
 * The tag reader and the one writer of Info into sound files (docs/format/gladaudio.md, One
 * save rule; sound-info.ts), one chunk (`sound-tags`) kept out of the first open
 * (docs/spec/audio.md, Budgets): a sound file's open loads it beside its decoding, a save or
 * export of a sound before it writes, and the shell preloads it while idle after the opening
 * (likelyAfterOpen). Every synchronous use (`tags()`) runs only after one of those: while a
 * sound file is on disk or once a sound was written.
 */
async function loadTagParts(): Promise<TagParts> {
  tagParts ??= (await import('./sound-info')).soundInfoParts
  return tagParts
}
const tags = (): TagParts => {
  if (!tagParts) throw new Error('the sound tag reader is not loaded')
  return tagParts
}

/** each reader warning's sentence, by its code (docs/spec/audio.md, Project file) */
const WARNING_KEYS: Partial<Record<ProjectWarning['code'], Key>> = {
  unused_source: 'projectUnusedSources',
  unknown_entry: 'projectUnknownEntries',
  source_length: 'projectSourceLength',
  unplayable_source: 'projectUnplayable',
}

/** what a project's reader found, one sentence a kind with its count, or '' */
function openWarnings(
  warnings: readonly ProjectWarning[],
  say: (key: Key, count: number) => string,
): string {
  const counts = new Map<Key, number>()
  for (const w of warnings) {
    const key = WARNING_KEYS[w.code]
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts].map(([key, count]) => say(key, count)).join(' ')
}

/**
 * "Decoding…" with Cancel while an opening file decodes, before the editor mounts
 * (docs/spec/audio.md, Long actions › Opening). The live region is in the page before its
 * message.
 */
function showOpening(container: HTMLElement, label: string, cancel: string, onCancel: () => void) {
  const props = $state({ label: '', cancel, onCancel })
  const view = mount(Opening, { target: container, props })
  props.label = label
  return () => void unmount(view)
}

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  let original = context.file
  const lang = uiLang(context.lang)
  const strings = await stringsFor(lang)
  let doc: AudioDoc
  let bits: 16 | 24 = 16
  let codec: string | undefined
  // a project's own fields (docs/spec/audio.md, Project file); absent for a sound file
  let info: ProjectInfo | undefined
  // an opened sound's text tags for the project made of it, and what a project cannot hold
  let otherTags: ReturnType<TagParts['projectTags']> = { left: [] }
  // what the project's reader found, shown once the editor is up
  let warnings: ProjectWarning[] = []
  // the sound file on disk holds this document's sound: a save with no sound or Info edit
  // since (doc.soundEdited) may keep its bytes (docs/format/gladaudio.md, One save rule);
  // false for a project
  let onDisk = false
  // the Info the sound file on disk holds, as read
  let diskMeta: AudioDoc['meta'] = {}
  // the Info of an opened `.gladsound`: its file's own stays until this changes
  let soundMeta: AudioDoc['meta'] = {}
  // the labels it holds
  let diskLabels: AudioDoc['labels'] = []
  // the sound file's actual encoding, sniffed from its bytes (soundEncoding): what a plain
  // Save keeps and encodes into, never the one its name says
  let sourceEncoding: EncodingId | undefined
  // a tab restored from its recovery copy, a WAV: what its own file held beside the sound,
  // until a save writes that file (docs/spec/audio.md, Recovery)
  let restored: Omit<RecoverySource, 'moved'> | undefined

  /**
   * The opened file decoded, with the step "Decoding…" and Cancel in front of the shell's
   * loading screen once the browser's decoder starts (shell.md, Opening).
   */
  async function opening<T>(
    file: OfficeFile,
    work: (signal: AbortSignal, decoding: () => Promise<void>) => Promise<T>,
  ): Promise<T> {
    const abort = new AbortController()
    let closeOpening: (() => void) | undefined
    try {
      return await work(abort.signal, async () => {
        closeOpening ??= showOpening(
          container,
          text(strings, lang, 'decoding'),
          text(strings, lang, 'cancel'),
          () => abort.abort(),
        )
        context.onOpeningProgress?.(true)
        await nextPaint()
      })
    } catch (error) {
      // the tab's failure panel says so, with Try again (shell.md, Opening)
      if (abort.signal.aborted)
        throw new DOMException(
          text(strings, lang, 'openCancelled', { name: file.name }),
          'AbortError',
        )
      // a project of a newer major: the shell's newer-file panel finds it as the cause; a
      // decoder that does not load fails the opening with its own error (Try again)
      const { decodeFailure } = await import('./decode')
      throw new Error(text(strings, lang, decodeFailure(file.bytes, error), { name: file.name }), {
        cause: error,
      })
    } finally {
      if (closeOpening) {
        closeOpening()
        context.onOpeningProgress?.(false)
      }
    }
  }

  if (original && (await isProject(original.bytes))) {
    // the project with its tracks, clips and labels; its reader loads only now
    const bytes = original.bytes
    // a folder's files GladOffice does not own (a note) never reach the editor (The package)
    const opened = await opening(original, async (signal, decoding) =>
      (await import('./project')).openProject(bytes, { signal, decoding }),
    )
    doc = opened.doc
    info = opened.info
    warnings = opened.warnings
    bits = info.bits
    // the settings of a track that ducks stand with it when the editor shows; a failed load
    // is said by the track (Track.svelte)
    if (doc.tracks.some((track) => track.ducking)) await duckingFields.load().catch(() => {})
  } else if (original && isGladsoundBytes(original.bytes)) {
    // made here, its document behind its samples (docs/spec/sound-effects.md, .gladsound documents)
    const { bytes, name } = original
    doc = await opening(original, async () =>
      (await import('@gladoffice/audio-core/gladsound')).gladsoundDoc(bytes, base(name)),
    )
    soundMeta = doc.meta
  } else if (original) {
    const file = original
    // the decoder and the tag reader load together, out of the first open (loadTagParts;
    // docs/spec/audio.md, Budgets)
    const [decoded, parts] = await Promise.all([
      opening(file, async (signal, decoding) =>
        (await import('./decode')).decodeAudio(file.bytes, { signal, decoding }),
      ),
      loadTagParts(),
    ])
    const { chapterLabels, projectTags, soundInfo, soundEncoding, recoverySource } = parts
    bits = decoded.bits
    codec = decoded.codec
    const kept = recoverySource(file.bytes)
    const bytes = kept?.wav ?? file.bytes
    if (kept) {
      restored = { head: kept.head, meta: kept.meta }
      const { keepsTags: _recovery, ...plain } = file
      original = { ...plain, bytes }
    }
    // a project saved from this tab keeps the file's own bytes (docs/format/gladaudio.md,
    // Media), never a video's, judged by its bytes; the tab holds them anyway, and the project
    // writer keeps them only when they are no video and its reader takes them back the same
    // (`keepableSource`), so the first open loads none of that code
    keepSourceMedia(decoded.channels, {
      bytes,
      rate: decoded.sampleRate,
      channels: decoded.channels.length,
      frames: decoded.channels[0]?.length ?? 0,
      name: file.name,
    })
    doc = AudioDoc.fromChannels(decoded.channels, decoded.sampleRate, base(original.name))
    // the file's tags are the document's meta (docs/format/gladaudio.md, The project's tags);
    // Info is edited only in a WAV or FLAC whose tags read with certainty (Tags)
    const tags = soundInfo(restored?.head ?? bytes)
    const meta = restored?.meta ?? tags.meta
    sourceEncoding = soundEncoding(bytes)
    // a WAV's cue points or a compressed file's chapters; a restored tab's are in its WAV copy
    const chapters = restored ? undefined : tags.chapters
    const labels =
      decoded.labels ?? (chapters && chapterLabels(chapters, doc.sampleRate, doc.length))
    if (labels || Object.keys(meta ?? {}).length)
      doc = new AudioDoc(doc.sampleRate, doc.channelCount, doc.tracks, labels, meta)
    if (tags.locked) doc.infoLocked = tags.locked
    otherTags = projectTags(restored?.head ?? bytes)
    doc.labelsHeld = holdsLabels(sourceEncoding)
    onDisk = true
    // the sound its copy holds is no longer where the file's cue sheet says
    if (kept?.moved) doc.markSaved({ ...doc.state, places: {} })
    diskMeta = doc.meta
    diskLabels = doc.labels
  } else
    doc = new AudioDoc(48000, 2, [AudioDoc.newTrack(text(strings, lang, 'trackName', { n: 1 }))])

  const formats = await availableFormats(doc.sampleRate, doc.channelCount, bits)
  // a file in a format this browser does not write saves as WAV beside the original
  let name = original?.name ?? 'Untitled.wav'
  // a project saves as a project in the form it came in, whatever its name says
  const projectFormat: FormatId | undefined = info
    ? original?.form === 'folder'
      ? 'gladaudio_folder'
      : 'gladaudio'
    : undefined
  let format: FormatId = projectFormat ?? formatOf(name, formats, bits, original?.form) ?? 'wav'
  let converted = Boolean(original && !projectFormat && !formatOf(name, formats, bits))
  const openedAs = name
  if (converted) name = `${base(name)}.wav`
  // a codec this format's encoder does not write (Ogg Vorbis): Save is Save As
  const writes = WRITES[format]
  let foreign = codec && writes && codec !== writes.codec ? format : undefined
  const untitledId = crypto.randomUUID()
  let savingFormat = format
  // the state each of the last saves handed out was mixed from: `saved` marks that one clean,
  // so an edit made while the encoder ran or the shell wrote stays unsaved; the shell may
  // hand back a copy of the bytes (an outside agent's save), so they match by content too
  // (docs/spec/audio.md, Long actions)
  let handedOut: { bytes: Uint8Array; state: AudioDoc['state'] }[] = []
  const handOut = (bytes: Uint8Array, state = doc.state) => {
    handedOut = [{ bytes, state }, ...handedOut.filter((h) => h.bytes !== bytes)].slice(0, 2)
  }
  // the recovery copy being encoded, stopped by the next one or a save
  let recoveryStop: AbortController | undefined
  // the shell adopted a file whose sound no snapshot names: it is not the saved state, so
  // Save never hands it back as the unchanged file and the tab stays unsaved
  let adoptedUnknown = false
  // an Info edit of a sound file is refused unless a save into it takes all of it, so a save
  // never writes less than was asked (Tags)
  const checkInfo = (meta: AudioDoc['meta']) =>
    original ? tags().infoFault(restored?.head ?? original.bytes, meta) : undefined
  if (onDisk && !doc.infoLocked) doc.infoCheck = checkInfo
  /**
   * a sound file written with the document's Info through the one writer every sound file
   * with Info goes through (docs/format/gladaudio.md, One save rule): into another file the
   * fields its format cannot hold are left out and named in `dropped`; into the file itself
   * such a field refuses the save, named
   */
  const tagged = (
    bytes: Uint8Array,
    meta: AudioDoc['meta'],
    how: HowWritten = { toSource: false },
  ) => {
    const { writeSoundInfo, InfoNotWritten } = tags()
    try {
      return writeSoundInfo(bytes, meta, { tags: info?.tags, ...how })
    } catch (error) {
      if (!(error instanceof InfoNotWritten)) throw error
      throw new Error(controller.t('infoNotWritten', { reason: error.message }), { cause: error })
    }
  }
  /** the toolbar note naming the fields a file written could not hold, or '' */
  const droppedNote = (dropped: Iterable<string>) => {
    const fields = new Set(dropped)
    const labels = fields.delete('labels') ? controller.t('labelsNotKept') : ''
    const info = fields.size ? controller.t('infoDropped', { fields: [...fields].join(', ') }) : ''
    return [info, labels].filter(Boolean).join(' ')
  }

  const props = $state({
    controller: undefined as unknown as AudioController,
    title: name,
    unsaved: converted || !!context.unsaved,
    canUndo: false,
    canRedo: false,
    onOpen: () => context.request?.('open'),
    onSave: () => context.request?.('save'),
    onSaveAs: () => context.request?.('save-as'),
  })
  const controller = new AudioController(
    doc,
    () => {
      props.canUndo = doc.canUndo
      props.canRedo = doc.canRedo
      // the tab stays unsaved until a save, even when undo comes back to the saved sound, as
      // the shell's does
      props.unsaved ||= doc.dirty || converted
      const { labelsGone } = doc
      if (labelsGone.length)
        controller.inform(
          controller.t('labelsGone', {
            count: labelsGone.length,
            names:
              labelsGone
                .slice(0, 3)
                .map((l) => l.text)
                .join(', ') + (labelsGone.length > 3 ? '…' : ''),
          }),
        )
    },
    () => sound.update(),
    pickFile,
  )
  // the project's revision for the shell: one more on every change of its state, an undo and a
  // redo included (docs/spec/shell.md, Save state); a converted file is a change from the file
  controller.edits = documentEdits(
    {
      onDirty(dirty) {
        context.onDirty(dirty)
        tellFormats()
      },
      // read at every report, as documentEdits itself does
      get onEdit() {
        return context.onEdit && ((rev: number) => (context.onEdit!(rev), tellFormats()))
      },
    },
    converted ? 1 : 0,
  )
  // the shell hears when the sound formats become copies of the mix, and when no longer
  let mixes = false
  // and a .gladsound is offered only while the document is one
  let oneSound = false
  const offered = () => formats.filter((f) => f.id !== 'gladsound' || onlyGladsound(doc))
  // of a .gladsound a sound file holds only the samples
  const copies = () => format === 'gladsound' || onlyMixed(doc.tracks)
  const saveFormats = () => {
    mixes = copies()
    oneSound = !!onlyGladsound(doc)
    const whole = (f: SaveFormat) => f.project || f.id === 'gladsound'
    return mixes
      ? offered().map((f) => (whole(f) ? f : { ...f, export: true as const }))
      : offered()
  }
  const tellFormats = () => {
    if (copies() !== mixes || !!onlyGladsound(doc) !== oneSound)
      context.onSaveFormats?.(saveFormats())
  }
  // the tab's speaker and its playback control (docs/spec/shell.md, Playback control on the tab)
  const sound = playbackReporter(context.onPlaying, () => ({
    playing: controller.playing,
    // an effect's preview is a plain sound for the tab
    controls: !controller.previewing,
    paused: controller.paused,
    // behind another tab the playhead rests while the sound plays on
    position:
      (controller.playing ? controller.player.position() : controller.playhead) / controller.rate,
    length: controller.doc.length / controller.rate,
    seekable: true,
  }))
  const stopSound = $effect.root(() => {
    $effect(() => {
      void [controller.playing, controller.paused, controller.playhead]
      sound.update()
    })
  })
  controller.strings = strings
  controller.lang = context.lang
  // behind another tab the editor rests (docs/spec/shell.md, Background tabs rest)
  controller.setFront(context.front?.front ?? true)
  const unwatchFront = context.front?.watch((front) => controller.setFront(front))
  // Export label ranges: a ZIP of one WAV per range label (docs/spec/audio.md, Labels), from
  // Edit › Export label ranges and the agent's export
  async function labelsFile() {
    const [{ labelZip }] = await Promise.all([import('./label-export'), loadTagParts()])
    const how = { toSource: false, source: tagSource(), from: doc }
    const zip = labelZip(doc, bits, (part, meta) => tagged(part, meta, how))
    const file: OfficeFile = {
      id: crypto.randomUUID(),
      name: `${base(name)} labels.zip`,
      bytes: zip.bytes,
      mimeType: 'application/zip',
      lastModified: Date.now(),
    }
    return { file, count: zip.count, dropped: zip.dropped }
  }
  const sayFailure = (error: unknown) => {
    controller.message = error instanceof Error ? error.message : String(error)
  }
  controller.exportLabels = async () => {
    try {
      const zip = await controller.runTask(() => controller.t('working'), labelsFile, false)
      if (!zip?.count) return
      const written = await context.exportFile(zip.file)
      if (written)
        controller.inform(
          [controller.t('labelsExported', { count: zip.count }), droppedNote(zip.dropped)]
            .filter(Boolean)
            .join(' '),
        )
    } catch (error) {
      // a part that cannot hold the Info refuses the export (Tags), or the ZIP is not written
      sayFailure(error)
    }
  }
  // a take is not in the document until it is a track: closing asks first, and one that does
  // not decode is offered as its own bytes (docs/spec/audio.md, Record)
  controller.onTake = async (recording, failed) => {
    if (failed && !(await keepTake(failed).catch(sayFailure)))
      controller.message = `${controller.t('recordingNotKept')} ${controller.message}`.trim()
    context.onBusy?.(recording ? controller.t('recordingBusy') : null)
  }
  /** false when the user, or another save prompt, dismissed the offer */
  async function keepTake(take: Blob): Promise<boolean> {
    const type = take.type.split(';')[0] || 'audio/webm'
    const ext = /ogg/.test(type)
      ? 'ogg'
      : /mp4|aac/.test(type)
        ? 'm4a'
        : /wav/.test(type)
          ? 'wav'
          : 'webm'
    return context.exportFile({
      id: crypto.randomUUID(),
      name: `${controller.t('recordingName', { n: 1 })}.${ext}`,
      bytes: new Uint8Array(await take.arrayBuffer()),
      mimeType: type,
      lastModified: Date.now(),
    })
  }
  // the sound effects library opens in the shell (docs/spec/libraries.md, 2)
  if (context.openLibrary) controller.openLibrary = context.openLibrary.bind(context)
  if (context.openLinked) controller.openLinked = context.openLinked.bind(context)
  props.controller = controller
  // why the tab is named .wav and unsaved before any edit
  if (converted)
    controller.inform(
      text(strings, lang, 'savedAsWav', {
        format: /\.([^.]+)$/.exec(openedAs)?.[1]?.toUpperCase() ?? '',
        name,
      }),
    )
  const app = mount(AudioEditor, { target: container, props })
  context.onTitle(name)
  if (converted) controller.edits.tell()
  // a project of a newer minor: read-only until Save As, with the shell's newer-minor strip
  if (info?.newer) {
    context.onSaveAsFirst?.()
    context.onImportReport?.({ compat: [], items: [], newer: info.newer })
  }
  // what the project's reader found (docs/spec/audio.md, Project file)
  const found = openWarnings(warnings, (key, count) => controller.t(key, { count }))
  if (found) controller.inform(found)
  // only for a shell-minted mount session; the surface loads with the first agent call
  const agent = context.agentSessionId
    ? createLazyAudioAgentSurface(
        controller,
        context.agentHost?.readAttachment?.bind(context.agentHost),
      )
    : undefined

  /**
   * A save's bytes in `id`: the project (docs/spec/audio.md, Project file), else the sound
   * file by the One save rule (sound-info.ts, soundBytes, which comes with the tag parts:
   * out of the first open). `quiet` (a recovery copy, the agent's export) shows no status;
   * `inPlace`: the destination is the source file itself (a plain Save); `chosen`: the format
   * was chosen (Save As, an export); `recovery`: a recovery copy, which `signal` stops;
   * `onProgress`: the shell's save is still moving. `dropped`: the fields left out.
   */
  async function bytesFor(
    id: FormatId,
    kbps: number | undefined,
    quiet: boolean,
    {
      inPlace = false,
      chosen = false,
      recovery = false,
      onProgress,
      signal,
    }: {
      inPlace?: boolean
      chosen?: boolean
      recovery?: boolean
      onProgress?: () => void
      signal?: AbortSignal
    } = {},
  ): Promise<{ bytes: Uint8Array; state: AudioDoc['state']; rev: number; dropped: string[] }> {
    if (isProjectFormat(id)) {
      // the project is written from the state at its start, frozen: an edit made while it is
      // written stays unsaved (docs/spec/audio.md, Long actions)
      const write = async () => {
        const state = doc.state
        const at = controller.edits.rev
        const frozen = new AudioDoc(
          doc.sampleRate,
          doc.channelCount,
          state.tracks,
          state.labels,
          state.meta,
        )
        // its sounds' first FLAC encode counts nothing
        const bytes = await withBeat(onProgress, async () =>
          (await import('./project')).saveProject(frozen, projectInfo(), signal),
        )
        return { bytes, state, rev: at, dropped: info ? [] : otherTags.left }
      }
      return quiet ? write() : controller.runTask(() => controller.t('saving'), write)
    }
    if (id === 'gladsound') {
      const { state } = doc
      const { rev } = controller.edits
      const { wholeGladsound } = await import('@gladoffice/audio-core/gladsound')
      const whole = wholeGladsound(state, soundMeta)
      if (!whole) throw new Error('not one .gladsound')
      return { ...whole, state, rev }
    }
    // no await once loaded: "Saving…" shows in the same turn as the Save (Long actions)
    const { soundBytes } = tagParts ?? (await loadTagParts())
    return soundBytes(
      id,
      kbps,
      quiet,
      { inPlace, chosen, explicit: chosen && BITRATES[id] !== undefined, recovery },
      {
        ...(onProgress ? { onProgress } : {}),
        ...(signal ? { signal } : {}),
        doc,
        revision: () => controller.edits.rev,
        controller,
        source: ownSource(),
        tagSource: tagSource(),
        diskMeta,
        diskLabels,
        tagged,
      },
    )
  }

  /** what a project keeps beside the document: its own, or for one made of a sound its text tags */
  const projectInfo = (): ProjectInfo =>
    info ?? { bits, ...(otherTags.tags ? { tags: otherTags.tags } : {}) }
  /** the opened file's bytes, when the file on disk holds this document's sound */
  const ownSource = () =>
    original && onDisk && !foreign && !converted && !adoptedUnknown ? original.bytes : undefined
  /** the file whose tags a save keeps or names, also in a codec not written here */
  const tagSource = () => restored?.head ?? (foreign && onDisk ? original?.bytes : ownSource())

  /** the WAV of a recovery copy with what the tab's own file holds beside its sound */
  const recoveryCopy = (wav: Uint8Array, meta: AudioDoc['meta']) =>
    restored
      ? tags().recoveryCopy(wav, restored.head, meta, doc.moved)
      : tags().recoveryCopy(wav, ownSource(), meta, doc.moved, name)

  /** the format the opened file's own encoding is written in, or undefined (sound-info.ts) */
  const sourceTarget = () => tags().sourceTarget(sourceEncoding, original?.bytes, formats)

  /** the bitrate chosen last in each lossy format: the next Save As preselects it */
  const bitrates: Partial<Record<FormatId, number>> = {}
  // a restored MP3's own rate, or the next one offered
  const ownKbps = restored && tags().mp3Kbps(restored.head)
  if (ownKbps) bitrates.mp3 = BITRATES.mp3!.choices.find((kbps) => kbps >= ownKbps) ?? 320
  const bitrateOf = (id: FormatId) => bitrates[id] ?? BITRATES[id]?.start
  /** a batch's or an agent's chosen rate when the format offers it (conversions.md 10.3) */
  const kbpsFor = (id: FormatId, given: number | undefined) =>
    given !== undefined && BITRATES[id]?.choices.includes(given) ? given : bitrateOf(id)

  /** Save As MP3 or Ogg Opus: the bitrate, asked in a dialog loaded on use; null on Cancel */
  const askBitrate = async (id: FormatId, onProgress?: () => void) =>
    (await (await loadTagParts()).bitrateDialog()).askBitrate(
      container,
      BITRATES[id]!,
      bitrateOf(id)!,
      (key, params) => controller.t(key, params),
      onProgress,
    )

  /** tracks with sound the mix leaves out: muted, or not soloed beside a solo (A-N10) */
  function leftOut(): string[] {
    const solo = doc.tracks.some((t) => t.solo)
    const count = doc.tracks.filter((t) => t.clips.length && (t.mute || (solo && !t.solo))).length
    return count ? [controller.t('mutedLeftOut', { count })] : []
  }

  /** Export label ranges for the agent: listed once a range label exists, as the menu item */
  const LABELS: SaveFormat = {
    id: 'labels',
    extensions: ['zip'],
    mimeType: 'application/zip',
    export: true,
  }

  /** the mix in a Save As format, or the label ranges, for the agent's export (written nowhere) */
  async function exportAs(
    id: string,
    options?: { settings?: ExportSettings },
  ): Promise<EditorCapture> {
    if (id === LABELS.id) {
      const { file, dropped } = await labelsFile()
      return dropped.length ? { ...file, infoDropped: [...new Set(dropped)] } : file
    }
    const chosen = formats.find((f) => f.id === id) as (typeof FORMATS)[number] | undefined
    if (!chosen) throw new Error(`Cannot export as ${id}`)
    // never a dialog for the agent: its given bitrate, else the last one chosen, else the default
    const kbps = kbpsFor(chosen.id, options?.settings?.bitrate)
    const { bytes, dropped } = await bytesFor(chosen.id, kbps, true, {
      chosen: true,
    })
    const note = droppedNote(dropped)
    return {
      ...(dropped.length ? { infoDropped: [...new Set(dropped)] } : {}),
      ...(note ? { notices: [note] } : {}),
      id: original?.id ?? untitledId,
      name: chosen.extensions.includes(/\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? '')
        ? name
        : `${base(name)}.${chosen.extensions[0]}`,
      bytes,
      mimeType: chosen.mimeType,
      lastModified: Date.now(),
    }
  }

  return {
    async save(options): Promise<EditorCapture> {
      // the revision of the state handed back unencoded; an encoded save answers with the one
      // it mixed (docs/spec/shell.md, Save state)
      const captured = controller.edits.rev
      // a plain Save that names the format the document is in already chooses nothing
      const plain = options?.ownFormat && options.format === format
      const chosen = plain ? undefined : FORMATS.find((f) => f.id === options?.format)
      // a restored tab's plain Save, into the file its copy was taken of
      const intoOwn = !!options?.ownFormat && !!chosen && !!restored
      // a sound edit of a file whose encoding this editor does not write: never another
      // encoding under its name, so Save is Save As (One save rule)
      const unwritable = onDisk && !converted && doc.soundEdited && !sourceTarget()
      if ((foreign || unwritable) && !chosen && !options?.background) {
        // only tags it would lose: for a coding not written here Save As offers the same format
        const reason = !foreign && original && tags().tagLoss(original.bytes)
        if (reason) controller.inform(controller.t('infoNotWritten', { reason }))
        // never rewritten in place silently: asked again as Save As, once this save ends
        setTimeout(() => context.request?.('save-as'))
        throw new DOMException('Save as another codec', 'AbortError')
      }
      // a newer project's Save is a Save As: its file is never handed back as saved, which
      // would make the tab editable over it (docs/format/gladaudio.md, Versions)
      if (info?.newer && !chosen && !options?.background) {
        setTimeout(() => context.request?.('save-as'))
        throw new DOMException('Save a newer project as a copy', 'AbortError')
      }
      // more than its one sound now: a .gladsound no longer holds the document
      const outgrown = format === 'gladsound' && !chosen && !onlyGladsound(doc)
      if (outgrown && !options?.background) {
        setTimeout(() => context.request?.('save-as'))
        throw new DOMException('Save more than a .gladsound as another format', 'AbortError')
      }
      // the editor takes the chosen format and name only in `saved`, which a copy in another
      // format never calls (shell.md, Save as type); a cancelled save changes nothing
      // a plain Save writes the file's own encoding, whatever its name says
      const own = chosen?.id ?? (onDisk && !converted ? sourceTarget()?.id : undefined) ?? format
      // a sound tab's recovery copy is a WAV at the file's depth, whatever the tab saves as:
      // quick and lossless (owner decision, 2026-12-17; docs/spec/audio.md, Recovery)
      const background =
        !!options?.background && !isProjectFormat(own) && (own !== 'gladsound' || outgrown)
      // more than a WAV holds is a project, restored as a new one; where storage has no room for
      // that, or it cannot be made, the WAV of the mix, which a restored tab saves elsewhere
      const layered = background && (outgrown || !onePlainTrack(doc))
      let asProject = layered && !options?.small
      const mixAs: FormatId = bits === 24 ? 'wav24' : 'wav'
      let writing: FormatId = asProject ? 'gladaudio' : background ? mixAs : own
      if (!options?.background) savingFormat = own
      const fileName = background
        ? `${base(name)}.wav`
        : chosen && !chosen.extensions.some((ext) => name.toLowerCase().endsWith(`.${ext}`))
          ? `${base(name)}.${chosen.extensions[0]}`
          : name
      if (original && !doc.dirty && !converted && !adoptedUnknown && !chosen) {
        handOut(original.bytes)
        // the file as it is: the Info it does not hold is named again, derived from what it
        // holds (diskMeta, read back), so every Save says what the file lacks (review r12)
        const lacking = onDisk ? tags().unheld(doc.meta, diskMeta) : []
        if (onDisk && !tags().sameLabels(doc.labels, diskLabels)) lacking.push('labels')
        const note = options?.background ? '' : droppedNote(lacking)
        return {
          ...original,
          ...(restored && options?.background ? recoveryCopy(original.bytes, doc.meta) : {}),
          rev: captured,
          ...(lacking.length ? { infoDropped: lacking, ...(note ? { notices: [note] } : {}) } : {}),
        }
      }
      // a newer project is never written over: a recovery copy is the file itself, a user's
      // save is a Save As (onSaveAsFirst) and writes this version's project
      if (original && info?.newer && options?.background) return { ...original, rev: captured }
      // Save As MP3 or Opus asks the bitrate; Save, a recovery copy and an AI's save take
      // the last one (docs/spec/agent-rpc.md, No editor dialog on an AI save)
      if (chosen && BITRATES[chosen.id] && !intoOwn && !options?.background && !options?.agent) {
        const kbps = await askBitrate(chosen.id, options?.onProgress)
        if (kbps === null) throw new DOMException('Save canceled', 'AbortError')
        bitrates[chosen.id] = kbps
      }
      // into the opened file itself; a new tab, a recovery copy or a renamed file is another
      const inPlace =
        intoOwn || (!chosen && !options?.background && onDisk && !converted && !!original)
      // an MP3 encoded back into itself keeps its own bitrate (docs/spec/audio.md, Bitrate)
      const kbps =
        (inPlace &&
          writing === 'mp3' &&
          original &&
          tags().mp3Kbps(restored?.head ?? original.bytes)) ||
        kbpsFor(writing, options?.settings?.bitrate)
      // a recovery copy is written quietly, with no status, and stops for a newer one or a
      // save (stopRecoveryCopy), so a long sound's encodes never pile up
      const stop = new AbortController()
      if (options?.background) {
        recoveryStop?.abort()
        recoveryStop = stop
      }
      // only Save (no format chosen) may keep the file's own bytes
      const write = () =>
        bytesFor(writing, kbps, !!options?.background, {
          inPlace,
          chosen: !!chosen,
          recovery: background && !asProject,
          signal: stop.signal,
          ...(options?.onProgress ? { onProgress: options.onProgress } : {}),
        })
      const {
        bytes,
        state: mixed,
        rev: mixedRev,
        dropped,
      } = await write()
        .catch((error: unknown) => {
          if (!asProject || stop.signal.aborted) throw error
          asProject = false
          writing = mixAs
          return write()
        })
        .finally(() => {
          if (recoveryStop === stop) recoveryStop = undefined
        })
      // a recovery copy is never adopted as the saved file
      if (!options?.background) handOut(bytes, mixed)
      const project = isProjectFormat(writing)
      const mimeType = FORMATS.find((f) => f.id === writing)!.mimeType
      const file = {
        id: original?.id ?? untitledId,
        name: asProject ? fileName.replace(/wav$/, 'gladaudio') : fileName,
        ...(background && !asProject ? recoveryCopy(bytes, mixed.meta) : { bytes }),
        ...(asProject ? { asNew: true as const } : {}),
        ...(layered && !asProject ? { saveAsFirst: true as const } : {}),
        mimeType,
        lastModified: Date.now(),
        rev: mixedRev,
        ...(dropped.length ? { infoDropped: [...new Set(dropped)] } : {}),
      }
      // a project keeps every track and label: nothing is left out (Project file)
      const notices = options?.background || project ? [] : leftOut()
      // the Info fields left out, in the user's language for the shell and Batch Convert
      const note = options?.background ? '' : droppedNote(dropped)
      if (note) notices.push(note)
      if (chosen && writing === foreign)
        notices.unshift(
          controller.t('cannotWrite', {
            codec: `${writes!.container}${codec!}`,
            format: writes!.as,
          }),
        )
      return notices.length ? { ...file, notices } : file
    },
    stopRecoveryCopy: () => recoveryStop?.abort(),
    saveFormats,
    exportFormats: () =>
      doc.labels.some((l) => l.end > l.at) ? [...offered(), LABELS] : offered(),
    exportAs,
    ...(agent ? { agent } : {}),
    setAi() {
      // no AI controls of its own: the shell's dock offers the agent
    },
    saved(file: OfficeFile) {
      const before = original
      original = file
      restored = undefined
      name = file.name
      // the format of the save the shell adopted (wav and wav24 share a type, so the last
      // save's own id when it matches)
      const type = (id: string) => FORMATS.find((f) => f.id === id)?.mimeType
      format =
        type(savingFormat) === file.mimeType
          ? savingFormat
          : ((formats.find((f) => f.mimeType === file.mimeType)?.id as FormatId | undefined) ??
            format)
      converted = false
      foreign = undefined
      // saved as this version's project, or as a sound file the tab now edits: editable from
      // now on, written in place (a newer project's own file is never handed back as saved)
      if (isProjectFormat(format) || info?.newer) {
        const { newer: _newer, ...own } = projectInfo()
        info = own
        doc.readOnly = false
      }
      // the state this file was mixed from; a file no recent save handed out marks nothing
      // clean, and unless it is the file already held it is no saved state at all
      const mixed = handedOut.find((h) => sameBytes(h.bytes, file.bytes))
      if (mixed) doc.markSaved(mixed.state)
      adoptedUnknown = mixed
        ? false
        : adoptedUnknown || !before || !sameBytes(before.bytes, file.bytes)
      // the sound file now on disk: its state, and whether its Info is edited (Tags)
      if (isProjectFormat(format) || format === 'gladsound' || adoptedUnknown) onDisk = false
      else if (mixed) {
        // the file now on disk holds the sound saved; an edit made since is a sound edit
        onDisk = true
        // the Info the file holds, read back from it, never the Info asked: a field it left
        // out stays a change, so the next save or export names it again (review r11)
        const held = tags().soundInfo(file.bytes)
        diskMeta = held.meta
        sourceEncoding = tags().soundEncoding(file.bytes)
        doc.labelsHeld = holdsLabels(sourceEncoding)
        doc.soundEdited = doc.soundDiffers(doc, mixed.state)
        if (before?.bytes !== file.bytes) {
          diskLabels = held.chapters || sourceEncoding?.startsWith('wav') ? mixed.state.labels : []
          doc.infoLocked = held.locked
          doc.infoCheck = held.locked ? undefined : checkInfo
        }
      }
      if (isProjectFormat(format) || format === 'gladsound') {
        doc.infoLocked = undefined
        doc.infoCheck = undefined
      }
      props.unsaved = doc.dirty || adoptedUnknown
      props.title = name
      context.onTitle(name)
    },
    focus: () => container.querySelector<HTMLElement>('.au-editor')?.focus(),
    undo() {
      if (!doc.canUndo) return false
      controller.undo()
      return true
    },
    redo() {
      if (!doc.canRedo) return false
      controller.redo()
      return true
    },
    async setLang(code) {
      controller.strings = await stringsFor(uiLang(code))
      controller.lang = code
    },
    // the tab's playback control (docs/spec/shell.md, Playback control on the tab)
    playback(command) {
      if (command.action === 'pause') controller.pause()
      else if (command.action === 'stop') controller.stop()
      else if (command.action === 'seek') controller.seekTo(command.position * controller.rate)
      else if (!controller.playing) void controller.play()
    },
    // a sound the shell's library chose for this tab: in at the cursor, as the Sound
    // effects popover puts it (docs/spec/libraries.md, 3 and 5); the shell runs the step
    // while the file is writable, and opens it as a new file when it cannot go in
    insertLibraryItem(item) {
      return item.library === 'sounds' && controller.prepareSound(item.sound as SfxId, item.name)
    },
    dispose() {
      agent?.dispose()
      stopSound()
      unwatchFront?.()
      controller.dispose()
      sound.dispose()
      void unmount(app)
    },
  }
}
