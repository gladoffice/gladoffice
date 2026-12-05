// SPDX-License-Identifier: Apache-2.0
/**
 * The Audio editor kind (docs/spec/audio.md): opens a sound file, or starts an empty
 * stereo 48 kHz document, in a normal tab with the shared File menu and Quick access.
 */
import { mount, unmount } from 'svelte'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import type { Zippable } from 'fflate'
import { AudioDoc, keepSourceMedia, mix, MixTooLongError } from '@gladoffice/audio-core'
import type { ProjectInfo, ProjectWarning } from '@gladoffice/audio-core/project'
import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import AudioEditor from './AudioEditor.svelte'
import Opening from './Opening.svelte'
import { createLazyAudioAgentSurface } from './agent/lazy'
import { AudioController } from './controller.svelte'
import { decodeAudio, decodeFailure, isProject } from './decode'
import {
  ACCEPT,
  availableFormats,
  BITRATES,
  encode,
  FORMATS,
  formatOf,
  isProjectFormat,
  WRITES,
  type FormatId,
} from './formats'
import { stringsFor, text, uiLang, type Key } from './i18n'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { createSaveCounter } from '@gladoffice/platform/save-counter'
import { playbackReporter } from '@gladoffice/platform/playback'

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
    const decoded = await opening(file, (signal, decoding) =>
      decodeAudio(file.bytes, { signal, decoding }),
    )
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
    if (decoded.labels)
      doc = new AudioDoc(doc.sampleRate, doc.channelCount, doc.tracks, decoded.labels)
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
  // every change counts toward the next save, an undo too (docs/spec/agent-rpc.md, One save
  // contract): the tab stays unsaved until a save of the latest one
  // a Save back at the saved place in the history (an undo) writes the saved bytes as they are
  const counter = createSaveCounter((revision) => context.onDirty(true, revision), {
    file: original,
    unsaved: converted,
    position: () => {
      const { tracks, labels, meta } = doc.state
      return [tracks, labels, meta]
    },
  })
  // counted from the document's one change path: a commit, an undo, a redo
  const stopCounting = doc.onChange(() => {
    counter.changed()
    props.unsaved = true
  })
  const controller = new AudioController(
    doc,
    () => {
      props.canUndo = doc.canUndo
      props.canRedo = doc.canRedo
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
    const zip = await controller.runTask(
      () => controller.t('working'),
      async () => {
        const [{ labelParts }, { writeWav }, { zipSync }] = await Promise.all([
          import('@gladoffice/audio-core/label-parts'),
          import('@gladoffice/audio-core/wav'),
          import('fflate'),
        ])
        const parts = labelParts(doc)
        const files: Zippable = {}
        for (const part of parts)
          files[`${part.name}.wav`] = [writeWav(part.channels, doc.sampleRate, bits), { level: 0 }]
        return { bytes: zipSync(files), count: parts.length }
      },
      false,
    )
    if (!zip.count) return
    const written = await context.exportFile({
      id: crypto.randomUUID(),
      name: `${base(name)} labels.zip`,
      bytes: zip.bytes,
      mimeType: 'application/zip',
      lastModified: Date.now(),
    })
    if (written) controller.inform(controller.t('labelsExported', { count: zip.count }))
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
   * paints before the mix and the encoder hold the page.
   */
  const encodeForSave = (id: FormatId, taken: AudioDoc, kbps?: number): Promise<Uint8Array> =>
    controller.runTask(
      () => controller.t('saving'),
      (signal, progress) => encode(id, mix(taken), taken.sampleRate, { signal, progress, kbps }),
    )

  /**
   * The document as it is now, frozen: its tracks, labels and meta are never changed in
   * place, so a copy of the lists holds it (snapshot first: an edit made while it is mixed
   * or written is in neither).
   */
  function frozen(): AudioDoc {
    const state = doc.state
    return new AudioDoc(doc.sampleRate, doc.channelCount, state.tracks, state.labels, state.meta)
  }

  /**
   * A save's bytes in `id` from `taken`: the project (docs/spec/audio.md, Project file), else
   * the mix, a WAV with the labels as cue points, with the project's tags; `quiet` (a
   * recovery copy, the agent's export) shows no status.
   */
  async function bytesFor(
    id: FormatId,
    kbps: number | undefined,
    quiet: boolean,
    taken: AudioDoc = frozen(),
  ): Promise<Uint8Array> {
    if (isProjectFormat(id)) {
      const write = async () => (await import('./project')).saveProject(taken, info ?? { bits })
      return quiet ? write() : controller.runTask(() => controller.t('saving'), write)
    }
    let sound: Uint8Array
    const state = taken.state
    try {
      if (quiet) sound = await encode(id, mix(taken), taken.sampleRate, { kbps })
      else sound = await encodeForSave(id, taken, kbps)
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
    return Object.keys(state.meta).length
      ? (await import('@gladoffice/audio-core/tags')).withTags(labelled, state.meta)
      : labelled
  }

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
  async function exportAs(id: string): Promise<OfficeFile> {
    const chosen = formats.find((f) => f.id === id) as (typeof FORMATS)[number] | undefined
    if (!chosen) throw new Error(`Cannot export as ${id}`)
    // never a dialog for the agent: the last bitrate chosen, else the default
    const bytes = await bytesFor(chosen.id, bitrateOf(chosen.id), true)
    return {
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
      if (foreign && !chosen && !options?.background) {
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
      savingFormat = chosen?.id ?? format
      const fileName =
        chosen && !chosen.extensions.some((ext) => name.toLowerCase().endsWith(`.${ext}`))
          ? `${base(name)}.${chosen.extensions[0]}`
          : name
      // the saved file only while nothing changed since that save captured it
      const unchanged = counter.unchanged()
      if (unchanged && !converted && !chosen)
        return counter.capture(
          () => unchanged,
          (file) => file,
        )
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
      const target = savingFormat
      const background = !!options?.background
      const wav = target === 'wav' || target === 'wav24'
      const project = isProjectFormat(target)
      // the document and what it leaves out as they are now, with the counter (snapshot
      // first): an edit, an undo, made while the sound is mixed and encoded or the project
      // written is in neither. The mix runs in the save's task, after its status and Cancel
      // paint; a recovery copy is written quietly, with no status.
      return counter.capture(
        () => ({
          taken: frozen(),
          // a project keeps every track and label: nothing is left out (Project file)
          notices: background || project ? [] : leftOut(),
        }),
        async ({ taken, notices }) => {
          const bytes = await bytesFor(target, kbps, background, taken)
          const file = {
            id: original?.id ?? untitledId,
            name: fileName,
            bytes,
            mimeType: FORMATS.find((f) => f.id === target)!.mimeType,
            lastModified: Date.now(),
          }
          if (!wav && !project && taken.labels.length && !background)
            notices.push(controller.t('labelsNotKept'))
          if (chosen && target === foreign)
            notices.unshift(
              controller.t('cannotWrite', {
                codec: `${writes!.container}${codec!}`,
                format: writes!.as,
              }),
            )
          return notices.length ? { ...file, notices } : file
        },
      )
    },
    saveFormats: () => formats,
    exportFormats: () => formats,
    exportAs,
    ...(agent ? { agent } : {}),
    setAi() {
      // no AI controls of its own: the shell's dock offers the agent
    },
    saved(file: OfficeFile, revision?: number) {
      original = file
      name = file.name
      // a change made while the shell wrote the file is not in it: still unsaved
      const clean = counter.saved(file, revision)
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
      props.unsaved = !clean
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
      stopCounting()
      agent?.dispose()
      stopSound()
      unwatchFront?.()
      controller.dispose()
      sound.dispose()
      void unmount(app)
    },
  }
}
