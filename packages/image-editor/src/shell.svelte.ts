// SPDX-License-Identifier: Apache-2.0
/**
 * The Image editor kind (docs/spec/image-editor.md): opens and saves local pictures in
 * a normal tab, with the shared File menu and Quick access.
 */
import { mount, unmount } from 'svelte'
import {
  BrowserLimitError,
  EditorNotReadyError,
  type EditorContext,
  type EditorHandle,
  type OfficeFile,
  type SaveFormat,
} from '@gladoffice/platform'
import type { Decoded, DecodeOptions, SaveType } from './codec'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { createLazyPictureAgentSurface } from './agent/lazy'
import { docFrom, PictureDoc, type SavePoint } from './doc'
import { canvasWrites, FORMATS, typeFor } from './save-formats'
import type { SaveOptions } from './formats/save-options'
import type { Params } from '@gladoffice/i18n'
import { en, stringsFor, text, uiLang, type Key, type Strings } from './i18n'
import ImageTab from './ImageTab.svelte'
import type { OpenDialog, ToolContext } from './tools/context'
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

/** a PDF's page, asked in the editor's own dialog with its number and thumbnail */
function pageChooser(openDialog: ToolContext['dialog'] | undefined): DecodeOptions['choosePage'] {
  if (!openDialog) return undefined
  return async (pages) => {
    const { default: PdfPage } = await import('./formats/PdfPage.svelte')
    return new Promise((done) =>
      openDialog(PdfPage, { pages, done }, { replaced: () => done(null) }),
    )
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

function pickPicture(options: DecodeOptions) {
  return new Promise<Decoded['pixels'] | null>((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = ACCEPT
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return resolve(null)
      try {
        resolve((await (await codec()).decode(file, options)).pixels)
      } catch {
        resolve(null)
      }
    }
    input.oncancel = () => resolve(null)
    input.click()
  })
}

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  let original = context.file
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
  const untitledId = crypto.randomUUID()
  const decoded = original
    ? await open(
        new File([original.bytes.slice()], original.name, { type: original.mimeType }),
        context.lang,
      )
    : null
  const doc = decoded ? docFrom(decoded, en.background) : blankDoc()
  // a file that only opens here is unsaved until it is saved as PNG; one scaled down on
  // opening is unsaved too, so a Save writes the smaller image only as a change the tab shows
  let converted = Boolean((original && !saves(original.name)) || decoded?.scaled)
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
          finishPending(): void
          editing(): boolean
          held(): boolean
          landed(options?: { press?: boolean; holders?: boolean }): Promise<void>
          quiesce(owner: string, signal?: AbortSignal, press?: boolean): Promise<void>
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
      props.unsaved = doc.dirty || converted
      context.onDirty(props.unsaved)
    },
    openPicture: () => pickPicture({ choosePage: pageChooser(props.editor?.openDialog) }),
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
    props.editor?.finishPending()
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
      { label: `${text(strings, code, 'exportLayers')}…`, onSelect: () => void exportFrames() },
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
    ? createLazyPictureAgentSurface({
        doc: () => doc,
        // a copy of the tab's colours, black and white before the editor is up
        colors: () => ({
          foreground: '#000000',
          background: '#ffffff',
          ...props.editor?.context().colors,
        }),
        readsPictures: () => readsPictures,
        selectionChanged: () => props.editor?.context().setSelection(doc.selection),
        finishPending: () => props.editor?.finishPending(),
        undo: () => (props.editor ? props.editor.undo() : doc.undo()),
        // the batch starts once what is under way has ended and landed (quiesce)
        busy: async (on, signal) => {
          if (on) await props.editor?.quiesce('agent', signal)
          else props.editor?.context().release('agent')
        },
        name: (key) => text(strings, uiLang(props.lang), key),
        lang: () => props.lang,
        // reads the files the user attached to a message (image-editor.md, AI)
        agentHost: context.agentHost,
      })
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
  const saveOptions = () => import('./formats/save-options')
  /** where the card starts for `type`: the options chosen last for this file and type, else the defaults */
  async function optionsFor(type: SaveType): Promise<SaveOptions> {
    return (
      chosen.get(type) ??
      (await saveOptions()).startOptions(
        type,
        doc.layers.some((l) => l.delay !== undefined),
      )
    )
  }
  /** Save As with options: the card with the file size they make; null on Cancel */
  async function askOptions(type: SaveType, onProgress?: () => void): Promise<SaveOptions | null> {
    const editor = props.editor
    if (!editor) return optionsFor(type)
    editor.finishPending()
    const [{ default: Quality }, start] = await Promise.all([
      import('./formats/Quality.svelte'),
      optionsFor(type),
    ])
    // the shell's capture waits for an answer: the card keeps it alive
    const alive = setInterval(() => onProgress?.(), 20_000)
    try {
      return await new Promise<SaveOptions | null>((done) =>
        editor.openDialog(
          Quality,
          {
            type,
            start,
            frames: doc.layers.filter((l) => !l.kind && l.visible).length,
            timed: doc.layers.some((l) => l.delay !== undefined),
            measure: async (o: SaveOptions) =>
              (await (await codec()).encodeLayers(doc.layers, doc.width, doc.height, type, o)).size,
            done,
          },
          { centred: true },
        ),
      )
    } finally {
      clearInterval(alive)
    }
  }

  /** where the picture last handed to the host as a save was read; `saved` marks it */
  let written: SavePoint | null = null
  /**
   * The picture encoded as a long action of its own (docs/spec/image-editor.md, Busy): it
   * starts once what is under way has landed and no other holds the editor (after a Save As's
   * options are confirmed), and nothing changes the picture until its bytes are made
   */
  async function capture(
    type: SaveType,
    fileName: string,
    options?: SaveOptions,
    background = false,
  ): Promise<OfficeFile> {
    const editor = props.editor
    if (editor) await editor.quiesce('save', undefined, !background)
    let bytes: Uint8Array
    try {
      written = doc.savePoint()
      const blob = await (
        await codec()
      ).encodeLayers(doc.layers, doc.width, doc.height, type, options, doc.active)
      bytes = new Uint8Array(await blob.arrayBuffer())
    } finally {
      editor?.context().release('save')
    }
    return {
      id: original?.id ?? untitledId,
      name: fileName,
      bytes,
      mimeType: type,
      lastModified: Date.now(),
    }
  }

  // a recovery capture would apply an open warp, Move frame or text box, or cut a held stroke: it
  // waits while one is open or held in the focused window, and the end of the edit asks for it
  // again (docs/spec/quality.md, Deferred captures)
  let waiting: ReturnType<typeof setInterval> | undefined
  const busy = () =>
    !!props.editor?.context().busy ||
    (!!(props.editor?.editing() || props.editor?.held()) && document.hasFocus())
  function captureAfterEdit() {
    waiting ??= setInterval(() => {
      if (busy()) return
      clearInterval(waiting)
      waiting = undefined
      if (props.unsaved) context.onDirty(true)
    }, 500)
  }

  return {
    async save(options) {
      if (options?.background && busy()) {
        captureAfterEdit()
        throw new EditorNotReadyError()
      }
      // Save never runs during a long action (docs/spec/image-editor.md, Busy): what is under
      // way lands first (a held stroke, a text waiting for its font), before the picture is
      // known to be unchanged, and a long action (an agent's batch, Smart Upscale & Enhance's
      // result going in) ends first, so the document saved is the settled one (a stopped
      // batch rolled back). A background copy never ends a held press.
      if (props.editor) await props.editor.landed({ press: !options?.background, holders: true })
      const format = formats.find((f) => f.id === options?.format)
      const type = format ? (format.mimeType as SaveType) : typeFor(name)
      // a plain Save takes the options chosen last for the file's type (the codec's defaults
      // otherwise: a GIF's frames keep their own delays)
      let picked = chosen.get(type)
      if (format && !options?.background && (await saveOptions()).hasOptions(type)) {
        // an AI's save asks nothing (agent-rpc.md, No editor dialog on an AI save)
        const answer = options?.agent
          ? await optionsFor(type)
          : await askOptions(type, options?.onProgress)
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
      if (original && !doc.dirty && !converted && !format) {
        written = doc.savePoint()
        return original
      }
      return capture(type, named(name), picked, options?.background)
    },
    saveFormats: () => formats,
    saved(file) {
      original = file
      name = file.name
      converted = false
      // saved as it was read: an edit made while the bytes were written stays unsaved
      doc.markSaved(written ?? undefined)
      props.unsaved = false
      context.onTitle(name)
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
