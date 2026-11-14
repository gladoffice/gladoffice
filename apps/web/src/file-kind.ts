// SPDX-License-Identifier: Apache-2.0
import { FEATURE_3D, FEATURE_SVG, FEATURE_VIDEO } from '@gladoffice/platform/features'
import { EDITOR_ENTRY, type TemplateEditor } from './template-counts'
import { currentKind } from './renamed-kinds'
import {
  isTextFile,
  type DesignBlank,
  type EditorKind,
  type OfficeFile,
} from '@gladoffice/platform'

const allEditorKinds = [
  'docs',
  'sheets',
  'slides',
  'pdf',
  'design',
  'code',
  'music',
  'image',
  'svg',
  'audio',
  'ebook',
  'archive',
  'font',
  'email',
  'calendar',
  'notebook',
  'video',
  'model',
  'paged',
  'cad',
  // after the viewer, which stays the first to open a model (docs/spec/scene3d.md)
  'scene3d',
  'hex',
] as const satisfies readonly EditorKind[]

/** the hidden parts' kinds (docs/spec/architecture.md, Feature switches) */
const kinds3d: readonly EditorKind[] = ['scene3d']

/**
 * The editors this build offers: every kind, without the 3D editor when 3D is off
 * (docs/spec/scene3d.md, Feature switch) and without the SVG editor when SVG is off
 * (docs/spec/svg-editor.md, Feature switch).
 */
export const listEditorKinds = (with3d = FEATURE_3D, withSvg = FEATURE_SVG): EditorKind[] =>
  allEditorKinds.filter(
    (kind) => (with3d || !kinds3d.includes(kind)) && (withSvg || kind !== 'svg'),
  )
export const editorKinds: readonly EditorKind[] = listEditorKinds()

/**
 * The viewers, in the Other viewers page's order (docs/spec/viewers.md, Kinds): kinds that
 * open a file and convert it through Save As, with no new document and no Save.
 */
export const viewerKinds = [
  'ebook',
  'archive',
  'font',
  'email',
  'calendar',
  'notebook',
  'video',
  'model',
  'paged',
  'cad',
] as const satisfies readonly EditorKind[]
// `hex` is a viewer too, though no page or link lists it (docs/spec/conversions.md, Unknown files)
export type ViewerKind = (typeof viewerKinds)[number] | 'hex'
export const isViewer = (kind: string): kind is ViewerKind =>
  kind === 'hex' || (viewerKinds as readonly string[]).includes(kind)
/** the kinds that make documents of their own: every kind but the viewers */
export type DocumentKind = Exclude<EditorKind, ViewerKind>

/** a new deck: 16:9 at the PowerPoint scale (docs/spec/pptx-mapping.md) */
export const NEW_DECK: DesignBlank = { width: 1920, height: 1080, kind: 'deck' }
/**
 * What each editor opens. The first `typical` extensions are the ones people know it
 * by, and Home's card lists them first (docs/spec/shell.md, Format bubbles): put a
 * format first to show it there. `saves` is the format a new document saves as when it
 * is not one of those. `openOnly` are formats it opens but never writes back, which the
 * card's "opens and saves" bubble leaves out. `aliases` are other extensions of a format
 * the card already lists (.midi for .mid): opened and saved back, but not on the card. Display names and actions live in the
 * shell dictionaries under each kind.
 */
export const editors: Record<
  EditorKind,
  {
    extensions: string[]
    typical: number
    saves?: string
    openOnly?: string[]
    aliases?: string[]
    /** a viewer (docs/spec/viewers.md): no new document, no Save, Save As converts */
    viewer?: true
  }
