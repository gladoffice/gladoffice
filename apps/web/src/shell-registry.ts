// SPDX-License-Identifier: Apache-2.0
/**
 * The shell registry (docs/spec/architecture.md, Shell registry): every document kind and
 * every Home create card as data. The shell, the build (config/build-env.ts,
 * config/editor-preload.ts) and the build check (tools/check-web-build.mjs, plain Node) read
 * this file, so it holds data only and imports nothing but types. Editor loaders stay in
 * page-editors.ts and editor-runtime.ts, whose `import()`s must be literal.
 */
import type { EditorKind } from '@gladoffice/platform'
import type { FeatureSwitch } from '@gladoffice/platform/features'

export type { FeatureSwitch }
// the build view of a kind and the rules several kinds share: kind-build-rules.ts (with its .ts
// extension, because Node reads this file directly)
import {
  artboardLikely,
  artboardOnUse,
  artboardWorkerParts,
  artboardWorkers,
  audioLikely,
  audioOnUse,
  audioWorkerParts,
  colorField,
  docsLikely,
  docsOnUse,
  docsWorkerParts,
  docsWorkers,
  archiveOnUse,
  cadOnUse,
  cadWorkerParts,
  calendarOnUse,
  ebookLikely,
  ebookOnUse,
  emailOnUse,
  fontOnUse,
  hexOnUse,
  modelOnUse,
  notebookOnUse,
  officeLastSteps,
  pagedOnUse,
  pagedWorkerParts,
  imageLikely,
  laterSounds,
  imageOnUse,
  imageWorkerParts,
  lazySelect,
  libraryAgentTools,
  pdfOutput,
  sheetsLikely,
  shortcutListOnUse,
  codeDiffOnUse,
  codeEditsOnUse,
  subtitlesOnUse,
  codeMarkdownOnUse,
  codeSaveOnUse,
  svgLikely,
  svgOnUse,
  talkOnUse,
  videoLikely,
  videoOnUse,
  websiteOnUse,
  type KindBuild,
} from './kind-build-rules.ts'
export type { AfterOpenRule, KindBuild, WorkerOnUseRule } from './kind-build-rules.ts'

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
  /** a viewer that changes its file in place, so its tab saves as an editor's does */
  editsFile?: true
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
   * every viewer is on the Other viewers/editors page, with or without them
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
  // pptm keeps its macros and ppsx stays a show when saved; potm and ppsm open as a new
  // pptm (templates.ts)
  // ppt and odp open through the office converter (docs/spec/editors.md)
  // a new deck is a design document and saves as .glad (docs/spec/editors.md)
  // Apple Keynote opens through the office converter as a new .pptx copy
  // (docs/spec/viewers.md, More formats)
  slides: {
    extensions: ['pptx', 'pptm', 'ppsx', 'ppt', 'potx', 'potm', 'ppsm', 'odp', 'key'],
    typical: 1,
    saves: 'glad',
    openOnly: ['potx', 'potm', 'ppsm', 'key'],
    mimeTypes: [
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.ms-powerpoint.presentation.macroenabled.12',
      'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
      'application/vnd.openxmlformats-officedocument.presentationml.template',
      'application/vnd.ms-powerpoint.slideshow.macroenabled.12',
      'application/vnd.ms-powerpoint.template.macroenabled.12',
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
    extensions: ['musicxml', 'gladmusic', 'mid', 'midi', 'mxl', 'mscz', 'mscx', 'abc'],
    typical: 3,
    // .midi is .mid under another name: it saves back as .midi (docs/spec/music.md); .mscx is
    // the score inside a .mscz
    aliases: ['midi', 'mscx'],
    // a compressed MusicXML opens as a new score; Export writes plain .musicxml, never .mxl.
    // MuseScore files are only read
    openOnly: ['mxl', 'mscz', 'mscx'],
    // File › Import reads MusicXML saved as .xml (owner decision, 2026-11-25); the shell
    // opens .xml in Code & Text
    imports: ['xml'],
    mimeTypes: [
      'application/vnd.gladoffice.music+json',
      'application/vnd.recordare.musicxml+xml',
      'application/vnd.recordare.musicxml',
      'application/x-musescore',
      'application/x-musescore+xml',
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
      'gladimage',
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
      'application/vnd.gladoffice.image+zip',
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
    // an .ai opens as new drawings, saved as .svg (svg-editor.md, Import of .ai and PDF)
    extensions: ['svg', 'ai'],
    typical: 1,
    openOnly: ['ai'],
    // File › Import Lottie… (and a drop) reads Lottie JSON and dotLottie as a new drawing
    // (svg-editor.md, dotLottie); `.json` stays Code & Text's and Sheets' to route
    imports: ['lottie', 'json'],
    mimeTypes: ['image/svg+xml'],
    feature: 'svg',
  },
  // sound files (docs/spec/audio.md, Formats): a new one saves as WAV; AAC is decoded by
  // the browser but not written back, Opus is (the Ogg Opus type); .gladaudio is the
  // editor's own project, a file or a folder (docs/format/gladaudio.md), .gladsound a
  // synthesized sound (docs/format/gladsound.md)
  audio: {
    extensions: ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'aac', 'opus', 'gladaudio', 'gladsound'],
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
      'application/vnd.gladoffice.sound+json',
    ],
  },
  // subtitle files (docs/spec/subtitles.md); Code & Text opens .srt and .vtt too
  subtitles: {
    extensions: ['srt', 'vtt', 'ass', 'ssa', 'sbv', 'ttml', 'dfxp', 'lrc'],
    typical: 3,
    aliases: ['dfxp'],
    mimeTypes: ['application/x-subrip', 'text/vtt', 'text/x-ssa', 'application/ttml+xml'],
  },
  // the viewers (docs/spec/viewers.md, Kinds), never on a Home card, in the Other viewers/editors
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
  // the Other viewers/editors page, where it opens any file picked, and no new link (no newTypes:
  // a blank hex file cannot be made; docs/spec/conversions.md, Unknown files)
  hex: { extensions: [], typical: 0, viewer: true, editsFile: true, mimeTypes: [] },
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

