// SPDX-License-Identifier: Apache-2.0
/**
 * The GladOffice editor contract for the artboard editor (docs/spec/architecture.md):
 * `mountEditor(container, context)` opens a `.glad` file (or a blank design, or a design
 * made from a template) in the host page and returns an `EditorHandle`.
 */
import { layoutElements, layoutsOf } from './layouts/layouts'
import { flushSync, mount, unmount } from 'svelte'
import '@gladoffice/ui/tokens.css'
import './styles.css'
import type { EditorCapture, OfficeFile } from '@gladoffice/platform'
import type { Framework } from '@gladoffice/platform/github-place'
import Editor from './Editor.svelte'
import type { EditorConfig } from './components/config'
import type {
  ArtboardEditorContext,
  ArtboardEditorHandle,
  DrawingFormat,
  PptxImport,
} from './mount-context'
export type {
  ArtboardEditorContext,
  ArtboardEditorHandle,
  HostCommand,
  PptxImport,
  Theme,
} from './mount-context'
import { setTheme } from './components/host.svelte'
import { closeOverlays, missingPictures, toast } from './components/overlays.svelte'
import { documentLosses, exportNotice, gladLossNotice, pptxLossNotice } from './export/pptx-notice'
import { ui } from './components/uiState.svelte'
import { hasMacros } from '@gladoffice/ooxml-repair/has-macros'
import {
  hasLegacyMacros,
  isCompoundFile,
  withMacrosCaution,
} from '@gladoffice/platform/compound-file'
import { storedMimetype } from '@gladoffice/platform/zip-head'
import { annotate } from '@gladoffice/annotate/state'
import { toggleAnnotate, watchAnnotate } from '@gladoffice/annotate/report'
import { withFontsAndInfo } from './export/pptx-write'
import { fillDeco } from './utils/deco'
import type { GladMediaCache } from './export/glad-package'
import type { GladReadNotes } from './export/glad-files'
import { locale, setLang, t } from './i18n'
import { htmlLang } from '@gladoffice/i18n'
import { exportSettingsFor } from '@gladoffice/platform/export-settings'
import { designEdits } from './store/edit-stamp'
import { editor } from './store/editorStore.svelte'
import { pictureStart } from './components/canvas/placeholders'
import type { ArtboardDocument, AudioClip } from './types'
import { templateApplied, templateMusic } from './utils/template-sound'
import { startTemplateMusic } from './components/template-taken'
import { templateMusicReady } from './components/template-music-wait.svelte'
import {
  createDocument,
  docFromTemplate,
  gladofficeFileName,
  UNTITLED_DESIGN,
} from './utils/factory'
import { exportStem, firstPageTitle } from './utils/first-title'
import { plainCopy } from './utils/plain-copy'
export { gladofficeFileName }
import { resolveKind } from './export/html/kind'
import {
  CONVERTED_TYPES,
  GLADOFFICE_MIME,
  GLAD_SAVE_FORMATS,
  PPTX_MIME,
  ZIP_MIME,
  exportFormats,
  exportsToRemotion,
  exportsToSlides,
  isCompositionFile,
  isPptx,
  playsAsVideo,
  pptxSaveFormats,
  pptxType,
  writableFormats,
  type ConvertedFormat,
} from './export/formats'
import { inlineTemplateImages } from './utils/inlineImages'
import { createLazyArtboardAgentSurface } from './agent/lazy'
import { showConversionProgress, type ConversionProgress } from './pptx/conversionProgress'
import { watchSound } from './media/audible'
import { linkHost } from './media/link-host'
import { model3dHost } from './model3d/host'
// the 3D model library for the island's host context, loaded on use (model3d/host.ts)
export { pickFromLibrary } from './model3d/host'
import { ensureDocumentFonts, retryDocumentFonts } from './fonts/loader'
import { adoptFileFonts } from './fonts/deck-fonts'
import { loadTextFonts } from './keep/measure'

export { GLADOFFICE_MIME }
const toSlides = (doc: ArtboardDocument) => exportsToSlides(resolveKind(doc))

/**
 * PowerPoint 97 and OpenDocument presentations, and Keynote, which only opens
 * (docs/spec/viewers.md, More formats): each through the office converter
 */
const legacyPresentation = (file: OfficeFile) =>
  /\.(ppt|odp|key)$/i.exec(file.name)?.[1]!.toLowerCase() as 'ppt' | 'odp' | 'key' | undefined

/** Visio and Publisher (mount-context.ts, DrawingFormat) */
const drawingFormat = (file: OfficeFile) =>
  /\.(vsdx|vsd|pub)$/i.exec(file.name)?.[1]!.toLowerCase() as DrawingFormat | undefined

/** the product a converted file came from, named in the shell's import strip (editors.md) */
const SOURCE_PRODUCT = { key: 'Keynote', vsdx: 'Visio', vsd: 'Visio', pub: 'Publisher' } as const

/** The office converter cannot run here: not deployed, or the page is not isolated. */
export class ConverterUnavailable extends Error {
  constructor(options?: ErrorOptions) {
    super('The office converter is not available here.', options)
    this.name = 'ConverterUnavailable'
  }
}
const CONVERTER_UNAVAILABLE =
  'Opening .ppt and .odp files needs the office converter, which is not available here.'