> = {
  // doc, odt and rtf open through the office converter (docs/spec/docs-format-entry.md);
  // Apple Pages opens through it as a new .docx copy (Beta; docs/spec/viewers.md, More formats)
  docs: {
    extensions: ['docx', 'docm', 'dotx', 'dotm', 'doc', 'odt', 'rtf', 'pages'],
    typical: 4,
    openOnly: ['pages'],
  },
  // xlsm keeps its macros; xls, xlsb, ods, csv and tsv open as converted workbooks
  // templates (xltx, xltm, potx) open as new documents (templates.ts)
  // csv and tsv save as the active sheet's values (Save As); xlsb opens as a new xlsx copy,
  // Apple Numbers through the office converter (Beta; docs/spec/viewers.md, More formats)
  sheets: {
    extensions: ['xlsx', 'xlsm', 'csv', 'tsv', 'xls', 'ods', 'xltx', 'xltm', 'xlsb', 'numbers'],
    typical: 4,
    openOnly: ['xltx', 'xltm', 'xlsb', 'numbers'],
  },
  // pptm keeps its macros and ppsx stays a show when saved
  // ppt and odp open through the office converter (docs/spec/editors.md)
  // a new deck is a design document and saves as .glad (docs/spec/editors.md)
  // Apple Keynote opens through the office converter as a new .pptx copy
  // (docs/spec/viewers.md, More formats)
  slides: {
    extensions: ['pptx', 'pptm', 'ppsx', 'ppt', 'potx', 'odp', 'key'],
    typical: 1,
    saves: 'glad',
    openOnly: ['potx', 'key'],
  },
  pdf: { extensions: ['pdf'], typical: 1 },
  // Visio and Publisher open through the office converter as a new design (Beta;
  // docs/spec/viewers.md, More formats); a .pub only when its bytes are an OLE file (kindForFile)
  design: {
    extensions: ['glad', 'vsdx', 'vsd', 'pub'],
    typical: 1,
    openOnly: ['vsdx', 'vsd', 'pub'],
  },
  // Code & Text also opens any other file whose bytes are text (kindForFile).
  code: {
    typical: 3,
    extensions: [
      'md',
      'txt',
      'html',
      'markdown',
      'htm',
      'svg',
      'css',
      'js',
      'mjs',
      'cjs',
      'jsx',
      'ts',
      'tsx',
      'json',
      'xml',
      'yaml',
      'yml',
      'py',
      'sh',
      'ini',
      'toml',
      'log',
      // more languages (docs/spec/viewers.md, More formats); Dockerfile and Makefile by name
      'tex',
      'sql',
      'srt',
      'vtt',
      'c',
      'cpp',
      'cc',
      'h',
      'hpp',
      'java',
      'kt',
      'go',
      'rs',
      'rb',
      'php',
      'swift',
      'cs',
      'lua',
      'r',
      'pl',
      'bat',
      'ps1',
    ],
  },
  // scores with notation and a synthesizer (docs/spec/music.md)
  music: {
    extensions: ['musicxml', 'gladmusic', 'mid', 'midi', 'mxl', 'abc'],
    typical: 3,
    // .midi is .mid under another name: it saves back as .midi (docs/spec/music.md)
    aliases: ['midi'],
  },
  // pictures (docs/spec/image-editor.md, Formats): the browser's own, and TIFF, PSD, TGA,
  // HEIC, camera RAW (its preview) and JPEG XL (where the browser decodes it) through modules
  // loaded on use; .jpeg and .tiff are other names; HEIC, RAW and JPEG XL open and save as PNG
  image: {
    extensions: [
      'png',
      'jpg',
      'webp',
      'jpeg',
      'gif',
      'avif',
      'tif',
      'tiff',
      'psd',
      'bmp',
      'ico',
      'tga',
      'heic',
      'heif',
      'jxl',
      'dng',
      'cr2',
      'cr3',
      'nef',
      'arw',
      'orf',
      'rw2',
      'raf',
    ],
    typical: 3,
    openOnly: ['heic', 'heif', 'jxl', 'dng', 'cr2', 'cr3', 'nef', 'arw', 'orf', 'rw2', 'raf'],
    aliases: ['jpeg', 'tiff'],
  },
  // vector drawings and animations (docs/spec/svg-editor.md); Code & Text and Picture open
  // .svg too, the SVG editor by default (editorChoices)
  svg: { extensions: ['svg'], typical: 1 },
  // sound files (docs/spec/audio.md, Formats): a new one saves as WAV; AAC is decoded by
  // the browser but not written back, Opus is (the Ogg Opus type)
  audio: {
    extensions: ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'aac', 'opus'],
    typical: 3,
    saves: 'wav',
    openOnly: ['aac'],
  },
  // the viewers (docs/spec/viewers.md, Kinds), never on a Home card
  ebook: {
    extensions: ['epub', 'mobi', 'azw3', 'azw', 'fb2', 'fbz', 'cbz'],
    typical: 1,
    viewer: true,
  },
  archive: { extensions: ['zip', '7z', 'tar', 'gz', 'tgz'], typical: 1, viewer: true },
  font: { extensions: ['ttf', 'otf', 'woff', 'woff2'], typical: 1, viewer: true },
  email: { extensions: ['eml', 'msg'], typical: 1, viewer: true },
  calendar: { extensions: ['ics', 'vcf'], typical: 1, viewer: true },
  notebook: { extensions: ['ipynb'], typical: 1, viewer: true },
  video: { extensions: ['mp4', 'webm', 'mov', 'm4v'], typical: 1, viewer: true },
  model: { extensions: ['glb', 'gltf', 'obj', 'stl'], typical: 1, viewer: true },
  // Beta: DjVu and XPS pages, DXF drawings (docs/spec/viewers.md, Fixed-page documents, CAD drawing)
  paged: { extensions: ['djvu', 'djv', 'xps', 'oxps'], typical: 1, viewer: true },
  cad: { extensions: ['dxf'], typical: 1, viewer: true },
  // the 3D editor (docs/spec/scene3d.md): writes GLB, opens the others as new scenes
  scene3d: {
    extensions: ['glb', 'gltf', 'obj', 'stl'],
    typical: 1,
    openOnly: ['gltf', 'obj', 'stl'],
  },
  // what nothing else opens (apps/web/src/unknown-file.ts); no extensions of its own
  hex: { extensions: [], typical: 0, viewer: true },
}

