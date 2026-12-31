// SPDX-License-Identifier: Apache-2.0
/**
 * The Image editor kind (docs/spec/image-editor.md): opens and saves local pictures in
 * a normal tab, with the shared File menu and Quick access.
 */
import { mount, unmount } from 'svelte'
import type { EditorCapture, EditorContext, EditorHandle, SaveFormat } from '@gladoffice/platform'
import { BrowserLimitError, EditorNotReadyError } from '@gladoffice/platform/browser-limit'
import type { Decoded, DecodeOptions, SaveType } from './codec'
import { createLazyPictureAgentSurface } from './agent/lazy'
import { docFrom, PictureDoc, type SavePoint } from './doc'
import { pictureEdits } from './edits'
import { cloneLayer } from './pixels'
import { canvasWrites, FORMATS, typeFor } from './save-formats'
import type { Loss } from './formats/losses'
import type { SaveOptions } from './formats/save-options'
import type { Params } from '@gladoffice/i18n'
import { en, stringsFor, text, uiLang, type Key, type Strings } from './i18n'
import ImageTab from './ImageTab.svelte'
import { loadOnUse } from './editor/load-on-use'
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
  'image/*,.heic,.heif,.tif,.tiff,.psd,.gladimage,.tga,.jxl,.pdf,.dng,.cr2,.cr3,.nef,.arw,.orf,.rw2,.raf'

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
  // every Save carries what this file held (formats/carry.ts), not what the last Save wrote: the
  // picture's samples stay the ones read from it
  const opened = decoded?.own ?? original?.bytes
  // `original` is a recovery copy in PSD under the name of the picture's file: never a Save's bytes
  let recovered = !!decoded?.own
  const doc = decoded ? docFrom(decoded, en.background) : blankDoc()
  // an opened picture: a small one opens in Pixel art mode (docs/spec/image-editor.md, Pixel art)
  if (original) doc.openedAs = original.name
  // the file has 16 bits a channel, and a Save would not take them away yet: the edit that ends
  // that makes the next Save ask where (docs/spec/image-editor.md, 16 bits a channel)
  let deep = !!doc.deep
  const endDeep = () => {
    if (deep && !context.linked) context.onSaveAsFirst?.()
    deep = false
  }
  async function checkDeep() {
    if (deep && !(await import('./formats/deep')).deepTables(doc)) endDeep()
  }
  // a file that only opens here is unsaved until it is saved as PNG; one scaled down on
  // opening is unsaved too, so a Save writes the smaller image only as a change the tab shows
  let converted = Boolean((original && !saves(original.name)) || decoded?.scaled)
  // in no file yet, whatever its history says (docs/spec/shell.md, Quick access)
  let unkept = !!context.unsaved
  // a converted file is a change from the file (docs/spec/shell.md, Save state)
  const edits = pictureEdits(doc, context, converted ? 1 : 0)
  const openLibrary = context.openLibrary?.bind(context)
  const props = $state({
    doc,
    lang: context.lang,
    unsaved: converted || unkept,
    canUndo: false,
    canRedo: false,
    editor: undefined as
      | {
          undo(): void
          redo(): void
          editing(): boolean
          held(): boolean
          cancelDialog(): void
          cancelAwaited(): () => void
          dialogOpen(): boolean
          previewing(): boolean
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
    front: context.front,
    onHistory(can: { undo: boolean; redo: boolean }) {
      props.canUndo = can.undo
      props.canRedo = can.redo
    },
    onChange() {
      props.unsaved = doc.dirty || converted || unkept
      edits()
      void checkDeep()
    },
    openPicture: pickPicture,
    fileItems: [] as FileMenuItem[],
    library: undefined as { label: string; tooltip: string } | undefined,
    // Insert from image library: the shell's image library to insert here (Image library)
    ...(openLibrary
      ? {
          openLibrary: () => openLibrary('pictures', { insert: true }),
          libraryHref: context.libraryHref?.('pictures', { insert: true }),
        }
      : {}),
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
                  libraryHref: context.libraryHref?.('pictures') ?? '#/image-lib',
                }
              : {}),
          },
        }),
  })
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
        onSelect: () =>
          void props.editor?.enqueue(async () =>
            (await loadOnUse()).exportFrames(
              props.editor?.context(),
              doc,
              name,
              context.exportFile,
            ),
          ),
      },
      {
        label: `${text(strings, code, 'batchConvert')}…`,
        onSelect: () =>
          void loadOnUse().then((m) => m.batchConvert(props.editor, context.exportFile)),
      },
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
          edits,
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
  if (converted) edits().tell()
  // the smaller picture never goes over the larger file unasked; a linked tab's picture is part
  // of its host's document, which takes it back as before (image-editor.md, Document). Nor does
  // a file go over one that holds more than a save keeps (What a file holds beside the picture)
  const loses = (original && saves(original.name) ? (decoded?.loses ?? []) : []).filter(
    (loss) => !(loss === 'bits' && doc.deep),
  )
  const asks = loses.some((loss) => loss !== 'colors' && loss !== 'hdr')
  if ((decoded?.scaled || decoded?.newer || asks) && !context.linked) context.onSaveAsFirst?.()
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
  if (notes.length || loses.length || decoded?.undrawn || doc.deep)
    void sayOnce(notes, loses, decoded)
  async function sayOnce(
    notes: [Key, Params?][],
    loses: readonly Loss[] = [],
    told: Partial<Decoded> | null = null,
  ) {
    await (await loadOnUse()).sayOnce(props, notes, loses, told ?? {}, !context.linked)
  }

  let saidFlat = false

  // the save options chosen last on Save As for this file, by type (at first those it was
  // written with), kept for Save and an AI's save (docs/spec/image-editor.md, Full
  // image editor → Formats, Save options)
  const chosen = new Map<SaveType, SaveOptions>(decoded?.chosen)
  // where the card starts loads with the save options (formats/save-options.ts), the card
  // with its asking (formats/ask-options.ts)
  const saveOptions = () => import('./formats/save-options')
  /** a Save As request: a second one cancels the first's open options card (Busy) */
  const nextSaveRequest = dialogRequests()

  /** The shell returns the bytes of the capture it wrote, even after a later recovery capture. */
  const written = new WeakMap<Uint8Array, SavePoint>()
  /** those of them with 16 bits a channel */
  const deepFiles = new WeakSet<Uint8Array>()
  /**
   * The picture encoded as a long action of its own (docs/spec/image-editor.md, Busy): it
   * starts once what is under way has landed and no other holds the editor (after a Save As's
   * options are confirmed), and nothing changes the picture until its bytes are made. A
   * recovery copy comes unasked, and a hold or a long turn would lose the click or the stroke
   * the person is making: it copies the layers before its first await, so in its queue turn,
   * and encodes that copy after the turn
   */
  async function capture(
    type: SaveType,
    fileName: string,
    options?: SaveOptions,
    background = false,
    small = false,
    onProgress?: () => void,
  ): Promise<EditorCapture> {
    const editor = props.editor
    if (!background) editor?.context().hold('save')
    let bytes: Uint8Array
    const captured = edits().rev
    const from = original
    let shallow = false
    // a large picture of 16 bits a channel takes longer than the shell waits without a word
    const alive = setInterval(() => onProgress?.(), 20_000)
    try {
      const point = doc.savePoint()
      const { width, height, active, paper, info, moved, deep: print } = doc
      const same = { width, height, active, paper, info, moved, deep: print }
      const picture = background ? { layers: doc.layers.map(cloneLayer), ...same } : doc
      const { recoveryBytes, saveBytes } = await codec()
      bytes = await (background && !small ? recoveryBytes : saveBytes)(
        picture,
        type,
        options,
        opened,
        editor && ((chunk) => editor.context().t('pngTextDamaged', { chunk })),
      )
      written.set(bytes, point)
      if (print) {
        const { toldBy } = await import('./formats/sniff')
        if (toldBy(bytes).loses.includes('bits')) deepFiles.add(bytes)
        // a recovery copy without them says so; a Save whose samples could not be read asks
        else if (background) shallow = deep && !context.linked
        else if (type === typeFor(name)) endDeep()
      }
    } finally {
      clearInterval(alive)
      if (!background) editor?.context().release('save')
    }
    return {
      id: from?.id ?? untitledId,
      name: fileName,
      bytes,
      mimeType: type,
      lastModified: Date.now(),
      rev: captured,
      ...(shallow ? { saveAsFirst: 'opened' as const } : {}),
    }
  }

  // a recovery capture would apply an open warp, Move frame or text box, cut a held stroke, or
  // hold the preview of Layer Style or an adjustment layer: it waits while one is open or held (an edit only in the
  // focused window), and the end of the edit asks for it again (docs/spec/quality.md, Deferred
  // captures)
  let waiting: ReturnType<typeof setInterval> | undefined
  const busy = () =>
    !!props.editor?.context().busy ||
    !!props.editor?.held() ||
    !!props.editor?.previewing() ||
    (!!props.editor?.editing() && document.hasFocus())
  function captureAfterEdit() {
    waiting ??= setInterval(() => {
      if (busy()) return
      clearInterval(waiting)
      waiting = undefined
      // the same revision again: the shell asks for the recovery copy it deferred
      if (props.unsaved) edits().tell()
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
      // a plain Save that names the file's own format is one without a choice
      const wanted = options?.ownFormat ? undefined : options?.format
      const userSave = !options?.background && !options?.agent && (!options?.copy || wanted)
      const request = wanted && userSave ? nextSaveRequest() : undefined
      const perform = async () => {
        const format = formats.find((f) => f.id === wanted)
        const type = format ? (format.mimeType as SaveType) : typeFor(name)
        // the tab's own format, which the shell names once its recovery copy is in another one
        // (shell.md, Restore): nobody chose it, so it saves as a plain Save does
        const own = options?.ownFormat
        // a plain Save takes the options chosen last for the file's type (the codec's defaults
        // otherwise: a GIF's frames keep their own delays)
        let picked = chosen.get(type)
        const choosing = format && !own && !options?.background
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
        const asOpened = !recovered || options?.background
        if (original && !doc.dirty && !converted && !format && asOpened) {
          written.set(original.bytes, doc.savePoint())
          return { file: { ...original, rev: edits().rev } }
        }
        if (!options?.background && !options?.copy) doc.filed = true
        // in an object, so that the promise does not hold a recovery copy's turn
        return {
          file: capture(
            type,
            named(name),
            picked,
            options?.background,
            options?.small,
            options?.onProgress,
          ),
        }
      }
      if (options?.background && props.editor) {
        const context = props.editor.context()
        return (await context.enqueue(perform, { check: checkRecovery, finish: true })).file
      }
      const finished = async () => (await perform()).file
      const editor = props.editor
      if (!editor) return finished()
      for (;;) {
        // a dialog still open at the Save's turn (kept by the long action it waited for, or
        // opened by the command before it) is cancelled too, its restoring step ahead of the
        // next turn
        const stop = options?.copy ? () => {} : editor.cancelAwaited()
        const file = await editor
          .enqueue(async () => {
            stop()
            if (options?.copy && editor.previewing()) throw new EditorNotReadyError()
            return !options?.copy && editor.dialogOpen() ? null : finished()
          })
          .finally(stop)
        if (file) return file
        editor.cancelDialog()
      }
    },
    saveFormats: () => formats,
    detached() {
      // unsaved as a converted file is, until a Save writes it (`saved` clears it)
      converted = true
      props.unsaved = true
    },
    saved(file) {
      // only this editor's own capture marks a revision saved; bytes it did not capture (an
      // outside agent's write rebuilt by the shell) take the name and mark nothing saved
      // (image-editor.md, Busy)
      const point = written.get(file.bytes)
      const adopt = () => {
        name = file.name
        context.onTitle(name)
        if (!point) return
        doc.filed = true
        original = file
        converted = unkept = false
        recovered = false
        deep = deepFiles.has(file.bytes)
        doc.markSaved(point)
      }
      if (props.editor) void props.editor.enqueue(adopt, false)
      else adopt()
      // a layered image saved to a flat format: said once that only a PSD or .gladimage keeps the layers
      if (!saidFlat && doc.layers.length > 1 && file.mimeType !== 'image/vnd.adobe.photoshop')
        void saveOptions().then(async ({ keepsLayers }) => {
          if (keepsLayers(doc.layers, typeFor(file.name), chosen)) return
          saidFlat = true
          const lang = uiLang(props.lang)
          // a save's part, so not through on-use.ts (docs/spec/shell.md, Idle preload)
          const { default: Notice } = await import('./formats/Notice.svelte')
          const message = text(await stringsFor(lang), lang, 'savedFlat')
          props.editor?.openDialog(Notice, { message })
        })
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
      const { prepareLibraryPicture } = await (await loadOnUse()).libraryActions()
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