const CONVERSION_CANCELLED = 'The presentation conversion was cancelled.'
const CONVERTER_BAD_OUTPUT = 'The presentation converter did not return a usable {format} file.'
/** A part over the XML part limit (docs/spec/quality.md, Malformed files) */
const PART_TOO_LARGE = 'This file cannot be opened: one of its parts is larger than {limit} MB.'
const TOO_SLOW = 'This file cannot be opened: reading it takes too long.'
/** How long a PowerPoint import runs before it shows the slide it is on. */
const SLIDES_AFTER_MS = 250

const DEFAULT_BLANK: NonNullable<ArtboardEditorContext['blank']> = { width: 1080, height: 1080 }

let active: { dispose: () => void } | null = null

/** how long the editor waits for its document's fonts before it draws without them */
const FONT_WAIT_MS = 1000

/**
 * Declare and load the faces the document draws with before the canvas draws: in Chromium
 * every face declared or received lays out the whole editor again, so the canvas then lays
 * out once, in its own fonts (docs/spec/editors.md, Canvas performance). Every page's, so
 * the thumbnails bring no late face either. Waits at most `FONT_WAIT_MS`; later faces swap
 * in as before.
 */
export function documentFontsLoaded(doc: ArtboardDocument): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    Promise.all([ensureDocumentFonts(doc), loadTextFonts(doc.pages)]).then(
      () => undefined,
      () => undefined,
    ),
    new Promise<void>((done) => (timer = setTimeout(done, FONT_WAIT_MS))),
  ]).finally(() => clearTimeout(timer))
}

async function openDocument(
  context: ArtboardEditorContext,
  container: HTMLElement,
  language: Promise<void>,
): Promise<{
  doc: ArtboardDocument
  pptx?: PptxImport
  file?: OfficeFile
  convertible: ConvertedFormat[]
  /** a video template's library music, rendered once the editor is up */
  music?: AudioClip[]
}> {
  let file = context.file
  const drawing = file && drawingFormat(file)
  if (file && drawing) return openDrawing(context, container, language, file, drawing)
  const legacy = file && legacyPresentation(file)
  // the formats Save as type lists besides .pptx, asked while the deck opens
  const probing = file && (legacy || isPptx(file)) ? writableFormats(context) : undefined
  if (file && legacy) {
    await language
    const bytes = await convertPresentation(context, container, file.bytes, legacy)
    // a .ppt or .odp stays itself when the converter writes it back (editors.md):
    // its id, name and handle, so Save writes it in its own format; else (and always
    // for a .key) the converted deck is a new file, its first save asks where and the
    // original stays
    file = (await probing!).includes(legacy as ConvertedFormat)
      ? { ...file, bytes }
      : {
          id: crypto.randomUUID(),
          name: file.name.replace(/\.\w+$/, '.pptx'),
          bytes,
          mimeType: PPTX_MIME,
          lastModified: Date.now(),
        }
  }
  if (file && (isPptx(file) || legacyPresentation(file))) {
    const name = file.name.replace(/\.\w+$/, '')
    const [pptx, convertible] = await Promise.all([
      importDeck(context, container, file.bytes, name),
      probing ?? Promise.resolve([]),
    ])
    context.onImportReport?.(
      legacy === 'key' ? { ...pptx.report, source: SOURCE_PRODUCT.key } : pptx.report,
    )
    if (pptx.fonts?.length) context.onFontReport?.(pptx.fonts)
    return { doc: pptx.doc, pptx, file, convertible }
  }
  if (file && isCompositionFile(file)) {
    // a HyperFrames composition the shell routed here as a new video (video.md, 5, Import):
    // the import loads only now, in the editor, so none of it reaches another first open
    const { importHyperFrames } = await import('./export/hyperframes/import')
    const source = Object.assign(new Blob([file.bytes as BlobPart]), {
      name: file.name.replace(/\.glad$/i, file.mimeType === ZIP_MIME ? '.zip' : '.html'),
    })
    const { doc, notes } = await importHyperFrames(source)
    context.onCompositionNotes?.(notes)
    return { doc, convertible: [] }
  }
  return { ...(await openDesign(context)), convertible: [] }
}

/**
 * A .pptx through the island's import; once it has run `SLIDES_AFTER_MS`, the slide it
 * is on shows over the editor, in front of the shell's loading screen (presentation.md,
 * Opening PowerPoint files). The import cannot stop halfway: no Cancel.
 */
async function importDeck(
  context: ArtboardEditorContext,
  container: HTMLElement,
  bytes: Uint8Array,
  name: string,
): Promise<PptxImport> {
  if (!context.fromPptx) throw new Error('PowerPoint import is not available here.')
  const start = performance.now()
  let progress: ConversionProgress | undefined
  try {
    return await context
      .fromPptx(bytes, name, (n, count) => {
        if (!progress) {
          if (performance.now() - start < SLIDES_AFTER_MS) return
          progress = showConversionProgress(container)
          context.onOpeningProgress?.(true)
        }
        progress.update('slides', undefined, { n, count })
      })
      .catch(refused)
  } finally {
    if (progress) {
      progress.close()
      context.onOpeningProgress?.(false)
    }
  }
}

