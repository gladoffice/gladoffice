// SPDX-License-Identifier: Apache-2.0
import { FEATURE_3D, FEATURE_SVG, FEATURE_VIDEO } from '@gladoffice/platform/features'
import { writeLocalPref } from '@gladoffice/platform/local-pref'
import { gladPackageKind, isGladPackage } from '@gladoffice/platform/zip-head'
import {
  homeCardRegistry,
  kindRegistry,
  kindsWith,
  openWithChoices,
  type FeatureSwitch,
  type OpenWithChoice,
  type HomeCardEntry,
  type KindEntry,
  type ViewerKindOf,
} from './shell-registry'
import { EDITOR_ENTRY } from './template-counts'
import { currentKind } from './renamed-kinds'
import {
  isTextFile,
  type DesignBlank,
  type EditorKind,
  type OfficeFile,
  type RecentFile,
} from '@gladoffice/platform'

/** What each editor opens (shell-registry.ts, `KindEntry`). */
export const editors: Record<EditorKind, KindEntry> = kindRegistry

/**
 * The editors this build offers: every kind, without the 3D editor when 3D is off
 * (docs/spec/scene3d.md, Feature switch) and without the SVG editor when SVG is off
 * (docs/spec/svg-editor.md, Feature switch).
 */
export const listEditorKinds = (with3d = FEATURE_3D, withSvg = FEATURE_SVG): EditorKind[] =>
  kindsWith({ '3d': with3d, svg: withSvg })
export const editorKinds: readonly EditorKind[] = listEditorKinds()

// `hex` is a viewer too, on the Other viewers/editors page but with no new link (conversions.md, Unknown files)
export type ViewerKind = ViewerKindOf
/**
 * The viewers with new links, in the Other viewers/editors page's order (docs/spec/viewers.md,
 * Kinds): kinds that open a file and convert it through Save As, with no new document and
 * no Save.
 */
export const viewerKinds = (Object.keys(editors) as EditorKind[]).filter(
  (kind) => editors[kind].viewer && editors[kind].newTypes,
) as Exclude<ViewerKind, 'hex'>[]
/** the Other viewers/editors page's viewers, in its order: every viewer, the hex viewer last */
export const pageViewers = (Object.keys(editors) as EditorKind[]).filter(
  (kind) => editors[kind].viewer,
) as ViewerKind[]
export const isViewer = (kind: string): kind is ViewerKind =>
  Object.hasOwn(editors, kind) && !!editors[kind as EditorKind].viewer
/** the kinds that change their file in place: every editor, and the hex viewer */
export const savesFile = (kind: EditorKind): boolean =>
  !editors[kind].viewer || !!editors[kind].editsFile
/** the kinds that make documents of their own: every kind but the viewers */
export type DocumentKind = Exclude<EditorKind, ViewerKind>

/** a new deck: 16:9 at the PowerPoint scale (docs/spec/pptx-mapping.md) */
export const NEW_DECK: DesignBlank = { width: 1920, height: 1080, kind: 'deck' }

/**
 * Home's create cards, in the spec's order. A category is an editor, or an editor
 * opened on a particular blank: Website & App is the design editor on a website canvas.
 * Each has three lists, the one source of what an editor opens, saves and exports
 * (docs/spec/shell.md, Format bubbles): Home's bubbles and the Help site read them.
 */
export interface HomeCategory {
  /** `movie` is Video, the design editor on a video: `video` is the Video viewer's kind */
  id: DocumentKind | 'web' | 'movie'
  kind: DocumentKind
  blank?: DesignBlank
  /** every format its editor opens, on the start bubble */
  opens: string[]
  /** what Save and Save As write back as the document's own editable file */
  saves: string[]
  /** every other format its editor writes (never one of `saves`) */
  exports: string[]
}
const allHomeCategories = homeCardRegistry.map(
  (card: HomeCardEntry): [FeatureSwitch | undefined, HomeCategory] => {
    const kind = card.kind as DocumentKind
    const exports = [...card.exports]
    return [
      card.feature,
      {
        id: card.id as HomeCategory['id'],
        kind,
        ...(card.blank ? { blank: card.blank } : {}),
        opens: card.opens ? [...card.opens] : opensOf(kind),
        saves: savesOf(kind, exports, card.alsoSaved ?? []),
        exports,
      },
    ]
  },
)
/**
 * Home's create cards in this build: without 3D, SVG or Video when its switch is off
 * (architecture.md, Feature switches).
 */
