// SPDX-License-Identifier: Apache-2.0
/**
 * The build's view of a kind (`KindBuild`) and the rules several kinds share, split out of the
 * shell registry (shell-registry.ts re-exports the types; docs/spec/architecture.md, Shell
 * registry). Data and types only: Node reads it directly with the registry
 * (tools/check-web-build/first-open-time.mjs).
 */

/** What the build and its check need of a kind (quality.md, Budgets); the shell never reads it. */
export interface KindBuild {
  /**
   * its entry module from the repository root, whose chunk is its editor (`editorSources`,
   * config/build-env.ts): islands load from apps/<kind>/src/web/index.ts, page editors from
   * their package entry
   */
  source: string
  /** `island`: an editor frame (editor-runtime.ts); `page`: in the shell page (page-editors.ts) */
  mount: 'island' | 'page'
  /**
   * its first open's modelled time in ms on the reference profile (quality.md, Budgets,
   * First-open time; `editor-preload.json` → `opening`, the editor's own files after the
   * shell and the editor bootstrap). Set on 2026-11-21 at the batch36 build's value plus
   * 3 %, rounded down to 10 ms, and lowered (never raised) the same way on 2026-11-28 (bundle
   * regroup: Docs, Slides, Design, Audio); an editor over is trimmed or deferred, never budgeted in. Unset for a kind no build has measured yet (the 3D editor,
   * off in every Alpha build): its first build with it on fails until it is set.
   */
  firstOpenMs?: number
  /** a viewer's, Audio's or the 3D editor's own code (viewers.md and audio.md, Budgets) */
  ownCode?: RegExp
  /** first-open code of that own code, Brotli (viewers.md, Budgets) */
  firstOpenBrotli?: number
  /**
   * What an opened editor fetches while idle once it has loaded (docs/spec/shell.md, No editor
   * before the first open): the lazy parts it is very likely to need soon, each a module path
   * with its reason. Rare or heavy parts (OCR, the office converter, AI, other languages, rare
   * dialogs) load on first use. A matching chunk brings its static imports; its own lazy
   * imports count only when they match too. Written to `editor-preload.json` → `likely`
   * (config/editor-preload.ts), in this file's order of kinds.
   */
  likelyAfterOpen?: AfterOpenRule[]
  /**
   * What an open editor loads on first use, never at its opening, and very likely soon: the
   * idle preload fetches it first for the editors of open tabs, on an unmetered connection
   * only (docs/spec/shell.md, Idle preload of the main editors). Same form as above. Written to
   * `editor-preload.json` → `onUse`.
   */
  onUseAfterOpen?: AfterOpenRule[]
  /**
   * Worker scripts that code of its opening names but starts only on use (a worker script
   * is an emitted file, put on every list whose code names it, config/editor-preload.ts):
   * kept in its offline list and its on-use parts, never in its opening (docs/spec/shell.md,
   * Idle preload of the main editors). Each a pattern of the worker's file name, with why.
   */
  workersOnUse?: WorkerOnUseRule[]
  /**
   * A worker's own lazy parts, emitted files that only the worker's code names: those of a
   * worker in its offline list holding a module that matches, with their imports, are kept in
   * its offline list and its on-use parts. Other lazy parts of its workers stay out (Music's
   * synthesizer instruments are 75 files; docs/spec/shell.md, Idle preload of the main editors).
   */
  workerPartsOnUse?: AfterOpenRule[]
}

/** a worker script an editor starts on use: the pattern of its file name, and why */
export interface WorkerOnUseRule {
  worker: RegExp
  why: string
}

/** a lazy part an opened editor fetches while idle: the module path that marks it, and why */
export interface AfterOpenRule {
  module: RegExp
  why: string
}

/**
 * the file workers of the artboard editor and Docs (`workersOnUse`): their openings name them,
 * but each starts on use, with a .pptx save or open, a .glad open or save, a .docx save
 * (docs/spec/quality.md, Long actions › Saves and opens off the page)
 */
export const artboardWorkers: WorkerOnUseRule[] = [
  { worker: /(?:^|\/)pptxSave\.worker-[^/]+\.js$/, why: 'saves a deck onto its .pptx' },
  { worker: /(?:^|\/)pptxImport\.worker-[^/]+\.js$/, why: 'opens a .pptx' },
  {
    worker: /(?:^|\/)glad\.worker-[^/]+\.js$/,
    why: 'reads and writes a .glad file, zips and repairs exports',
  },
]
/** what the workers that open a .docx or a .pptx load for a TIFF picture */
const tiffDecoder: AfterOpenRule = {
  module: /\/packages\/docx-engine\/src\/tiff\.ts$/,
  why: 'the TIFF decoder, without which a file with such a picture does not open (docx-engine parse.ts, import-jobs.ts), so one opens for the first time offline',
}

