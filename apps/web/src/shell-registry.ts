// SPDX-License-Identifier: Apache-2.0
/**
 * The shell registry (docs/spec/architecture.md, Shell registry): every document kind and
 * every Home create card as data. The shell, the build (config/build-env.ts,
 * config/editor-preload.ts) and the build check (tools/check-web-build.mjs, plain Node) read
 * this file, so it holds data only and imports nothing but types. Editor loaders stay in
 * page-editors.ts and editor-runtime.ts, whose `import()`s must be literal.
 */
import type { DesignBlank, EditorKind } from '@gladoffice/platform'
import type { FeatureSwitch } from '@gladoffice/platform/features'

export type { FeatureSwitch }
// the build view of a kind and the rules several kinds share: kind-build-rules.ts (with its .ts
// extension, because Node reads this file directly)
import {
  artboardOnUse,
  artboardWorkers,
  docsWorkers,
  pdfOutput,
  svgLikely,
  svgOnUse,
  websiteOnUse,
  type KindBuild,
} from './kind-build-rules.ts'
export type { AfterOpenRule, KindBuild, WorkerOnUseRule } from './kind-build-rules.ts'

/**
 * The format a link starts a document in. `xlsx` and `docx` are Sheets' and Docs' own
 * defaults, so they need nothing more; `pptx` and `md` start Slides and Code & Text on a
 * file in that format. `csv` is `xlsx`: Sheets keeps a workbook and has no CSV start.
 */
export type NewFormat = 'pptx' | 'xlsx' | 'docx' | 'md'

/**
 * What each editor opens. The first `typical` extensions are the ones people know it
 * by, and Home's card lists them first (docs/spec/shell.md, Format bubbles): put a
 * format first to show it there. `saves` is the format a new document saves as when it
 * is not one of those. `openOnly` are formats it opens but never writes back, left out of
 * its Saves. `aliases` are other extensions of a format the lists already name (.midi for
 * .mid): opened and saved back, but never listed. `imports` are formats only the editor's
 * own File › Import reads, which the shell does not route to it. Display names and actions
 * live in the shell dictionaries under each kind.
 */
export interface KindEntry {
  extensions: string[]
  typical: number
  saves?: string
  openOnly?: string[]
  aliases?: string[]
  imports?: string[]
  /** a viewer (docs/spec/viewers.md): no new document, no Save, Save As converts */
  viewer?: true
  /**
   * formats a viewer writes outside its Save As, through its own control, listed with its
   * exports (the Video viewer's Save frame as PNG; docs/spec/shell.md, Format bubbles)
   */
  alsoExports?: string[]
  /** the declared types that name it when the file name does not (`fileKind`) */
  mimeTypes: string[]
  /** the switch that leaves it out of a build */
  feature?: Exclude<FeatureSwitch, 'video'>
  /**
   * a viewer's new-link types (`#/new/<type>`, docs/spec/viewers.md, The viewer frame);
   * every viewer is on the Other viewers page, with or without them
   */
  newTypes?: string[]
}