/** a part or a time over the limit, said in the interface language */
function refused(error: unknown): never {
  if (error instanceof Error && error.name === 'WorkerTimeoutError')
    throw new Error(t(TOO_SLOW), { cause: error })
  if (!(error instanceof Error && error.name === 'PartTooLargeError')) throw error
  const { limit } = error as Error & { limit: number }
  throw new Error(t(PART_TOO_LARGE, { limit: limit / 1024 / 1024 }), { cause: error })
}

/**
 * A Visio drawing or Publisher file as a new design (docs/spec/viewers.md, More formats):
 * the converter turns it into a presentation, one slide per page at the slide size, which
 * opens as a design, never a deck, and saves as a new .glad (the original stays).
 */
async function openDrawing(
  context: ArtboardEditorContext,
  container: HTMLElement,
  language: Promise<void>,
  file: OfficeFile,
  format: DrawingFormat,
): Promise<{ doc: ArtboardDocument; file: OfficeFile; convertible: ConvertedFormat[] }> {
  await language
  const bytes = await convertPresentation(context, container, file.bytes, format)
  const name = file.name.replace(/\.\w+$/, '')
  const { doc, report, fonts } = await importDeck(context, container, bytes, name)
  context.onImportReport?.({ ...report, source: SOURCE_PRODUCT[format] })
  if (fonts?.length) context.onFontReport?.(fonts)
  doc.kind = 'design'
  return {
    doc,
    file: {
      id: crypto.randomUUID(),
      name: gladofficeFileName(name),
      bytes: new Uint8Array(),
      mimeType: GLADOFFICE_MIME,
      lastModified: Date.now(),
    },
    convertible: [],
  }
}

/** A deck's .pptx bytes as .ppt or .odp; each step of the converter keeps the save alive. */
async function convertDeck(
  context: ArtboardEditorContext,
  bytes: Uint8Array,
  to: ConvertedFormat,
  keepAlive?: () => void,
): Promise<Uint8Array> {
  if (!context.convertFromPptx) throw new Error(t(CONVERTER_UNAVAILABLE))
  try {
    const written = await context.convertFromPptx(bytes, to, { onProgress: () => keepAlive?.() })
    // what Save writes over the file must be the format it says (Docs and Sheets check theirs)
    if (to === 'ppt' ? !isCompoundFile(written) : storedMimetype(written) !== CONVERTED_TYPES.odp)
      throw new Error(t(CONVERTER_BAD_OUTPUT, { format: to }))
    return written
  } catch (error) {
    if (error instanceof ConverterUnavailable)
      throw new Error(t(CONVERTER_UNAVAILABLE), { cause: error })
    throw error
  }
}

/** A .ppt or .odp through the office converter, its progress and Cancel over the editor. */
async function convertPresentation(
  context: ArtboardEditorContext,
  container: HTMLElement,
  bytes: Uint8Array,
  from: 'ppt' | 'odp' | 'key' | DrawingFormat,
): Promise<Uint8Array> {
  if (!context.convertToPptx) throw new Error(t(CONVERTER_UNAVAILABLE))
  const operation = new AbortController()
  const progress = showConversionProgress(container, () => operation.abort())
  // the progress and Cancel stay in front of the shell's loading screen
  context.onOpeningProgress?.(true)
  try {
    return await context.convertToPptx(bytes, from, {
      signal: operation.signal,
      onProgress: progress.update,
    })
  } catch (error) {
    if (error instanceof ConverterUnavailable)
      throw new Error(t(CONVERTER_UNAVAILABLE), { cause: error })
    if (operation.signal.aborted) throw new DOMException(t(CONVERSION_CANCELLED), 'AbortError')
    throw error
  } finally {
    progress.close()
    context.onOpeningProgress?.(false)
  }
}

/** a new website with articles: its standard pages on, and the project Publish proposes */
function withProject(doc: ArtboardDocument, project?: Framework) {
  if (!project || resolveKind(doc) !== 'site') return
  doc.site = {
    ...doc.site,
    standardPages: { article: true, lists: true },
    publish: { github: { repository: '', [project]: true } },
  }
}