// Home's cards, in a module of their own for the same reason
export {
  homeCardRegistry,
  homePageCards,
  type HomeCardEntry,
  type HomePageId,
  type NewFormat,
  type PageId,
} from './home-cards.ts'

export const kindBuild = {
  docs: {
    source: '/apps/docs/src/web/index.ts',
    mount: 'island',
    firstOpenMs: 5560,
    likelyAfterOpen: docsLikely,
    onUseAfterOpen: docsOnUse,
    workersOnUse: docsWorkers,
    workerPartsOnUse: docsWorkerParts,
  },
  sheets: {
    source: '/apps/sheets/src/web/index.ts',
    mount: 'island',
    firstOpenMs: 15360,
    likelyAfterOpen: sheetsLikely,
    onUseAfterOpen: [
      {
        module:
          /\/apps\/sheets\/src\/renderer\/(?:shape-draw|touch-scroll)\.ts$|\/packages\/ui\/src\/shape-library\.ts$/,
        why: 'Insert > Shapes: the gallery and draw mode with their geometry; a finger on the grid',
      },
      officeLastSteps,
      colorField,
    ],
  },
  // Slides is the artboard editor on a deck (docs/spec/editors.md)
  slides: {
    source: '/apps/web/src/artboard-island.ts',
    mount: 'island',
    firstOpenMs: 5690,
    likelyAfterOpen: artboardLikely,
    onUseAfterOpen: [...artboardOnUse, talkOnUse],
    workersOnUse: artboardWorkers,
    workerPartsOnUse: [...artboardWorkerParts, laterSounds],
  },
  pdf: {
    source: '/apps/pdf/src/web/index.ts',
    mount: 'island',
    firstOpenMs: 11160,
    likelyAfterOpen: [
      {
        module: /\/packages\/pdf-text\/src\/subset\.ts$|\/packages\/fonts\/src\/index\.ts$/,
        why: 'embeds fonts when a text edit is saved',
      },
      {
        module: /\/apps\/pdf\/src\/engine\/pdf(?:ium\/worker-client|doc\/finish-off-page)\.ts$/,
        why: 'the PDFium worker that draws and searches pages, started when the open page is idle, and the one that finishes the saves of larger files',
      },
      lazySelect('the ribbon font size, line width and opacity'),
    ],
    onUseAfterOpen: [
      libraryAgentTools,
      {
        module:
          /\/apps\/pdf\/src\/(?:app\/components\/dialogs\/SignDialog\.svelte|engine\/pdfium\/missing-text\.ts)$|\/packages\/pdf-text\/src\/shaping\.ts$/,
        why: 'the Sign and Certify dialog with its Select (shell.md, Selects are our own) and the text a field’s font lacks (editors/pdf.md, Text in any script), out of the first open but there offline',
      },
      {
        module:
          /\/apps\/pdf\/src\/engine\/(?:sign\/index|forms\/scriptRunner|pdfdoc\/clean-copy)\.ts$/,
        why: 'signing and the check of signatures with node-forge, the scripts of a form with their Worker, and the copy without hidden data, which most files never use, out of the first open but there offline',
      },
      {
        module:
          /\/apps\/pdf\/src\/(?:app\/components\/dialogs\/(?:Bates|Batch|Measure|Compare|Crop|HeaderFooter|PageNumbers|Watermark|Background|ToImages|Print|HiddenData)Dialog|app\/components\/dialogs\/PageToolsHost|app\/add-files\/AddFilesDialog|web-svelte\/CjkRegionMenu)\.svelte$/,
        why: 'the dialogs with a Select (shell.md, Selects are our own), out of the first open but there offline',
      },
      colorField,
    ],
    workerPartsOnUse: [
      {
        module:
          /\/apps\/pdf\/src\/(?:app\/document\/operations|engine\/(?:pdfdoc\/(?:page-tools-redaction|clean-copy)|pdfium\/decorate))\.ts$/,
        why: 'the operations the PDFium worker does, redactions, the clean copy and watermarks among them, so a first offline one finds them',
      },
    ],
  },
  design: {
    source: '/apps/web/src/artboard-island.ts',
    mount: 'island',
    firstOpenMs: 5690,
    likelyAfterOpen: artboardLikely,
    onUseAfterOpen: [...artboardOnUse, websiteOnUse],
    workersOnUse: artboardWorkers,
    workerPartsOnUse: artboardWorkerParts,
  },
  code: {
    source: '/apps/code/src/index.ts',
    mount: 'page',
    firstOpenMs: 1650,
    likelyAfterOpen: [],
    onUseAfterOpen: [
      shortcutListOnUse,
      codeDiffOnUse,
      codeEditsOnUse,
      codeSaveOnUse,
      codeMarkdownOnUse,
    ],
  },
  music: {
    source: '/apps/music/src/index.ts',
    mount: 'page',
    // owner decision 2026-12-19, the bundled UI fonts: 2390 → 2392 ms for the tokens' longer
    // --font-ui and the new --font-mono (+55 B Brotli in the shared tokens CSS; 2391 ms measured)
    firstOpenMs: 2370,
    likelyAfterOpen: [
      {
        module: /\/apps\/music\/src\/score-export\.ts$/,
        why: 'Export the score as PDF or PNG (File menu)',
      },
      {
        module:
          /\/apps\/music\/src\/(ChordEditor|BarMenu|DrumGrid|IssueList|MarksPanel|MasterPanel)\.svelte$/,
        why: 'the chord editor, the bar menu, the problems list and the Marks and Master tabs (music/editor.md), which the editor loads as soon as it is open',
      },
      lazySelect("the toolbar's Count-in, the panel's Tracks, Song and Marks fields"),
      ...pdfOutput,
    ],
    onUseAfterOpen: [
      {
        module:
          /\/apps\/music\/src\/(hum\/HumRecord|roll\/PianoRoll|Transpose|StemsDialog|reference\/ReferenceStrip)\.svelte$/,
        why: "Record melody (its dialog, capture and analysis, with the Worker its code names; music/hum.md), the piano roll and Transpose dialog with Note values (music/editor.md), the dialog and ZIP of Export › Stems (music/interchange.md) and the reference recording's strip (music/reference.md), so a first offline use finds them",
      },
      {
        module: /\/apps\/music\/src\/MidiInput\.svelte$/,
        why: 'MIDI keyboard entry and recording on first use (music/editor.md)',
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
        module: /\/packages\/music-core\/src\/wav\.ts$/,
        why: 'the WAV writer, which Export as WAV loads (music/synthesizer.md, Synthesizer), so a first offline WAV export finds it',
      },
      {
        module: /\/apps\/music\/src\/audio-encode\.ts$/,
        why: 'the compressed audio encoder that starts the audio-export Worker, which Export as MP3, Ogg, M4A or FLAC loads (music/interchange.md), so a first offline audio export finds it',
      },
      {
        module: /\/packages\/music-core\/src\/file-package\.ts$/,
        why: 'the reader of a .gladmusic package with samples (format-ops.md, Kept instrument sounds), so a first offline open finds it',
      },
    ],
    workerPartsOnUse: [
      {
        module:
          /\/packages\/zip-gate\/src\/|\/packages\/platform\/src\/zip-parts\.ts$|\/packages\/music-core\/src\/(?:interchange\/mscx|synth\/voice-check)\.ts$/,
        why: 'the ZIP checks the import Worker loads with the first compressed score (.mxl, .mscz), the reader of MuseScore files and the check of a long score that keeps its voices, so a first offline import finds them',
      },
      {
        module:
          /\/packages\/music-core\/src\/(?:flac|synth\/stems)\.ts$|\/packages\/audio-core\/src\/encoders\/(?:encode|mp3)\.ts$/,
        why: 'the FLAC and MP3 encoders the audio-export Worker loads with the first export of its format, and the renderer of one track alone the render Worker loads with the first Export › Stems (music/interchange.md), so a first offline export finds them',
      },
      {
        module: /\/packages\/music-core\/src\/sing\/singing\.ts$/,
        why: "the robot singer, which the render Worker loads with the first score that has one (music/singer.md), so it sings offline but for the words' dictionaries",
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
    firstOpenMs: 866, // 860 → 866 on build 35: blend-mode LazySelect, its CSS, caret (pictures.mjs)
    likelyAfterOpen: imageLikely,
    onUseAfterOpen: imageOnUse,
    workerPartsOnUse: imageWorkerParts,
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
    likelyAfterOpen: audioLikely,
    onUseAfterOpen: [shortcutListOnUse, ...audioOnUse],
    workerPartsOnUse: audioWorkerParts,
    workersOnUse: [
      {
        // apps/audio/src/encode/worker.ts; the effect Worker is effect.worker-*.js
        worker: /(?:^|\/)worker-[^/]+\.js$/,
        why: 'the encode Worker (audio.md, Formats), started by the first Save, Export or WebCodecs resample',
      },
      {
        worker: /(?:^|\/)preview-worker-[^/]+\.js$/,
        why: "the library player's Worker, which renders a score track (audio.md, Score tracks)",
      },
    ],
    ownCode: /apps\/audio\/src\/|packages\/audio-core\/src\//,
    firstOpenBrotli: 150 * 1024,
  },
  // the Subtitle editor (subtitles.md, 9)
  subtitles: {
    source: '/apps/subtitles/src/index.ts',
    mount: 'page',
    // 758 ms measured + 3: Svelte 5.64's runtime is 1,000 B Brotli larger than 5.61's (quality.md)
    firstOpenMs: 761,
    likelyAfterOpen: [lazySelect('the encoding a file is read again in')],
    onUseAfterOpen: [shortcutListOnUse, ...subtitlesOnUse],
    ownCode: /apps\/subtitles\/src\/|packages\/subtitles-core\/src\//,
    firstOpenBrotli: 40 * 1024,
  },
  ebook: {
    source: '/packages/ebook/src/index.ts',
    mount: 'page',
    firstOpenMs: 600,
    likelyAfterOpen: ebookLikely,
    onUseAfterOpen: ebookOnUse,
    ownCode: /packages\/ebook\/src\//,
    firstOpenBrotli: 250 * 1024,
  },
  archive: {
    source: '/packages/viewer-archive/src/index.ts',
    mount: 'page',
    firstOpenMs: 630,
    onUseAfterOpen: archiveOnUse,
    ownCode: /packages\/viewer-archive\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  font: {
    source: '/packages/viewer-font/src/index.ts',
    mount: 'page',
    firstOpenMs: 650,
    onUseAfterOpen: fontOnUse,
    ownCode: /packages\/viewer-font\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  email: {
    source: '/packages/viewer-email/src/index.ts',
    mount: 'page',
    firstOpenMs: 630,
    onUseAfterOpen: emailOnUse,
    ownCode: /packages\/viewer-email\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  calendar: {
    source: '/packages/viewer-calendar/src/index.ts',
    mount: 'page',
    // 674 ms measured + 3: Svelte 5.64's runtime, as for subtitles
    firstOpenMs: 677,
    onUseAfterOpen: calendarOnUse,
    ownCode: /packages\/viewer-calendar\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  notebook: {
    source: '/packages/viewer-notebook/src/index.ts',
    mount: 'page',
    firstOpenMs: 630,
    onUseAfterOpen: notebookOnUse,
    ownCode: /packages\/viewer-notebook\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  video: {
    source: '/packages/viewer-video/src/index.ts',
    mount: 'page',
    firstOpenMs: 600,
    likelyAfterOpen: videoLikely,
    onUseAfterOpen: videoOnUse,
    ownCode: /packages\/viewer-video\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  // three.js and foliate-js count with the model viewer and the e-book viewer
  model: {
    source: '/packages/viewer-model/src/index.ts',
    mount: 'page',
    firstOpenMs: 600,
    onUseAfterOpen: modelOnUse,
    ownCode: /packages\/viewer-model\/src\//,
    firstOpenBrotli: 250 * 1024,
  },
  // the Beta viewers (viewers.md, Budgets): DjVu & XPS with the DjVu decoder, CAD drawing
  paged: {
    source: '/packages/viewer-paged/src/index.ts',
    mount: 'page',
    firstOpenMs: 600,
    onUseAfterOpen: pagedOnUse,
    workerPartsOnUse: pagedWorkerParts,
    ownCode: /packages\/viewer-paged\/src\/|packages\/djvu\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  cad: {
    source: '/packages/viewer-cad/src/index.ts',
    mount: 'page',
    firstOpenMs: 600,
    onUseAfterOpen: cadOnUse,
    workerPartsOnUse: cadWorkerParts,
    ownCode: /packages\/viewer-cad\/src\//,
    firstOpenBrotli: 60 * 1024,
  },
  // the 3D editor (scene3d.md, Budgets): code 189.8 KiB on 2026-11-12; no time budget yet
  scene3d: {
    source: '/apps/scene3d/src/index.ts',
    mount: 'page',
    likelyAfterOpen: [lazySelect('Properties: camera kind')],
    onUseAfterOpen: [colorField],
    ownCode:
      /apps\/scene3d\/src\/|packages\/scene3d-core\/src\/(?:doc|recipe|render|anim|agent|mesh)\/|packages\/model-library\/|node_modules\/three-(?:bvh-csg|mesh-bvh)\//,
    firstOpenBrotli: 200 * 1024,
  },
  // the hex viewer (conversions.md, Budgets)
  hex: {
    source: '/packages/viewer-hex/src/index.ts',
    mount: 'page',
    firstOpenMs: 620,
    onUseAfterOpen: hexOnUse,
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