/** Every kind, in the order of `listEditorKinds`. */
export const kindRegistry = {
  // doc, odt and rtf open through the office converter (docs/spec/docs-format-entry.md);
  // Apple Pages opens through it as a new .docx copy (Alpha; docs/spec/viewers.md, More formats);
  // .gladdoc is the git-friendly native format, a file or a folder (docs/spec/gladdoc.md)
  docs: {
    extensions: ['docx', 'docm', 'dotx', 'dotm', 'gladdoc', 'doc', 'odt', 'rtf', 'pages'],
    typical: 4,
    openOnly: ['pages'],
    mimeTypes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-word.document.macroenabled.12',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
      'application/vnd.ms-word.template.macroenabled.12',
      'application/msword',
      'application/vnd.oasis.opendocument.text',
      'application/rtf',
      'text/rtf',
      'application/vnd.apple.pages',
      'application/vnd.gladoffice.document+zip',
    ],
  },
  // xlsm keeps its macros; xls, xlsb, ods, csv and tsv open as converted workbooks
  // templates (xltx, xltm, potx) open as new documents (templates.ts)
  // csv and tsv save as the active sheet's values (Save As); xlsb opens as a new xlsx copy,
  // Apple Numbers through the office converter (Alpha; docs/spec/viewers.md, More formats);
  // .gladsheet is the git-friendly native format, a file or a folder (docs/spec/gladsheet.md)
  sheets: {
    extensions: [
      'xlsx',
      'xlsm',
      'csv',
      'tsv',
      'gladsheet',
      'xls',
      'ods',
      'xltx',
      'xltm',
      'xlsb',
      'numbers',
    ],
    typical: 4,
    openOnly: ['xltx', 'xltm', 'xlsb', 'numbers'],
    mimeTypes: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel.sheet.macroenabled.12',
      'application/vnd.ms-excel',
      'application/vnd.oasis.opendocument.spreadsheet',
      'text/csv',
      'text/tab-separated-values',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.template',
      'application/vnd.ms-excel.template.macroenabled.12',
      'application/vnd.apple.numbers',
      'application/vnd.gladoffice.spreadsheet+zip',
    ],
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
    mimeTypes: [
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.ms-powerpoint.presentation.macroenabled.12',
      'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
      'application/vnd.openxmlformats-officedocument.presentationml.template',
      'application/vnd.apple.keynote',
    ],
  },
  pdf: { extensions: ['pdf'], typical: 1, mimeTypes: ['application/pdf'] },
  // Visio and Publisher open through the office converter as a new design (Alpha;
  // docs/spec/viewers.md, More formats); a .pub only when its bytes are an OLE file (kindForFile)
  design: {
    extensions: ['glad', 'vsdx', 'vsd', 'pub'],
    typical: 1,
    openOnly: ['vsdx', 'vsd', 'pub'],
    mimeTypes: [
      'application/vnd.gladoffice.design+zip',
      'application/vnd.ms-visio.drawing',
      'application/vnd.visio',
    ],
  },
  // Code & Text also opens any other file whose bytes are text (kindForFile), and any
  // declared `text/` type (fileKind).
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
    // .yml is YAML under another name: listed once, as .yaml, an export (shell.md, Format
    // bubbles: a format a conversion can lose data in is an export)
    aliases: ['yml'],
    mimeTypes: [],
  },
  // scores with notation and a synthesizer (docs/spec/music.md)
  music: {
    extensions: ['musicxml', 'gladmusic', 'mid', 'midi', 'mxl', 'abc'],
    typical: 3,
    // .midi is .mid under another name: it saves back as .midi (docs/spec/music.md)
    aliases: ['midi'],
    // a compressed MusicXML opens as a new score; Export writes plain .musicxml, never .mxl
    openOnly: ['mxl'],
    // File › Import reads MusicXML saved as .xml (owner decision, 2026-11-25); the shell
    // opens .xml in Code & Text
    imports: ['xml'],
    mimeTypes: [
      'application/vnd.gladoffice.music+json',
      'application/vnd.recordare.musicxml+xml',
      'application/vnd.recordare.musicxml',
      'audio/midi',
      'audio/x-midi',
      'text/vnd.abc',
    ],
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
    mimeTypes: [
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
      'image/bmp',
      'image/x-icon',
      'image/vnd.microsoft.icon',
      'image/avif',
      'image/tiff',
      'image/vnd.adobe.photoshop',
      'image/heic',
      'image/heif',
      'image/x-tga',
      'image/x-targa',
      'image/jxl',
      'image/x-adobe-dng',
    ],
  },
  // vector drawings and animations (docs/spec/svg-editor.md); Code & Text and Image open
  // .svg too, the SVG editor by default (editorChoices); with SVG off its type is Code &
  // Text's (fileKind)
  svg: {
    extensions: ['svg'],
    typical: 1,
    // File › Import Lottie… (and a drop) reads Lottie JSON and dotLottie as a new drawing
    // (svg-editor.md, dotLottie); `.json` stays Code & Text's and Sheets' to route
    imports: ['lottie', 'json'],
    mimeTypes: ['image/svg+xml'],
    feature: 'svg',
  },
  // sound files (docs/spec/audio.md, Formats): a new one saves as WAV; AAC is decoded by
  // the browser but not written back, Opus is (the Ogg Opus type); .gladaudio is the
  // editor's own project, a file or a folder (docs/format/gladaudio.md)
  audio: {
    extensions: ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'aac', 'opus', 'gladaudio'],
    typical: 3,
    saves: 'wav',
    openOnly: ['aac'],
    mimeTypes: [
      'audio/mpeg',
      'audio/mp3',
      'audio/wav',
      'audio/x-wav',
      'audio/wave',
      'audio/mp4',
      'audio/x-m4a',
      'audio/aac',
      'audio/flac',
      'audio/x-flac',
      'audio/ogg',
      'audio/opus',
      'application/vnd.gladoffice.audio+zip',
    ],
  },
  // the viewers (docs/spec/viewers.md, Kinds), never on a Home card, in the Other viewers
  // page's order (the page lists every `viewer: true` kind)
  ebook: {
    extensions: ['epub', 'mobi', 'azw3', 'azw', 'fb2', 'fbz', 'cbz'],
    typical: 1,
    viewer: true,
    mimeTypes: [
      'application/epub+zip',
      'application/x-mobipocket-ebook',
      'application/x-fictionbook+xml',
      'application/x-zip-compressed-fb2',
      'application/vnd.comicbook+zip',
    ],
    newTypes: ['ebook'],
  },
  archive: {
    extensions: ['zip', '7z', 'tar', 'gz', 'tgz'],
    typical: 1,
    viewer: true,
    mimeTypes: [
      'application/zip',
      'application/x-zip-compressed',
      'application/x-7z-compressed',
      'application/x-tar',
      'application/gzip',
      'application/x-gzip',
    ],
    newTypes: ['archive'],
  },
  font: {
    extensions: ['ttf', 'otf', 'woff', 'woff2', 'ttc', 'otc'],
    typical: 1,
    viewer: true,
    mimeTypes: ['font/ttf', 'font/otf', 'font/woff', 'font/woff2', 'font/collection'],
    newTypes: ['font'],
  },
  email: {
    extensions: ['eml', 'msg'],
    typical: 1,
    viewer: true,
    mimeTypes: ['message/rfc822', 'application/vnd.ms-outlook'],
    newTypes: ['email'],
  },
  calendar: {
    extensions: ['ics', 'vcf'],
    typical: 1,
    viewer: true,
    mimeTypes: ['text/calendar', 'text/vcard', 'text/x-vcard'],
    newTypes: ['calendar'],
  },
  notebook: {
    extensions: ['ipynb'],
    typical: 1,
    viewer: true,
    mimeTypes: ['application/x-ipynb+json'],
    newTypes: ['notebook'],
  },
  // its link is `player`: `video` is a new video document's (Home's Video card)
  video: {
    extensions: ['mp4', 'webm', 'mov', 'm4v'],
    typical: 1,
    viewer: true,
    mimeTypes: ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'],
    // Save frame as PNG (viewers.md, Video; owner decision, 2026-11-25)
    alsoExports: ['png'],
    newTypes: ['player'],
  },
  model: {
    extensions: ['glb', 'gltf', 'obj', 'stl'],
    typical: 1,
    viewer: true,
    mimeTypes: ['model/gltf-binary', 'model/gltf+json', 'model/obj', 'model/stl'],
    newTypes: ['model'],
  },
  // Beta: DjVu and XPS pages, DXF drawings (docs/spec/viewers.md, Fixed-page documents, CAD drawing)
  paged: {
    extensions: ['djvu', 'djv', 'xps', 'oxps'],
    typical: 1,
    viewer: true,
    mimeTypes: [
      'image/vnd.djvu',
      'image/x-djvu',
      'application/vnd.ms-xpsdocument',
      'application/oxps',
    ],
    newTypes: ['paged'],
  },
  cad: {
    extensions: ['dxf'],
    typical: 1,
    viewer: true,
    mimeTypes: ['image/vnd.dxf'],
    newTypes: ['cad'],
  },
  // the 3D editor (docs/spec/scene3d.md): writes GLB, opens the others as new scenes; after
  // the viewer, which stays the first to open a model
  scene3d: {
    extensions: ['glb', 'gltf', 'obj', 'stl'],
    typical: 1,
    openOnly: ['gltf', 'obj', 'stl'],
    mimeTypes: [],
    feature: '3d',
  },
  // what nothing else opens (apps/web/src/unknown-file.ts); no extensions of its own: last on
  // the Other viewers page, where it opens any file picked, and no new link (no newTypes:
  // a blank hex file cannot be made; docs/spec/conversions.md, Unknown files)
  hex: { extensions: [], typical: 0, viewer: true, mimeTypes: [] },
} satisfies Record<EditorKind, KindEntry>

