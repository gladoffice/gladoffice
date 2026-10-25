// SPDX-License-Identifier: Apache-2.0
import {
  isTextFile,
  type DesignBlank,
  type EditorKind,
  type OfficeFile,
} from '@gladoffice/platform'

export const editorKinds = ['docs', 'sheets', 'slides', 'pdf', 'design', 'code', 'music'] as const

/** a new deck: 16:9 at the PowerPoint scale (docs/spec/pptx-mapping.md) */
export const NEW_DECK: DesignBlank = { width: 1920, height: 1080, kind: 'deck' }
/**
 * Sizes Home's Design card offers (docs/spec/shell.md, Create › Design sizes), in CSS
 * pixels as the design editor uses them; labels are `size_<id>` in the dictionaries.
 */
export const designSizes = [
  { id: 'instagramPost', width: 1080, height: 1080 },
  { id: 'instagramStory', width: 1080, height: 1920 },
  { id: 'facebookPost', width: 1200, height: 630 },
  { id: 'youtubeThumbnail', width: 1280, height: 720 },
  { id: 'presentation', width: 1920, height: 1080 },
  { id: 'posterA3', width: 1191, height: 1684 },
  { id: 'a4', width: 794, height: 1123 },
  { id: 'businessCard', width: 525, height: 300 },
] as const
/** the custom size's bounds, in pixels: the design editor's Resize allows the same */
export const DESIGN_SIZE_MIN = 50
export const DESIGN_SIZE_MAX = 8000
/**
 * What each editor opens. The first `typical` extensions are the ones people know it
 * by, and Home's card lists them first (docs/spec/shell.md, Format bubbles): put a
 * format first to show it there. `saves` is the format a new document saves as when it
 * is not one of those. `openOnly` are formats it opens but never writes back, which the
 * card's "opens and saves" bubble leaves out. Display names and actions live in the
 * shell dictionaries under each kind.
 */
export const editors: Record<
  EditorKind,
  { extensions: string[]; typical: number; saves?: string; openOnly?: string[] }
> = {
  // doc, odt and rtf open through the office converter (docs/spec/docs-format-entry.md)
  docs: { extensions: ['docx', 'doc', 'odt', 'docm', 'dotx', 'dotm', 'rtf'], typical: 3 },
  // xlsm keeps its macros; xls, xlsb, ods, csv and tsv open as converted workbooks
  // templates (xltx, xltm, potx) open as new documents (templates.ts)
  // csv saves through Export CSV; xlsb and tsv open as new xlsx copies
  sheets: {
    extensions: ['xlsx', 'xls', 'csv', 'ods', 'xlsm', 'xltx', 'xltm', 'xlsb', 'tsv'],
    typical: 3,
    openOnly: ['xltx', 'xltm', 'xlsb', 'tsv'],
  },
  // pptm keeps its macros and ppsx stays a show when saved
  // ppt and odp open through the office converter (docs/spec/editors.md)
  // a new deck is a design document and saves as .glad (docs/spec/editors.md)
  slides: {
    extensions: ['pptx', 'ppt', 'pptm', 'ppsx', 'potx', 'odp'],
    typical: 2,
    saves: 'glad',
    openOnly: ['potx'],
  },
  pdf: { extensions: ['pdf'], typical: 1 },
  // .gladoffice is the format's name before GladOffice (docs/spec/editors.md, Design)
  design: { extensions: ['glad', 'gladoffice'], typical: 1, openOnly: ['gladoffice'] },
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
    ],
  },
  // scores with notation and a synthesizer (docs/spec/music.md)
  music: {
    extensions: ['gladmusic', 'mid', 'musicxml', 'mxl', 'midi', 'abc'],
    typical: 3,
    openOnly: ['midi'],
  },
}

/**
 * Home's create cards, in the spec's order. A category is an editor, or an editor
 * opened on a particular blank: Website & App is the design editor on a website canvas.
 * The two bubbles on each card's bottom edge list `opensAndSaves` and `exports`
 * (docs/spec/shell.md, Format bubbles).
 */