/**
 * Home's create cards, in the spec's order. A category is an editor, or an editor
 * opened on a particular blank: Website & App is the design editor on a website canvas.
 * The two bubbles on each card's bottom edge list `opensAndSaves` and `exports`
 * (docs/spec/shell.md, Format bubbles).
 */
export interface HomeCategory {
  /** `movie` is Video, the design editor on a video: `video` is the Video viewer's kind */
  id: DocumentKind | 'web' | 'movie'
  kind: DocumentKind
  blank?: DesignBlank
  /** the formats its editor opens and writes back (`opensAndSaves`), on the start bubble */
  opensAndSaves: string[]
  /** formats its editor writes but does not open (export menus, Save As), on the end bubble */
  exports: string[]
  /** shown with a Preview label wherever editors are listed (architecture.md, Feature switches) */
  preview?: true
}
const allHomeCategories: HomeCategory[] = [
  {
    id: 'docs',
    kind: 'docs',
    opensAndSaves: opensAndSaves('docs'),
    exports: ['.pdf', '.html', '.png'],
  },
  { id: 'sheets', kind: 'sheets', opensAndSaves: opensAndSaves('sheets'), exports: ['.pdf'] },
  {
    id: 'slides',
    kind: 'slides',
    opensAndSaves: opensAndSaves('slides'),
    exports: ['.pdf', '.html', '.mp4', '.png'],
  },
  {
    id: 'design',
    kind: 'design',
    opensAndSaves: opensAndSaves('design'),
    exports: ['.png', '.jpg', '.pdf', '.svg'],
  },
  {
    id: 'web',
    kind: 'design',
    blank: { kind: 'site', width: 1440, height: 1024 },
    opensAndSaves: opensAndSaves('design'),
    exports: ['.html', '.png', '.pdf'],
  },
  // videos with a timeline and sound (docs/spec/video.md, 2)
  {
    id: 'movie',
    kind: 'design',
    blank: { kind: 'video', width: 1920, height: 1080 },
    opensAndSaves: opensAndSaves('design'),
    exports: ['.mp4', '.webm', '.gif', '.html'],
    preview: true,
  },
  {
    id: 'pdf',
    kind: 'pdf',
    opensAndSaves: opensAndSaves('pdf'),
    exports: ['.docx', '.pptx', '.xlsx', '.png', '.txt'],
  },
  { id: 'image', kind: 'image', opensAndSaves: opensAndSaves('image'), exports: [] },
  {
    id: 'svg',
    kind: 'svg',
    opensAndSaves: opensAndSaves('svg'),
    // File › Export: PNG, Lottie JSON, video, animated GIF (svg-editor.md); the frame
    // sequence's .zip is a viewer's format, which no card shows
    exports: ['.png', '.json', '.lottie', '.mp4', '.webm', '.gif'],
  },
  { id: 'code', kind: 'code', opensAndSaves: opensAndSaves('code'), exports: ['.docx'] },
  // every format Music's Export menu writes: Ogg and M4A where the browser has the encoder
  // (docs/spec/music.md, Audio); Music opens no audio file, Audio does
  {
    id: 'music',
    kind: 'music',
    opensAndSaves: opensAndSaves('music'),
    exports: ['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.pdf', '.svg', '.png'],
  },
  // every format Audio writes it also opens (docs/spec/audio.md, Formats)
  { id: 'audio', kind: 'audio', opensAndSaves: opensAndSaves('audio'), exports: [] },
  {
    id: 'scene3d',
    kind: 'scene3d',
    opensAndSaves: opensAndSaves('scene3d'),
    exports: ['.obj', '.stl', '.png'],
  },
]
/**
 * Home's create cards in this build: without 3D, SVG or Video when its switch is off
 * (architecture.md, Feature switches).
 */