// the "Open with" table: formats more than one editor opens; with its .ts extension, because
// Node reads this file directly (tools/check-web-build/first-open-time.mjs)
export { openWithChoices, type OpenWithChoice } from './open-with-choices.ts'

/** the kinds whose entry has `viewer: true` */
export type ViewerKindOf<R = typeof kindRegistry> = {
  [K in keyof R]: R[K] extends { viewer: true } ? K : never
}[keyof R]
/** the kinds that mount in the shell page (`mount` of `kindBuild`) */
export type PageKindOf<R = typeof kindBuild> = {
  [K in keyof R]: R[K] extends { mount: 'page' } ? K : never
}[keyof R]

/**
 * A Home create card (docs/spec/shell.md, Home): an editor, or an editor opened on a
 * particular blank. `exports` are the formats its editor writes that are not its own
 * editable file (export menus, lossy Save As copies; docs/spec/shell.md, Format bubbles),
 * every other format it opens and writes being a save. `opens` names fewer formats than its
 * editor opens, for a card on a particular blank. `newTypes` are its new links' types
 * (`#/new/<type>`), the first being the card's own link, each with the format it starts
 * in. Its label, action and description are `label_<id>`, `action_<id>` and
 * `description_<id>`; its tile `fileTile(<id>)`.
 */
export interface HomeCardEntry {
  /** `movie` is Video, the design editor on a video: `video` is the Video viewer's kind */
  readonly id: EditorKind | 'web' | 'movie'
  readonly kind: EditorKind
  readonly blank?: DesignBlank
  readonly exports: readonly string[]
  /** exports that share their extension with a save, listed in both (a different writer:
   * the SVG editor's Optimized SVG `.svg` drops the model its Save keeps) */
  readonly alsoSaved?: readonly string[]
  readonly opens?: readonly string[]
  readonly newTypes: readonly (readonly [string, NewFormat?])[]
  readonly feature?: FeatureSwitch
}

