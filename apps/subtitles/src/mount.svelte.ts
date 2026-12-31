// SPDX-License-Identifier: Apache-2.0
/**
 * The Subtitle editor kind (docs/spec/subtitles.md, 9): opens a subtitle file, or starts an
 * empty SRT, in a normal tab with the shared File menu and Quick access.
 */
import { mount, unmount } from 'svelte'
import type {
  EditorCapture,
  EditorContext,
  EditorHandle,
  EditorSaveOptions,
  OfficeFile,
} from '@gladoffice/platform'
import { documentEdits } from '@gladoffice/platform/document-edits'
import { playbackReporter } from '@gladoffice/platform/playback'
import {
  isUnicodeEncoding,
  LEGACY_ENCODING_BY_LANG,
  TEXT_ENCODING_LABELS,
  type TextEncodingName,
} from '@gladoffice/platform/text'
import {
  convertDocument,
  newDocument,
  SubtitleReadError,
  type Loss,
  type SubtitleDoc,
  type SubtitleFormat,
} from '@gladoffice/subtitles-core/document'
import {
  openSubtitles,
  subtitleBytes,
  type OpenedSubtitles,
  type SubtitleEncoding,
} from '@gladoffice/subtitles-core/file'
import { createLazySubtitleAgentSurface } from './agent/lazy'
import { SubtitleController } from './controller.svelte'
import { formatById, FORMATS } from './formats'
import { stringsFor, text, uiLang } from './i18n'
import SubtitleEditor from './SubtitleEditor.svelte'

const base = (name: string) => name.replace(/\.[^.]+$/, '')
const UTF8: SubtitleEncoding = { encoding: 'utf-8', bom: false }

/** what a save changes besides the user's edits: a loss, a lacking character, text badly read */
type Problem = Loss | 'encoding' | 'bytes'

