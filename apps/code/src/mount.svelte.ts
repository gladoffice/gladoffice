// SPDX-License-Identifier: Apache-2.0
import { decodeImportText } from '@gladoffice/platform/text'
import { flushSync, mount, unmount } from 'svelte'
import type { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { redo, undo, undoDepth } from '@codemirror/commands'
import {
  decodeText,
  decodeTextAs,
  encodeText,
  isPlatformCancellation,
  isUnicodeEncoding,
  LEGACY_ENCODING_BY_LANG,
  TEXT_ENCODING_LABELS,
  TEXT_ENCODINGS,
  mimeTypeForName,
  type DecodedText,
  type EditorCapture,
  type EditorContext,
  type EditorHandle,
  type EditorSaveOptions,
  type OfficeFile,
  type TextEncodingName,
} from '@gladoffice/platform'
import CodeEditor from './CodeEditor.svelte'
import { createTextAgentSurface } from './agent/surface'
import type { ProjectHost } from './project/agent'
import { autoName } from './auto-name'
import { previewKindFor } from './preview'
import { codeSaveFormats, convertibleFormat } from './save-formats'
import { codeExportFormats, DOCX_MIME } from './export-formats'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import { COMPARED, documentEdits } from '@gladoffice/platform/document-edits'
import { exportSettingsFor, type ExportSettings } from '@gladoffice/platform/export-settings'
import { loadStrings, translate } from './strings'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import './code.css'

const newFileName = 'Untitled.txt'

type DiffSides = { before: string; after: string; beforeLabel: string }

/** An image the Word export can embed: inline data only, nothing is fetched. WebP and
 * AVIF become PNG or JPEG (docs/spec/architecture.md, Office compatibility on save). */
async function inlineImage(src: string) {
  const match = /^data:(image\/(?:png|jpeg|gif|webp|avif));base64,([A-Za-z0-9+/=]+)$/.exec(src)
  if (!match) return null
  try {
    let bytes: Uint8Array = fromBase64(match[2]!)
    let mime = match[1]!
    let base64 = match[2]!
    if (mime === 'image/webp' || mime === 'image/avif') {
      const { browserConvertPicture, pictureFormat } = await import('@gladoffice/ooxml-repair')
      const out = await browserConvertPicture()?.(bytes, mime, pictureFormat(bytes))
      if (!out) return null
      bytes = out
      mime = out[0] === 0xff ? 'image/jpeg' : 'image/png'
      base64 = toBase64(out)
    }
    const bitmap = await createImageBitmap(new Blob([bytes.slice()], { type: mime }))
    const size = { widthPx: bitmap.width, heightPx: bitmap.height }
    bitmap.close()
    return {
      base64,
      mime: mime as 'image/png' | 'image/jpeg' | 'image/gif',
      ...size,
    }
  } catch {
    return null
  }
}

/** Markdown as Word: Mermaid and WaveDrom fences become pictures (SVG with a PNG fallback). */
async function markdownDocx(markdown: string): Promise<Uint8Array> {
  const [{ markdownToDocx }, { renderDiagramImage }] = await Promise.all([
    import('@gladoffice/markdown-docx'),
    import('@gladoffice/markdown-docx/diagrams'),
  ])
  return markdownToDocx(markdown, inlineImage, renderDiagramImage)
}

/**
 * Text in legacy encodings and UTF-16 without a BOM: loaded only for such a file or such
 * a save (docs/spec/conversions.md, Budgets).
 */
const legacyText = () => import('@gladoffice/platform/text-legacy')

/** the type parameter a capture names its encoding with (docs/spec/conversions.md) */
const SAVE_ENCODING = /;\s*x-save-encoding=([\w-]+)/
/** and one more in a recovery copy in UTF-8: the save encoding chosen, which cannot hold the text */
const CHOSEN_ENCODING = /;\s*x-chosen-encoding=([\w-]+)/

/** The Code & Text editor, mounted directly in the shell page. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  // what is on disk: replaced by each save, which may also rename the file
  let original = context.file
  let name = original?.name ?? newFileName
  // a new document the tab named with an extension: its heading no longer names it
  let nameGiven = false
  // an untitled file keeps one id, so each capture replaces the same recovery copy
  const untitledId = crypto.randomUUID()
  const strings = await loadStrings(context.lang)
  // a capture of ours names the save encoding it was written in, which a reload keeps; a
  // file's own charset parameter is no choice of the user's (docs/spec/conversions.md)
  const named = SAVE_ENCODING.exec(original?.mimeType ?? '')?.[1]
  const kept = TEXT_ENCODINGS.find((encoding) => encoding === named)
  const chosen = CHOSEN_ENCODING.exec(original?.mimeType ?? '')?.[1]
  const pending = TEXT_ENCODINGS.find((encoding) => encoding === chosen)
  // the UI language breaks ties between legacy encodings (docs/spec/conversions.md)
  const decoded: DecodedText | null = !original
    ? { text: '', encoding: 'utf-8' as const, bom: false }
    : kept
      ? decodeTextAs(original.bytes, kept)
      : (decodeImportText(original.bytes, /\.html?$/i.test(name)) ??
        (await legacyText()).decodeText(original.bytes, LEGACY_ENCODING_BY_LANG[context.lang]))
  if (!decoded) throw new Error(translate(strings, 'notText', { name }))

  // a save would lose the bytes shown as U+FFFD, so it never goes over the file unasked
  const lossNotice = (reading: DecodedText) => {
    if (!reading.lossy) return null
    context.onSaveAsFirst?.()
    return translate(strings, 'invalidBytes', { encoding: TEXT_ENCODING_LABELS[reading.encoding] })
  }
  let text = decoded.text
  // A keystroke only marks the text stale: copying a 100 MB log on each one makes typing lag.
  // It is read from the editor when a save, export or compare needs it.
  let stale = false
  const textNow = () => {
    if (stale && view) {
      text = view.state.sliceDoc()
      stale = false
    }
    return text
  }
  let edited = false
  // the editor before the first edit since the file on disk: once every edit is undone, a Save
  // keeps the file's own bytes, encoding and breaks
  let untouched: EditorState | undefined
  const allUndone = () =>
    !!untouched &&
    !!view?.state.doc.eq(untouched.doc) &&
    view.state.lineBreak === untouched.lineBreak &&
    undoDepth(view.state) === undoDepth(untouched)
  // the text's revision for the shell: one more on every change, an undo or an encoding chosen
  // included (docs/spec/shell.md, Save state)
  const edits = documentEdits(context)
  // what the file was read as, and what the next Save writes: UTF-8 unless the file is
  // UTF-8 or UTF-16 with a BOM, or the user picks another encoding
  let read = { encoding: decoded.encoding, bom: decoded.bom }
  const defaultSave = (from: typeof read) =>
    from.encoding === 'utf-8' || from.bom ? { ...from } : { encoding: 'utf-8' as const, bom: false }
  let write: { encoding: TextEncodingName; bom: boolean } = pending
    ? { encoding: pending, bom: false }
    : kept
      ? { ...read }
      : defaultSave(read)
  // the user picked the save encoding: an unedited file is then written, not returned
  let encodingChosen = !!pending
  // what the last save() wrote, for saved()
  let written = read
  const keepsOriginal = () =>
    !!original && (!edited || allUndone()) && (!encodingChosen || write.encoding === read.encoding)
  const diskReader = () => original && context.platform.files?.diskReader?.(original.id)
  // a version or the file on disk, read as the editor reads its file: in its legacy encoding,
  // or, when it is no longer in the one the file has now (saved as UTF-8 since), detected
  // as at opening
  const textOf = async (bytes: Uint8Array) =>
    decodeText(bytes)?.text ??
    (isUnicodeEncoding(read.encoding)
      ? (await legacyText()).decodeText(bytes, LEGACY_ENCODING_BY_LANG[context.lang])?.text
      : undefined) ??
    decodeTextAs(bytes, read.encoding).text
  let view: EditorView | undefined
  let projectHost: ProjectHost | undefined
  const props = $state({
    printTarget: container,
    platform: context.platform,
    onProjectHost: (host: ProjectHost) => (projectHost = host),
    // the shell asks before a close would lose them (editors/code-text.md, Project folder)
    onProjectUnsaved: (count: number) =>
      context.onBusy?.(count ? translate(props.strings, 'projectUnsavedFiles', { count }) : null),
    text,
    name,
    encoding: decoded.encoding,
    bom: decoded.bom,
    saveEncoding: write.encoding,
    canReopen: !!original,
    /** bytes the reading lost, or what the last Save did differently, until the next save */
    notice: lossNotice(decoded),
    lang: context.lang,
    strings,
    /** quick access's Save: an edit no save holds yet (docs/spec/shell.md, Quick access) */
    unsaved: !!context.unsaved,
    /** a failed export (docs/spec/quality.md, Bug reports): until the next edit or export */
    failure: null as { message: string; error: unknown } | null,
    onEdit(before: EditorState) {
      stale = true
      props.failure = null
      if (!edited) untouched = before
      edited = true
      props.canReopen = false
      props.unsaved = true
      edits.changed(COMPARED)
      // a new document is named from its first heading until it is saved
      if (!original && !nameGiven && view) {
        // the heading is near the top, after any front matter
        const derived = autoName(view.state.doc.sliceString(0, 65_536)) ?? newFileName
        if (derived !== name) props.name = name = derived
      }
    },
    /** The file's bytes read again in another encoding; null once it is edited or new. */
    onReopenEncoding(encoding: TextEncodingName): string | null {
      if (!original || edited) return null
      const again = decodeTextAs(original.bytes, encoding)
      text = again.text
      read = written = { encoding, bom: again.bom }
      // a chosen save encoding is what the next Save writes, whatever the text is read as
      if (!encodingChosen) write = defaultSave(read)
      props.notice = lossNotice(again)
      props.encoding = encoding
      props.bom = again.bom
      props.saveEncoding = write.encoding
      return text
    },
    onSaveEncoding(encoding: TextEncodingName) {
      // UTF-16 is written with a BOM unless the file was read without one
      const bom =
        encoding === read.encoding ? read.bom : encoding === 'utf-16le' || encoding === 'utf-16be'
      const wasOriginal = keepsOriginal()
      write = { encoding, bom }
      encodingChosen = true
      props.saveEncoding = encoding
      // a choice back to the original is a change too, as an undo is: a save writing the
      // other encoding meanwhile must not mark it saved
      if (!keepsOriginal() || !wasOriginal) {
        props.unsaved = true
        edits.changed('the encoding the file is saved in')
      }
    },
    onOpen: () => context.request?.('open'),
    onSave: () => context.request?.('save'),
    onSaveAs: () => context.request?.('save-as'),
    async onExportWord(text: string) {
      await exportFromMenu(() => wordFile(text))
    },
    async onExportEpub(text: string) {
      await exportFromMenu(() => epubFile(text))
    },
    onView(next: EditorView) {
      view = next
    },
    /** the diff view's two sides (docs/spec/editors/code-text.md, Compare) */
    diff: null as DiffSides | null,
    canCompareDisk: !!diskReader(),
    async onCompareDisk() {
      const read = diskReader()
      if (read) await compare(read, translate(props.strings, 'diffDisk'), 'diskReadFailed')
    },
    onCloseDiff() {
      props.diff = null
      // the text is hidden until then, and takes no focus
      flushSync()
      view?.focus()
    },
  })
  /** Opens the diff of an older text with the open one; a read that fails says so. */
  async function compare(
    bytes: () => Promise<Uint8Array>,
    beforeLabel: string,
    failed: 'diskReadFailed' | 'versionReadFailed',
  ) {
    props.failure = null
    try {
      props.diff = { before: await textOf(await bytes()), after: textNow(), beforeLabel }
    } catch (error) {
      const message = translate(props.strings, failed, {
        error: error instanceof Error ? error.message : String(error),
      })
      props.failure = { message, error }
    }
  }
  /** Markdown or HTML as Word: the page's layout through html2docx, Markdown with its diagrams. */
  async function wordFile(text: string): Promise<OfficeFile> {
    return {
      id: crypto.randomUUID(),
      name: `${name.replace(/\.(md|markdown|html?)$/i, '')}.docx`,
      bytes: /\.html?$/i.test(name)
        ? await (await import('./html-word')).htmlToDocx(text)
        : await markdownDocx(text),
      mimeType: DOCX_MIME,
      lastModified: Date.now(),
    }
  }
  /**
   * Markdown as EPUB. The menu's book is titled with the file name and lists Heading 1 and 2;
   * without a dialog (conversions.md 10.7) the first heading is the title and `toc` is the
   * `epub` option group's.
   */
  async function epubFile(
    text: string,
    options: { toc?: boolean; headingTitle?: boolean } = {},
  ): Promise<OfficeFile> {
    const { markdownToEpub } = await import('@gladoffice/ebook/html-epub')
    const stem = name.replace(/\.(md|markdown)$/i, '')
    const { bytes } = await markdownToEpub(text, {
      title: stem,
      language: props.lang,
      headingTitle: options.headingTitle,
      toc: options.toc,
    })
    return {
      id: crypto.randomUUID(),
      name: `${stem}.epub`,
      bytes,
      mimeType: 'application/epub+zip',
      lastModified: Date.now(),
    }
  }
  /** A File menu export: the shell picks the destination; a failure shows in the editor. */
  async function exportFromMenu(make: () => Promise<OfficeFile>) {
    props.failure = null
    try {
      // An export, not a save: the shell picks the destination (native dialog on the
      // desktop) and keeps it out of recent files; `false` means the user cancelled.
      await context.exportFile(await make())
    } catch (error) {
      // closing the save dialog is not a failure
      if (!isPlatformCancellation(error))
        props.failure = { message: error instanceof Error ? error.message : String(error), error }
    }
  }

  const app = mount(CodeEditor, { target: container, props })
  context.onTitle(name)
  // The agent surface exists only for a shell-minted mount session (docs/spec/agent-editors.md).
  let agent: ReturnType<typeof createTextAgentSurface> | undefined
  if (context.agentSessionId) {
    flushSync()
    agent = createTextAgentSurface({
      view: () => view,
      edits,
      // what the file was read as and, when it differs, what Save writes
      file: () => ({
        name,
        encoding:
          write.encoding === read.encoding
            ? write.encoding
            : `${read.encoding}, saved as ${write.encoding}`,
        bom: write.bom,
      }),
      // step summaries follow the interface language
      say: (key, params) => translate(props.strings, key, params),
      disk: () => {
        const read = diskReader()
        return read && (async () => textOf(await read()))
      },
      // the preview pane of a file type that has one (docs/spec/agent-editors.md, Render)
      preview: () =>
        previewKindFor(name) === null
          ? undefined
          : container.querySelector<HTMLElement>('.code-preview iframe, .code-preview img'),
      project: () => projectHost,
    })
  }

  // Save As in another format: the file's own format first (docs/spec/conversions.md)
  const saveFormats = codeSaveFormats(name)
  const formatNames: Record<string, string> = {
    json: 'JSON',
    yaml: 'YAML',
    toml: 'TOML',
    xml: 'XML',
    csv: 'CSV',
    srt: 'SRT',
    vtt: 'WebVTT',
  }
  /** The text in another format, as a new file; nothing is written when it cannot be made. */
  async function convertTo(format: string): Promise<EditorCapture> {
    const target = saveFormats!.find((entry) => entry.id === format)!
    props.failure = null
    const [source, captured] = [textNow(), edits.rev]
    let data: typeof import('./convert/data') | undefined
    try {
      data = await import('./convert/data')
      const converted = await data.convertText(source, convertibleFormat(name)!, format)
      return {
        id: crypto.randomUUID(),
        name: `${name.replace(/\.[^.]+$/, '')}.${target.extensions[0]}`,
        bytes: encodeText(converted, 'utf-8', false),
        mimeType: target.mimeType,
        lastModified: Date.now(),
        rev: captured,
      }
    } catch (error) {
      const message = translate(props.strings, 'convertFailed', {
        format: formatNames[format] ?? format,
        reason: data?.convertReason(error, props.strings) ?? String(error),
      })
      props.failure = { message, error }
      throw new Error(message, { cause: error })
    }
  }

  return {
    ...(saveFormats ? { saveFormats: () => saveFormats } : {}),
    // Export to Word and to EPUB for the workspace control and Batch convert, written
    // nowhere and asking nothing (docs/spec/conversions.md 10.7)
    exportFormats: () => codeExportFormats(name),
    async exportAs(format: string, options?: { settings?: ExportSettings }): Promise<OfficeFile> {
      if (!codeExportFormats(name).some((entry) => entry.id === format))
        throw new AgentSurfaceError('unsupported', `${name} does not export as ${format}.`)
      if (format === 'docx') return wordFile(textNow())
      return epubFile(textNow(), {
        ...exportSettingsFor('epub', options?.settings),
        headingTitle: true,
      })
    },
    async save(options?: EditorSaveOptions): Promise<EditorCapture> {
      if (options?.format && saveFormats && options.format !== saveFormats[0]!.id)
        return convertTo(options.format)
      if (!options?.background) props.notice = null
      // the text, its encoding and its revision before any await (shell.md, Save state)
      const [source, encoding, captured] = [textNow(), write, edits.rev]
      const type = (original?.mimeType || mimeTypeForName(name))
        .replace(SAVE_ENCODING, '')
        .replace(CHOSEN_ENCODING, '')
      // an unedited file reopened in another encoding names it, so a reload reads it so too
      const reopened = !!original && keepsOriginal() && read.encoding !== decoded.encoding
      const named = reopened ? read.encoding : encoding.encoding
      const mimeType = named === 'utf-8' && !reopened ? type : `${type};x-save-encoding=${named}`
      // Unedited files go back byte for byte, whatever their encoding.
      if (original && keepsOriginal()) {
        // these bytes are in the encoding they were read in, not a cancelled capture's
        if (!options?.background) written = read
        return { ...original, mimeType, rev: captured }
      }
      const id = original?.id ?? untitledId
      const bytes = isUnicodeEncoding(encoding.encoding)
        ? encodeText(source, encoding.encoding, encoding.bom)
        : (await legacyText()).encodeText(source, encoding.encoding, encoding.bom)
      // a copy holds the text all the same; restored, it never replaces the file unasked
      if (!bytes && options?.background)
        return {
          id,
          name,
          bytes: encodeText(source, 'utf-8', false),
          mimeType: `${type};x-save-encoding=utf-8;x-chosen-encoding=${encoding.encoding}`,
          lastModified: Date.now(),
          rev: captured,
          saveAsFirst: true,
        }
      // a file is never rewritten in another encoding unasked (docs/spec/conversions.md)
      if (!bytes) {
        props.notice = translate(props.strings, 'notInEncoding', {
          encoding: TEXT_ENCODING_LABELS[encoding.encoding],
        })
        throw new Error(props.notice)
      }
      if (!options?.background) written = encoding
      return {
        id,
        name,
        bytes,
        mimeType,
        lastModified: Date.now(),
        rev: captured,
      }
    },
    saved(file: OfficeFile, savedRev?: number) {
      original = file
      untouched = undefined
      name = file.name
      // A change made while the shell wrote this file is not in it (an undo or an encoding
      // chosen included): stay edited, so the next save writes it.
      edited =
        savedRev === undefined
          ? textNow() !== decodeTextAs(file.bytes, written.encoding).text
          : savedRev !== edits.rev
      // the file on disk is now in the encoding that was written, and the next Save writes it
      // again unless another one was chosen meanwhile or the file went back as it was read
      if (!edited && written !== read) write = { ...written }
      read = written
      encodingChosen &&= edited
      props.encoding = read.encoding
      props.bom = read.bom
      props.saveEncoding = write.encoding
      props.canReopen = !edited
      props.unsaved = edited
      props.name = name
      props.canCompareDisk = !!diskReader()
    },
    // Version history's Compare with current: a version of any name (version-history.md)
    compareExtensions: () => ['*'],
    compareWith(file: OfficeFile) {
      const time = new Intl.DateTimeFormat(props.lang, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(file.lastModified)
      void compare(
        async () => file.bytes,
        translate(props.strings, 'diffVersion', { time }),
        'versionReadFailed',
      )
    },
    // A new document's tab named with an extension (a rename, or document_new's name):
    // the syntax and the first Save follow it (docs/spec/editors/code-text.md, Naming a new document).
    // An opened file's name is the shell's to give its saves (fileNameFor).
    rename(next: string) {
      if (original || !/\.[A-Za-z0-9]{1,8}$/.test(next)) return
      nameGiven = true
      props.name = name = next
    },
    focus: () => view?.focus(),
    // the workspace control's history and navigation (docs/spec/agent-rpc.md)
    undo: () => !!view && undo(view),
    redo: () => !!view && redo(view),
    navigate(target) {
      if (!view || target.line === undefined || target.line > view.state.doc.lines) return false
      const { from } = view.state.doc.line(target.line)
      view.dispatch({
        selection: { anchor: from },
        effects: EditorView.scrollIntoView(from, { y: 'center' }),
      })
      return true
    },
    setLang(lang: string) {
      props.lang = lang
      void loadStrings(lang).then((next) => {
        if (props.lang === lang) props.strings = next
      })
    },
    ...(agent ? { agent } : {}),
    dispose: () => {
      agent?.dispose()
      void unmount(app)
    },
  }
}