/** the lazy parts of the .glad and the .pptx workers (`workerPartsOnUse`) */
export const artboardWorkerParts: AfterOpenRule[] = [
  {
    module: /\/packages\/ooxml-repair\/src\//,
    why: 'the Office repair and the document properties of every .pptx save (glad-jobs.ts), so a first offline save finds them',
  },
  {
    module: /\/packages\/pptx-artboard\/src\/model3d(?:-element)?\.ts$/,
    why: 'the 3D models of a .pptx, its import and its save (save-elements.ts, export.ts), so a first offline save finds them',
  },
  tiffDecoder,
]
export const docsWorkers: WorkerOnUseRule[] = [
  { worker: /(?:^|\/)docx-build\.worker-[^/]+\.js$/, why: 'builds the .docx of a Save' },
  {
    worker: /(?:^|\/)(?:markup-worker|marked\.esm)-[^/]+\.js$/,
    why: 'reads the Markdown or HTML of a paste, an opened or an inserted file',
  },
]

/** the readers the .docx engine loads for a document that needs them, in a worker or the page */
const docxReaders: AfterOpenRule = {
  module: /\/packages\/docx-engine\/src\/(?:mtef|glad\/diagram-parts)\.ts$/,
  why: 'the MathType equations and the SmartArt of a .docx that has them, on its open and its save (docx-engine parse.ts, patch.ts), so one opens and saves the same the first time offline',
}

/** the lazy parts of the .docx build worker and of the Markdown worker (`workerPartsOnUse`) */
export const docsWorkerParts: AfterOpenRule[] = [
  {
    module: /\/packages\/markdown-docx\/src\/(?:editor|math-tokens)\.ts$/,
    why: 'the editor that reads a Markdown file and the formulas of a Markdown paste (markup-jobs.ts), so "Edit as a document" opens one for the first time offline',
  },
  {
    module: /\/packages\/docs-core\/src\/editor\/convert\/field-check\.ts$/,
    why: 'the field check the .docx build loads with every Save and recovery copy (docx-build-jobs.ts), so a new document made offline keeps its recovery copy',
  },
  {
    module: /\/packages\/ooxml-repair\/src\//,
    why: 'the OOXML repair and document-info writer the save worker imports on every Save (docx-build-jobs.ts), so a first offline save finds them',
  },
  {
    // the worker's own copy, not the page's: the page's sha2 chunk is a different file
    module: /\/node_modules\/@noble\/hashes\/sha2\.js$/,
    why: "the SHA-256 the .docx build loads with every Save for paragraph ids and new picture names (docx-engine's src/glad/sha256-hex.ts), so a first offline save finds it",
  },
  {
    module: /\/packages\/docs-core\/src\/(?:chart-part-patches|docx-data-binding(?:-write)?)\.ts$/,
    why: 'the chart patches and data bindings the .docx build loads for a document with an edited chart or bound content controls (docx-build-jobs.ts), so a first offline save of one finds them',
  },
  {
    // the passes alone: the 3D code chunk (`model3d/lazy`) would bring three.js, as a
    // worker's kept part brings its lazy imports too
    module: /\/packages\/docs-core\/src\/model3d\/docx\.ts$/,
    why: "the 3D pictures' save pass the .docx build loads for a document with a 3D picture (model3d-open.ts), so a first offline save of one finds it",
  },
  docxReaders,
  tiffDecoder,
]

/** the shared colour field, which Image's tool rail loads after the first open (`likelyAfterOpen`) */
const colorWells: AfterOpenRule = {
  module: /\/packages\/ui\/src\/svelte\/ColorDropdown\.svelte$/,
  why: "the tool rail's foreground and background colour fields",
}

/** the shared colour field's palette and More Colors square, loaded on its first open */
export const colorField: AfterOpenRule = {
  module:
    /\/packages\/ui\/src\/(?:svelte\/(?:ColorPicker|MoreColors|MoreColorsPanel)\.svelte|strings-color-picker\.ts)$/,
  why: "the colour field's palette, its More Colors row and square, loaded on first use",
}

export const libraryAgentTools: AfterOpenRule = {
  module:
    /\/packages\/image-editor\/src\/agent\/picture-search-tool\.ts$|\/apps\/svg\/src\/agent\/asset-tools\.ts$/,
  why: "the agent's picture_search and svg_asset_search, with the library picture or SVG asset an insert names (agent-editors.md, Library pictures and SVG assets in Docs and PDF; library-tools.ts), so a first offline call finds them",
}

/** embedded fonts, in the save of Docs, Slides and Design (`onUseAfterOpen`; font-embedding.md) */
const fontEmbedding: AfterOpenRule = {
  module:
    /\/packages\/fonts\/src\/embed\/index\.ts$|\/apps\/docs\/src\/renderer\/font-embed-save\.ts$|\/packages\/artboard\/src\/(?:fonts\/embedding|pptx\/embed-fonts)\.ts$/,
  why: "what every Save and recovery copy of a document with embedded fonts loads, which fails without it (Save As' Embed fonts row, the shell's, stays hidden without its own code)",
}

/** the page's last steps of an Office save (`onUseAfterOpen`; document-info.md, conversions.md) */
export const officeLastSteps: AfterOpenRule = {
  module: /\/packages\/ooxml-repair\/src\/(?:doc-info-write|index)\.ts$/,
  why: 'the document properties of a workbook that has some, and the macros a .pptx or .xlsx leaves out: a save fails without them; for a deck also where the .glad worker cannot run',
}

/**
 * the later built-in sounds (`onUseAfterOpen`, and `workerPartsOnUse` of the .pptx save worker,
 * which renders a deck's sounds into the file; sound-effects.md, Loading): recipes by group
 */