export const listHomeCategories = (
  with3d = FEATURE_3D,
  withSvg = FEATURE_SVG,
  withVideo = FEATURE_VIDEO,
): HomeCategory[] =>
  allHomeCategories.filter(
    ({ id, kind }) =>
      (with3d || !kinds3d.includes(kind)) &&
      (withSvg || kind !== 'svg') &&
      (withVideo || id !== 'movie'),
  )
export const homeCategories: readonly HomeCategory[] = listHomeCategories()

/**
 * The formats an editor opens and writes back: its typical ones, then the format its new
 * files save as, then the rest, each once and without those it only opens or that are
 * another name of a listed one.
 */
function opensAndSaves(kind: DocumentKind): string[] {
  const { extensions, typical, saves, openOnly = [], aliases = [] } = editors[kind]
  return [
    ...new Set([
      ...extensions.slice(0, typical),
      ...(saves ? [saves] : []),
      ...extensions.slice(typical),
    ]),
  ]
    .filter((ext) => !openOnly.includes(ext) && !aliases.includes(ext))
    .map((ext) => `.${ext}`)
}

// Formats that are binary by definition, even when a short sample looks like text.
const binaryExtensions = new Set(
  'bz2 xz rar exe dll so dylib bin iso dmg msi apk jar class wasm avi mkv odg kfx cbr sqlite db'.split(
    ' ',
  ),
)
// MIME types that still deserve a look at the bytes; any other declared type is not text.
const textualMime =
  /^(?:$|text\/|application\/(?:octet-stream|json|xml|javascript|x-sh|x-yaml|toml)$)/

// each once: a format several editors open (.svg) is listed by each of them
export const supportedExtensions = [
  ...new Set(editorKinds.flatMap((kind) => editors[kind].extensions.map((ext) => `.${ext}`))),
]

/** files Code & Text opens by their name, whatever the case (docs/spec/viewers.md, More formats) */
const codeNames = new Set(['dockerfile', 'makefile'])

