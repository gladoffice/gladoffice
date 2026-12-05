// SPDX-License-Identifier: Apache-2.0
/**
 * The Image editor kind (docs/spec/image-editor.md): opens and saves local pictures in
 * a normal tab, with the shared File menu and Quick access.
 */
import { mount, unmount } from 'svelte'
import type { EditorCapture, EditorContext, EditorHandle, SaveFormat } from '@gladoffice/platform'
import { BrowserLimitError, EditorNotReadyError } from '@gladoffice/platform/browser-limit'
import type { Decoded, DecodeOptions, SaveType } from './codec'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { createSaveCounter } from '@gladoffice/platform/save-counter'
import { createLazyPictureAgentSurface } from './agent/lazy'
import { docFrom, PictureDoc } from './doc'
import { canvasWrites, FORMATS, typeFor } from './save-formats'
import type { SaveOptions } from './formats/save-options'
import type { Params } from '@gladoffice/i18n'
import { en, stringsFor, text, uiLang, type Key, type Strings } from './i18n'
import ImageTab from './ImageTab.svelte'
import { dialogRequests, type OpenDialog, type ToolContext } from './tools/context'
import type { FileMenuItem } from '@gladoffice/ui/FileMenu.svelte'

/**
 * The formats Save As offers here: WebP only where the browser's canvas writes it (Safari's
 * writes PNG), so a file is never saved under a name it is not
 */
export async function offeredFormats(): Promise<SaveFormat[]> {
  const webp = await canvasWrites('image/webp')
  return FORMATS.filter((f) => webp || f.id !== 'webp')
}
/** what the file pickers offer: the browser's formats and those loaded on use */
export const ACCEPT =
  'image/*,.heic,.heif,.tif,.tiff,.psd,.tga,.jxl,.pdf,.dng,.cr2,.cr3,.nef,.arw,.orf,.rw2,.raf'

/** the dictionary message of a format the browser or the file cannot give */
/** the decoders and encoders load when a file opens or saves: a new image draws without them (image-editor.md, Budgets) */
const codec = () => import('./codec')

const MESSAGES = {
  HeicUnsupported: 'heicUnsupported',
  JxlUnsupported: 'jxlUnsupported',
  RawNoPreview: 'rawNoPreview',
} as const

/**
 * a picture file, decoded; a format that cannot open here says why in the UI language, and
 * any other file the browser cannot decode says it cannot be opened (not the browser's own
 * English)
 */
async function open(blob: Blob, lang: string, options?: DecodeOptions): Promise<Decoded> {
  try {
    return await (await codec()).decode(blob, options)
  } catch (error) {
    const name = (error as Error)?.name
    // no page chosen in a PDF: the open was cancelled, not failed
    if (name === 'AbortError') throw error
    const key: Key = (MESSAGES as Partial<Record<string, Key>>)[name] ?? 'cannotOpen'
    const code = uiLang(lang)
    const message = text(await stringsFor(code), code, key)
    // a decoder this browser lacks is a known limit (shell.md, Opening); a RAW file without
    // a preview, or a file no decoder reads, is the file's own
    if (key === 'rawNoPreview' || key === 'cannotOpen') throw new Error(message, { cause: error })
    throw new BrowserLimitError(message, { cause: error })
  }
}

/** a new picture: white, 1200 × 800 */
function blankDoc(): PictureDoc {
  const width = 1200
  const height = 800
  return new PictureDoc(width, height, {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4).fill(255),
  })
}