export const laterSounds: AfterOpenRule = {
  module: /\/packages\/music-core\/src\/sfx\/sfx2\/[\w-]+\.ts$/,
  why: 'the built-in sounds past the first 101, so one plays, and a document with one exports, offline',
}

/**
 * the artboard editor's parts that load when first shown (`onUseAfterOpen`;
 * docs/spec/editors/design.md, First open; packages/artboard/src/components/lazy-parts.ts)
 */
export const artboardOnUse: AfterOpenRule[] = [
  {
    module:
      /\/packages\/artboard\/src\/components\/(?:dialogs\/(?:Export|HeaderFooter|CustomShows|Zoom|Equation|RemoveBackground|Resize|BulkCreate|Translate|Shortcuts|Choice)Dialog|dialogs\/(?:RecordingBar|CommandPalette|PresentMode|WebPresent|PresenterView)|print\/PrintDialog|canvas\/(?:SlideSorter|OutlineView|FoldLayer|AgentVeil)|toolbar\/(?:ChartDataDialog|ChartControls|LineControls|SmartArtControls|ShowMenu)|panels\/(?:(?:Design|Elements|Text|Uploads|Draw|Layers|Comments|Animate)Panel|SegmentNotes)|library\/TemplateLibrary|canvas\/(?:MasterViewBar|PenChip)|find\/FindBar|pickers\/ColorPicker)\.svelte$|\/packages\/ui\/src\/wheel-zoom\.ts$/,
    why: 'the dialogs, the show, the sorter and outline views, the side panels, the template library, the mode bars except Annotate for AI, the fold guides of a leaflet, the veil while the AI edits, the notes of the segments of a timeline, the controls of a selected chart, line or diagram, the colour picker and the wheel pager',
  },
  {
    module: /\/packages\/artboard\/src\/(?:export\/(?:glad-package|pptx-pages)|pptx\/copy)\.ts$/,
    why: "the .glad worker every .glad and .pptx save goes through, the one slide size of every export to PowerPoint, and what opens a translated deck's copy, which an AI on this computer can write offline",
  },
  {
    module: /\/packages\/artboard\/src\/export\/(?:living-pptx|picture-metadata)\.ts$/,
    why: 'what every PowerPoint save and export loads, which fail without it: it cuts the camera data of photos and makes a Living Photo a clip',
  },
  {
    // not `space/webgl` and `model/live`, which bring three.js
    module:
      /\/packages\/artboard\/src\/(?:fly-through\/(?:load|slide-faces|(?:strip|model|road|space|canvas|fixed)\/index|(?:strip|road)\/themes|model\/(?:layer|refresh|poster)|canvas\/(?:art|paint)|layers\/(?:part|hook))|lightfield\/draw)\.ts$/,
    why: 'what draws a fly-through and its stills, 58 KB, without which a deck with one cannot be exported to PowerPoint (fly-through.md, 7)',
  },
  {
    module: /\/packages\/pptx-artboard\/src\/preset-player\.ts$/,
    why: "what plays PowerPoint's own animation presets in a show, which plays the nearest without it",
  },
  laterSounds,
  officeLastSteps,
  fontEmbedding,
  colorField,
]

/** Slides' recorded talk in a .pptx (`onUseAfterOpen`; editors/design-slide-tools.md, PowerPoint) */
export const talkOnUse: AfterOpenRule = {
  module: /\/packages\/artboard\/src\/talk\/narration\.ts$/,
  why: "what writes a deck's recorded talk as PowerPoint's narration, without which its .pptx save fails",
}

// Design's website parts (`onUseAfterOpen`): the idle on-use fetch and the offline copy
export const websiteOnUse: AfterOpenRule = {
  module:
    /\/packages\/artboard\/src\/components\/(?:panels\/(?:StandardPagesBlock|GeneratedBadge|SiteAddMenu)|dialogs\/(?:PostDetails|SiteSettings)Dialog)\.svelte$/,
  why: "a website's Standard pages block, Auto-generated mark, add menu, Post details and Site settings with its Select",
}

/**
 * the shared Select behind a kind's LazySelect fields, loaded while idle (`likelyAfterOpen`;
 * docs/spec/shell.md, Selects are our own)
 */
export const lazySelect = (fields: string): AfterOpenRule => ({
  module: /\/packages\/ui\/src\/svelte\/Select\.svelte$/,
  why: `the shared Select behind the LazySelect fields of the opening (${fields})`,
})

/** the image editor's lazy parts very likely needed soon (`likelyAfterOpen`) */
export const imageLikely: AfterOpenRule[] = [
  {
    module: /\/packages\/image-editor\/src\/(?:codec|editor\/long-actions)\.ts$/,
    why: 'the decoders and encoders (an opened file, every Save and export) and the long actions the document queue runs (Patch, fills, paste and drop, turns; image-editor.md, Busy and Budgets)',
  },
  colorWells,
  lazySelect("the Layers header's blend mode"),
  {
    module:
      /\/packages\/image-editor\/src\/StartCard\.svelte$|\/packages\/ui\/src\/(?:press-menu|clipboard-target)\.ts$/,
    why: "a new picture's start card, the long press (popups.ts) and WebKit's clipboard target (ImageEditor.svelte) the editor fetches right after its first open, so all work offline",
  },
]