export function fileKind(name: string, mimeType = ''): EditorKind | undefined {
  if (codeNames.has(name.split(/[\\/]/).pop()!.toLowerCase())) return 'code'
  // a format several editors open: its default (an .svg is a drawing, not its source)
  const choice = editorChoiceFor(name)
  if (choice) return choice.editors[0]
  const extension = name.split('.').pop()?.toLowerCase() ?? ''
  const kind = editorKinds.find((candidate) => editors[candidate].extensions.includes(extension))
  if (kind) return kind
  const mimeKinds: Record<string, EditorKind> = {
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docs',
    'application/vnd.ms-word.document.macroenabled.12': 'docs',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.template': 'docs',
    'application/vnd.ms-word.template.macroenabled.12': 'docs',
    'application/msword': 'docs',
    'application/vnd.oasis.opendocument.text': 'docs',
    'application/rtf': 'docs',
    'text/rtf': 'docs',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'sheets',
    'application/vnd.ms-excel.sheet.macroenabled.12': 'sheets',
    'application/vnd.ms-excel': 'sheets',
    'application/vnd.oasis.opendocument.spreadsheet': 'sheets',
    'text/csv': 'sheets',
    'text/tab-separated-values': 'sheets',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'slides',
    'application/vnd.ms-powerpoint.presentation.macroenabled.12': 'slides',
    'application/vnd.openxmlformats-officedocument.presentationml.slideshow': 'slides',
    'application/vnd.openxmlformats-officedocument.presentationml.template': 'slides',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.template': 'sheets',
    'application/vnd.ms-excel.template.macroenabled.12': 'sheets',
    'application/pdf': 'pdf',
    'application/vnd.gladoffice+json': 'design',
    'application/vnd.gladoffice.music+json': 'music',
    'application/vnd.recordare.musicxml+xml': 'music',
    'application/vnd.recordare.musicxml': 'music',
    'audio/midi': 'music',
    'audio/x-midi': 'music',
    'text/vnd.abc': 'music',
    'image/png': 'image',
    'image/jpeg': 'image',
    'image/webp': 'image',
    'image/gif': 'image',
    'image/bmp': 'image',
    'image/x-icon': 'image',
    'image/vnd.microsoft.icon': 'image',
    'image/avif': 'image',
    'image/tiff': 'image',
    'image/vnd.adobe.photoshop': 'image',
    'image/heic': 'image',
    'image/heif': 'image',
    // the default of the .svg choice; kindForFile applies the remembered one
    'image/svg+xml': FEATURE_SVG ? 'svg' : 'code',
    'image/x-tga': 'image',
    'image/x-targa': 'image',
    'image/jxl': 'image',
    'image/x-adobe-dng': 'image',
    'application/vnd.apple.keynote': 'slides',
    'application/vnd.apple.pages': 'docs',
    'application/vnd.apple.numbers': 'sheets',
    'application/vnd.ms-visio.drawing': 'design',
    'application/vnd.visio': 'design',
    'audio/mpeg': 'audio',
    'audio/mp3': 'audio',
    'audio/wav': 'audio',
    'audio/x-wav': 'audio',
    'audio/wave': 'audio',
    'audio/mp4': 'audio',
    'audio/x-m4a': 'audio',
    'audio/aac': 'audio',
    'audio/flac': 'audio',
    'audio/x-flac': 'audio',
    'audio/ogg': 'audio',
    'audio/opus': 'audio',
    'application/epub+zip': 'ebook',
    'application/x-mobipocket-ebook': 'ebook',
    'application/x-fictionbook+xml': 'ebook',
    'application/x-zip-compressed-fb2': 'ebook',
    'application/vnd.comicbook+zip': 'ebook',
    'application/zip': 'archive',
    'application/x-zip-compressed': 'archive',
    'application/x-7z-compressed': 'archive',
    'application/x-tar': 'archive',
    'application/gzip': 'archive',
    'application/x-gzip': 'archive',
    'font/ttf': 'font',
    'font/otf': 'font',
    'font/woff': 'font',
    'font/woff2': 'font',
    'message/rfc822': 'email',
    'application/vnd.ms-outlook': 'email',
    'text/calendar': 'calendar',
    'text/vcard': 'calendar',
    'text/x-vcard': 'calendar',
    'application/x-ipynb+json': 'notebook',
    'video/mp4': 'video',
    'video/webm': 'video',
    'video/quicktime': 'video',
    'video/x-m4v': 'video',
    'model/gltf-binary': 'model',
    'model/gltf+json': 'model',
    'model/obj': 'model',
    'model/stl': 'model',
    'image/vnd.djvu': 'paged',
    'image/x-djvu': 'paged',
    'application/vnd.ms-xpsdocument': 'paged',
    'application/oxps': 'paged',
    'image/vnd.dxf': 'cad',
  }
  const mime = mimeType.toLowerCase()
  return mimeKinds[mime] ?? (mime.startsWith('text/') ? 'code' : undefined)
}

