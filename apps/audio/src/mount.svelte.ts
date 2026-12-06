// SPDX-License-Identifier: Apache-2.0
/**
 * The Audio editor kind (docs/spec/audio.md): opens a sound file, or starts an empty
 * stereo 48 kHz document, in a normal tab with the shared File menu and Quick access.
 */
import { mount, unmount } from 'svelte'
import type { EditorCapture, EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import type { Zippable } from 'fflate'
import { AudioDoc, keepSourceMedia, mix, MixTooLongError } from '@gladoffice/audio-core'
import type { ProjectInfo, ProjectWarning } from '@gladoffice/audio-core/project'
import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import type { EncodingId, InfoWrite } from '@gladoffice/audio-core/sound-write'
import AudioEditor from './AudioEditor.svelte'
import Opening from './Opening.svelte'
import { createLazyAudioAgentSurface } from './agent/lazy'
import { AudioController } from './controller.svelte'
import { decodeAudio, decodeFailure, isProject } from './decode'
import {
  ACCEPT,
  availableFormats,
  BITRATES,
  FORMATS,
  formatOf,
  isProjectFormat,
  WRITES,
  type FormatId,
} from './formats'
import { stringsFor, text, uiLang, type Key } from './i18n'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { playbackReporter } from '@gladoffice/platform/playback'
import { sameBytes } from '@gladoffice/platform/same-bytes'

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

type TagParts = (typeof import('./sound-info'))['soundInfoParts']
let tagParts: TagParts | undefined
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
  // what the project's reader found, shown once the editor is up
  let warnings: ProjectWarning[] = []
  // the sound file on disk holds this document's sound: a save with no sound edit since
  // (doc.soundEdited) may keep its bytes, its tags rewritten in place (docs/format/
  // gladaudio.md, One save rule); false for a project
  let onDisk = false
  // the Info the sound file on disk holds, as read
  let diskMeta: AudioDoc['meta'] = {}
  // the sound file's actual encoding, sniffed from its bytes (soundEncoding): what a plain
  // Save keeps and encodes into, never the one its name says
  let sourceEncoding: EncodingId | undefined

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
      // a project of a newer major: the shell's newer-file panel finds it as the cause
      throw new Error(text(strings, lang, decodeFailure(file.bytes), { name: file.name }), {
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
  } else if (original) {
    const file = original
    // the tag reader loads beside the decoding (loadTagParts)
    const [decoded, { soundInfo, soundEncoding }] = await Promise.all([
      opening(file, (signal, decoding) => decodeAudio(file.bytes, { signal, decoding })),
      loadTagParts(),
    ])
    bits = decoded.bits
    codec = decoded.codec
    // a project saved from this tab keeps the file's own bytes (docs/format/gladaudio.md,
    // Media), never a video's, judged by its bytes; the tab holds them anyway, and the project
    // writer keeps them only when they are no video and its reader takes them back the same
    // (`keepableSource`), so the first open loads none of that code
    keepSourceMedia(decoded.channels, {
      bytes: file.bytes,
      rate: decoded.sampleRate,
      channels: decoded.channels.length,
      frames: decoded.channels[0]?.length ?? 0,
      name: file.name,
    })
    doc = AudioDoc.fromChannels(decoded.channels, decoded.sampleRate, base(original.name))
    // the file's tags are the document's meta (docs/format/gladaudio.md, The project's tags);
    // Info is edited only in a WAV or FLAC whose tags read with certainty (Tags); a FLAC's
    // frames are checked on its first Info edit or in-place save, never twice on open
    const tags = soundInfo(file.bytes, { deep: false })
    sourceEncoding = soundEncoding(file.bytes)
    if (decoded.labels || Object.keys(tags.meta).length)
      doc = new AudioDoc(doc.sampleRate, doc.channelCount, doc.tracks, decoded.labels, tags.meta)
    if (tags.locked) doc.infoLocked = tags.locked
    onDisk = true
    diskMeta = doc.meta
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
  // the shell adopted a file whose sound no snapshot names: it is not the saved state, so
  // Save never hands it back as the unchanged file and the tab stays unsaved
  let adoptedUnknown = false
  // an Info edit of a sound file is refused unless the file takes all of it in place, so a
  // save never writes less than was asked (Tags)
  const checkInfo = (meta: AudioDoc['meta']) => {
    if (!original) return undefined
    // the whole file is accounted for on the first check (a FLAC's frames); a file that is
    // not is locked from now on, as if it had been found at the open
    const locked = tags().soundInfo(original.bytes).locked
    if (locked) {
      doc.infoLocked = locked
      doc.infoCheck = undefined
      return locked
    }
    return tags().infoFault(original.bytes, meta)
  }
  if (onDisk && !doc.infoLocked) doc.infoCheck = checkInfo
  /**
   * a sound file written with the document's Info through the one writer every sound file
   * with Info goes through (docs/format/gladaudio.md, One save rule): into another file the
   * fields its format cannot hold are left out and named in `dropped`; a field it holds that
   * does not read back refuses the save, named
   */
  const tagged = (
    bytes: Uint8Array,
    meta: AudioDoc['meta'],
    how: InfoWrite = { keep: false, toSource: false },
  ) => {
    const { writeSoundInfo, InfoNotWritten } = tags()
    try {
      return writeSoundInfo(bytes, meta, how)
    } catch (error) {
      if (!(error instanceof InfoNotWritten)) throw error
      throw new Error(controller.t('infoNotWritten', { reason: error.message }), { cause: error })
    }
  }
  /** the toolbar note naming the fields a file written could not hold, or '' */
  const droppedNote = (dropped: Iterable<string>) => {
    const fields = [...new Set(dropped)]
    return fields.length ? controller.t('infoDropped', { fields: fields.join(', ') }) : ''
  }

  const props = $state({
    controller: undefined as unknown as AudioController,
    title: name,
    unsaved: converted,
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
      // the tab stays unsaved until a save, even when undo comes back to the saved sound
      // (the shell keeps a tab dirty once told), so Save says the same
      props.unsaved ||= doc.dirty || converted
      context.onDirty(props.unsaved)
    },
    () => sound.update(),
    pickFile,
  )
  // the tab's speaker and its playback control (docs/spec/shell.md, Playback control on the tab)
  const sound = playbackReporter(context.onPlaying, () => ({
    playing: controller.playing,
    // an effect's preview is a plain sound for the tab
    controls: !controller.previewing,
    paused: controller.paused,
    position: controller.playhead / controller.rate,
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
  // Export label ranges: a ZIP of one WAV per range label (docs/spec/audio.md, Labels)
  controller.exportLabels = async () => {
    const zip = await controller
      .runTask(
        () => controller.t('working'),
        async () => {
          const [{ labelParts }, { writeWav }, { zipSync }] = await Promise.all([
            import('@gladoffice/audio-core/label-parts'),
            import('@gladoffice/audio-core/wav'),
            import('fflate'),
            loadTagParts(),
          ])
          const parts = labelParts(doc)
          const files: Zippable = {}
          const dropped: string[] = []
          // each part carries the project's Info a WAV holds, read back, as a saved sound
          // does; what it cannot hold is named (Tags)
          for (const part of parts) {
            const out = await tagged(writeWav(part.channels, doc.sampleRate, bits), doc.meta)
            dropped.push(...out.dropped)
            files[`${part.name}.wav`] = [out.bytes, { level: 0 }]
          }
          return { bytes: zipSync(files), count: parts.length, dropped }
        },
        false,
      )
      // a part that cannot hold the Info refuses the export, said in the toolbar (Tags)
      .catch((error: unknown) => {
        controller.message = error instanceof Error ? error.message : String(error)
        return { bytes: new Uint8Array(0), count: 0, dropped: [] }
      })
    if (!zip.count) return
    const written = await context.exportFile({
      id: crypto.randomUUID(),
      name: `${base(name)} labels.zip`,
      bytes: zip.bytes,
      mimeType: 'application/zip',
      lastModified: Date.now(),
    })
    if (written)
      controller.inform(
        [controller.t('labelsExported', { count: zip.count }), droppedNote(zip.dropped)]
          .filter(Boolean)
          .join(' '),
      )
  }
  // the sound effects library opens in the shell (docs/spec/libraries.md, 2)
  if (context.openLibrary) controller.openLibrary = context.openLibrary.bind(context)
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
  if (converted) context.onDirty(true)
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
   * The mix encoded for a save, with "Saving…" and the share encoded in the toolbar and a
   * Cancel that rejects with an AbortError (docs/spec/audio.md, Long actions). "Saving…"
   * paints before the mix and the encoder hold the page. Called after loadTagParts, which
   * brings the encoder.
   */
  async function encodeForSave(id: FormatId, kbps?: number, float?: 32) {
    let state = doc.state
    const bytes = await controller.runTask(
      () => controller.t('saving'),
      (signal, progress) => {
        state = doc.state
        return tags().encode(id, mix(doc), doc.sampleRate, { signal, progress, kbps, float })
      },
    )
    return { bytes, state }
  }

  /**
   * A save's bytes in `id`: the project (docs/spec/audio.md, Project file), else the sound
   * file by the One save rule (docs/format/gladaudio.md; planSave): the opened file's own
   * bytes, a WAV's or FLAC's tags rewritten when the Info changed, only when no sound edit
   * was made since it was opened or saved (doc.soundEdited), no format was chosen with a
   * bitrate and the destination's encoding is the file's actual one; else the mix encoded
   * with that encoding's exact writer (a float WAV stays float), with the labels as cue
   * points in a WAV and the Info tagged. `quiet` (a recovery copy, the agent's export) shows no status;
   * `inPlace`: the destination is the source file itself (a plain Save), where Info the file
   * cannot take refuses before anything is written; `chosen`: the format was chosen (Save As,
   * an export), so its own encoding is the destination's. `dropped`: the fields left out.
   */
  async function bytesFor(
    id: FormatId,
    kbps: number | undefined,
    quiet: boolean,
    { inPlace = false, chosen = false }: { inPlace?: boolean; chosen?: boolean } = {},
  ): Promise<{ bytes: Uint8Array; state: AudioDoc['state']; dropped: string[] }> {
    if (isProjectFormat(id)) {
      // the project is written from the state at its start, frozen: an edit made while it is
      // written stays unsaved (docs/spec/audio.md, Long actions)
      const write = async () => {
        const state = doc.state
        const frozen = new AudioDoc(
          doc.sampleRate,
          doc.channelCount,
          state.tracks,
          state.labels,
          state.meta,
        )
        const bytes = await (await import('./project')).saveProject(frozen, info ?? { bits })
        return { bytes, state, dropped: [] }
      }
      return quiet ? write() : controller.runTask(() => controller.t('saving'), write)
    }
    // no await once loaded: "Saving…" shows in the same turn as the Save (Long actions)
    const { encode, ENCODING, planSave, sameInfo } = tagParts ?? (await loadTagParts())
    let state = doc.state
    // the opened file's bytes, when the file on disk holds this document's sound
    const source =
      original && onDisk && !foreign && !converted && !adoptedUnknown ? original.bytes : undefined
    const infoChanged = !sameInfo(state.meta, diskMeta)
    // a plain Save of the file on disk is into its actual encoding (sniffed: a float WAV
    // named .flac stays a float WAV); a chosen format is that format's own encoding
    const plan = planSave({
      source,
      soundEdited: doc.soundEdited,
      infoChanged,
      inPlace: !chosen && !!source,
      explicit: chosen && BITRATES[id] !== undefined,
      destination: ENCODING[id],
    })
    // a recovery copy is never the file itself, nor its encoding: it is written in the
    // format the tab saves as, so the document is kept even when its own encoding has no writer
    const recovery = !chosen && !inPlace
    if (plan.route === 'refuse' && !recovery)
      throw new Error(controller.t('infoNotWritten', { reason: plan.why }))
    if (plan.route === 'keep' && source) {
      // an Info-only save: the file's own bytes, a WAV's or FLAC's tags rewritten, never encoded
      if (!infoChanged) return { bytes: source, state, dropped: [] }
      const out = tagged(source, state.meta, { keep: true, toSource: inPlace })
      return { bytes: out.bytes, state, dropped: out.dropped }
    }
    // an encode with the destination encoding's exact writer (a float WAV as float)
    const float = plan.route === 'encode' ? plan.writer.float : undefined
    let sound: Uint8Array
    try {
      if (quiet) sound = await encode(id, mix(doc), doc.sampleRate, { kbps, float })
      else ({ bytes: sound, state } = await encodeForSave(id, kbps, float))
    } catch (error) {
      // the save's failure says why in the user's language; the project stays as it is
      if (error instanceof MixTooLongError)
        throw new Error(controller.t('mixTooLong'), { cause: error })
      throw error
    }
    // a WAV keeps the labels as cue points; another format cannot (docs/spec/audio.md, Labels)
    const labelled =
      (id === 'wav' || id === 'wav24') && state.labels.length
        ? (await import('@gladoffice/audio-core/wav-labels')).withWavLabels(sound, state.labels)
        : sound
    // the Info the format holds is in the file as asked, or the save is refused; what it
    // cannot hold is left out and named; into the file itself nothing may be left out (Tags)
    const out = tagged(labelled, state.meta, { keep: false, toSource: inPlace })
    return { bytes: out.bytes, state, dropped: out.dropped }
  }

  /** the format the opened file's own encoding is written in, or undefined (sound-info.ts) */
  const sourceTarget = () => tags().sourceTarget(sourceEncoding, original?.bytes, formats)

  /** the bitrate chosen last in each lossy format: the next Save As preselects it */
  const bitrates: Partial<Record<FormatId, number>> = {}
  const bitrateOf = (id: FormatId) => bitrates[id] ?? BITRATES[id]?.start

  /**
   * Save As MP3 or Ogg Opus: the bitrate, in a dialog over the editor, loaded on use; null
   * on Cancel (docs/spec/audio.md, Formats)
   */
  async function askBitrate(id: FormatId, onProgress?: () => void): Promise<number | null> {
    const preset = BITRATES[id]!
    const { default: BitrateDialog } = await import('./BitrateDialog.svelte')
    const target = container.querySelector<HTMLElement>('.au-editor') ?? container
    // the shell's capture waits for an answer: the dialog keeps it alive
    const alive = setInterval(() => onProgress?.(), 20_000)
    let view: ReturnType<typeof mount> | undefined
    try {
      return await new Promise<number | null>((done) => {
        view = mount(BitrateDialog, {
          target,
          props: {
            title: controller.t('bitrateTitle', { format: preset.name }),
            label: controller.t('bitrate'),
            choices: preset.choices.map((kbps) => ({
              kbps,
              text: controller.t('kbps', { n: kbps }),
            })),
            value: bitrateOf(id)!,
            save: controller.t('save'),
            cancel: controller.t('cancel'),
            close: controller.t('close'),
            done,
          },
        })
      })
    } finally {
      clearInterval(alive)
      if (view) void unmount(view)
      // the keyboard back in the editor
      container.querySelector<HTMLElement>('.au-editor')?.focus()
    }
  }

  /** tracks with sound the mix leaves out: muted, or not soloed beside a solo (A-N10) */
  function leftOut(): string[] {
    const solo = doc.tracks.some((t) => t.solo)
    const count = doc.tracks.filter((t) => t.clips.length && (t.mute || (solo && !t.solo))).length
    return count ? [controller.t('mutedLeftOut', { count })] : []
  }

  /** the mix in a Save As format, for the agent's export (written nowhere) */
  async function exportAs(id: string): Promise<EditorCapture> {
    const chosen = formats.find((f) => f.id === id) as (typeof FORMATS)[number] | undefined
    if (!chosen) throw new Error(`Cannot export as ${id}`)
    // never a dialog for the agent: the last bitrate chosen, else the default
    const { bytes, dropped } = await bytesFor(chosen.id, bitrateOf(chosen.id), true, {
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
    async save(options) {
      const chosen = FORMATS.find((f) => f.id === options?.format)
      // a sound edit of a file whose encoding this editor does not write: never another
      // encoding under its name, so Save is Save As (One save rule)
      const unwritable = onDisk && !converted && doc.soundEdited && !sourceTarget()
      if ((foreign || unwritable) && !chosen && !options?.background) {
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
      // the editor takes the chosen format and name only in `saved`, which a copy in another
      // format never calls (shell.md, Save as type); a cancelled save changes nothing
      // a plain Save writes the file's own encoding, whatever its name says
      savingFormat = chosen?.id ?? (onDisk && !converted ? sourceTarget()?.id : undefined) ?? format
      const fileName =
        chosen && !chosen.extensions.some((ext) => name.toLowerCase().endsWith(`.${ext}`))
          ? `${base(name)}.${chosen.extensions[0]}`
          : name
      if (original && !doc.dirty && !converted && !adoptedUnknown && !chosen) {
        handOut(original.bytes)
        // the file as it is: the Info it does not hold is named again, derived from what it
        // holds (diskMeta, read back), so every Save says what the file lacks (review r12)
        const lacking = onDisk ? tags().unheld(doc.meta, diskMeta) : []
        const note = options?.background ? '' : droppedNote(lacking)
        return lacking.length
          ? { ...original, infoDropped: lacking, ...(note ? { notices: [note] } : {}) }
          : original
      }
      // a newer project is never written over: a recovery copy is the file itself, a user's
      // save is a Save As (onSaveAsFirst) and writes this version's project
      if (original && info?.newer && options?.background) return original
      // Save As MP3 or Opus asks the bitrate; Save, a recovery copy and an AI's save take
      // the last one (docs/spec/agent-rpc.md, No editor dialog on an AI save)
      if (chosen && BITRATES[chosen.id] && !options?.background && !options?.agent) {
        const kbps = await askBitrate(chosen.id, options?.onProgress)
        if (kbps === null) throw new DOMException('Save canceled', 'AbortError')
        bitrates[chosen.id] = kbps
      }
      // a batch's chosen rate when the format offers it (conversions.md 10.3)
      const given = options?.settings?.bitrate
      const kbps =
        given !== undefined && BITRATES[savingFormat]?.choices.includes(given)
          ? given
          : bitrateOf(savingFormat)
      // a recovery copy is written quietly, with no status
      // only Save (no format chosen) may keep the file's own bytes
      const {
        bytes,
        state: mixed,
        dropped,
      } = await bytesFor(savingFormat, kbps, !!options?.background, {
        // into the opened file itself; a new tab, a recovery copy or a renamed file is another
        inPlace: !chosen && !options?.background && onDisk && !converted && !!original,
        chosen: !!chosen,
      })
      // a recovery copy is never adopted as the saved file
      if (!options?.background) handOut(bytes, mixed)
      const wav = savingFormat === 'wav' || savingFormat === 'wav24'
      const project = isProjectFormat(savingFormat)
      const mimeType = FORMATS.find((f) => f.id === savingFormat)!.mimeType
      const file = {
        id: original?.id ?? untitledId,
        name: fileName,
        bytes,
        mimeType,
        lastModified: Date.now(),
        ...(dropped.length ? { infoDropped: [...new Set(dropped)] } : {}),
      }
      // a project keeps every track and label: nothing is left out (Project file)
      const notices = options?.background || project ? [] : leftOut()
      // the Info fields left out, in the user's language for the shell and Batch Convert
      const note = options?.background ? '' : droppedNote(dropped)
      if (note) notices.push(note)
      if (!wav && !project && doc.labels.length && !options?.background)
        notices.push(controller.t('labelsNotKept'))
      if (chosen && savingFormat === foreign)
        notices.unshift(
          controller.t('cannotWrite', {
            codec: `${writes!.container}${codec!}`,
            format: writes!.as,
          }),
        )
      return notices.length ? { ...file, notices } : file
    },
    saveFormats: () => formats,
    exportFormats: () => formats,
    exportAs,
    ...(agent ? { agent } : {}),
    setAi() {
      // no AI controls of its own: the shell's dock offers the agent
    },
    saved(file: OfficeFile) {
      const before = original
      original = file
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
        const { newer: _newer, ...own } = info ?? { bits }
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
      if (isProjectFormat(format) || adoptedUnknown) onDisk = false
      else if (mixed) {
        // the file now on disk holds the sound saved; an edit made since is a sound edit
        onDisk = true
        // the Info the file holds, read back from it, never the Info asked: a field it left
        // out stays a change, so the next save or export names it again (review r11)
        const held = tags().soundInfo(file.bytes, { deep: false })
        diskMeta = held.meta
        sourceEncoding = tags().soundEncoding(file.bytes)
        doc.soundEdited = doc.tracks !== mixed.state.tracks || doc.labels !== mixed.state.labels
        if (before?.bytes !== file.bytes) {
          doc.infoLocked = held.locked
          doc.infoCheck = held.locked ? undefined : checkInfo
        }
      }
      if (isProjectFormat(format)) {
        doc.infoLocked = undefined
        doc.infoCheck = undefined
      }
      props.unsaved = doc.dirty || adoptedUnknown
      if (props.unsaved) context.onDirty(true)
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
