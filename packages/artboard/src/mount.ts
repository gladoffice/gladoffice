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
import type {
  EditorCapture,
  EditorContext,
  EditorHandle,
  FontSubstitution,
  ImportSummary,
  OfficeFile,
} from '@gladoffice/platform'
import Editor from './Editor.svelte'
import type { EditorConfig, TemplateLibrary } from './components/config'
import type { DesignService } from './restyle/service'
import type { StylePickerService } from './stylepicker/types'
import { setTheme } from './components/host.svelte'
import { closeOverlays, missingPictures, toast } from './components/overlays.svelte'
import { pptxLossNotice } from './export/pptx-notice'
import { ui } from './components/uiState.svelte'
import { hasMacros } from '@gladoffice/ooxml-repair/has-macros'
import { annotate } from './annotate/state.svelte'
import { toggleAnnotate, watchAnnotate } from './annotate/report.svelte'
import { withFontsAndInfo } from './export/pptx-write'
import { fillDeco } from './utils/deco'
import type { SemanticAsk } from './export/semantic'
import type { GladMediaCache } from './export/glad-package'
import type { GladReadNotes } from './export/glad-files'
import { locale, setLang, t } from './i18n'
import { htmlLang } from '@gladoffice/i18n'
import { exportSettingsFor } from '@gladoffice/platform/export-settings'
import { editor } from './store/editorStore.svelte'
import type { ArtboardDocument, AudioClip, DocKind } from './types'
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
export { gladofficeFileName }
import { resolveKind } from './export/html/kind'
import {
  CONVERTED_TYPES,
  GLADOFFICE_MIME,
  GLAD_SAVE_FORMATS,
  PPTX_MIME,
  ZIP_MIME,
  exportFormats,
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

/** What `fromPptx` returns: the deck, what its import found, and how to save it onto
 * the file it came from (pptx-mapping.md, Saving onto the original). */
export interface PptxImport {
  doc: ArtboardDocument
  report: ImportSummary
  /** the fonts the deck names that draw here in another face (fonts.md, Font substitution notice) */
  fonts?: FontSubstitution[]
  /** the deck as the editor loaded it: what later saves compare with */
  loaded(doc: ArtboardDocument): void
  /** the deck as .pptx bytes, written onto the last saved package; `skipped` counts
   * the objects or changes the file could not hold, `effects` names the elements whose
   * animations PowerPoint plays as others or leaves out */
  save(doc: ArtboardDocument): Promise<{ bytes: Uint8Array; skipped: number; effects?: string[] }>
}

/**
 * PowerPoint 97 and OpenDocument presentations, and Keynote, which only opens
 * (docs/spec/viewers.md, More formats): each through the office converter
 */
const legacyPresentation = (file: OfficeFile) =>
  /\.(ppt|odp|key)$/i.exec(file.name)?.[1]!.toLowerCase() as 'ppt' | 'odp' | 'key' | undefined

/**
 * Visio and Publisher, which open as a new design through the office converter
 * (docs/spec/viewers.md, More formats): the drawing comes back as a presentation
 */
type DrawingFormat = 'vsdx' | 'vsd' | 'pub'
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
/** A part over the XML part limit (docs/spec/quality.md, Malformed files) */
const PART_TOO_LARGE = 'This file cannot be opened: one of its parts is larger than {limit} MB.'
/** How long a PowerPoint import runs before it shows the slide it is on. */
const SLIDES_AFTER_MS = 250

export type Theme = 'light' | 'dark'
export type HostCommand = 'save' | 'save-as' | 'open'

/**
 * The shared `EditorContext` plus what the artboard needs. Fields marked "spec" are in
 * the architecture contract but not yet in `@gladoffice/platform`'s type.
 */
export interface ArtboardEditorContext extends EditorContext {
  /** spec: current chrome theme (default light) */
  theme?: Theme
  /** spec: ask the host to run a command it owns (Ctrl/Cmd+S sends `save`) */
  request?: (command: HostCommand) => void
  /** PowerPoint export of a deck (the island provides it) */
  toPptx?: EditorConfig['toPptx']
  /**
   * PowerPoint import (the island provides it): a `.pptx` file opens as a deck;
   * `progress` hears each slide imported, `n` of `count`
   */
  fromPptx?: (
    bytes: Uint8Array,
    name: string,
    progress?: (n: number, count: number) => void,
  ) => Promise<PptxImport>
  /**
   * `.ppt`, `.odp` and `.key` as `.pptx` through the office converter (the island
   * provides it, loading it on use); throws `ConverterUnavailable` where it cannot run
   */
  convertToPptx?: (
    bytes: Uint8Array,
    from: 'ppt' | 'odp' | 'key' | DrawingFormat,
    options: { signal?: AbortSignal; onProgress?: ConversionProgress['update'] },
  ) => Promise<Uint8Array>
  /** whether the office converter can write `to` here (the island asks it) */
  canConvertFromPptx?: (to: ConvertedFormat) => Promise<boolean>
  /** a deck's `.pptx` bytes as `.ppt` or `.odp` through the office converter */
  convertFromPptx?: (
    bytes: Uint8Array,
    to: ConvertedFormat,
    options: { signal?: AbortSignal; onProgress?: ConversionProgress['update'] },
  ) => Promise<Uint8Array>
  /** the user's AI provider, for "Generate semantic code" (the island provides it) */
  askAi?: (request: SemanticAsk, at?: number) => Promise<string>
  /** template catalog for the Templates panel and for `template` below */
  templates?: TemplateLibrary
  /**
   * the design-item engine, loaded by the host on first use (docs/spec/editors.md,
   * Changing design items); design commands are hidden without it
   */
  design?: DesignService
  /**
   * the picker data (docs/spec/editors.md, Design panel): each item's options and their
   * previews; the Design panel shows only with it and `design`
   */
  stylePicker?: StylePickerService
  /**
   * When `file` is absent: create the design from this template id (needs `templates`).
   * Its images are copied into the document, so the saved file is self-contained.
   */
  template?: string
  /**
   * the 3D editor's model library browser, loaded by the host on use (docs/spec/scene3d-embed.md,
   * Insert and properties): the model the user picked, or null; "From the model library" is
   * hidden without it
   */
  pickLibraryModel?: () => Promise<{ name: string; bytes: Uint8Array } | null>
  /**
   * a new blank's size, name and kind, and the style it starts in (editors.md, Start blank in
   * a style); with `template`, only its name, the shell's "Untitled …" of the template's kind
   */
  blank?: { width: number; height: number; name?: string; kind?: DocKind; style?: string }
}

export interface ArtboardEditorHandle extends EditorHandle {
  focus(): void
  setLang(lang: string): Promise<void>
  setTheme(theme: Theme): void
  setAi(available: boolean, pictures?: boolean): void
  setOutsideAi(names: string[]): void
}

const DEFAULT_BLANK: NonNullable<ArtboardEditorContext['blank']> = { width: 1080, height: 1080 }

let active: { dispose: () => void } | null = null

/** a plain copy of the store's document (no state proxies) */
const plain = (doc: ArtboardDocument): ArtboardDocument => JSON.parse(JSON.stringify(doc))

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
      .catch(partTooLarge)
  } finally {
    if (progress) {
      progress.close()
      context.onOpeningProgress?.(false)
    }
  }
}