/**
 * Formats more than one editor opens, the first being the default (docs/spec/editors.md,
 * Code & Text › Editor choice; docs/spec/shell.md, New and Open with). File › Open with
 * and Home's recent files offer the others, the strip above a Markdown or CSV tab too,
 * and the choice is remembered per format.
 * - Markdown: Code & Text edits the source, Docs edits it as a document (WYSIWYG).
 * - CSV and TSV: Sheets edits them as a spreadsheet, Code & Text as text with a table
 *   preview.
 * - HTML: Code & Text edits the source, Docs converts the page into a document.
 * - SVG: the SVG editor edits it as a drawing, Code & Text edits the source, Picture
 *   rasterises it (docs/spec/svg-editor.md, Shell).
 * - Video (mp4, webm, mov, m4v): the Video viewer plays it, the Audio editor opens its sound.
 * - 3D models (glb, gltf, obj, stl): the 3D model viewer shows it, the 3D editor edits it.
 * Pictures and PDF open in their own editor only: Code & Text never takes a binary format,
 * and nothing opens a PDF in Docs.
 */
export const markdownEditors: EditorKind[] = ['code', 'docs']

export const isMarkdown = (name: string) => /\.(?:md|markdown)$/i.test(name)

interface EditorChoice {
  id: 'markdown' | 'delimited' | 'html' | 'svg' | 'video' | 'json' | 'model' | 'text'
  test: (name: string) => boolean
  editors: EditorKind[]
}
const editorChoices: EditorChoice[] = [
  { id: 'markdown', test: isMarkdown, editors: markdownEditors },
  { id: 'delimited', test: (name) => /\.[ct]sv$/i.test(name), editors: ['sheets', 'code'] },
  { id: 'html', test: (name) => /\.html?$/i.test(name), editors: ['code', 'docs'] },
  { id: 'svg', test: (name) => /\.svg$/i.test(name), editors: ['svg', 'code', 'image'] },
  // Docs reads plain text (docs/spec/conversions.md, 8. PDF)
  { id: 'text', test: (name) => /\.txt$/i.test(name), editors: ['code', 'docs'] },
  // the Video viewer plays it; Audio opens its sound (docs/spec/audio.md, Formats)
  {
    id: 'video',
    test: (name) => /\.(?:mp4|webm|mov|m4v)$/i.test(name),
    editors: ['video', 'audio'],
  },
  { id: 'json', test: (name) => /\.json$/i.test(name), editors: ['code', 'sheets'] },
  // the viewer shows it; the 3D editor edits it (docs/spec/scene3d.md)
  {
    id: 'model',
    test: (name) => /\.(?:glb|gltf|obj|stl)$/i.test(name),
    editors: ['model', 'scene3d'],
  },
]
/**
 * `.svg` with SVG off: Code & Text, then Image, as before the SVG editor came
 * (svg-editor.md, Feature switch)
 */
const svgChoiceOff: EditorChoice = {
  ...editorChoices.find((c) => c.id === 'svg')!,
  editors: ['code', 'image'],
}
/** a choice as this build offers it: `.svg` without the SVG editor when SVG is off */
const offered = (choice: EditorChoice | undefined, withSvg: boolean) =>
  choice?.id === 'svg' && !withSvg ? svgChoiceOff : choice
/**
 * The choice for a file name. With 3D off a model has none, so it opens in the viewer and
 * nothing offers the 3D editor (scene3d.md, Feature switch); with SVG off an `.svg` opens
 * in Code & Text or Image (svg-editor.md, Feature switch).
 */
export const editorChoiceFor = (name: string, with3d = FEATURE_3D, withSvg = FEATURE_SVG) =>
  offered(
    editorChoices.find((c) => c.test(name) && (with3d || c.id !== 'model')),
    withSvg,
  )
/** the choice for a file: by its name, or an SVG by its type when its name does not say */
const choiceForFile = (
  file: Pick<OfficeFile, 'name' | 'mimeType'>,
  with3d = FEATURE_3D,
  withSvg = FEATURE_SVG,
) =>
  editorChoiceFor(file.name, with3d, withSvg) ??
  (file.mimeType.toLowerCase() === 'image/svg+xml' && !fileKind(file.name)
    ? offered(
        editorChoices.find((c) => c.id === 'svg'),
        withSvg,
      )
    : undefined)

const choiceKey = (choice: EditorChoice) => `gladoffice-${choice.id}-editor`