export const homeCategories: {
  id: EditorKind | 'web'
  kind: EditorKind
  blank?: DesignBlank
  /** the formats its editor opens and writes back (`opensAndSaves`), on the start bubble */
  opensAndSaves: string[]
  /** formats its editor writes but does not open (export menus, Save As), on the end bubble */
  exports: string[]
}[] = [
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
  {
    id: 'pdf',
    kind: 'pdf',
    opensAndSaves: opensAndSaves('pdf'),
    exports: ['.docx', '.pptx', '.xlsx', '.png', '.txt'],
  },
  { id: 'code', kind: 'code', opensAndSaves: opensAndSaves('code'), exports: ['.docx'] },
  // MP3 stays out while its export is hidden (docs/spec/music.md, Audio export)
  {
    id: 'music',
    kind: 'music',
    opensAndSaves: opensAndSaves('music'),
    exports: ['.wav', '.mp3', '.ogg'],
  },
]

/** A bubble's most lines: a longer list shows `BUBBLE_LINES - 1` formats and "+N". */
export const BUBBLE_LINES = 4

/** The formats a bubble shows, and how many it leaves to its "+N" line (0: none). */
export function bubbleLines(formats: string[]): { shown: string[]; more: number } {
  if (formats.length <= BUBBLE_LINES) return { shown: formats, more: 0 }
  const shown = formats.slice(0, BUBBLE_LINES - 1)
  return { shown, more: formats.length - shown.length }
}

/** Home's drop zone names each editor's first format: DOCX, XLSX, PPTX, PDF, GLAD, MD, GLADMUSIC */
export const dropFormats = editorKinds.map((kind) => editors[kind].extensions[0].toUpperCase())

/**
 * The formats an editor opens and writes back: its typical ones, then the format its new
 * files save as, then the rest, each once and without those it only opens.
 */
function opensAndSaves(kind: EditorKind): string[] {
  const { extensions, typical, saves, openOnly = [] } = editors[kind]
  return [
    ...new Set([
      ...extensions.slice(0, typical),
      ...(saves ? [saves] : []),
      ...extensions.slice(typical),
    ]),
  ]
    .filter((ext) => !openOnly.includes(ext))
    .map((ext) => `.${ext}`)
}

// Formats that are binary by definition, even when a short sample looks like text.
const binaryExtensions = new Set(
  (
    'zip gz tgz bz2 xz 7z rar exe dll so dylib bin iso dmg msi apk jar class wasm png jpg jpeg ' +
    'gif webp bmp ico tif tiff heic avif psd mp3 wav ogg flac m4a mp4 mov avi mkv webm woff ' +
    'woff2 ttf otf odg epub sqlite db'
  ).split(' '),
)
// MIME types that still deserve a look at the bytes; any other declared type is not text.
const textualMime =
  /^(?:$|text\/|application\/(?:octet-stream|json|xml|javascript|x-sh|x-yaml|toml)$)/

export const supportedExtensions = editorKinds.flatMap((kind) =>
  editors[kind].extensions.map((ext) => `.${ext}`),
)

export function fileKind(name: string, mimeType = ''): EditorKind | undefined {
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
    'application/vnd.gladoffice+json': 'design',
    'application/vnd.gladoffice.music+json': 'music',
    'application/vnd.recordare.musicxml+xml': 'music',
    'application/vnd.recordare.musicxml': 'music',
    'audio/midi': 'music',
    'audio/x-midi': 'music',
    'text/vnd.abc': 'music',
  }
  const mime = mimeType.toLowerCase()
  return mimeKinds[mime] ?? (mime.startsWith('text/') ? 'code' : undefined)
}

/**
 * Formats two editors open, the first being the default (docs/spec/editors.md, Code &
 * Text › Editor choice). With more than one editor, the tab offers the other and the
 * choice is remembered per format.
 * - Markdown: Code & Text edits the source, Docs edits it as a document (WYSIWYG).
 * - CSV and TSV: Sheets edits them as a spreadsheet, Code & Text as text with a table
 *   preview.
 */
export const markdownEditors: EditorKind[] = ['code', 'docs']
export const delimitedEditors: EditorKind[] = ['sheets', 'code']

export const isMarkdown = (name: string) => /\.(?:md|markdown)$/i.test(name)
export const isDelimited = (name: string) => /\.(?:csv|tsv)$/i.test(name)