/** Home's create cards, in the spec's order. */
export const homeCardRegistry = [
  {
    id: 'docs',
    kind: 'docs',
    exports: ['.pdf', '.html', '.png', '.md', '.txt', '.epub'],
    newTypes: [['doc'], ['docs'], ['docx', 'docx'], ['word', 'docx'], ['document']],
  },
  {
    id: 'sheets',
    kind: 'sheets',
    // the text formats keep the active sheet's values, written as copies (Save As)
    exports: ['.pdf', '.csv', '.tsv', '.html', '.json'],
    newTypes: [
      ['sheet'],
      ['sheets'],
      ['xlsx', 'xlsx'],
      ['csv', 'xlsx'],
      ['xls', 'xlsx'],
      ['excel', 'xlsx'],
      ['spreadsheet'],
    ],
  },
  {
    id: 'slides',
    kind: 'slides',
    exports: [
      '.pdf',
      '.html',
      '.mp4',
      '.png',
      '.jpg',
      '.svg',
      '.webm',
      '.gif',
      '.apng',
      '.webp',
      '.docx',
    ],
    newTypes: [
      ['slides'],
      ['slide'],
      ['pptx', 'pptx'],
      ['ppt', 'pptx'],
      ['powerpoint', 'pptx'],
      ['presentation'],
    ],
  },
  {
    id: 'design',
    kind: 'design',
    // a new design opens A4 portrait (docs/spec/editors/presentation.md, New-document sizes)
    blank: { kind: 'design', width: 794, height: 1123 },
    exports: [
      '.png',
      '.jpg',
      '.pdf',
      '.svg',
      '.html',
      '.pptx',
      '.docx',
      '.mp4',
      '.webm',
      '.gif',
      '.apng',
      '.webp',
    ],
    newTypes: [['design']],
  },
  {
    id: 'web',
    kind: 'design',
    blank: { kind: 'site', width: 1440, height: 1024 },
    // Visio and Publisher files open as a design
    opens: ['.glad'],
    exports: ['.html', '.png', '.pdf', '.jpg', '.svg'],
    newTypes: [['site'], ['app'], ['website'], ['web'], ['mobile']],
  },
  // videos with a timeline and sound (docs/spec/video.md, 2); the Video viewer's link is `player`
  {
    id: 'movie',
    kind: 'design',
    blank: { kind: 'video', width: 1920, height: 1080 },
    opens: ['.glad'],
    exports: ['.mp4', '.webm', '.gif', '.apng', '.webp', '.html', '.png', '.jpg', '.pdf', '.svg'],
    newTypes: [['video'], ['movie'], ['clip']],
    feature: 'video',
  },
  {
    id: 'pdf',
    kind: 'pdf',
    exports: ['.docx', '.pptx', '.xlsx', '.png', '.jpg', '.txt'],
    newTypes: [['pdf']],
  },
  // an icon holds at most 256 px: written as a copy (image-editor.md, ICO out)
  { id: 'image', kind: 'image', exports: ['.ico'], newTypes: [['image'], ['picture'], ['photo']] },
  {
    id: 'svg',
    kind: 'svg',
    // File › Export: PNG, PDF, Optimized SVG, Lottie JSON, dotLottie, video, animated GIF
    // (svg-editor.md); the frame sequence's .zip is a viewer's format, which no card shows
    exports: ['.png', '.pdf', '.svg', '.json', '.lottie', '.mp4', '.webm', '.gif'],
    alsoSaved: ['.svg'],
    newTypes: [['svg'], ['vector'], ['drawing']],
    feature: 'svg',
  },
  {
    id: 'code',
    kind: 'code',
    // Markdown and HTML as a document or a book; Save As's data and subtitle conversions,
    // copies that can lose comments, value types or cue numbers (shell.md, Format bubbles:
    // a format that can lose data is an export). Nothing converts to TSV: an opened .tsv
    // only saves in place
    exports: ['.docx', '.epub', '.json', '.yaml', '.toml', '.xml', '.csv', '.srt', '.vtt'],
    newTypes: [['text'], ['txt'], ['md', 'md'], ['markdown', 'md'], ['code']],
  },
  // every format Music's Export menu writes: Ogg and M4A where the browser has the encoder
  // (docs/spec/music.md, Audio); Music opens no audio file, Audio does. Save writes
  // .gladmusic only: an opened MusicXML, MIDI or ABC file becomes a new song
  {
    id: 'music',
    kind: 'music',
    exports: [
      '.musicxml',
      '.mid',
      '.abc',
      '.mp3',
      '.wav',
      '.ogg',
      '.m4a',
      '.flac',
      '.pdf',
      '.svg',
      '.png',
    ],
    newTypes: [['music'], ['sound'], ['song'], ['score'], ['scores']],
  },
  // every format Audio writes it also opens and saves (docs/spec/audio.md, Formats)
  { id: 'audio', kind: 'audio', exports: [], newTypes: [['audio'], ['wav'], ['recording']] },
  {
    id: 'scene3d',
    kind: 'scene3d',
    // OBJ and STL lose the scene (scene3d.md, Save As and Export); Render image's pictures;
    // Export video's films (scene3d.md, Export video)
    exports: ['.obj', '.stl', '.png', '.jpg', '.webp', '.mp4', '.webm', '.gif'],
    newTypes: [['3d'], ['scene'], ['glb']],
    feature: '3d',
  },
] as const satisfies readonly HomeCardEntry[]