/** the editor a file of this format opens in: the last one chosen, else the default */
function chosenEditor(choice: EditorChoice): EditorKind {
  try {
    // a choice an older version stored under a renamed kind id (shell.md, Stored data)
    const chosen = currentKind(localStorage.getItem(choiceKey(choice))) as EditorKind | null
    if (chosen && choice.editors.includes(chosen)) return chosen
  } catch {
    // storage blocked: the default
  }
  return choice.editors[0]!
}

export function rememberEditor(choice: EditorChoice, kind: EditorKind): void {
  try {
    localStorage.setItem(choiceKey(choice), kind)
  } catch {
    // storage blocked: the choice lasts for this tab only
  }
}

const GLAD_KINDS = new Set(['deck', 'site', 'app', 'video'])

/**
 * The kind of document a .glad file names (docs/spec/shell.md): the document's own `kind`,
 * not an element's (a video clip's `kind` is "video" too).
 */
export function gladKind(bytes: Uint8Array): DesignBlank['kind'] {
  try {
    const kind = (JSON.parse(new TextDecoder().decode(bytes)) as { kind?: unknown } | null)?.kind
    return typeof kind === 'string' && GLAD_KINDS.has(kind)
      ? (kind as DesignBlank['kind'])
      : undefined
  } catch {
    return undefined
  }
}
const isDeck = (bytes: Uint8Array) => gladKind(bytes) === 'deck'
/** an OLE compound file (`D0 CF 11 E0`): how Publisher stores a .pub */
const isOle = (bytes: Uint8Array) =>
  bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0

/**
 * The tile a tab or file shows (docs/spec/shell.md, Kind colours): a design document
 * that is a website or an app shows Website & App's, a deck shows Slides', a video Video's
 * (`movie`; the Video viewer keeps `video`).
 */
export function tileKind(
  kind: EditorKind,
  docKind?: DesignBlank['kind'],
): EditorKind | 'web' | 'movie' {
  if (kind !== 'design' && kind !== 'slides') return kind
  if (docKind === 'site' || docKind === 'app') return 'web'
  if (docKind === 'deck') return 'slides'
  if (docKind === 'video') return 'movie'
  return docKind ?? kind
}

/** The editor for a file, looking at its bytes when the name and type do not say. */
export function kindForFile(
  file: Pick<OfficeFile, 'name' | 'mimeType' | 'bytes'>,
  with3d = FEATURE_3D,
  withSvg = FEATURE_SVG,
): EditorKind | undefined {
  const choice = choiceForFile(file, with3d, withSvg)
  if (choice) return chosenEditor(choice)
  const kind = fileKind(file.name, file.mimeType)
  const extension = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
  // a Visio or Publisher file opens as a new design, a .pub only as an OLE file: an SSH
  // public key is text (docs/spec/viewers.md, More formats)
  if (kind === 'design' && editors.design.openOnly!.includes(extension))
    return extension !== 'pub' || isOle(file.bytes) ? 'design' : textKind(file)
  if (kind === 'design' && isDeck(file.bytes)) return 'slides'
  if (kind) return kind
  if (binaryExtensions.has(extension)) return undefined
  return textKind(file)
}

/** Code & Text for a file whose declared type allows text and whose bytes are text */
const textKind = (file: Pick<OfficeFile, 'mimeType' | 'bytes'>): EditorKind | undefined =>
  textualMime.test(file.mimeType.toLowerCase()) && isTextFile(file.bytes) ? 'code' : undefined

/**
 * The editor a linked tab opens its file in (docs/spec/shell.md, Linked tabs;
 * scene3d-embed.md): the file's kind, or, when that is a viewer, which saves nothing, the
 * first editor of its format that is not one (a `.glb` opens in the 3D editor). A linked
 * `.svg` is SVG editor artwork: the SVG editor, whatever `.svg` files last opened in
 * (svg-editor.md, Artwork in Design and Video); with SVG off, none (svg-editor.md, Feature
 * switch).
 */