/**
 * the image editor's parts loaded on first use, kept in its offline copy (`onUseAfterOpen`;
 * image-editor.md, animation on use): an animated picture's reading, its frame strip and its
 * save, so one opened for the first time offline still plays, edits and saves
 */
export const imageOnUse: AfterOpenRule[] = [
  {
    module:
      /\/packages\/image-editor\/src\/(?:formats\/(?:sniff|run)|animation\/(?:decode|frames|apng|webp-anim|encode|strip\.svelte))\.ts$|\/packages\/image-editor\/src\/animation\/FrameStrip\.svelte$/,
    why: 'an animated picture: the format sniffer, the formats Worker that reads and writes a GIF, a PSD and a TIFF (`formats/run`, which names it), the frame decoders, the frame strip and the animation encoder',
  },
  {
    module:
      /\/packages\/image-editor\/src\/(?:(?:layer-keys|size\/fit-editor|text\/commit|layers\/(?:psd|composite)|formats\/(?:in-parts|loss-text|deep|save-options|ask-options|avif-native|bmp|ico))\.ts|formats\/Notice\.svelte)$/,
    why: "the BMP and ICO writers, the layer-by-layer save of a PSD and a .gladimage, the layer ids of a .gladimage, a layered picture's fit to the editor's size, its text layers' fonts, a PSD's adjustment layers and their flattening (codec.ts, layered), the notice of what it or a flat save does not keep, what tells whether a save keeps 16 bits a channel, Save As' options card and AVIF's page side (the desktop's native encoder or the formats Worker's), so a PSD opens and a JPEG, WebP or AVIF saves for the first time offline",
  },
  colorField,
]

/**
 * the image editor's formats Worker's lazy parts (`workerPartsOnUse`): a GIF's frames in and
 * out, a PSD's and a TIFF's reader and writer, a PNG's Info, what a save carries, and Save As'
 * indexed PNG, lossless WebP and AVIF encoders (the AVIF one with its WebAssembly)
 */
export const imageWorkerParts: AfterOpenRule[] = [
  {
    module:
      /\/packages\/image-editor\/src\/(?:formats\/(?:gif-frames|gif|psd|gladimage|layer-png|tga|tiff|png-info|finish|carry|losses|deep-file|png-indexed|webp-lossless|avif-encode|raw-preview)|animation\/gif-out|size\/fit-editor)\.ts$/,
    why: "the formats Worker's GIF, PSD, .gladimage, TGA and TIFF readers and writers, a PNG's Info and profile, the EXIF, XMP and profile a save of an opened file carries, its writer of 16 bits a channel, its indexed PNG, lossless WebP and AVIF encoders, the fit of a decoded picture to the editor's size and the finder of a camera RAW's preview, so these open and save offline",
  },
]

/**
 * the e-book viewer's reader (`likelyAfterOpen`; viewers.md, E-book): the opening, foliate's
 * book parsers and paginator and the ZIP checks, so a book opens for the first time offline
 */
export const ebookLikely: AfterOpenRule[] = [
  {
    module:
      /\/packages\/ebook\/src\/(?:open\.svelte|reader|unzlib)\.ts$|\/packages\/ebook\/src\/vendor\/foliate-js\/|\/packages\/zip-gate\/src\//,
    why: "the book's opening and reader, foliate's parsers (EPUB, MOBI, FB2, comic books) and paginator, and the ZIP checks",
  },
]

/** the video viewer's player and notices (viewers.md, Video): its opening, then on use */
export const videoLikely: AfterOpenRule[] = [
  {
    module: /\/packages\/viewer-video\/src\/viewer\.svelte\.ts$/,
    why: 'the player, which every video opens',
  },
]