export const listHomeCategories = (
  with3d = FEATURE_3D,
  withSvg = FEATURE_SVG,
  withVideo = FEATURE_VIDEO,
): HomeCategory[] => {
  const on = { '3d': with3d, svg: withSvg, video: withVideo }
  return allHomeCategories.flatMap(([feature, category]) =>
    !feature || on[feature] ? [category] : [],
  )
}
export const homeCategories: readonly HomeCategory[] = listHomeCategories()

/** an editor's own extensions: its typical ones, then the format its new files save as, then the rest */
function ownFormats(kind: DocumentKind): string[] {
  const { extensions, typical, saves } = editors[kind]
  return [...extensions.slice(0, typical), ...(saves ? [saves] : []), ...extensions.slice(typical)]
}
/** each format once, dotted, without another name of a listed one */
function dotted(kind: DocumentKind, list: string[]): string[] {
  const aliases = editors[kind].aliases ?? []
  return [...new Set(list)].filter((ext) => !aliases.includes(ext)).map((ext) => `.${ext}`)
}

/** every format an editor opens: its own, then File › Open with's, then its File › Import's */
function opensOf(kind: DocumentKind): string[] {
  return dotted(kind, [
    ...ownFormats(kind),
    ...openWithChoices.filter((c) => c.editors.includes(kind)).flatMap((c) => c.extensions),
    ...(editors[kind].imports ?? []),
  ])
}

/** what an editor writes back as its own file: its own formats but the open-only ones and the exports */
function savesOf(kind: DocumentKind, exports: string[], alsoSaved: readonly string[]): string[] {
  const openOnly = editors[kind].openOnly ?? []
  return dotted(
    kind,
    ownFormats(kind).filter((ext) => !openOnly.includes(ext)),
  ).filter((ext) => !exports.includes(ext) || alsoSaved.includes(ext))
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

/** each declared type's kind (shell-registry.ts, `mimeTypes`) */
const mimeKinds: Record<string, EditorKind> = Object.fromEntries(
  (Object.keys(editors) as EditorKind[]).flatMap((kind) =>
    editors[kind].mimeTypes.map((mime) => [mime, kind]),
  ),
)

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
  const mime = mimeType.toLowerCase()
  // the default of the .svg choice (kindForFile applies the remembered one): with SVG off,
  // Code & Text
  if (mime === 'image/svg+xml' && !FEATURE_SVG) return 'code'
  return mimeKinds[mime] ?? (mime.startsWith('text/') ? 'code' : undefined)
}

/**
 * Formats more than one editor opens, the first being the default (docs/spec/editors/code-text.md,
 * Editor choice; docs/spec/shell.md, New and Open with). File › Open with
 * and Home's recent files offer the others, the strip above a Markdown or CSV tab too,
 * and the choice is remembered per format.
 * - Markdown: Code & Text edits the source, Docs edits it as a document (WYSIWYG).
 * - CSV and TSV: Sheets edits them as a spreadsheet, Code & Text as text with a table
 *   preview.
 * - HTML: Code & Text edits the source, Docs converts the page into a document.
 * - SVG: the SVG editor edits it as a drawing, Code & Text edits the source, Image
 *   rasterises it (docs/spec/svg-editor.md, Shell).
 * - Video (mp4, webm, mov, m4v): the Video viewer plays it, the Audio editor opens its sound.
 * - 3D models (glb, gltf, obj, stl): the 3D model viewer shows it, the 3D editor edits it.
 * Pictures and PDF open in their own editor only: Code & Text never takes a binary format,
 * and nothing opens a PDF in Docs.
 */
export const isMarkdown = (name: string) => /\.(?:md|markdown)$/i.test(name)

interface EditorChoice extends Omit<OpenWithChoice, 'editors'> {
  test: (name: string) => boolean
  editors: EditorKind[]
}
/** the registry's choices (shell-registry.ts, `openWithChoices`), each tested by extension */
const editorChoices: EditorChoice[] = openWithChoices.map((choice) => ({
  ...choice,
  editors: [...choice.editors],
  test: (name) => choice.extensions.includes(/\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''),
}))
export const markdownEditors: EditorKind[] = editorChoices.find((c) => c.id === 'markdown')!.editors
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