/** a part over the limit, said in the interface language */
function partTooLarge(error: unknown): never {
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
    return await context.convertFromPptx(bytes, to, { onProgress: () => keepAlive?.() })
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
    // a video template's library music is rendered once the editor is up (video.md, 1)
    return { doc, music: templateMusic(template) }
  }
  const blank = context.blank ?? DEFAULT_BLANK
  const doc = createDocument(blank)
  if (blank.kind) doc.kind = blank.kind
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
  // a .pptm's VBA project: Save as .pptm keeps it, every other type drops it with the macros
  // notice (docs/spec/conversions.md, 11)
  const macros = !!source && !!opened && hasMacros(opened.bytes)
  ui.macros = macros
  const macroFree = async (bytes: Uint8Array) =>
    macros ? (await import('@gladoffice/ooxml-repair')).dropMacros(bytes) : bytes
  // Export › PowerPoint of a deck opened from PowerPoint writes onto that file, as Save
  // does: what the editor shows but cannot edit (a chart as a picture) stays what it was
  const writePptx: EditorConfig['toPptx'] = source
    ? async (doc) => {
        const written = await source.save(doc)
        return { ...written, bytes: await macroFree(written.bytes) }
      }
    : context.toPptx
  // every PowerPoint write embeds the fonts and carries the Info (a write onto the opened
  // file clears the Info the deck no longer has)
  const toPptx: EditorConfig['toPptx'] = writePptx
    ? withFontsAndInfo(writePptx, !!source)
    : undefined
  // Save onto the PowerPoint file: the VBA project stays until the chosen type drops it
  const savePptx = source ? withFontsAndInfo((doc) => source.save(doc), true) : undefined
  let unsaid = { skipped: 0, effects: new Set<string>() }
  /** the document as a .glad file, with the faces its setting chooses */
  const gladBytes = async (doc: ArtboardDocument) => {
    const [{ writeGlad }, embedding] = await Promise.all([
      import('./export/glad-package'),
      doc.fonts ? import('./fonts/embedding') : undefined,
    ])
    return writeGlad(embedding ? await embedding.gladWithFonts(doc) : doc, gladMedia)
  }
  // A new design keeps one ID for its whole life, like every other editor's documents.
  let fileId = opened?.id ?? context.file?.id ?? crypto.randomUUID()
  let fileName = opened?.name ?? context.file?.name
  editor.fileStem = fileName?.replace(/\.\w+$/, '')
  let lastTitle: string | null = null
  let reportedName: string | null = null
  let lastEdit: number | null = null
  let lastDirty = false
  // the design's revision for the shell: one more each time its edit stamp moves, an undo and a
  // redo included (docs/spec/shell.md, Save state)
  let rev = 0
  // this document's packed media: a capture re-packs only the media that changed
  const gladMedia: GladMediaCache = new Map()
  const config: EditorConfig = {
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
              bytes: await (await import('./export/glad-package')).writeGlad(copy),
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
      // an untitled document the user named in the editor has a real name now
      if (lastTitle === editor.untitledName) context.onTitle(title, true)
      else context.onTitle(title)
      lastTitle = title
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
    onDirty: (dirty) => {
      const stamp = editor.doc.updatedAt
      // a change with no stamp of its own (a clip that arrives late, a font choice) counts
      // when it makes the document unsaved
      const unsaved = dirty && !lastDirty
      lastDirty = dirty
      if (stamp === lastEdit && !unsaved) return
      lastEdit = stamp
      // as it opened, and what joins it unedited (video.md, 1), is revision 0
      if (!dirty) return
      rev += 1
      if (context.onEdit) context.onEdit(rev)
      else context.onDirty(true)
    },
  }
  editor.setDesignService(context.design ?? null)
  editor.setStylePicker(context.stylePicker ?? null)
  editor.setPictureLibrary(context.templates?.pictures ?? null)
  linkHost.openLinked = context.openLinked
  model3dHost.pickLibraryModel = context.pickLibraryModel
  const app = mount(Editor, { target: container, props: { doc, config } })
  flushSync()
  // a template, a style or a converted deck is content no file holds yet (shell.md, Quick access)
  editor.neverSaved =
    !!context.template || !!context.blank?.style || (!!opened && opened.id !== context.file?.id)
  // the shell's tab shows a speaker while the editor sounds (docs/spec/shell.md, Tabs › Playing)
  // and controls its clips (shell.md, Playback control on the tab)
  const sound = watchSound(container, context.onPlaying?.bind(context))
  // the dock's Annotate follows whether the editor offers it and whether it is on (ai.md)
  const annotating = watchAnnotate(context.onAnnotate?.bind(context))
  // whether the tab is in front (docs/spec/shell.md, Background tabs rest)
  ui.front = context.front?.front ?? true
  const unwatchFront = context.front?.watch((front) => (ui.front = front))
  // compare later saves with the deck as the store holds it, not as the import made it
  source?.loaded(plain(editor.doc))
  // a template's library music joins the document as the template made it (video.md, 1)
  if (music?.length) {
    const apply = { token: templateApplied(), base: editor.doc }
    startTemplateMusic(music, apply)
  }

  // the shared agent surface, for a shell-minted mount session (docs/spec/agent-editors.md)
  const agent = context.agentSessionId
    ? createLazyArtboardAgentSurface({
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
        // its revision is counted before the capture reads one
        flushSync()
      }
      // the stamp, the revision and the document below are read in one synchronous step
      const captured = editor.doc.updatedAt
      const capturedRev = rev
      const background = !!options?.background
      // a user save brings page 1's title, which the shell suggests while the document is
      // untitled (docs/spec/shell.md, First save suggests the first page's title)
      const titled =
        background || options?.agent ? {} : { firstTitle: firstPageTitle(editor.documentNow) }
      if (source) {
        // with the slides, also while Slide Master view is open
        const { bytes, skipped, effects } = await savePptx!(plain(editor.documentNow))
        // a .ppt or .odp (opened as one, or saved as one) keeps saving in that format;
        // a recovery capture holds the same bytes as a save (editors.md)
        const current = /\.(\w+)$/.exec(fileName!)?.[1]!.toLowerCase()
        const format = options?.format ?? current
        const stem = fileName!.replace(/\.\w+$/, '')
        if (format === 'ppt' || format === 'odp') {
          const written = await convertDeck(
            context,
            await macroFree(bytes),
            format,
            options?.onProgress,
          )
          settle(captured, background)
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
        // a recovery capture writes onto the file too, and the next save's notice no longer
        // has what it wrote: kept until a save the user sees
        unsaid.skipped = Math.max(unsaid.skipped, skipped)
        for (const e of effects ?? []) unsaid.effects.add(e)
        if (!background) {
          const notice = pptxLossNotice(unsaid.skipped, [...unsaid.effects])
          unsaid = { skipped: 0, effects: new Set() }
          if (notice) toast(notice)
        }
        const name = options?.format ? `${stem}.${options.format}` : fileName!
        // a .pptx never holds a VBA project
        const kept = format === 'pptx' ? await macroFree(bytes) : bytes
        return {
          id: fileId,
          name,
          bytes: kept,
          mimeType: pptxType(name),
          lastModified: Date.now(),
          rev: capturedRev,
          ...titled,
        }
      }
      const bytes = await gladBytes(editor.documentNow)
      settle(captured, background)
      return {
        id: fileId,
        name: fileName ?? gladofficeFileName(editor.doc.name),
        bytes,
        mimeType: GLADOFFICE_MIME,
        lastModified: Date.now(),
        rev: capturedRev,
        ...titled,
      }
    },
    saveFormats() {
      return source ? pptxSaveFormats(fileName!, convertible, macros) : GLAD_SAVE_FORMATS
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
      editor.mapDocument((doc) => void (doc.name = name), { noHistory: true })
    },
    ...(agent ? { agent } : {}),
    // the workspace control's history and navigation (docs/spec/agent-rpc.md)
    undo() {
      if (!editor.past.length) return false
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
      const doc = editor.documentNow
      const pages =
        settings?.pages === undefined
          ? undefined
          : (await dialog()).exportedPages(doc, settings.pages, format)
      const kind = resolveKind(doc)
      const name = exportStem(doc, editor)
      let blob: Blob
      let file = `${name}.${format}`
      // asked by an AI or a batch: no font choice, the fallback fonts and a notice
      // (conversions.md 10.3)
      const failedFonts = [
        ...['pdf', 'png', 'zip', 'handouts', 'jpeg'],
        ...['mp4', 'webm', 'gif', 'apng', 'webp'],
      ].includes(format)
        ? await retryDocumentFonts(doc)
        : []
      // the fonts an SVG, HTML or Astro export could not embed (the dialog's notice)
      let notEmbedded: string[] = []
      const onMissingFonts = (families: string[]) => (notEmbedded = families)
      // what an animated export kept still or left out (the dialog's toast)
      let motionNotice = ''
      // the Project file and PowerPoint of a .pptm leave its macros out (conversions.md, 11)
      const macroNotice =
        macros && (format === 'glad' || format === 'pptx')
          ? t('Macros are not saved in this format.')
          : ''
      // a long deck reports each page, which keeps the workspace control's request alive
      const onProgress = (done: number, total: number) => options?.onProgress?.({ done, total })
      const paged = { onProgress, pageIndexes: pages }
      if (format === 'pdf') blob = await (await import('./export/pdf')).exportPdf(doc, paged)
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
        ).svgExport(doc, name, pages ?? doc.pages.map((_, i) => i), { onMissingFonts, zip: true }))
      else if (format === 'html')
        ({ blob, file } = await (
          await dialog()
        ).htmlExport(doc, name, kind, {
          uiLang: htmlLang(locale.current),
          onMissingFonts,
          loadScheme: () => editor.loadScheme(),
        }))
      else if (format === 'astro' && (kind === 'site' || kind === 'app'))
        ({ blob, file } = await (
          await dialog()
        ).astroExport(doc, name, kind, {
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
          if (text !== t('Exported')) motionNotice = text
        }
      } else if (format === 'hyperframes' && playsAsVideo(kind)) {
        // the Export dialog's HyperFrames (docs/spec/video.md, 5)
        const { exportHyperFrames } = await import('./export/hyperframes')
        const out = await exportHyperFrames(doc, { uiLang: htmlLang(locale.current) })
        ;({ blob } = out)
        file = `${name}-hyperframes.zip`
        notEmbedded = out.missingFonts
        const kept = [...new Set(out.lossy.map((l) => l.name))]
        if (kept.length)
          motionNotice = t('Exported. Some motion stays at its end state: {elements}', {
            elements: kept.join(', '),
          })
      } else if (format === 'remotion' && kind === 'video') {
        // the Export dialog's Remotion project (docs/spec/video.md, 13)
        const out = await (await import('./export/remotion')).exportRemotion(doc)
        ;({ blob } = out)
        file = `${name}-remotion.zip`
        notEmbedded = out.missingFonts
        const left = [...new Set(out.leftOut.map((l) => l.name))]
        if (left.length)
          motionNotice = t('Exported. Some motion is left out: {elements}', {
            elements: left.join(', '),
          })
      } else if (format === 'glad' && source) {
        blob = new Blob([(await gladBytes(doc)) as BlobPart], { type: GLADOFFICE_MIME })
      } else if (format === 'handouts' && kind === 'deck') {
        blob = await (
          await import('./export/handouts')
        ).exportHandouts(doc, { label: (n) => t('Slide {n}', { n }), onProgress })
        file = `${name}-handouts.docx`
      } else if (format === 'pptx' && toPptx && toSlides(doc)) {
        const { pptxDocument } = await import('./export/pptx-pages')
        const { bytes } = await toPptx(pptxDocument(doc))
        blob = new Blob([bytes.slice()], { type: PPTX_MIME })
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
        ...(failedFonts.length || notEmbedded.length || motionNotice || macroNotice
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
                ...(motionNotice ? [motionNotice] : []),
                ...(macroNotice ? [macroNotice] : []),
              ],
            }
          : {}),
      }
    },
    dispose,
    // an item an insert-mode library chose (docs/spec/libraries.md, 5); loaded on first use
    insertLibraryItem: (item) =>
      import('./library-insert').then(({ insertLibraryItem }) => insertLibraryItem(item, config)),
    focus() {
      container.querySelector<HTMLElement>('.artboard-viewport')?.focus({ preventScroll: true })
    },
    setLang,
    setTheme,
    // the shell's agent panel drives the agent surface, and "Generate semantic code"
    // goes through `askAi`; annotate mode follows whether an AI is reachable
    setAi: (available, pictures) => annotate.setApp(available, pictures),
    setOutsideAi: (names) => annotate.setOutside(names),
    annotate: toggleAnnotate,
  }
}