/** the lazy parts that write an exported PDF (`likelyAfterOpen`) */
export const pdfOutput: AfterOpenRule[] = [
  { module: /\/node_modules\/pdf-lib\//, why: 'writes the PDF of Print and Export as PDF' },
  { module: /\/packages\/pdf-text\/src\//, why: 'embeds the fonts of an exported PDF' },
  { module: /\/node_modules\/modern-screenshot\//, why: 'draws pages for PDF and PNG export' },
]

/** Sheets' parts likely needed soon after it opens (`likelyAfterOpen`) */
export const sheetsLikely: AfterOpenRule[] = [
  {
    module:
      /\/apps\/sheets\/src\/chrome\/dialogs\/(?:FormatCells|Sort|InsertFunction|GoTo|InsertDeleteCells)Dialog\.svelte/,
    why: 'the Home tab and formula bar dialogs',
  },
  {
    module:
      /\/apps\/sheets\/src\/chrome\/panels\/FindReplacePanel\.svelte|\/apps\/sheets\/src\/renderer\/(?:find-feature|goal-seek|merge-workbooks|panel-numbers|region-paste|text-to-columns|validation-limits)\.ts$/,
    why: "Find (⌘F): the panel, Univer's find plugins, the app's find bridges; reading a paste; Merge Workbooks, Goal Seek",
  },
  {
    module:
      /\/packages\/fonts\/src\/FontPicker\.svelte|\/apps\/sheets\/src\/renderer\/gladoffice-fonts\.ts$/,
    why: 'the Home tab font list',
  },
  {
    module:
      /\/apps\/sheets\/src\/(?:web\/print-pages|web\/pdf-fonts|renderer\/print-html|renderer\/print-visuals|renderer\/page-layout-actions)\.ts$/,
    why: 'Print and Export as PDF (File menu), the Page Layout commands',
  },
  {
    module: /\/packages\/sheets-core\/src\/chart-axes\.ts$/,
    why: 'opening a workbook that has charts',
  },
  {
    module: /\/packages\/office-convert\/src\/index\.ts$/,
    why: "the Save as types: the bridge asks the converter's client at mount which formats it writes",
  },
  ...pdfOutput,
]

/** the artboard editor's likely parts, for a deck and a design (`likelyAfterOpen`) */
export const artboardLikely: AfterOpenRule[] = [
  {
    module: /\/packages\/artboard\/src\/export\/(?:pdf|rasterize)\.ts$/,
    why: 'Export as PDF or PNG, page thumbnails',
  },
  {
    module: /\/packages\/pptx-artboard\/src\/index\.ts$/,
    why: "the page's own PowerPoint code: its export, and a .pptx whose worker cannot run, so the first one offline finds it",
  },
  lazySelect("the context toolbar's fields, the font picker's script filter"),
  ...pdfOutput,
]

/**
 * A viewer's own lazy parts, its other languages' strings left out, and the shared ones `also`
 * names (`onUseAfterOpen`; viewers.md, Budgets): what it loads to open a file of one format,
 * its Save As writers and its reader view, so their first use works offline. A writer of PDF
 * brings `pdfOutput` and the fonts. The shell imports this file through the registry: Rollup
 * keeps a call it cannot prove pure, and every opening then carried these rules, so each call
 * is marked pure.
 */
const viewerOnUse = (pkg: string, why: string, also?: RegExp, pdf = false): AfterOpenRule[] => [
  {
    module: new RegExp(`/packages/${pkg}/src/(?!locales/)${also ? `|${also.source}` : ''}`),
    why,
  },
  ...(pdf
    ? [...pdfOutput, { module: /\/packages\/fonts\/src\//, why: "an exported PDF's fonts" }]
    : []),
]

export const ebookOnUse = /* @__PURE__ */ viewerOnUse(
  'ebook',
  "Save As (EPUB, AZW3, PDF, DOCX) and Edit as document, with the DOCX writer's editor",
  /\/packages\/markdown-docx\/src\/|\/node_modules\/@tiptap\//,
  true,
)
export const videoOnUse = /* @__PURE__ */ viewerOnUse(
  'viewer-video',
  'the notice of a picture or a file this browser cannot play with the container reader it needs, the reader view and Save As (a cut, WebM, MP4, GIF, a frame) with its AAC fallback',
  /\/packages\/audio-core\/src\/encoders\/aac-fallback/,
)
export const archiveOnUse = /* @__PURE__ */ viewerOnUse(
  'viewer-archive',
  'the readers of ZIP, 7z, gzip and tar, the legacy text encodings of ZIP names, the reader view and Save As ZIP',
  /\/node_modules\/fflate\/|\/packages\/platform\/src\/text-legacy/,
)
export const fontOnUse = /* @__PURE__ */ viewerOnUse(
  'viewer-font',
  'the WOFF and WOFF2 readers, the WOFF2 writer and the reader view',
  /\/packages\/fonts\/src\/woff2/,
)
export const emailOnUse = /* @__PURE__ */ viewerOnUse(
  'viewer-email',
  'the Outlook .msg reader, the HTML body sanitizer and its frame, the reader view and Save As PDF and EML',
  /\/node_modules\/dompurify\/|\/packages\/ui\/src\/content-frame/,
  true,
)
export const calendarOnUse = /* @__PURE__ */ viewerOnUse(
  'viewer-calendar',
  'the reader view and Save As XLSX',
)
export const notebookOnUse = /* @__PURE__ */ viewerOnUse(
  'viewer-notebook',
  'the page with its Markdown and highlighters, the reader view and Save As PDF and Python',
  /\/node_modules\/(?:marked|dompurify|@lezer)\/|\/packages\/viewer-email\/src\/sanitize/,
  true,
)
export const modelOnUse = /* @__PURE__ */ viewerOnUse(
  'viewer-model',
  'the viewer and the reader view',
)
export const pagedOnUse = /* @__PURE__ */ viewerOnUse(
  'viewer-paged',
  "the viewer, the DjVu decoder and the XPS reader with its pictures' decoders, the reader view and Save As PDF and PNG",
  /\/packages\/djvu\/src\/|\/packages\/image-editor\/src\/codec\.ts$/,
  true,
)
/** the DjVu worker's decoder, which it loads with the first DjVu file (`workerPartsOnUse`) */
export const pagedWorkerParts: AfterOpenRule[] = [
  { module: /\/packages\/djvu\/src\//, why: 'the DjVu decoder, so a DjVu file opens offline' },
]
export const cadOnUse = /* @__PURE__ */ viewerOnUse(
  'viewer-cad',
  'the viewer, the legacy text encodings, the reader view and Save As PNG and PDF',
  /\/packages\/platform\/src\/text-legacy/,
  true,
)
export const cadWorkerParts: AfterOpenRule[] = [
  {
    module: /\/packages\/platform\/src\/text-legacy\.ts$/,
    why: "the code page of a DXF that names none (groups.ts), the worker's own copy, so one opens offline",
  },
]
export const hexOnUse = /* @__PURE__ */ viewerOnUse('viewer-hex', 'the reader view')

/** the SVG editor's lazy parts very likely needed soon (`likelyAfterOpen`; svg-editor.md, Lazy) */
export const svgLikely: AfterOpenRule[] = [
  {
    module: /\/apps\/svg\/src\/(?:hooks\/handles-kit|model\/shape-handles)\.ts$/,
    why: "the parts only some layers or the Node tool need: a rectangle's or an ellipse's handles and Properties section, the Node tool's points and Properties › Path, markers, an HTML layer's section, Properties' Effects, font field and dropdowns, the edits of bones",
  },
  {
    module: /\/apps\/svg\/src\/components\/CanvasStage\/TextEditBox\.svelte$/,
    why: 'the box a text layer is typed in on the canvas (lazy-parts.ts, textEditBox)',
  },
  {
    module: /\/apps\/svg\/src\/components\/Timeline\/Timeline\.svelte$/,
    why: "Animate mode's timeline (lazy-parts.ts, timeline)",
  },
  {
    module: /\/apps\/svg\/src\/io\/svg-copy\.ts$/,
    why: 'the recovery copy made in a worker, wanted seconds after the first edit (mount.ts)',
  },
  lazySelect('Properties: stroke cap and join, bone, font weight, blend mode'),
]

/** the SVG editor's parts loaded on first use, kept in its offline copy (`onUseAfterOpen`) */
export const svgOnUse: AfterOpenRule[] = [
  {
    module: /\/packages\/ui\/src\/units\.ts$/,
    why: 'the unit parser of a value typed with a unit in Properties (`2mm`; NumberInput.svelte)',
  },
  {
    module: /\/apps\/svg\/src\/components\/LayersPanel\/LayerContextMenu\.svelte$/,
    why: "the canvas's right-click layer menu, in the Layers panel's chunk (svg-editor.md, Lazy)",
  },
  {
    module: /\/apps\/svg\/src\/store\/insert-asset\.ts$/,
    why: "the insertion of an asset the shell's library sends the drawing (libraries.md, 3 and 5)",
  },
  {
    module: /\/apps\/svg\/src\/anim-overlay\//,
    why: 'the onion skin and motion paths (View menu; svg-bones.md)',
  },
  {
    module: /\/apps\/svg\/src\/library\/motion\.ts$/,
    why: "the Bones panel with the motion library its Motion menu applies (svg-asset-library.md, 10) and a selected bone's Properties section",
  },
  {
    module: /\/apps\/svg\/src\/shapes\/shape-path\.ts$/,
    why: "Basic shapes: the Design editor's shape gallery, on the flyout's first open, with its thumbnails and a gallery shape's yellow handles (svg-editor.md)",
  },
  colorField,
]

/**
 * Code & Text's and Audio's Keyboard shortcuts list, loaded on first use and kept in the
 * offline copy (`onUseAfterOpen`; editors.md, Keyboard shortcuts button): the `shortcut-table`
 * chunk (config/shared-helpers.ts)
 */
export const shortcutListOnUse: AfterOpenRule = {
  module: /\/apps\/(?:code|audio)\/src\/ShortcutsList\.svelte$/,
  why: 'the Keyboard shortcuts list (its button and, in Audio, `?`), so a first offline use finds it',
}

/** Code & Text's diff view (editors/code-text.md, Compare): the `code-diff` chunk, on first use */
export const codeDiffOnUse: AfterOpenRule = {
  module: /\/apps\/code\/src\/DiffView\.svelte$/,
  why: 'the diff view of Compare with current and Compare with file on disk, so a first offline use finds it',
}

export const codeEditsOnUse: AfterOpenRule = {
  module: /\/apps\/code\/src\/agent\/text-apply\.ts$/,
  why: "what runs the AI's text ops, which the first edit loads, so a local provider's first offline use finds it",
}

export const codeSaveOnUse: AfterOpenRule = {
  module:
    /\/apps\/code\/src\/convert\/data\.ts$|\/packages\/platform\/src\/text-legacy\.ts$|\/node_modules\/(?:yaml|smol-toml)\//,
  why: 'Save As between the data and subtitle formats, and a save in an encoding other than Unicode',
}

export const codeMarkdownOnUse: AfterOpenRule = {
  module: /\/node_modules\/@codemirror\/lang-markdown\//,
  why: 'the colours of a Markdown file, with those of HTML, CSS and JavaScript, which it imports',
}

/** Audio's lazy parts very likely needed soon (`likelyAfterOpen`; audio.md, Budgets) */
export const subtitlesOnUse: AfterOpenRule[] = [
  {
    module: /\/apps\/subtitles\/src\/(?:MediaPane|TimingDialog|FindBar)\.svelte$/,
    why: 'the linked video or sound with its waveform, the Timing dialogs, Find and replace (subtitles.md, 9), so a first offline use finds them',
  },
  {
    module: /\/apps\/subtitles\/src\/long-wave\.ts$/,
    why: 'the decoder in pieces for the waveform of a sound over 20 minutes, with Mediabunny, so a first offline use finds it',
  },
  {
    module: /\/apps\/subtitles\/src\/ask-losses\.ts$|\/packages\/platform\/src\/text-legacy\.ts$/,
    why: 'the question before a save that loses something, and the encodings other than Unicode a file is saved back in, so a first offline save has both',
  },
]

export const audioLikely: AfterOpenRule[] = [
  {
    module: /\/apps\/audio\/src\/(?:(?:EffectDialog|DuckingFields)\.svelte|effect-run\.ts)$/,
    why: 'an effect, its dialog with the runner of its Preview and Apply, and the settings of a track that ducks (`effect-run`)',
  },
  {
    module:
      /\/(?:packages\/audio-core\/src\/(?:tags-file|sound-write)|apps\/audio\/src\/(?:sound-info|encode\/save))\.ts$/,
    why: "a sound file's tag reader and header sniffers, the one Info writer and the save encoder (`sound-tags`): loaded beside an opened file's decoding and by every save or export of a sound (gladaudio.md, One save rule)",
  },
  {
    module:
      /\/(?:apps\/audio\/src\/(?:decode|recorder)|packages\/audio-core\/src\/source-keep)\.ts$/,
    why: "the decoder with the WAV reader, the recorder and an import's kept source: what opening a sound file, Import, Join and Record need first, so they also work offline; a WAV's cue-point reader comes with `sound-tags` (audio.md, Budgets)",
  },
  {
    module: /\/(?:apps\/audio\/src\/project|packages\/audio-core\/src\/flac)\.ts$/,
    why: "the `.gladaudio` project reader and writer with its ZIP reader, and the FLAC encoder a save of an edited clip's source needs: opening or saving a project offline (audio.md, Budgets)",
  },
]

/** Audio's parts loaded on first use, kept in its offline copy (`onUseAfterOpen`; audio.md, Budgets) */
export const audioOnUse: AfterOpenRule[] = [
  {
    module: /\/packages\/platform\/src\/write-guard\.ts$/,
    why: "Save to a picked file's write guard (platform.ts, writeTarget), so a first offline save finds it",
  },
  {
    module: /\/apps\/audio\/src\/LabelStrip\.svelte$/,
    why: 'the label strip of a project or a WAV with labels, so a first offline open shows them',
  },
  {
    module: /\/apps\/audio\/src\/ask-bitrate\.ts$/,
    why: 'the bitrate dialog of Save As MP3 or Ogg Opus (audio.md, Formats), so a first offline Save As MP3 gets to its encoder',
  },
  {
    module: /\/packages\/audio-core\/src\/encoders\/(?:opus|opus-config|encode)\.ts$/,
    why: "Save As Ogg Opus: the encoder's check that offers the format, the mix-down and the encoder (encode/save.ts), so a first offline Save As Ogg finds them",
  },
  {
    module: /\/apps\/audio\/src\/(?:label-export|command-search)\.ts$/,
    why: 'Export label ranges and the command search, so their first offline use finds them',
  },
  {
    module:
      /\/(?:apps\/audio\/src\/SoundPicker\.svelte|packages\/music-core\/src\/sfx\/index\.ts)$/,
    why: 'the sound effects picker and the renderer of the sounds it inserts, so a first offline insert finds them',
  },
  laterSounds,
  {
    module: /\/(?:apps\/audio\/src\/score|packages\/music-library\/src\/preview\.svelte)\.ts$/,
    why: 'a score track (audio.md, Score tracks): its reader and the player whose Worker renders it, so a project with a song opens offline',
  },
  {
    module: /\/(?:apps\/audio\/src\/SoundLayers\.svelte|packages\/audio-core\/src\/gladsound\.ts)$/,
    why: 'a `.gladsound` and the panel of its layers (sound-effects.md), so one opens offline',
  },
]

/** the encode Worker's own lazy parts (`workerPartsOnUse`; audio.md, Budgets) */
export const audioWorkerParts: AfterOpenRule[] = [
  {
    module: /\/packages\/audio-core\/src\/tags\.ts$/,
    why: 'the tag writer of every FLAC the encode Worker writes (encoders/encode.ts), so a first offline save of an edited FLAC finds it',
  },
  {
    module: /\/packages\/audio-core\/src\/encoders\/mp3\.ts$/,
    why: 'the MP3 encoder with the WebAssembly its code names, so a first offline save of an edited MP3 or a Save As MP3 finds it',
  },
  {
    module: /\/packages\/audio-core\/src\/project-media\.ts$/,
    why: "the float WAV writer of a float WAV's faithful save (One save rule), so a first offline save finds it",
  },
  {
    module: /\/packages\/audio-core\/src\/project\.ts$/,
    why: "the `.gladaudio` project's ZIP and its sounds' FLAC, which the encode Worker writes with every save of a project",
  },
]

/** Docs' parts likely needed soon after it opens (`likelyAfterOpen`) */
export const docsLikely: AfterOpenRule[] = [
  {
    module:
      /\/apps\/docs\/src\/web\/pdf-export\/|\/packages\/docs-core\/src\/editor\/(?:protected-render\/chart-svg|convert\/save-plan)\.ts$|\/apps\/docs\/src\/renderer\/html-export\.ts$/,
    why: 'Print and Export as PDF (`docs-print`); the save plan, the reading of a paste, the chart drawing, text files, Save As Markdown and HTML export (`docs-text`)',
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
    why: "the right-click menu (docs-dialogs.ts) with a run picture's resize handles and move (run-picture-plugin.ts), so the first right-click, resize or drag is normally instant; one before the idle fetch loads them on use",
  },
  {
    module: /\/packages\/i18n\/src\/search-rank\.ts$/,
    why: 'the names-first order of the font search (fonts catalog.ts, loadFontRank) and the command search; until it is in, the font search keeps the popularity order',
  },
  lazySelect("Find's Go To, the Markdown block style"),
  {
    module: /\/packages\/ui\/src\/svelte\/UnitBox\.svelte$/,
    why: "the pt inside the Home tab's font size (FontGroup.svelte), drawn once it is in",
  },
  {
    module: /\/apps\/docs\/src\/web-svelte\/(?:PasteOptions|StyleMenu)\.svelte$/,
    why: "Paste Options beside pasted text and the style cards' right-click menu (docs-dialogs.ts); a paste or a right-click before they are in shows none",
  },
]

/** Docs' parts loaded on first use and kept offline (`onUseAfterOpen`) */
export const docsOnUse: AfterOpenRule[] = [
  // the page parses and saves itself where its workers cannot run
  docxReaders,
  {
    module: /\/packages\/docx-engine\/src\/glad\/chart-workbook\.ts$/,
    why: "a chart's own workbook, written by Edit Data and by a Save of a copied chart",
  },
  {
    module: /\/packages\/ooxml-repair\/src\/old-content\.ts$/,
    why: 'what drops the old content of a .docx, for a Save built on the page where the .docx worker cannot run (docx-engine patch.ts)',
  },
  {
    module:
      /\/apps\/docs\/src\/web-svelte\/(?:Insert|Draw|Design|Layout|References|Review|View|HeaderFooterTools|TableDesign|TableLayout|PictureTab|ShapeFormatTab|SmartArtTab)\.svelte$/,
    why: 'the ribbon tabs other than Home (Ribbon.svelte)',
  },
  {
    module:
      /\/apps\/docs\/src\/web-svelte\/(?:Shortcuts|InsertDialog|FieldDialog|Zoom|InsertEquation|ImageViewer|FontDialog|ParagraphDialog|TablePropertiesDialog|TableCellsDialog|DefineBulletDialog|DefineNumberFormatDialog|DefineMultilevelDialog|SetNumberingValueDialog|AdjustListIndentsDialog|PromptModal|PagePreview|Print|WordCount|AutoCorrect|Preferences|ProtectDialog|PasteSpecial|StyleDialog|CropDialog|MailMergeDialog|TranslateDialog|MarginDialog|PaperSizeDialog|ReferencesCaptionDialog|ReferencesSourceDialog)\.svelte$/,
    why: 'the dialogs (docs-dialogs.ts); not the password prompt, which only an encrypted file needs',
  },
  {
    module:
      /\/apps\/docs\/src\/web-svelte\/(?:Ruler|NavigationPane|CommentsPanel|StylesPane|ComparePanel|InkOverlay|AccessibilityPanel)\.svelte$/,
    why: 'the ruler, the ink of a document and panels except Ask AI, which waits for a provider, and Markdown tools, which wait for a Markdown file',
  },
  {
    module: /\/node_modules\/marked\/lib\/marked\.esm\.js$/,
    why: 'the Markdown parser of a plain-text paste that looks like Markdown (markdown-paste.ts)',
  },
  {
    module:
      /\/apps\/docs\/src\/renderer\/ai\/(?:agent-surface|render)\.ts$|\/packages\/docs-core\/src\/ai\/tools\.ts$/,
    why: "the agent's tools, guide, catalogue and executors with its first call or AI press, its render tool's drawing with the first render (docs-shared-agent.md, Browser adapter mount, Render)",
  },
  {
    module: /\/apps\/docs\/src\/web\/(?:capture-as|gladdoc-format)\.ts$/,
    why: 'Save As in another format (docs-format-entry.md) and the .gladdoc writer',
  },
  {
    module:
      /\/packages\/markdown-docx\/src\/(?:index|editor|math-html)\.ts$|\/node_modules\/@tiptap\/(?:starter-kit|markdown|extension-(?:code-block|table|list|image|mathematics))\/|\/packages\/platform\/src\/text-legacy\.ts$|\/packages\/ooxml-repair\/src\/(?:index|hidden-data\/picture)\.ts$/,
    why: 'what writes a Markdown or HTML file (editor.ts), also in an encoding other than Unicode, on every Save of one, and a .docx as .docm, .dotx or .dotm',
  },
  {
    module: /\/packages\/docs-core\/src\/model3d\/(?:docx|lazy)\.ts$/,
    why: "a .docx with a 3D picture: the open pass and the stale poster check (docs-model3d.md, Laziness and budgets), so one opens for the first time offline; three.js, which only a stale poster's drawing loads, stays out",
  },
  libraryAgentTools,
  fontEmbedding,
  colorField,
]