/**
 * Home's page cards (docs/spec/shell.md, Batch convert page): the last create cards, each a
 * link to a page shown in Home's place. Home, its hidden items, the layout's card list
 * (home-layout.ts) and the command palette read this list; nothing else names them. Each has
 * `label_<id>` and `description_<id>`, and its tile is the glyph `icon` (icons.ts).
 * `palette`: the command palette offers it after the New entries.
 */
export const homePageCards = [
  { id: 'viewers', route: '#/viewers', icon: 'eye' },
  { id: 'convert', route: '#/convert', icon: 'convert', palette: true },
] as const satisfies readonly {
  id: string
  route: `#/${string}`
  icon: string
  palette?: true
}[]
/** a page card's id, which is also its route's name */
export type HomePageId = (typeof homePageCards)[number]['id']

export const kindBuild = {
  docs: {
    source: '/apps/docs/src/web/index.ts',
    mount: 'island',
    firstOpenMs: 5560,
    likelyAfterOpen: [
      {
        module:
          /\/apps\/docs\/src\/web\/pdf-export\/|\/packages\/docs-core\/src\/editor\/protected-render\/chart-svg\.ts$|\/apps\/docs\/src\/renderer\/html-export\.ts$/,
        why: 'Print and Export as PDF (`docs-print`); the chart drawing, text files, Save As Markdown and HTML export (`docs-text`)',
      },
      {
        module: /\/packages\/pdf-text\/src\/subset\.ts$/,
        why: 'the font subsetter and its WASM, for Export as PDF',
      },
      {
        module: /\/node_modules\/@noble\/hashes\/sha2\.js$/,
        why: 'SHA-256 for every Save that changes the file (new picture names and drawing ids)',
      },
      {
        module: /\/apps\/docs\/src\/web-svelte\/ContextMenu\.svelte$/,
        why: 'the right-click menu (docs-dialogs.ts), so the first right-click is normally instant; one before the idle fetch loads it on use',
      },
      {
        module: /\/packages\/i18n\/src\/search-rank\.ts$/,
        why: 'the names-first order of the font search (fonts catalog.ts, loadFontRank) and the command search; until it is in, the font search keeps the popularity order',
      },
      {
        module: /\/packages\/ui\/src\/svelte\/Select\.svelte$/,
        why: "the shared Select behind the LazySelect fields of the opening (Find's Go To)",
      },
    ],
    onUseAfterOpen: [
      {
        module:
          /\/apps\/docs\/src\/web-svelte\/(?:Insert|Draw|Design|Layout|References|Review|View|HeaderFooterTools|TableDesign|TableLayout|PictureTab|ShapeFormatTab)\.svelte$/,
        why: 'the ribbon tabs other than Home (Ribbon.svelte)',
      },
      {
        module:
          /\/apps\/docs\/src\/web-svelte\/(?:Shortcuts|InsertDialog|FieldDialog|Zoom|InsertEquation|ImageViewer|FontDialog|ParagraphDialog|TablePropertiesDialog|TableCellsDialog|DefineBulletDialog|DefineNumberFormatDialog|DefineMultilevelDialog|SetNumberingValueDialog|AdjustListIndentsDialog|PromptModal|PagePreview|Print|WordCount|AutoCorrect|Preferences|ProtectDialog|PasteSpecial|StyleDialog|CropDialog|MarginDialog|PaperSizeDialog|ReferencesCaptionDialog|ReferencesSourceDialog)\.svelte$/,
        why: 'the dialogs (docs-dialogs.ts); not the password prompt, which only an encrypted file needs',
      },
      {
        module:
          /\/apps\/docs\/src\/web-svelte\/(?:NavigationPane|CommentsPanel|StylesPane|ComparePanel)\.svelte$/,
        why: 'the side panels except Ask AI, which waits for a provider, and Markdown tools, which wait for a Markdown file',
      },
      {
        module: /\/node_modules\/marked\/lib\/marked\.esm\.js$/,
        why: 'the Markdown parser of a plain-text paste that looks like Markdown (markdown-paste.ts)',
      },
      {
        module: /\/packages\/docs-core\/src\/ai\/tools\.ts$/,
        why: "the agent tools' executors, loaded with an agent's first tool call (agent-surface.ts)",
      },
      {
        module: /\/apps\/docs\/src\/renderer\/ai\/render\.ts$/,
        why: "the agent's render tool, its drawing loaded with the first render (docs-shared-agent.md, Render)",
      },
      {
        module: /\/apps\/docs\/src\/web\/capture-as\.ts$/,
        why: 'Save As in another format (docs-format-entry.md), loaded with its first use',
      },
      {
        module:
          /\/packages\/image-editor\/src\/agent\/picture-search-tool\.ts$|\/apps\/svg\/src\/agent\/asset-tools\.ts$/,
        why: "the agent's picture_search and svg_asset_search, with the library picture or SVG asset an insert_picture names (agent-editors.md, Library pictures and SVG assets in Docs and PDF; library-tools.ts), so a first offline call finds them",
      },
    ],
    workersOnUse: docsWorkers,
  },
  sheets: {
    source: '/apps/sheets/src/web/index.ts',
    mount: 'island',
    firstOpenMs: 15420,
    likelyAfterOpen: [
      { module: /\/apps\/sheets\/src\/web\/save-plan\.ts$/, why: 'every Save' },
      {
        module:
          /\/apps\/sheets\/src\/chrome\/dialogs\/(?:FormatCells|Sort|InsertFunction|GoTo|InsertDeleteCells)Dialog\.svelte/,
        why: 'the Home tab and formula bar dialogs',
      },
      {
        module: /\/apps\/sheets\/src\/chrome\/panels\/FindReplacePanel\.svelte/,
        why: 'Find (Ctrl+F)',
      },
      {
        module:
          /\/packages\/fonts\/src\/FontPicker\.svelte|\/apps\/sheets\/src\/renderer\/gladoffice-fonts\.ts$/,
        why: 'the Home tab font list',
      },
      {
        module:
          /\/apps\/sheets\/src\/(?:web\/print-pages|web\/pdf-fonts|renderer\/print-html|renderer\/print-visuals)\.ts$/,
        why: 'Print and Export as PDF (File menu)',
      },
      ...pdfOutput,
    ],
    onUseAfterOpen: [
      {
        module:
          /\/apps\/sheets\/src\/renderer\/shape-draw\.ts$|\/packages\/ui\/src\/shape-library\.ts$/,
        why: 'Insert > Shapes: the gallery and the draw mode with their preset geometry',
      },
    ],
  },
  // Slides is the artboard editor on a deck (docs/spec/editors.md)
  slides: {
    source: '/apps/web/src/artboard-island.ts',
    mount: 'island',
    firstOpenMs: 6970,
    likelyAfterOpen: [
      {
        module: /\/packages\/artboard\/src\/export\/(?:pdf|rasterize)\.ts$/,
        why: 'Export as PDF or PNG, page thumbnails',
      },
      {
        module: /\/packages\/ui\/src\/svelte\/Select\.svelte$/,
        why: "the shared Select behind the LazySelect fields of the opening (the context toolbar's line kind, icon weight, shape outline and link targets)",
      },
      ...pdfOutput,
      {
        module: /\/packages\/ui\/src\/svelte\/Select\.svelte$/,
        why: "the shared Select behind the LazySelect fields of the opening (the font picker's script filter)",
      },
    ],
    onUseAfterOpen: artboardOnUse,
    workersOnUse: artboardWorkers,
  },
  pdf: {
    source: '/apps/pdf/src/web/index.ts',
    mount: 'island',
    firstOpenMs: 11270,
    likelyAfterOpen: [
      {
        module: /\/packages\/pdf-text\/src\/subset\.ts$|\/packages\/fonts\/src\/index\.ts$/,
        why: 'embeds fonts when a text edit is saved',
      },
      {
        module: /\/apps\/pdf\/src\/engine\/pdfium\/worker-client\.ts$/,
        why: 'the PDFium worker that draws and searches pages, started when the open page is idle',
      },
      {
        module: /\/packages\/ui\/src\/svelte\/Select\.svelte$/,
        why: 'the shared Select behind the LazySelect fields of the opening (the ribbon font size, line width and opacity)',
      },
    ],
    onUseAfterOpen: [
      {
        module:
          /\/packages\/image-editor\/src\/agent\/picture-search-tool\.ts$|\/apps\/svg\/src\/agent\/asset-tools\.ts$/,
        why: "the agent's picture_search and svg_asset_search, with the library picture or SVG asset a pdf_image_insert names (agent-editors.md, Library pictures and SVG assets in Docs and PDF), so a first offline call finds them",
      },
      {
        module: /\/apps\/pdf\/src\/app\/components\/dialogs\/SignDialog\.svelte$/,
        why: 'the Sign and Certify dialog with its Select (shell.md, Selects are our own), out of the first open but there offline',
      },
      {
        module:
          /\/apps\/pdf\/src\/(?:app\/components\/dialogs\/(?:Bates|Batch|Measure|Compare|Crop|HeaderFooter|PageNumbers|Watermark|Background|ToImages|Print)Dialog|app\/components\/dialogs\/PageToolsHost|app\/add-files\/AddFilesDialog|web-svelte\/CjkRegionMenu)\.svelte$/,
        why: 'the dialogs with a Select (shell.md, Selects are our own), out of the first open but there offline',
      },
    ],
  },
  design: {
    source: '/apps/web/src/artboard-island.ts',
    mount: 'island',
    firstOpenMs: 6970,
    likelyAfterOpen: [
      {
        module: /\/packages\/artboard\/src\/export\/(?:pdf|rasterize)\.ts$/,
        why: 'Export as PDF or PNG, page thumbnails',
      },
      {
        module: /\/packages\/ui\/src\/svelte\/Select\.svelte$/,
        why: "the shared Select behind the LazySelect fields of the opening (the context toolbar's line kind, icon weight, shape outline and link targets)",
      },
      ...pdfOutput,
      {
        module: /\/packages\/ui\/src\/svelte\/Select\.svelte$/,
        why: "the shared Select behind the LazySelect fields of the opening (the font picker's script filter)",
      },
    ],
    onUseAfterOpen: [...artboardOnUse, websiteOnUse],
    workersOnUse: artboardWorkers,
  },
  // Code & Text saves plain text, which needs nothing more
  code: {
    source: '/apps/code/src/index.ts',
    mount: 'page',
    firstOpenMs: 1650,
    likelyAfterOpen: [],
  },
  music: {
    source: '/apps/music/src/index.ts',
    mount: 'page',
    firstOpenMs: 2390,
    likelyAfterOpen: [
      {
        module: /\/apps\/music\/src\/score-export\.ts$/,
        why: 'Export the score as PDF or PNG (File menu)',
      },
      {
        module: /\/packages\/ui\/src\/svelte\/Select\.svelte$/,
        why: "the shared Select behind the LazySelect fields of the opening (the toolbar's Count-in, the panel's Tracks, Song and Marks fields)",
      },
      ...pdfOutput,
    ],
    onUseAfterOpen: [
      {
        module: /\/apps\/music\/src\/(hum\/HumRecord|Transpose)\.svelte$/,
        why: 'Record melody (its dialog, capture and analysis, with the Worker its code names; music/hum.md) and the Transpose dialog with Note values (music/editor.md), so a first offline use finds them',
      },
      {
        module: /\/apps\/music\/src\/import-score\.ts$/,
        why: 'Open and Import of MusicXML, MXL, MIDI and ABC with the import Worker its code names, and Export as MusicXML, MIDI and ABC (music/interchange.md), so a first offline import or export finds them',
      },
      {
        module: /\/apps\/music\/src\/agent\/surface\.ts$/,
        why: "the agent surface, which the first agent call or AI press loads (music.md, AI), so a local provider's first offline use finds it",
      },
      {
        module: /\/packages\/music-core\/src\/synth\/voice-check\.ts$/,
        why: 'the check of kept instrument sounds, which opening a song that keeps them loads (music.md, Instrument sounds as data), so a first offline open finds it',
      },
      {
        module: /\/packages\/music-core\/src\/file-package\.ts$/,
        why: 'the reader of a .gladmusic package with samples (format-ops.md, Kept instrument sounds), so a first offline open finds it',
      },
    ],
    workerPartsOnUse: [
      {
        module: /\/packages\/zip-gate\/src\/|\/packages\/platform\/src\/zip-parts\.ts$/,
        why: 'the ZIP checks the import Worker loads with the first compressed MusicXML (.mxl), so a first offline .mxl import finds them',
      },
    ],
    workersOnUse: [
      {
        worker: /(?:^|\/)audio-worker-[^/]+\.js$/,
        why: 'encodes an audio export (MP3, Ogg, M4A, FLAC; music.md, Audio), started by Export',
      },
    ],
  },
  image: {
    source: '/packages/image-editor/src/shell.svelte.ts',
    mount: 'page',
    firstOpenMs: 860,
    likelyAfterOpen: [
      {
        module: /\/packages\/image-editor\/src\/(?:codec|editor\/long-actions)\.ts$/,
        why: 'the decoders and encoders (an opened file, every Save and export) and the long actions the document queue runs (Patch, fills, paste and drop, turns; image-editor.md, Busy and Budgets)',
      },
      {
        // the editor imports the start card and the frame strip on open: the walk reaches
        // Select through them (config/editor-preload.ts follows only dynamic imports a rule matches)
        module:
          /\/packages\/image-editor\/src\/(?:StartCard\.svelte|animation\/strip\.svelte\.ts)$|\/packages\/ui\/src\/svelte\/Select\.svelte$/,
        why: "the shared Select behind the LazySelect fields shown as an image opens (a new image's start card, an animation's frame strip), reached through them",
      },
    ],
  },
  // the SVG editor (svg-editor.md, Shell)
  svg: {
    source: '/apps/svg/src/index.ts',
    mount: 'page',
    firstOpenMs: 1270,
    likelyAfterOpen: svgLikely,
    onUseAfterOpen: svgOnUse,
  },
  // the viewers and Audio (viewers.md, Budgets)
  audio: {
    source: '/apps/audio/src/index.ts',
    mount: 'page',
    // 865 -> 810 ms: bundle regroup, lower-only re-set (measured 796 ms + 3 %, 2026-11-28)
    firstOpenMs: 810,
    likelyAfterOpen: [
      {
        module: /\/apps\/audio\/src\/(?:EffectDialog\.svelte|effect-run\.ts)$/,
        why: 'an effect, its dialog with the runner of its Preview and Apply (`effect-run`)',
      },
      {
        module:
          /\/(?:packages\/audio-core\/src\/(?:tags-file|sound-write)|apps\/audio\/src\/(?:sound-info|encode\/save))\.ts$/,
        why: "a sound file's tag reader, the one Info writer and the save encoder (`sound-tags`): loaded beside an opened file's decoding and by every save or export of a sound (gladaudio.md, One save rule)",
      },
    ],
    workersOnUse: [
      {
        // apps/audio/src/encode/worker.ts; the effect Worker is effect.worker-*.js
        worker: /(?:^|\/)worker-[^/]+\.js$/,
        why: 'the encode Worker (audio.md, Formats), started by the first Save, Export or WebCodecs resample',
      },
    ],
    ownCode: /apps\/audio\/src\/|packages\/audio-core\/src\//,
    firstOpenBrotli: 150 * 1024,
  },
  ebook: {
    source: '/packages/ebook/src/index.ts',
    mount: 'page',
    firstOpenMs: 630,
    ownCode: /packages\/ebook\/src\//,
    firstOpenBrotli: 250 * 1024,
    likelyAfterOpen: [
      {
        // the entry imports the reader (open.svelte.ts) with the book: the walk reaches Select
        // through it (config/editor-preload.ts follows only dynamic imports a rule matches)
        module:
          /\/packages\/ebook\/src\/open\.svelte\.ts$|\/packages\/ui\/src\/svelte\/Select\.svelte$/,
        why: 'the shared Select behind the LazySelect fields of the opening (Appearance › Line spacing), reached through the reader the opened book loads',
      },
    ],
  },
  archive: {
    source: '/packages/viewer-archive/src/index.ts',
    mount: 'page',
    firstOpenMs: 660,
    ownCode: /packages\/viewer-archive\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  font: {
    source: '/packages/viewer-font/src/index.ts',
    mount: 'page',
    firstOpenMs: 670,
    ownCode: /packages\/viewer-font\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  email: {
    source: '/packages/viewer-email/src/index.ts',
    mount: 'page',
    firstOpenMs: 650,
    ownCode: /packages\/viewer-email\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  calendar: {
    source: '/packages/viewer-calendar/src/index.ts',
    mount: 'page',
    firstOpenMs: 680,
    ownCode: /packages\/viewer-calendar\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  notebook: {
    source: '/packages/viewer-notebook/src/index.ts',
    mount: 'page',
    firstOpenMs: 660,
    ownCode: /packages\/viewer-notebook\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  video: {
    source: '/packages/viewer-video/src/index.ts',
    mount: 'page',
    firstOpenMs: 630,
    ownCode: /packages\/viewer-video\/src\//,
    firstOpenBrotli: 60 * 1024,
    likelyAfterOpen: [
      {
        // the entry imports the viewer (viewer.svelte.ts) with the video: the walk reaches Select
        // through it (config/editor-preload.ts follows only dynamic imports a rule matches)
        module:
          /\/packages\/viewer-video\/src\/viewer\.svelte\.ts$|\/packages\/ui\/src\/svelte\/Select\.svelte$/,
        why: 'the shared Select behind the LazySelect fields of the opening (Speed), reached through the viewer the opened video loads',
      },
    ],
  },
  // three.js and foliate-js count with the model viewer and the e-book viewer
  model: {
    source: '/packages/viewer-model/src/index.ts',
    mount: 'page',
    firstOpenMs: 630,
    ownCode: /packages\/viewer-model\/src\//,
    firstOpenBrotli: 250 * 1024,
  },
  // the Beta viewers (viewers.md, Budgets): DjVu & XPS with the DjVu decoder, CAD drawing
  paged: {
    source: '/packages/viewer-paged/src/index.ts',
    mount: 'page',
    firstOpenMs: 630,
    ownCode: /packages\/viewer-paged\/src\/|packages\/djvu\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  cad: {
    source: '/packages/viewer-cad/src/index.ts',
    mount: 'page',
    firstOpenMs: 630,
    ownCode: /packages\/viewer-cad\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  // the 3D editor (scene3d.md, Budgets): code 189.8 KiB on 2026-11-12; no time budget yet
  scene3d: {
    source: '/apps/scene3d/src/index.ts',
    mount: 'page',
    likelyAfterOpen: [
      {
        module: /\/packages\/ui\/src\/svelte\/Select\.svelte$/,
        why: 'the shared Select behind the LazySelect fields of the opening (Properties: camera kind)',
      },
    ],
    ownCode:
      /apps\/scene3d\/src\/|packages\/scene3d-core\/src\/(?:doc|recipe|render|anim|agent|mesh)\/|packages\/model-library\/|node_modules\/three-(?:bvh-csg|mesh-bvh)\//,
    firstOpenBrotli: 200 * 1024,
  },
  // the hex viewer (conversions.md, Budgets)
  hex: {
    source: '/packages/viewer-hex/src/index.ts',
    mount: 'page',
    firstOpenMs: 650,
    ownCode: /packages\/viewer-hex\/src\//,
    firstOpenBrotli: 20 * 1024,
  },
} satisfies Record<EditorKind, KindBuild>

/** the kinds a build has: without those whose switch is off (architecture.md, Feature switches) */
export const kindsWith = (on: Record<Exclude<FeatureSwitch, 'video'>, boolean>): EditorKind[] =>
  (Object.keys(kindRegistry) as EditorKind[]).filter((kind) => {
    const { feature } = (kindRegistry as Record<EditorKind, KindEntry>)[kind]
    return !feature || on[feature]
  })