export interface EditorChoice {
  id: 'markdown' | 'delimited'
  test: (name: string) => boolean
  editors: EditorKind[]
}
export const editorChoices: EditorChoice[] = [
  { id: 'markdown', test: isMarkdown, editors: markdownEditors },
  { id: 'delimited', test: isDelimited, editors: delimitedEditors },
]
export const editorChoiceFor = (name: string) => editorChoices.find((c) => c.test(name))

const choiceKey = (choice: EditorChoice) => `gladoffice-${choice.id}-editor`

/** the editor a file of this format opens in: the last one chosen, else the default */
export function chosenEditor(choice: EditorChoice): EditorKind {
  try {
    const chosen = localStorage.getItem(choiceKey(choice)) as EditorKind | null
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

/**
 * The kind of document a .glad file names (docs/spec/shell.md). Only the document's own
 * `kind` takes these values; inside a text value the quotes would be escaped.
 */
export function gladKind(bytes: Uint8Array): DesignBlank['kind'] {
  const match = /"kind"\s*:\s*"(deck|site|app)"/.exec(new TextDecoder().decode(bytes))
  return match?.[1] as DesignBlank['kind']
}
const isDeck = (bytes: Uint8Array) => gladKind(bytes) === 'deck'

/**
 * The tile a tab or file shows (docs/spec/shell.md, Kind colours): a design document
 * that is a website or an app shows Website & App's, a deck shows Slides'.
 */
export function tileKind(kind: EditorKind, docKind?: DesignBlank['kind']): EditorKind | 'web' {
  if (kind !== 'design' && kind !== 'slides') return kind
  if (docKind === 'site' || docKind === 'app') return 'web'
  if (docKind === 'deck') return 'slides'
  return docKind ?? kind
}

/** The editor for a file, looking at its bytes when the name and type do not say. */
export function kindForFile(
  file: Pick<OfficeFile, 'name' | 'mimeType' | 'bytes'>,
): EditorKind | undefined {
  const choice = editorChoiceFor(file.name)
  if (choice) return chosenEditor(choice)
  const kind = fileKind(file.name, file.mimeType)
  if (kind === 'design' && isDeck(file.bytes)) return 'slides'
  if (kind) return kind
  const extension = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
  if (binaryExtensions.has(extension)) return undefined
  if (!textualMime.test(file.mimeType.toLowerCase())) return undefined
  return isTextFile(file.bytes) ? 'code' : undefined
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

export function readHashRoute(hash: string): string {
  try {
    return decodeURIComponent(hash.replace(/^#\/?/, '')) || 'home'
  } catch {
    return 'home'
  }
}

/**
 * A template link (docs/spec/shell.md, Home › Templates › Links): `templates/<id>`
 * names a template, `templates` the gallery and `templates?category=<id>` the gallery
 * on one category; anything else is not one.
 */
export function templateRoute(route: string): { id?: string; category?: string } | undefined {
  const match = /^templates(?:\/([^?]*))?(?:\?(.*))?$/.exec(route)
  if (!match) return undefined
  if (match[1]) return { id: match[1] }
  const category = new URLSearchParams(match[2] ?? '').get('category')
  return category ? { category } : {}
}

/** The address of one template's preview, which Copy link gives too */
export function templateLinkRoute(id: string): string {
  return `#/templates/${encodeURIComponent(id)}`
}

/** The address of the gallery, on `category` when one is chosen */
export function galleryRoute(category?: string): string {
  return category ? `#/templates?category=${encodeURIComponent(category)}` : '#/templates'
}

/** The music library's address (docs/spec/music-library.md, Shell) */
export const MUSIC_LIBRARY_ROUTE = '#/music-library'

/**
 * The motion showcase's address (docs/spec/motion.md, 9.15): `showcase/motion` opens every
 * showcase document, `showcase/motion/<key>` one of them; anything else is not one.
 */
export function showcaseRoute(route: string): { key?: string } | undefined {
  const match = /^showcase\/motion(?:\/([a-z-]+))?\/?$/.exec(route)
  if (!match) return undefined
  return match[1] ? { key: match[1] } : {}
}