async function openDesign(
  context: ArtboardEditorContext,
): Promise<{ doc: ArtboardDocument; music?: AudioClip[] }> {
  if (context.file) {
    const { readGlad } = await import('./export/glad-package')
    // no `resets` in the notes: naming them clones the document (design.md, Forward safety)
    const notes: GladReadNotes = { ignored: [] }
    const doc = await readGlad(context.file.bytes, notes)
    // a newer minor's file opens read-only: the shell makes its first save a Save As
    if (notes.newer) context.onImportReport?.({ compat: [], items: [], newer: notes.newer })
    // the file's own fonts, before anything draws (docs/spec/font-embedding.md, 5)
    await adoptFileFonts(doc)
    // a file saved before decoration kinds existed gets the sure ones
    fillDeco(doc)
    return { doc }
  }
  if (context.template) {
    if (!context.templates) throw new Error('A template id needs a template library')
    // in the language its preview chose, else the reader's, when it has a translation
    const template = await context.templates.load(
      context.template,
      context.templateLang ?? context.lang,
    )
    const doc = docFromTemplate(await inlineTemplateImages(template, fetch, missingPictures))
    // the shell's "Untitled …" of its kind, never the template's name (shell.md, Names never
    // come from a template)
    doc.name = context.blank?.name ?? UNTITLED_DESIGN
    withProject(doc, context.blank?.project)
    // a video template's library music is rendered once the editor is up (video.md, 1)
    return { doc, music: templateMusic(template) }
  }
  const blank = context.blank ?? DEFAULT_BLANK
  const doc = createDocument(blank)
  if (blank.kind) doc.kind = blank.kind
  withProject(doc, blank.project)
  // a new presentation starts on a Title Slide, as PowerPoint's does; so does a blank in a
  // style, whose title and subtitle show its fonts (docs/spec/editors.md, Start blank in a style)
  if (blank.kind === 'deck' || blank.style) {
    const title = layoutsOf(doc).find((l) => l.id === 'title-slide')
    if (title) {
      doc.pages[0]!.elements = layoutElements(title)
      doc.pages[0]!.layout = title.id
    }
  }
  if (blank.style && context.design?.startBlank) {
    // a style that cannot be applied leaves the plain blank
    const styled = await context.design.startBlank(doc, blank.style).catch(() => undefined)
    if (styled) return { doc: styled.doc }
  }
  return { doc }
}

/** Slide Master view takes no marks for the AI: an AI is sent the slides. */
const takesMarks = () => !editor.masterView

/**
 * Mount the editor into `container`. One artboard editor can be mounted at a time
 * (its store is a module singleton): mounting again disposes the previous one.
 */