export function linkedKindFor(
  file: Pick<OfficeFile, 'name' | 'mimeType' | 'bytes'>,
  with3d = FEATURE_3D,
  withSvg = FEATURE_SVG,
): EditorKind | undefined {
  if (choiceForFile(file, with3d, withSvg)?.id === 'svg') return withSvg ? 'svg' : undefined
  const kind = kindForFile(file, with3d, withSvg)
  if (!kind || !isViewer(kind)) return kind
  // with 3D off a model has no editor: no linked tab (scene3d.md, Feature switch)
  return choiceForFile(file, with3d)?.editors.find((editor) => !isViewer(editor))
}

/** A file size with the language's own unit names and digits (`lang` is a BCP 47 tag). */
export function formatBytes(bytes: number, lang: string): string {
  const [value, unit] =
    bytes < 1024
      ? [bytes, 'byte']
      : bytes < 1024 * 1024
        ? [bytes / 1024, 'kilobyte']
        : [bytes / (1024 * 1024), 'megabyte']
  const digits = unit === 'byte' ? 0 : 1
  return new Intl.NumberFormat(lang, {
    style: 'unit',
    unit,
    unitDisplay: 'short',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

export function messageForError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * The route a hash names: its path decoded (`templates/a%20b` is `templates/a b`), its query,
 * if any, kept as written so each parameter decodes on its own (`tag=a%26b`).
 */
export function readHashRoute(hash: string): string {
  const route = hash.replace(/^#\/?/, '')
  const at = route.indexOf('?')
  try {
    return (
      (at < 0
        ? decodeURIComponent(route)
        : decodeURIComponent(route.slice(0, at)) + route.slice(at)) || 'home'
    )
  } catch {
    return 'home'
  }
}

/**
 * A template link (docs/spec/shell.md, Home › Templates › Links): `templates/<id>` names a
 * template; `templates` and `templates?<params>` the gallery, `params` being its filters
 * (the gallery reads them: galleryUrl.ts in the artboard); anything else is not one.
 */
export function templateRoute(route: string): { id?: string; params?: string } | undefined {
  const match = /^templates(?:\/([^?]*))?(?:\?(.*))?$/.exec(route)
  if (!match) return undefined
  if (match[1]) return { id: match[1] }
  return { params: match[2] ?? '' }
}

/** The address of the gallery, on `category` when one is chosen (Home's links to it) */
export function galleryRoute(category?: string): string {
  return category ? `#/templates?category=${encodeURIComponent(category)}` : '#/templates'
}

/**
 * The gallery a Home card with templates opens (its template count, and File › New from
 * template… in its editor; docs/spec/shell.md, New and Open with); none for the others.
 */
export function categoryGalleryRoute(id: string): string | undefined {
  // the editor's entry in the gallery's category list (docs/spec/shell.md, Category groups);
  // the SVG editor's are its samples (docs/spec/svg-editor.md, Samples)
  if (!Object.hasOwn(EDITOR_ENTRY, id)) return undefined
  return galleryRoute(EDITOR_ENTRY[id as TemplateEditor])
}

/**
 * The template that opens a new 3D tab on its sample scene list (docs/spec/scene3d.md, New
 * from template), and that tab's new link.
 */
export const SCENE_LIST = 'scenes'
export const SCENE_LIST_ROUTE = '#/new/3d?scenes'

/**
 * Whether a Home card's editor has File › New from template…: a gallery, or the 3D editor's
 * sample scenes.
 */
export const hasTemplates = (id: string): boolean => !!categoryGalleryRoute(id) || id === 'scene3d'

/** The music library's address (docs/spec/music-library.md, Shell) */
export const MUSIC_LIBRARY_ROUTE = '#/music-library'

/**
 * The music library's view parameters from a raw (undecoded) hash
 * (docs/spec/music-library.md, Links): '' for the bare address, undefined for another one.
 */
export function musicLibraryParams(hash: string): string | undefined {
  const match = /^#\/?music-library\/?(?:\?(.*))?$/.exec(hash)
  return match ? (match[1] ?? '') : undefined
}

/**
 * The motion showcase's address (docs/spec/motion.md, 9.15): `showcase/motion` opens every
 * showcase document, `showcase/motion/<key>` one of them; anything else is not one.
 */
export function showcaseRoute(route: string): { key?: string } | undefined {
  const match = /^showcase\/motion(?:\/([a-z-]+))?\/?$/.exec(route)
  if (!match) return undefined
  return match[1] ? { key: match[1] } : {}
}