function pickPicture() {
  return new Promise<File | null>((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = ACCEPT
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.oncancel = () => resolve(null)
    input.click()
  })
}

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  const original = context.file
  const formats = await offeredFormats()
  /** whether a file of this name saves in its own format here */
  const saves = (file: string) =>
    formats.some((f) => f.extensions.some((ext) => file.toLowerCase().endsWith(`.${ext}`)))
  // formats it only opens (SVG, HEIC, JPEG XL, camera RAW, a PDF page; WebP where the
  // browser cannot write it) save as PNG beside the original
  let name = original
    ? saves(original.name)
      ? original.name
      : `${original.name.replace(/\.[^.]+$/, '')}.png`
    : 'Untitled.png'
  // the file a Save writes: the one the shell last reported saved, whoever captured its bytes
  let fileId = original?.id ?? crypto.randomUUID()
  const decoded = original
    ? await open(
        new File([original.bytes.slice()], original.name, { type: original.mimeType }),
        context.lang,
      )
    : null
  const doc = decoded ? docFrom(decoded, en.background) : blankDoc()
  // an opened picture: a small one opens in Pixel art mode (docs/spec/image-editor.md, Pixel art)
  if (original) doc.openedAs = original.name
  // a file that only opens here is unsaved until it is saved as PNG; one scaled down on
  // opening is unsaved too, so a Save writes the smaller image only as a change the tab shows
  let converted = Boolean((original && !saves(original.name)) || decoded?.scaled)
  // every new place in the history counts toward the next save, an undo and Start drawing
  // too (docs/spec/agent-rpc.md, One save contract); a Save back at the saved place in the
  // history writes the saved bytes as they are (a JPEG's EXIF stays)
  const counter = createSaveCounter((revision) => context.onDirty(true, revision), {
    file: original,
    unsaved: converted,
    position: () => [doc.history.savedRevision],
  })
  // counted from the history's one change path: a step, an undo, a redo, Start drawing; a
  // step that changes no saved bytes (the Pixel art mode) is no change (image-editor.md)
  let savedAt = doc.history.savedRevision
  doc.history.onMove = () => {
    if (doc.history.savedRevision === savedAt) return
    savedAt = doc.history.savedRevision
    counter.changed()
  }
  const openLibrary = context.openLibrary?.bind(context)
  const props = $state({
    doc,
    lang: context.lang,
    unsaved: converted,
    canUndo: false,
    canRedo: false,
    editor: undefined as
      | {
          undo(): void
          redo(): void
          editing(): boolean
          held(): boolean
          cancelDialog(): void
          dialogOpen(): boolean
          saveTurn<T>(capture: () => T | Promise<T>, copy?: boolean): Promise<T>
          finishPending(): void | Promise<void>
          enqueue<T>(
            command: () => T | Promise<T>,
            press?: boolean,
            signal?: AbortSignal,
          ): Promise<T>
          command(id: string): void
          openDialog: OpenDialog
          context(): ToolContext
        }
      | undefined,
    onOpen: () => context.request?.('open'),
    onSave: () => context.request?.('save'),
    onSaveAs: () => context.request?.('save-as'),
    onBusy: context.onBusy,
    onHistory(can: { undo: boolean; redo: boolean }) {
      props.canUndo = can.undo
      props.canRedo = can.redo
    },
    onChange() {
      props.unsaved = counter.dirty || converted
    },
    openPicture: pickPicture,
    fileItems: [] as FileMenuItem[],
    library: undefined as { label: string; tooltip: string } | undefined,
    // Insert from image library: the shell's image library to insert here (Image library)
    ...(openLibrary ? { openLibrary: () => openLibrary('pictures', { insert: true }) } : {}),
    // a new, blank image shows the start card (docs/spec/image-editor.md, Start card): its
    // Open image… and Image library put the choice in this blank tab's place
    ...(original
      ? {}
      : {
          start: {
            open: () => context.request?.('open-here'),
            ...(openLibrary
              ? {
                  library: () => openLibrary('pictures'),
                  // its address, so the control is a link (shell.md, Links to routes)
                  libraryHref: context.libraryHref?.('pictures') ?? '#/pictures',
                }
              : {}),
          },
        }),
  })
  // Export frames… (docs/spec/image-editor.md, Full image editor → Formats): the layers
  // as PNGs in one ZIP, through the shell's export; the module and fflate load on use
  // as a long job, its notice paints before the work starts and stays until the ZIP is out
  async function exportFrames() {
    const ctx = props.editor?.context()
    if (ctx?.busy) return
    if (ctx) {
      ctx.hold('export-frames')
      ctx.notice(ctx.t('exportingFrames'))
    }
    try {
      await nextPaint()
      const { framesZip } = await import('./formats/frames')
      const bytes = await framesZip(
        doc.layers,
        async (p) => new Uint8Array(await (await (await codec()).encode(p)).arrayBuffer()),
      )
      await context.exportFile({
        id: crypto.randomUUID(),
        name: `${name.replace(/\.[^.]+$/, '')}-frames.zip`,
        bytes,
        mimeType: 'application/zip',
        lastModified: Date.now(),
      })
    } finally {
      if (ctx) {
        ctx.release('export-frames')
        ctx.notice('')
      }
    }
  }
  // Batch convert… (docs/spec/conversions.md, 4): the dialog, its module and fflate load on use
  async function batchConvert() {
    const { default: BatchDialog } = await import('./batch/BatchDialog.svelte')
    props.editor?.openDialog(BatchDialog, { exportFile: context.exportFile })
  }
  async function fileItems(lang: string) {
    const code = uiLang(lang)
    const strings = await stringsFor(code)
    if (props.lang !== lang) return
    props.library = {
      label: text(strings, code, 'libraryButton'),
      tooltip: text(strings, code, 'libraryInsert'),
    }
    props.fileItems = [
      {
        label: `${text(strings, code, 'exportLayers')}…`,
        onSelect: () => void props.editor?.enqueue(exportFrames),
      },
      { label: `${text(strings, code, 'batchConvert')}…`, onSelect: () => void batchConvert() },
    ]
  }
  void fileItems(context.lang)
  const app = mount(ImageTab, { target: container, props })

  // The assistant (docs/spec/image-editor.md, AI): only for a shell-minted mount session; the
  // surface itself loads when the assistant first talks to the tab. Not in the Edit picture modal.
  let readsPictures = true
  let strings: Strings = en
  const agent = context.agentSessionId
    ? createLazyPictureAgentSurface(
        {
          doc: () => doc,
          // a copy of the tab's colours, black and white before the editor is up
          colors: () => ({
            foreground: '#000000',
            background: '#ffffff',
            ...props.editor?.context().colors,
          }),
          readsPictures: () => readsPictures,
          selectionChanged: () => props.editor?.context().setSelection(doc.selection),
          undo: () => doc.undo(),
          finishPending: () => props.editor?.finishPending(),
          busy: (on) => {
            const ctx = props.editor?.context()
            if (on) ctx?.hold('agent')
            else ctx?.release('agent')
          },

          name: (key) => text(strings, uiLang(props.lang), key),
          lang: () => props.lang,
          // reads the files the user attached to a message (image-editor.md, AI)
          agentHost: context.agentHost,
        },
        (command, signal, readOnly) => {
          const editor = props.editor
          return editor ? editor.enqueue(command, !readOnly, signal) : command()
        },
      )
    : undefined
  const loadStrings = async (lang: string) => {
    const next = await stringsFor(uiLang(lang))
    if (props.lang === lang) strings = next
  }
  if (agent) void loadStrings(context.lang)
  context.onTitle(name)
  if (converted) context.onDirty(true)
  // a camera RAW opened as its preview, an image scaled down and a file cut short: said once
  // (docs/spec/image-editor.md, Document and Formats)
  const notes: [Key, Params?][] = []
  if (decoded?.rawPreview) notes.push(['rawPreview'])
  if (decoded?.scaled)
    notes.push([
      'scaledDown',
      { ...decoded.scaled, scaledWidth: decoded.pixels.width, scaledHeight: decoded.pixels.height },
    ])
  if (decoded?.truncated) notes.push(['truncated'])
  if (notes.length) void sayOnce(notes)
  async function sayOnce(notes: [Key, Params?][]) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    const code = uiLang(props.lang)
    const strings = await stringsFor(code)
    const message = notes.map(([key, params]) => text(strings, code, key, params)).join(' ')
    const { default: Notice } = await import('./formats/Notice.svelte')
    props.editor?.openDialog(Notice, { message })
  }

  let saidFlat = false

  // the save options chosen last on Save As for this file, by type, kept for Save and an
  // AI's save (docs/spec/image-editor.md, Full image editor → Formats, Save options)
  const chosen = new Map<SaveType, SaveOptions>()
  // where the card starts loads with the save options (formats/save-options.ts), the card
  // with its asking (formats/ask-options.ts)
  const saveOptions = () => import('./formats/save-options')
  /** a Save As request: a second one cancels the first's open options card (Busy) */
  const nextSaveRequest = dialogRequests()

  /**
   * The picture encoded as a long action of its own (docs/spec/image-editor.md, Busy): it
   * starts once what is under way has landed and no other holds the editor (after a Save As's
   * options are confirmed), and nothing changes the picture until its bytes are made; it
   * carries the save counter it was read at (agent-rpc.md, One save contract)
   */
  async function capture(
    type: SaveType,
    fileName: string,
    options: SaveOptions | undefined,
  ): Promise<EditorCapture> {
    const editor = props.editor
    editor?.context().hold('save')
    try {
      // the layers, the Info and the counter read together, at once (snapshot first); the
      // hold keeps the layers' pixels as they are until the bytes are made
      return await counter.capture(
        () => ({
          layers: doc.layers,
          width: doc.width,
          height: doc.height,
          active: doc.active,
          info: doc.info,
        }),
        async (picture) => {
          const blob = await (
            await codec()
          ).encodeLayers(
            picture.layers,
            picture.width,
            picture.height,
            type,
            options,
            picture.active,
          )
          const encoded = new Uint8Array(await blob.arrayBuffer())
          // the picture's Info in a PNG (docs/spec/image-editor.md, Formats › Info), loaded on use
          const bytes =
            type === 'image/png' && picture.info
              ? (await import('./formats/png-info')).withPngInfo(encoded, picture.info)
              : encoded
          return { id: fileId, name: fileName, bytes, mimeType: type, lastModified: Date.now() }
        },
      )
    } finally {
      editor?.context().release('save')
    }
  }

  // a recovery capture would apply an open warp, Move frame or text box, cut a held stroke or
  // copy a dialog's preview (Layer Style, an adjustment): it waits while one is open or held
  // in the focused window, and the end of the edit asks for it again (docs/spec/quality.md,
  // Deferred captures)
  let waiting: ReturnType<typeof setInterval> | undefined
  const busy = () =>
    !!props.editor?.context().busy ||
    !!props.editor?.held() ||
    !!props.editor?.dialogOpen() ||
    (!!props.editor?.editing() && document.hasFocus())
  function captureAfterEdit() {
    waiting ??= setInterval(() => {
      if (busy()) return
      clearInterval(waiting)
      waiting = undefined
      // asked again, with no new change
      if (props.unsaved) context.onDirty(true, counter.revision)
    }, 500)
  }

  return {
    async save(options) {
      const checkRecovery = () => {
        if (options?.background && busy()) {
          captureAfterEdit()
          throw new EditorNotReadyError()
        }
      }
      checkRecovery()
      // a Save of the file cancels an open dialog, its restoring step queued ahead of the
      // capture: no preview is written. Bytes for elsewhere (an agent's delivery, Duplicate,
      // Hidden data) leave the user's dialog alone and wait until it closes (Busy)
      if (options?.copy && props.editor?.dialogOpen()) throw new EditorNotReadyError()
      if (!options?.background && !options?.copy) props.editor?.cancelDialog()
      const request =
        options?.format && !options.background && !options.agent ? nextSaveRequest() : undefined
      const perform = async (): Promise<EditorCapture> => {
        const format = formats.find((f) => f.id === options?.format)
        const type = format ? (format.mimeType as SaveType) : typeFor(name)
        // a plain Save takes the options chosen last for the file's type (the codec's defaults
        // otherwise: a GIF's frames keep their own delays)
        let picked = chosen.get(type)
        const choosing = format && !options?.background
        // the card's code loads beside the options' (an AI's save asks nothing: agent-rpc.md, No
        // editor dialog on an AI save)
        const [cards, askOptions] = await Promise.all([
          choosing ? saveOptions() : null,
          choosing && !options?.agent
            ? import('./formats/ask-options').then((m) => m.askOptions)
            : null,
        ])
        if (cards?.hasOptions(type)) {
          const answer = askOptions
            ? await askOptions(
                props.editor,
                chosen,
                doc,
                type,
                codec,
                request!,
                options?.onProgress,
              )
            : cards.optionsFor(chosen, doc, type)
          if (answer === null) throw new DOMException('Save canceled', 'AbortError')
          if (!options?.agent) chosen.set(type, answer)
          picked = answer
        }
        const named = (file: string) =>
          format && !format.extensions.some((ext) => file.toLowerCase().endsWith(`.${ext}`))
            ? `${file.replace(/\.[^.]+$/, '')}.${format.extensions[0]}`
            : file
        // written under the format's name; the picture takes it only in `saved`, which a copy
        // in another format (an export, shell.md › Save as type) never calls
        // the saved file only while nothing changed since that save captured it
        const unchanged = counter.unchanged()
        if (unchanged && !converted && !format)
          return counter.capture(
            () => ({ ...unchanged, id: fileId, name }),
            (file) => file,
          )
        return capture(type, named(name), picked)
      }
      if (options?.background && props.editor) {
        return props.editor
          .context()
          .enqueue(perform, { check: checkRecovery, finish: true }) as Promise<EditorCapture>
      }
      // at its turn a dialog open still or again is cancelled inside the Save's turn, or
      // refused by bytes for elsewhere (Busy)
      return props.editor ? props.editor.saveTurn(perform, !!options?.copy) : perform()
    },
    saveFormats: () => formats,
    saved(file, revision) {
      // the shell's file is the picture's file from now on: the next Save writes there; the
      // picture is saved only if its counter is still the capture's, in the editor's own
      // turn (image-editor.md, Busy; agent-rpc.md, One save contract)
      const adopt = () => {
        fileId = file.id
        name = file.name
        context.onTitle(name)
        if (!counter.saved(file, revision)) return
        converted = false
        doc.markSaved()
        props.unsaved = false
      }
      if (props.editor) void props.editor.enqueue(adopt, false)
      else adopt()
      // a layered image saved to a flat format: said once that only a PSD keeps the layers
      if (
        !saidFlat &&
        doc.layers.length > 1 &&
        typeFor(file.name) !== 'image/vnd.adobe.photoshop' &&
        // an animated GIF keeps its layers as frames
        typeFor(file.name) !== 'image/gif'
      ) {
        saidFlat = true
        void sayOnce([['savedFlat']])
      }
    },
    focus: () => container.querySelector<HTMLElement>('[data-pe-canvas]')?.focus(),
    undo() {
      if (!props.canUndo) return false
      props.editor?.undo()
      return true
    },
    redo() {
      if (!props.canRedo) return false
      props.editor?.redo()
      return true
    },
    setLang(lang) {
      props.lang = lang
      void fileItems(lang)
      if (agent) void loadStrings(lang)
    },
    setAi(_available, pictures) {
      readsPictures = pictures ?? true
    },
    // a picture the shell's image library chose for this tab (libraries.md, 5): decoded, then
    // the step the shell runs while the file is writable; false when it cannot go in, for the
    // shell to open it as a new file
    async insertLibraryItem(item) {
      const ctx = props.editor?.context()
      if (item.library !== 'pictures' || !ctx) return false
      const { prepareLibraryPicture } = await import('./library/actions')
      return prepareLibraryPicture(
        ctx,
        item.file,
        item.name ?? item.file.name.replace(/\.[^.]+$/, ''),
      )
    },
    ...(agent ? { agent } : {}),
    dispose() {
      agent?.dispose()
      clearInterval(waiting)
      void unmount(app)
    },
  }
}