const choiceKey = (choice: EditorChoice) => `gladoffice.shell.openWith:${choice.id}`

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

/** with blocked storage, the choice lasts for this tab only */
export const rememberEditor = (choice: EditorChoice, kind: EditorKind): void =>
  writeLocalPref(choiceKey(choice), kind)

const GLAD_KINDS = new Set(['deck', 'site', 'app', 'video'])

/** the kinds `learnGladKind` read from the `document.json` of packages without a `kind` entry */
const learned = new Map<string, string>()
/** a package by its length and its end of central directory record (copies share it) */
const learnedKey = (bytes: Uint8Array) => `${bytes.length}:${bytes.subarray(-22).join()}`

/**
 * The kind of document a .glad file names (docs/spec/editors/design.md, The .glad file): the
 * package's stored `kind` entry, read without unzipping, else what `learnGladKind` read from
 * its `document.json`; a design has none here.
 */
export function gladKind(bytes: Uint8Array): DesignBlank['kind'] {
  const kind = gladPackageKind(bytes) ?? learned.get(learnedKey(bytes))
  return kind && GLAD_KINDS.has(kind) ? (kind as DesignBlank['kind']) : undefined
}

/** a package whose first bytes do not name its kind: only its `document.json` does */
export const namesNoKind = (head: Uint8Array): boolean =>
  isGladPackage(head) && !gladPackageKind(head)

/** Read the kind of a package that has no `kind` entry from its `document.json`, once. */
export async function learnGladKind(bytes: Uint8Array): Promise<void> {
  if (!namesNoKind(bytes) || learned.has(learnedKey(bytes))) return
  const kind = await (await import('./unknown-file')).documentKind(bytes)
  learned.set(learnedKey(bytes), kind ?? '')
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

/**
 * The editor of a recent file and the kind of design it is, from its record alone (docs/spec/
 * shell.md, Recent files); `read`: the design kind read from the file earlier (thumbnails.ts).
 */
export function recentKind(
  { name, mimeType, head }: Pick<RecentFile, 'name' | 'mimeType' | 'head'>,
  read?: DesignBlank['kind'],
): { kind: EditorKind | undefined; docKind: DesignBlank['kind'] } {
  const kind = kindForFile({ name, mimeType, bytes: head })
  if (kind !== 'design') return { kind, docKind: undefined }
  const docKind = gladKind(head) ?? read
  return { kind: docKind === 'deck' ? 'slides' : kind, docKind }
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
        : bytes < 1024 ** 3
          ? [bytes / (1024 * 1024), 'megabyte']
          : [bytes / 1024 ** 3, 'gigabyte']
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
 * template, `params` being what its gallery was opened for (libraries.md, 1); `templates` and
 * `templates?<params>` the gallery, `params` being its filters (the gallery reads them:
 * galleryUrl.ts in the artboard); anything else is not one.
 */
export function templateRoute(route: string): { id?: string; params?: string } | undefined {
  const match = /^templates(?:\/([^?]*))?(?:\?(.*))?$/.exec(route)
  if (!match) return undefined
  if (match[1]) return { id: match[1], ...(match[2] ? { params: match[2] } : {}) }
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
  // the editor's entry in the gallery's category list (docs/spec/shell.md, Category groups)
  if (!Object.hasOwn(EDITOR_ENTRY, id)) return undefined
  return galleryRoute(EDITOR_ENTRY[id as keyof typeof EDITOR_ENTRY])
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
export const MUSIC_LIBRARY_ROUTE = '#/music-lib'

/**
 * The music library's view parameters from a raw (undecoded) hash
 * (docs/spec/music-library.md, Links): '' for the bare address, undefined for another one.
 */
export function musicLibraryParams(hash: string): string | undefined {
  const match = /^#\/?music-lib\/?(?:\?(.*))?$/.exec(hash)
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

/** An Office template, which `fromTemplate` (./templates) turns into a new document. */
export const isTemplate = (name: string): boolean => /\.(?:pot[xm]|ppsm|xlt[xm])$/i.test(name)