/** a document's file and what writing it lost */
interface Written {
  bytes: Uint8Array
  as: SubtitleEncoding
  problems: Problem[]
  /** the document these bytes hold */
  doc: SubtitleDoc
  format: SubtitleFormat
}

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  let original = context.file
  const lang = uiLang(context.lang)
  const strings = await stringsFor(lang)
  let opened: OpenedSubtitles = { doc: newDocument('srt'), exact: true, ...UTF8 }
  if (original) {
    const file = original
    try {
      opened = await openSubtitles(file.bytes, file.name, LEGACY_ENCODING_BY_LANG[context.lang])
    } catch (cause) {
      const line = cause instanceof SubtitleReadError ? cause.line : undefined
      throw new Error(
        line === undefined
          ? text(strings, lang, 'cannotOpen', { name: file.name })
          : text(strings, lang, 'cannotOpenLine', { name: file.name, line }),
        { cause },
      )
    }
  }
  const { format } = opened.doc
  let encoding: SubtitleEncoding = { encoding: opened.encoding, bom: opened.bom }
  let { exact } = opened
  let name = original?.name ?? 'Untitled.srt'
  const untitledId = crypto.randomUUID()
  /** the document as its file has it */
  let savedDoc = original ? opened.doc : undefined

  const controller = new SubtitleController(opened.doc, () => {
    props.unsaved = controller.doc !== savedDoc
    props.canReread = !props.unsaved
  })
  controller.edits = documentEdits(context)
  const props = $state({
    controller,
    title: name,
    unsaved: !!context.unsaved,
    front: context.front?.front ?? true,
    // only a file whose encoding had to be found out offers another one
    encoding: isUnicodeEncoding(encoding.encoding) && exact ? undefined : encoding.encoding,
    onEncoding: (chosen: TextEncodingName) => void reread(chosen),
    canReread: true,
    onOpen: () => context.request?.('open'),
    onSave: () => context.request?.('save'),
    onSaveAs: () => context.request?.('save-as'),
  })
  controller.strings = strings
  controller.lang = context.lang
  const badlyRead = () =>
    controller.t('unsureEncoding', { encoding: TEXT_ENCODING_LABELS[encoding.encoding] })
  function sayRead() {
    const count = controller.doc.badTimes.length
    if (!exact) controller.say(badlyRead(), true)
    else controller.say(count ? controller.t('badTimes', { count }) : '')
  }
  sayRead()

  /** the file read again in the encoding the user says it is in */
  async function reread(chosen: TextEncodingName) {
    const file = original!
    const read = await openSubtitles(file.bytes, file.name, undefined, chosen).catch(() => null)
    // edited or saved meanwhile
    if (original !== file || controller.doc !== savedDoc) return
    if (read?.doc.format !== format)
      return controller.say(controller.t('cannotOpen', { name: file.name }), true)
    savedDoc = read.doc
    encoding = { encoding: read.encoding, bom: read.bom }
    exact = read.exact
    // what was accepted was about the old reading
    accepted.delete('bytes')
    props.encoding = read.encoding
    controller.reread(read.doc)
    sayRead()
  }

  const app = mount(SubtitleEditor, { target: container, props })
  context.onTitle(name)

  const unwatchFront = context.front?.watch((front) => (props.front = front))
  // the tab's speaker and its playback control (docs/spec/shell.md, Playback control on the tab)
  const sound = playbackReporter(context.onPlaying, () => {
    const { player } = controller
    return {
      playing: controller.playing,
      paused: !controller.playing && !!player && player.currentTime > 0 && !player.ended,
      position: player?.currentTime ?? 0,
      ...(player && Number.isFinite(player.duration) ? { length: player.duration } : {}),
      seekable: true,
    }
  })
  const stopSound = $effect.root(() => {
    $effect(() => {
      void [controller.playing, controller.media, controller.playhead]
      sound.update()
    })
  })

  const agent = context.agentSessionId ? createLazySubtitleAgentSurface(controller) : undefined

  /** `target`'s file, and what it cannot hold; another format is a new file, in UTF-8 */
  async function write(doc: SubtitleDoc, target: SubtitleFormat): Promise<Written> {
    const { doc: written, losses } = convertDocument(doc, target)
    const own = target === format
    const bytes = await subtitleBytes(written, own ? encoding : UTF8)
    return {
      bytes: bytes ?? (await subtitleBytes(written))!,
      as: bytes && own ? encoding : UTF8,
      problems: [
        ...losses,
        ...(bytes ? [] : (['encoding'] as const)),
        ...(exact ? [] : (['bytes'] as const)),
      ],
      doc,
      format: target,
    }
  }

  const sentence = (problem: Problem) =>
    controller.t(`loss_${problem}`, { encoding: TEXT_ENCODING_LABELS[encoding.encoding] })

  /** what the user accepted to lose in this tab's own file */
  const accepted = new Set<Problem>()
  /** the user pressed Save As… in a plain Save's question: the save that follows has the answer */
  let goingOn = false
  /** the last file handed out for a save */
  let last: Written | undefined

  /** asks before a save that loses something; an unwanted one ends as cancelled */
  async function ask(file: Written, options: EditorSaveOptions | undefined): Promise<void> {
    const saveAs = !!options?.format && !options.ownFormat
    const answered = goingOn && saveAs && file.format === format
    goingOn = false
    if (answered || !file.problems.some((problem) => !accepted.has(problem))) return
    // a Save As or a new document chooses its file next; a plain Save would write over the
    // opened one, so it goes on through Save As
    const choosesFile = saveAs || !original
    const { askLosses } = await import('./ask-losses')
    const go = await askLosses(
      container.querySelector<HTMLElement>('.su-editor')!,
      (key) => controller.t(key),
      {
        title: file.problems.some((problem) => problem === 'encoding' || problem === 'bytes')
          ? controller.t('saveChanges')
          : controller.t('cannotHold', { format: file.format }),
        losses: file.problems.map(sentence),
        action: controller.t(choosesFile ? 'save' : 'saveAs'),
      },
      options?.onProgress,
    )
    if (go && choosesFile) return
    if (go) {
      goingOn = true
      // after the shell has ended this save
      setTimeout(() => context.request?.('save-as'))
    }
    throw new DOMException('the save was not wanted', 'AbortError')
  }

  return {
    async save(options): Promise<EditorCapture> {
      const captured = controller.edits.rev
      const { doc } = controller
      /** bytes for somewhere else than the tab's own file: `saved` never follows */
      const aside = options?.background || options?.copy
      // a person's Save As in another format is such a copy too; Duplicate names no format
      const silent = options?.agent || options?.background || (options?.copy && !options.format)
      const target = (formatById(options?.format ?? format)?.id ?? format) as SubtitleFormat
      if (original && doc === savedDoc && target === format) {
        if (!aside) last = undefined
        return { ...original, rev: captured }
      }
      // garbage is written over the file only when a person says so
      if (options?.agent && original && !exact && target === format) throw new Error(badlyRead())
      const file = await write(doc, target)
      if (!silent) await ask(file, options)
      if (!aside) last = file
      const type = formatById(target)!
      const own = target === format
      const notices = silent && !options?.background ? file.problems.map(sentence) : []
      return {
        id: original?.id ?? untitledId,
        name: own ? name : `${base(name)}.${type.extensions[0]}`,
        bytes: file.bytes,
        mimeType: (own && original?.mimeType) || type.mimeType,
        lastModified: Date.now(),
        rev: captured,
        // a tab restored from a copy that lost something never saves over its file unasked
        ...(options?.background && file.problems.length ? { saveAsFirst: true as const } : {}),
        ...(notices.length ? { notices } : {}),
      }
    },
    // the file's own format first: a new document's default
    saveFormats: () =>
      [...FORMATS].sort((a, b) => Number(b.id === format) - Number(a.id === format)),
    saved(file: OfficeFile, savedRev?: number) {
      original = file
      name = file.name
      if (last && last.format === format) {
        savedDoc = last.doc
        encoding = last.as
        exact = true
        for (const problem of last.problems) accepted.add(problem)
      } else if (savedRev === undefined || savedRev === controller.edits.rev)
        savedDoc = controller.doc
      props.unsaved = controller.doc !== savedDoc
      props.canReread = !props.unsaved
      if (props.encoding) props.encoding = encoding.encoding
      props.title = name
      context.onTitle(name)
    },
    focus: () => container.querySelector<HTMLElement>('[data-su-table]')?.focus(),
    undo: () => controller.undo(),
    redo: () => controller.redo(),
    async setLang(code) {
      controller.strings = await stringsFor(uiLang(code))
      controller.lang = code
    },
    playback(command) {
      if (command.action === 'seek') controller.seek(command.position * 1000)
      else if (command.action === 'play') controller.play()
      else {
        controller.pause()
        if (command.action === 'stop') controller.seek(0)
      }
    },
    ...(agent ? { agent } : {}),
    dispose() {
      agent?.dispose()
      stopSound()
      unwatchFront?.()
      controller.unlink()
      sound.dispose()
      void unmount(app)
    },
  }
}