export async function mountEditor(
  container: HTMLElement,
  context: ArtboardEditorContext,
): Promise<ArtboardEditorHandle> {
  setTheme(context.theme ?? 'light')
  const language = setLang(context.lang)
  const [{ doc, pptx: source, file: opened, convertible, music }] = await Promise.all([
    openDocument(context, container, language),
    language,
  ])
  await documentFontsLoaded(doc)

  active?.dispose()
  editor.untitledName = (!context.file && context.blank?.name) || UNTITLED_DESIGN

  // report the title and the unsaved state when they change (the editor reports often)
  // a PowerPoint file saves as PowerPoint, onto the file it came from (spec: Saving)
  const pptx = !!source
  ui.pptx = pptx
  // a .pptm's VBA project: Save as .pptm keeps it, every other type drops it with the macros
  // notice (docs/spec/conversions.md, 11)
  const macros = !!source && !!opened && hasMacros(opened.bytes)
  // a .ppt's VBA project never reaches the converted deck: Save never writes over it unasked
  const legacyMacros = !!source && !!context.file && hasLegacyMacros(context.file.bytes)
  if (legacyMacros) context.onSaveAsFirst?.()
  ui.macros = macros || legacyMacros
  const macroFree = async (bytes: Uint8Array) =>
    macros ? (await import('@gladoffice/ooxml-repair')).dropMacros(bytes) : bytes
  // Export › PowerPoint of a deck opened from PowerPoint writes onto that file, as Save
  // does: what the editor shows but cannot edit (a chart as a picture) stays what it was
  const writePptx: EditorConfig['toPptx'] = source
    ? async (doc) => {
        const written = await source.save(doc)
        // a slide show exports as a presentation (presentation.md, Save as type)
        if (!macros && !/\.pps[xm]$/i.test(fileName ?? '')) return written
        const { dropMacros } = await import('@gladoffice/ooxml-repair')
        return { ...written, bytes: await dropMacros(written.bytes, { asDocument: true }) }
      }
    : context.toPptx
  // every PowerPoint write embeds the fonts and carries the Info (a write onto the opened
  // file clears the Info the deck no longer has)
  const { openNew } = context
  const saveCopy = source?.saveCopy
  const toPptx: EditorConfig['toPptx'] = writePptx
    ? withFontsAndInfo(writePptx, !!source)
    : undefined
  // Save onto the PowerPoint file: the VBA project stays until the chosen type drops it
  const savePptx = source ? withFontsAndInfo((doc) => source.save(doc), true) : undefined
  const nothing = () => ({
    skipped: 0,
    effects: new Set<string>(),
    workbooks: 0,
    pictures: 0,
    settings: new Set<string>(),
  })
  let unsaid = nothing()
  type Say = (notice: string) => void
  /** a .glad file of `doc`; what it cannot hold is said */
  const gladFile = async (doc: ArtboardDocument, media?: GladMediaCache, say: Say = toast) => {
    const resets: string[] = []
    const { writeGlad } = await import('./export/glad-package')
    const bytes = await writeGlad(doc, media, { resets })
    const notice = gladLossNotice(resets)
    if (notice) say(notice)
    return bytes
  }
  /** the document as a .glad file, with the faces its setting chooses */
  const gladBytes = async (doc: ArtboardDocument, left: string[] | undefined, say: Say) => {
    const fonts = doc.fonts ? await import('./fonts/embedding') : undefined
    return gladFile(fonts ? await fonts.gladWithFonts(doc, left) : doc, gladMedia, say)
  }
  // A new design keeps one ID for its whole life, like every other editor's documents.
  let fileId = opened?.id ?? context.file?.id ?? crypto.randomUUID()
  let fileName = opened?.name ?? context.file?.name
  editor.fileStem = fileName?.replace(/\.\w+$/, '')
  let lastTitle: string | null = null
  let reportedName: string | null = null
  // the design's revision for the shell: one more each time its edit stamp moves, an undo and a
  // redo included (docs/spec/shell.md, Save state)
  const edits = designEdits(editor, context)
  // this document's packed media: a capture re-packs only the media that changed
  const gladMedia: GladMediaCache = new Map()
  /** the exports and recordings running: one that ends leaves the others reported */
  const running: string[] = []
  const tellBusy = () => context.onBusy?.(running.at(-1) ?? null)
  const closed = new AbortController()
  const config: EditorConfig = {
    closed: closed.signal,
    onBusy: (message) => {
      running.push(message)
      tellBusy()
      return () => {
        running.splice(running.indexOf(message), 1)
        tellBusy()
      }
    },
    templates: context.templates,
    request: context.request ? (command) => context.request?.(command) : undefined,
    openLibrary: context.openLibrary
      ? (library, options) => context.openLibrary?.(library, options)
      : undefined,
    onCreateDocument: context.openNew
      ? async (copy, options) =>
          context.openNew?.(
            {
              id: crypto.randomUUID(),
              name: gladofficeFileName(copy.name),
              bytes: await gladFile(copy),
              mimeType: GLADOFFICE_MIME,
              lastModified: Date.now(),
            },
            options?.untitled || options?.late
              ? {
                  ...(options.untitled ? { untitled: true } : {}),
                  ...(options.late ? { late: true } : {}),
                }
              : undefined,
          )
      : undefined,
    onCreatePptx:
      openNew && saveCopy
        ? async (doc) => (await import('./pptx/copy')).openPptxCopy(doc, saveCopy, openNew)
        : undefined,
    askAi: context.askAi,
    toPptx,
    saveExport: async (blob, name) =>
      context.exportFile({
        id: crypto.randomUUID(),
        name,
        bytes: new Uint8Array(await blob.arrayBuffer()),
        mimeType: blob.type || 'application/octet-stream',
        lastModified: Date.now(),
      }),
    onOpenCode: context.openNew
      ? (name, html) =>
          context.openNew?.({
            id: crypto.randomUUID(),
            name,
            bytes: new TextEncoder().encode(html),
            mimeType: 'text/html',
            lastModified: Date.now(),
          })
      : undefined,
    confirm: context.platform?.dialogs?.confirm,
    storage: context.platform?.settings,
    desktop: context.platform?.app === 'desktop',
    onTitle: (title) => {
      // a name the document took itself (the AI's renameDocument, an undo) is its name for exports
      if (reportedName !== null && title !== reportedName && title !== editor.untitledName)
        editor.fileStem = title
      reportedName = title
      // a PowerPoint file keeps its extension in the tab, like every opened file
      if (pptx) title = `${title}${/\.\w+$/.exec(fileName ?? '')?.[0] ?? '.pptx'}`
      if (title === lastTitle) return
      const first = lastTitle === null
      lastTitle = title
      // a design file is called what it is called on disk, not the name kept inside it, which
      // can still be "Untitled design"; a restored tab has its name already (shell.md, Names)
      if (first && context.file && !pptx && !opened) return
      // a name given later is a real one, also after a reload, when the tab's flag is gone
      if (first || title === editor.untitledName) context.onTitle(title)
      else context.onTitle(title, true)
    },
    onKind: (kind) => context.onDocKind?.(kind),
    // the dock sends an annotated page as the user's message (docs/spec/ai.md, Annotate for AI)
    sendAnnotation:
      context.agentHost && context.agentSessionId
        ? ({ instruction, ...annotation }) =>
            context.agentHost?.requestAgent({
              requestId: crypto.randomUUID(),
              sessionId: context.agentSessionId!,
              intent: 'send',
              instruction,
              annotation,
            })
        : undefined,
    askAgent:
      context.agentHost && context.agentSessionId
        ? (instruction) =>
            context.agentHost?.requestAgent({
              requestId: crypto.randomUUID(),
              sessionId: context.agentSessionId!,
              intent: 'send',
              instruction,
            })
        : undefined,
    onDirty: () => void edits(),
  }
  editor.setDesignService(context.design ?? null)
  editor.setStylePicker(context.stylePicker ?? null)
  editor.setPictureLibrary(context.templates?.pictures ?? null)
  editor.slideObjects = source?.objects ?? null
  linkHost.openLinked = context.openLinked
  model3dHost.pickLibraryModel = context.pickLibraryModel
  const app = mount(Editor, { target: container, props: { doc, config } })
  flushSync()
  // a template, a style or a converted deck is content no file holds yet, and the shell knows of a
  // restored tab or a derived copy that its file does not hold it (shell.md, Quick access)
  editor.neverSaved =
    !!context.unsaved ||
    !!context.template ||
    !!context.blank?.style ||
    (!!opened && opened.id !== context.file?.id)
  // the shell's tab shows a speaker while the editor sounds (docs/spec/shell.md, Tabs › Playing)
  // and controls its clips (shell.md, Playback control on the tab)
  const sound = watchSound(container, context.onPlaying?.bind(context))
  // the dock's Annotate follows whether the editor offers it and whether it is on (ai.md)
  const annotating = watchAnnotate(context.onAnnotate?.bind(context), takesMarks)
  // whether the tab is in front (docs/spec/shell.md, Background tabs rest)
  ui.front = context.front?.front ?? true
  const unwatchFront = context.front?.watch((front) => (ui.front = front))
  // compare later saves with the deck as the store holds it, not as the import made it
  source?.loaded(plainCopy(editor.doc))
  // a template's library music joins the document as the template made it (video.md, 1)
  if (music?.length) {
    const apply = { token: templateApplied(), base: editor.doc }
    startTemplateMusic(music, apply)
  }

  // the shared agent surface, for a shell-minted mount session (docs/spec/agent-editors.md)
  const agent = context.agentSessionId
    ? createLazyArtboardAgentSurface({
        edits,
        ...(context.templates ? { templates: context.templates } : {}),
        // the files the user attached to a message (agent-editors.md, The user's files)
        ...(context.agentHost?.readAttachment
          ? { readAttachment: context.agentHost.readAttachment.bind(context.agentHost) }
          : {}),
      })
    : undefined
  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    closed.abort()
    sound.stop()
    annotating()
    unwatchFront?.()
    agent?.dispose()
    if (active === entry) active = null
    void unmount(app)
    closeOverlays()
    ui.reset()
    annotate.reset()
    editor.loadDoc(createDocument(DEFAULT_BLANK))
    editor.setDesignService(null)
    editor.setStylePicker(null)
    editor.slideObjects = null
    linkHost.openLinked = undefined
    model3dHost.pickLibraryModel = undefined
    container.replaceChildren()
  }
  const entry = { dispose }
  active = entry

  /** the edit stamp of the last user save's capture, until the host confirms the write */
  let pending: number | null = null
  /**
   * After `captured` was serialized: a user save is saved only when the host confirms the
   * write (`saved`) and nothing changed meanwhile, else unsaved, also for a change that is
   * no edit (template music: video.md, 1); a recovery capture saves nothing.
   */
  const settle = (captured: number, background: boolean) => {
    if (editor.doc.updatedAt !== captured) {
      pending = null
      if (!background) editor.dirty = true
    } else if (!background) pending = captured
  }
  return {
    playback: (command) => sound.playback(command),
    async save(options): Promise<EditorCapture> {
      // the Save As font choice is the document's before it is encoded (font-embedding.md, 2)
      if (options?.fonts) {
        ;(await import('./fonts/embedding')).setFontEmbedSetting(editor, options.fonts)
      }
      // the stamp, the revision and the document below are read in one synchronous step
      const captured = editor.doc.updatedAt
      const capturedRev = edits().rev
      const background = !!options?.background
      const unembedded: string[] | undefined = background ? undefined : []
      // a user save brings page 1's title, which the shell suggests while the document is
      // untitled (docs/spec/shell.md, First save suggests the first page's title)
      const titled =
        background || options?.agent ? {} : { firstTitle: firstPageTitle(editor.documentNow) }
      if (source) {
        // with the slides, also while Slide Master view is open
        const deck = plainCopy(editor.documentNow)
        // a .ppt or .odp (opened as one, or saved as one) keeps saving in that format;
        // a recovery capture holds the same bytes as a save (editors.md)
        const current = /\.(\w+)$/.exec(fileName!)?.[1]!.toLowerCase()
        const format = options?.format ?? current
        // neither has a narration
        const { recording: _talk, ...silent } = deck
        const { bytes, skipped, effects, workbooks, pictures, settings, recordingLosses } =
          await savePptx!(format === 'ppt' || format === 'odp' ? silent : deck, unembedded)
        const stem = fileName!.replace(/\.\w+$/, '')
        // the saver names each loss once, to a recovery capture too: kept until a save the user
        // sees
        unsaid.skipped += skipped
        for (const e of effects ?? []) unsaid.effects.add(e)
        for (const s of settings ?? []) unsaid.settings.add(s)
        unsaid.workbooks += workbooks ?? 0
        unsaid.pictures += pictures ?? 0
        const say = () => {
          if (background) return
          const said = unsaid
          unsaid = nothing()
          const [effects, books] = [[...said.effects], said.workbooks]
          const left = [...said.settings].map((s) => t(s))
          const without = documentLosses(deck, left, recordingLosses)
          const losses = pptxLossNotice(said.skipped, effects, books, without, false, said.pictures)
          if (losses) toast(losses)
        }
        if (format === 'ppt' || format === 'odp') {
          const written = await convertDeck(
            context,
            await macroFree(bytes),
            format,
            options?.onProgress,
          )
          settle(captured, background)
          say()
          return {
            id: fileId,
            name: `${stem}.${format}`,
            bytes: written,
            mimeType: CONVERTED_TYPES[format],
            lastModified: Date.now(),
            rev: capturedRev,
          }
        }
        settle(captured, background)
        say()
        const name = options?.format ? `${stem}.${options.format}` : fileName!
        // a .pptx never holds a VBA project
        const kept = format === 'pptx' ? await macroFree(bytes) : bytes
        return {
          id: fileId,
          name,
          bytes: kept,
          mimeType: pptxType(name),
          unembedded,
          lastModified: Date.now(),
          rev: capturedRev,
          ...titled,
        }
      }
      const bytes = await gladBytes(editor.documentNow, unembedded, background ? () => {} : toast)
      settle(captured, background)
      return {
        id: fileId,
        name: fileName ?? gladofficeFileName(editor.doc.name),
        unembedded,
        bytes,
        mimeType: GLADOFFICE_MIME,
        lastModified: Date.now(),
        rev: capturedRev,
        ...titled,
      }
    },
    saveFormats() {
      if (!source) return GLAD_SAVE_FORMATS
      const formats = pptxSaveFormats(fileName!, convertible, macros)
      return legacyMacros ? withMacrosCaution(formats) : formats
    },
    fontEmbedding: () =>
      import('./fonts/embedding').then(({ fontEmbedState }) => fontEmbedState(editor)),
    // Inspect document's Edit… (docs/spec/document-info.md, Editors)
    documentProperties() {
      ui.dialog = 'document-properties'
    },
    saved(file) {
      fileId = file.id
      fileName = file.name
      editor.fileStem = file.name.replace(/\.\w+$/, '')
      editor.neverSaved = false
      if (pending !== null && editor.doc.updatedAt === pending) editor.markSaved()
      else if (pending !== null) editor.dirty = true
      pending = null
    },
    // the tab's name is the document's (docs/spec/editors.md, Design › No name field): not an
    // edit, so no undo step and no unsaved change
    rename(name) {
      editor.fileStem = name
      editor.outside((doc) => void (doc.name = name))
    },
    ...(agent ? { agent } : {}),
    // the workspace control's history and navigation (docs/spec/agent-rpc.md)
    undo() {
      if (!editor.canUndo) return false
      editor.undo()
      return true
    },
    redo() {
      if (!editor.future.length) return false
      editor.redo()
      return true
    },
    navigate(target) {
      const page = target.slide ?? target.page
      if (page === undefined || page > editor.doc.pages.length) return false
      editor.setPageIndex(page - 1)
      return true
    },
    // the Export dialog's formats, written nowhere (export/formats.ts)
    exportFormats: () => exportFormats(resolveKind(editor.documentNow), !!toPptx, !!source),
    async exportAs(format, options) {
      // a template's music still on its way joins first: an export is never silent for it
      await templateMusicReady()
      // the Export dialog's own code (export/dialog-exports.ts), loaded on use
      const dialog = () => import('./export/dialog-exports')
      const settings = options?.settings
      if (['html', 'astro', 'hugo'].includes(format)) await editor.standard.namePosts()
      const doc = editor.documentNow
      const pages =
        settings?.pages === undefined
          ? undefined
          : (await dialog()).exportedPages(doc, settings.pages, format)
      const kind = resolveKind(doc)
      const name = exportStem(doc, editor)
      let blob: Blob
      let file = `${name}.${format}`
      // asked by an AI or a batch: the fallback fonts and a notice (conversions.md 10.3)
      const failedFonts = [
        ...['pdf', 'png', 'zip', 'handouts', 'jpeg'],
        ...['mp4', 'webm', 'gif', 'apng', 'webp'],
      ].includes(format)
        ? await retryDocumentFonts(doc)
        : []
      // the fonts an SVG, HTML, Astro or Hugo export could not embed (the dialog's notice)
      let notEmbedded: string[] = []
      const onMissingFonts = (families: string[]) => (notEmbedded = families)
      // what the file keeps still, scales, changes or leaves out (the dialog's toast)
      let lossNotice = ''
      // the Project file and PowerPoint of a .pptm leave its macros out (conversions.md, 11)
      const macroNotice =
        ui.macros && (format === 'glad' || format === 'pptx')
          ? t('Macros are not saved in this format.')
          : ''
      // a long deck reports each page, which keeps the workspace control's request alive
      const onProgress = (done: number, total: number) => options?.onProgress?.({ done, total })
      const paged = { onProgress, pageIndexes: pages }
      if (format === 'pdf')
        blob = await (
          await import('./export/pdf')
        ).exportPdf(doc, { ...paged, marks: settings?.marks })
      else if (format === 'png' || format === 'zip' || format === 'jpeg')
        // a PNG of the current page or the first of the pages asked; a ZIP of every page
        ({ blob, file } = await (
          await dialog()
        ).exportedPictures(
          doc,
          name,
          format,
          settings,
          pages?.[0] ?? editor.pageIndex,
          pages,
          onProgress,
        ))
      else if (format === 'svg')
        ({ blob, file } = await (
          await dialog()
        ).svgExport(doc, name, pages, { onMissingFonts, zip: true }))
      else if (format === 'html')
        ({ blob, file } = await (
          await dialog()
        ).htmlExport(doc, name, kind, {
          uiLang: htmlLang(locale.current),
          onMissingFonts,
          loadScheme: () => editor.loadScheme(),
        }))
      else if ((format === 'astro' || format === 'hugo') && (kind === 'site' || kind === 'app'))
        ({ blob, file } = await (
          await dialog()
        ).projectExport(format, doc, name, kind, {
          uiLang: htmlLang(locale.current),
          onMissingFonts,
          loadScheme: () => editor.loadScheme(),
        }))
      else if (
        format === 'mp4' ||
        format === 'webm' ||
        format === 'gif' ||
        format === 'apng' ||
        format === 'webp'
      ) {
        if (!playsAsVideo(kind)) throw new Error(`Unknown export format: ${format}`)
        let told: { notes: string[]; simplified: string[]; skipped: string[]; ext: string }
        ;({ blob, file, told } = await (
          await dialog()
        ).motionExport(
          doc,
          name,
          format,
          exportSettingsFor(format === 'mp4' || format === 'webm' ? 'video' : 'gif', settings),
          onProgress,
          pages,
        ))
        // named as the conversion table's `apng` (`png` is the still page there)
        if (format === 'apng') file = `${name}.apng`
        // the dialog's notice (a fallback, Opus sound, sounds left out…)
        if (told.notes.length) {
          const { videoNotice } = await import('./components/dialogs/export-formats')
          const { notes, simplified, skipped, ext } = told
          const text = videoNotice(
            notes,
            simplified,
            skipped,
            ext,
            format === 'mp4' ? 'mp4' : 'webm',
          )
          if (text !== t('Exported')) lossNotice = text
        }
      } else if (format === 'hyperframes' && playsAsVideo(kind)) {
        // the Export dialog's HyperFrames (docs/spec/video.md, 5)
        const { exportHyperFrames } = await import('./export/hyperframes')
        const out = await exportHyperFrames(doc, { uiLang: htmlLang(locale.current) })
        ;({ blob } = out)
        file = `${name}-hyperframes.zip`
        notEmbedded = out.missingFonts
        const { hyperFramesNotice } = await import('./components/dialogs/export-formats')
        lossNotice = hyperFramesNotice(out.lossy)
      } else if (format === 'remotion' && exportsToRemotion(kind)) {
        const out = await (await import('./export/remotion')).exportRemotion(doc)
        ;({ blob } = out)
        file = `${name}-remotion.zip`
        notEmbedded = out.missingFonts
        const left = [...new Set(out.leftOut.map((l) => l.name))]
        if (left.length)
          lossNotice = t('Exported. Some motion is left out: {elements}', {
            elements: left.join(', '),
          })
      } else if (format === 'glad' && source) {
        const left: string[] = []
        const bytes = await gladBytes(doc, left, (notice) => (lossNotice = notice))
        lossNotice = exportNotice(left, lossNotice)
        blob = new Blob([bytes as BlobPart], { type: GLADOFFICE_MIME })
      } else if (format === 'handouts' && kind === 'deck') {
        blob = await (
          await import('./export/handouts')
        ).exportHandouts(doc, { label: (n) => t('Slide {n}', { n }), onProgress })
        file = `${name}-handouts.docx`
      } else if (format === 'pptx' && toPptx && toSlides(doc)) {
        const { pptxDocument } = await import('./export/pptx-pages')
        const left: string[] = []
        const made = await toPptx(pptxDocument(doc), left)
        const { effects, workbooks, flyThroughLosses = [], settings = [], scaled, pictures } = made
        const others = [...flyThroughLosses, ...settings.map((s) => t(s))]
        const without = documentLosses(doc, others, made.recordingLosses)
        lossNotice = exportNotice(
          left,
          pptxLossNotice(made.skipped, effects, workbooks, without, scaled, pictures),
        )
        blob = new Blob([made.bytes.slice()], { type: PPTX_MIME })
      } else if (format === 'docx' && kind === 'design') {
        // the document's fonts first (docs/spec/design-docx-export.md)
        await ensureDocumentFonts(doc)
        blob = await (await import('./export/docx')).exportDocx(doc, paged)
      } else throw new Error(`Unknown export format: ${format}`)
      return {
        id: crypto.randomUUID(),
        name: file,
        bytes: new Uint8Array(await blob.arrayBuffer()),
        mimeType: blob.type || 'application/octet-stream',
        lastModified: Date.now(),
        ...(failedFonts.length || notEmbedded.length || lossNotice || macroNotice
          ? {
              notices: [
                ...(failedFonts.length
                  ? [
                      t(
                        'Some fonts could not be downloaded: {fonts}. Exported with fallback fonts.',
                        { fonts: failedFonts.join(', ') },
                      ),
                    ]
                  : []),
                ...(notEmbedded.length
                  ? [
                      t('Exported. Not embedded, so other devices may show another font: {fonts}', {
                        fonts: notEmbedded.join(', '),
                      }),
                    ]
                  : []),
                ...(lossNotice ? [lossNotice] : []),
                ...(macroNotice ? [macroNotice] : []),
              ],
            }
          : {}),
      }
    },
    dispose,
    // an item an insert-mode library chose (docs/spec/libraries.md, 5); loaded on first use
    insertLibraryItem: async (item) => {
      const from = pictureStart()
      return (await import('./library-insert')).insertLibraryItem(item, config, from)
    },
    focus() {
      container.querySelector<HTMLElement>('.artboard-viewport')?.focus({ preventScroll: true })
    },
    setLang,
    setTheme,
    // the shell's agent panel drives the agent surface, and "Generate semantic code"
    // goes through `askAi`; annotate mode follows whether an AI is reachable
    setAi: (available, pictures) => annotate.setApp(available, pictures),
    setOutsideAi: (names) => annotate.setOutside(names),
    annotate: () => toggleAnnotate(takesMarks),
  }
}
