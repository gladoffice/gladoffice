// SPDX-License-Identifier: Apache-2.0
// The module graph rules of quality.md (Budgets) and the patterns and budgets they share, split out of
// tools/check-web-build.mjs.
import { kindBuild } from '../../apps/web/src/shell-registry.ts'
import { manifestGraph, staticClosure } from './first-open-time.mjs'

const banned =
  /(?:^|[/\\])(?:ee|electron|electron-updater|electron-vite)(?:[/\\]|$)|[/\\]src[/\\](?:main|preload)[/\\]|__vite-browser-external|node:/
const lateShellCode =
  /apps\/web\/src\/(?:i18n\/en-late\.ts|package-formats\.ts|lib\/open-link\.ts|components\/(?:Dialogs|TabMenu|TabPlayback|EditorChoiceStrip)\.svelte)|packages\/platform\/src\/desktop-network\.ts|packages\/ui\/src\/svelte\/(?:MenuSelect\.svelte|menu\.ts)/
// editor code: the apps (the SVG editor among them), the Design and Slides editor with its pptx engines, the font
// catalogue, and the editors' large dependencies
const editorCode =
  /apps\/(?:docs|sheets|pdf|code|music|svg)\/src\/|packages\/(?:docs-core|artboard|fonts|music-core|music-library|pptx-[\w-]+)\/src\/|node_modules\/(?:react|react-dom|pdfjs-dist|@codemirror|@univerjs|vexflow|@vexflow-fonts|@tonaljs)\//

/** quality.md (Budgets): Sheets first-open JavaScript and CSS, the engine WASM excluded. */
// owner 2026-11-20: command search (1664 → 1665 KiB: the quick-access Search commands button
// with its key handler and the ribbon's command ids and labels, measured 1,704,016 B)
export const SHEETS_FIRST_OPEN_BROTLI = 1665 * 1024
/** quality.md (Budgets): Docs first-open JavaScript and CSS, measured 918 KiB plus 3 %. */
// owner 2026-11-20: command search (946 → 947.5 KiB: the quick-access Search commands button
// with its key handler and the ribbon's data-command ids, measured 946.7 KiB on the tip of
// 2026-11-21; the search loads on use)
// owner rule, coordinator 2026-11-26: math-latex converters (947.5 → 956.5 KiB: the OMML
// readers grew from 5.7 to 9.4 KB Brotli, in the page and in the parse worker; the LaTeX
// parser loads after the opening; measured 978,847 B, the 8.4 KiB over rounded up to 9).
// coordinator 2026-11-26: batch37 merge composition (Word r3 style CSS, gladdoc/gladsheet
// version notice) on top of math-latex (956.5 → 958 KiB: measured 980,525 B, rounded up, no
// more headroom).
// coordinator 2026-11-27: parse.ts reads no LaTeX at open, the OMML → LaTeX reader loads
// with the parser after the opening (958 → 949 KiB: measured 971,737 B, rounded up). The
// 1.5 KiB over 947.5 is batch37's merges and the OMML → MathML reader's growth (0.8 KB).
// coordinator 2026-11-27: batch38 loads the HTML export on use, out of Docs' first open
// (949 → 946 KiB: measured 968,323 B, rounded up).
// coordinator 2026-12-07, once (pitfall 9): region + Docs agent parity, rest moved lazy; full
// lazy agent surface follows (946 → 947 KiB: build 34 measured 969,232 B; region.js 685 B and
// parity-docs' ops, tools and guide, with setCoverPage, arrangeObject, deleteBookmark and the
// Design presets on use; TODO › Docs: a lazy agent surface, then back down).
// 2026-12-08: the agent surface loads on use (947 → 946 KiB: measured 953,160 B, about 15 KiB
// headroom for later Docs work).
// owner decision, 2026-12-11 (946 → 947 KiB: measured 968,830 B, 126 B over): the context menu's
// focus ring drawn inset on its items and none on the menu itself (fix/context-menu-focus-ring)
// decision 2026-12-24 (947 → 950 KiB: measured 969,740 B, 12 B over): the opening's words for a
// file that cannot open now load on use; what is left is the code of the release's Track Changes,
// notes and comment corrections, needed with the document
export const DOCS_FIRST_OPEN_BROTLI = 950 * 1024
/**
 * quality.md (Budgets): the CSS of the artboard editor's opening (Slides, Design, Website &
 * App), `editor-preload.json` → `opening.slides`, Brotli: the measured size plus about 3 %.
 */
// owner 2026-11-20: unified Keyboard shortcuts button (17,760 → 17,810 B: the shared button's
// rule in the FileMenu CSS measured 17,807 B together; the list itself loads on use)
// owner 2026-11-20: Settings button (17,810 → 17,880 B: measured 17,871 B with the Settings work)
// decision 2026-12-24 (17,880 → 17,920 B: measured 17,885 B): no fade on the menu bar's buttons and
// Safari's picture menu kept off a long press
export const SLIDES_FIRST_OPEN_CSS_BROTLI = 17_920

/**
 * The Slides first-open CSS budget: the Brotli sizes (`sizeOf`, from gladoffice-build.json)
 * of the CSS files in `opening.slides` of editor-preload.json, together.
 */
export function slidesCssErrors(preload, sizeOf) {
  const css = (preload.opening?.slides ?? []).filter((file) => file.endsWith('.css'))
  const brotli = css.reduce((total, file) => total + (sizeOf(file) ?? 0), 0)
  return brotli > SLIDES_FIRST_OPEN_CSS_BROTLI
    ? [`Slides first-open CSS is ${brotli} bytes Brotli, over ${SLIDES_FIRST_OPEN_CSS_BROTLI}.`]
    : []
}

// Docs loads picture decoders, the engine's save, extra ribbon tabs, dialogs, side panels,
// navigation, text-file and chart parts, React, the paste parser, the PPTX writer, the export
// language detector and the agent surface with its tools and guide on use.
// The page's own Word parser and JSZip too: the parse worker has its copy. A `?slice` of the
// parser, its small helpers alone, may stay (apps/web/config/engine-slices.ts).
const docsWholeEngine = /packages\/docx-engine\/src\/parse\.ts$|node_modules\/jszip\//
const docxReaders =
  /packages\/docx-engine\/src\/(?:metafile|tiff|mtef|glad\/diagram-parts)\.ts$|packages\/docx-engine\/src\/vendor\/emf-converter\/|node_modules\/utif2\//
const docsOnUse = new RegExp(
  [
    docxReaders,
    /packages\/docx-engine\/src\/patch\.ts$/,
    /apps\/docs\/src\/web-svelte\/(?:Insert|Draw|Design|Layout|References|Review|View|HeaderFooterTools|TableDesign|TableLayout|PictureTab|ShapeFormatTab|SmartArtTab)\.svelte$/,
    /apps\/docs\/src\/web-svelte\/(?:Shortcuts|InsertDialog|FieldDialog|Zoom|InsertEquation|ImageViewer|FontDialog|ParagraphDialog|TablePropertiesDialog|TableCellsDialog|DefineBulletDialog|DefineNumberFormatDialog|DefineMultilevelDialog|SetNumberingValueDialog|AdjustListIndentsDialog)\.svelte$/,
    /apps\/docs\/src\/web-svelte\/(?:PromptModal|PagePreview|Print|WordCount|AutoCorrect|Preferences|ProtectDialog|PasswordDialog|PageNumberFormat|PasteSpecial|StyleDialog|CropDialog|Ruler|NavigationPane|MarkdownTools|CommentsPanel|StylesPane|ComparePanel|AccessibilityPanel|AiAskPopover|InkOverlay|ContextMenu)\.svelte$/,
    /apps\/docs\/src\/renderer\/(?:navigation-session|markdown-files|html-import|html-export)\.ts$/,
    /apps\/docs\/src\/renderer\/ai\/(?:agent-surface|guide|document-writing)\.ts$|packages\/docs-core\/src\/ai\/(?:protocol|protocol\/(?:context|serialize|parse-html)|doc-writer|tools\/(?:agent-tools|tool-helpers))\.ts$|node_modules\/buffer\/|packages\/platform\/src\/(?:agent-surface|op-catalog)\.ts$/,
    /apps\/docs\/src\/web\/(?:markdown-session|text-format-adapter)\.ts$/,
    /apps\/docs\/src\/renderer\/(?:markdown-keymap|settle-elsewhere)\.ts$|packages\/docs-core\/src\/editor\/(?:settle-elsewhere|convert\/save-(?:plan|patches))\.ts$/,
    /packages\/docs-core\/src\/editor\/(?:nav-outline|protected-render\/chart-(?:svg|axes|plots))\.ts$/,
    /packages\/ui\/src\/shape-(?:clip|library)\.ts$/,
    /packages\/diagram-core\/src\/(?:layout|flowchart|graph|mind-map|route|palette|text-size|outline-text|ops|ooxml)\.ts$|packages\/docs-core\/src\/editor\/smartart\.ts$/,
    /node_modules\/(?:react|marked)\/|packages\/pptx-engine\/src\/generate\.ts$|packages\/(?:templates\/scripts|artboard\/src\/template-rules)\/detect-lang\.mjs$/,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
)

/** The chunks containing a module whose path matches the pattern. */
export function chunksWithModule(report, pattern) {
  return Object.entries(report.modules).flatMap(([file, ids]) =>
    ids.some((id) => {
      const path = id.replaceAll('\\', '/').split('?')[0]
      // Give repository-relative paths the same root boundary as absolute paths.
      return pattern.test(path) || (!path.startsWith('/') && pattern.test(`/${path}`))
    })
      ? [file]
      : [],
  )
}

/** Opening text files and drawing charts must leave PDF dependencies on use. */
export function docsTextErrors(report, viteManifest) {
  const text =
    /\/apps\/docs\/src\/web\/markdown-session\.ts$|\/packages\/docs-core\/src\/editor\/protected-render\/chart-svg\.ts$/
  const pdf = /(?:^|\/)(?:node_modules\/pdf-lib|apps\/docs\/src\/web\/pdf-export)\//
  const graph = manifestGraph(viteManifest)
  const errors = []
  for (const file of chunksWithModule(report, text))
    for (const dependency of staticClosure([file], graph))
      for (const id of report.modules[dependency] ?? [])
        if (pdf.test(id.replaceAll('\\', '/')))
          errors.push(
            `Docs' text and chart chunk ${file} statically loads ${id}; pdf-lib loads only with the PDF export.`,
          )
  return errors
}

// Tarjan's strongly connected components
export function chunkCycleErrors(viteManifest) {
  const graph = manifestGraph(viteManifest)
  const next = (file) => (graph.get(file)?.imports ?? []).filter((dep) => dep.endsWith('.js'))
  const order = new Map()
  const low = new Map()
  const stack = []
  const onStack = new Set()
  const errors = []
  const visit = (file) => {
    order.set(file, order.size)
    low.set(file, order.get(file))
    stack.push(file)
    onStack.add(file)
    for (const dep of next(file)) {
      if (!order.has(dep)) visit(dep)
      if (onStack.has(dep)) low.set(file, Math.min(low.get(file), low.get(dep)))
    }
    if (low.get(file) !== order.get(file)) return
    const cycle = []
    let member
    do {
      member = stack.pop()
      onStack.delete(member)
      cycle.push(member)
    } while (member !== file)
    if (cycle.length === 1) return
    cycle.sort()
    errors.push(
      `These chunks import each other statically, so one runs before another is initialised: ${cycle.join(', ')} (architecture.md, Chunk grouping rules 9)`,
    )
  }
  for (const file of [...graph.keys()].sort()) if (!order.has(file)) visit(file)
  return errors
}

/**
 * The entries but the shell's (index.html) reach the shell's chunk by no import: main.ts would
 * start a second shell inside the editor's frame. A worker is a build of its own, without it.
 */
export function shellInEditorErrors(viteManifest) {
  const graph = manifestGraph(viteManifest)
  const shell = viteManifest['index.html']?.file
  const errors = []
  for (const [key, { file, isEntry }] of Object.entries(viteManifest)) {
    if (!isEntry || file === shell) continue
    const path = new Map([[file, file]])
    for (const [at, chain] of path) {
      const { imports = [], dynamicImports = [] } = graph.get(at) ?? {}
      for (const dep of imports) if (!path.has(dep)) path.set(dep, `${chain} → ${dep}`)
      for (const dep of dynamicImports)
        if (!path.has(dep)) path.set(dep, `${chain} → import() ${dep}`)
    }
    if (path.has(shell))
      errors.push(
        `${key} can load the shell's own start, apps/web/src/main.ts, inside an editor: ${path.get(shell)} (architecture.md, Chunk grouping rules 10)`,
      )
  }
  return errors
}

/** Docs dictionaries of another language than English (editors.md, Docs, First open). */
const docsOtherLanguage =
  /packages\/docs-core\/src\/i18n\/(?:ai|app|editor|ribbon|table)\/(?!en\.ts$)[\w-]+\.ts$/

const sheetsDeferred =
  /@univerjs\/sheets-formula\/lib\/(?:es|cjs)\/locale\/en-US\.js|node_modules\/opentype\.js\/|@univerjs\/(?:sheets-)?find-replace\/lib\/(?:es|cjs)\/index\.js$|packages\/ui\/src\/shape-library\.ts$|apps\/sheets\/src\/renderer\/(?:calc-settle|error-checking|find-feature|lazy-find|sparse-find|replace-autosearch|shape-draw|touch-scroll|plan-operations|plan-operations\/[\w-]+|op-executor|op-executor\/[\w-]+|page-break-preview|panel-numbers|print-html|print-scale|print-settings|print-visuals|region-paste|table-export|text-to-columns|validation-limits|WorkbookVisuals|workbook-visuals\/[\w-]+|ai\/(?:app-agent|shared-agent|tools|tools\/[\w-]+|workbook-skill|workbook-readers|workbook-search|formula-audit|aggregate-range))\.tsx?$|apps\/sheets\/src\/shared\/json-table\.ts$/

/**
 * Each static-assets Worker's folder (`dist`, `dist-styles`, `dist-help`, `dist-docs`): Cloudflare
 * allows 100,000 files a version, checked against 99,000 per folder, never combined
 * (docs/spec/architecture.md, Build and hosting).
 */
export const WORKER_FILES = 99_000
/** each asset site (templates, pictures, fonts, thumbnails, previews): a free Pages project */
export const HOST_FILES = 20_000
/** both hosts serve at most 25 MiB a file */
export const HOST_FILE_BYTES = 25 * 1024 * 1024
// template content: every build serves it as files (docs/spec/architecture.md, Templates)
const templateContent =
  /packages\/templates\/(?:templates\/|assets\/img\/|generated\/|src\/(?:bundled\.ts|catalog-bundled\.ts|catalog\/|search\/|library\/))/

// music library content: every build serves it as files beside the templates
// (docs/spec/music-library.md, Served files)
const musicLibraryContent = /packages\/music-library\/(?:library|translations)\//

// hosted font files other than the catalogue: every build serves them as files
// (docs/spec/architecture.md, Fonts site)
const hostedFontFile = /packages\/fonts\/hosted\/(?!manifest\.json(?:$|\?))/

/** The module graph rules of quality.md (Budgets) for an gladoffice-build.json report. */
export function checkModuleGraph(report) {
  const errors = []
  if (report.initialJavaScriptBrotli > 150 * 1024)
    errors.push(`Initial JS is ${report.initialJavaScriptBrotli} bytes Brotli, over 150 KiB.`)
  if (report.firstOpen?.sheets) {
    for (const file of report.firstOpen.sheets)
      for (const id of report.modules[file] ?? [])
        if (sheetsDeferred.test(id.replaceAll('\\', '/')))
          errors.push(`Deferred module entered Sheets first open: ${id}`)
    const brotli = new Map(report.sizes.map((entry) => [entry.file, entry.brotli]))
    const sheets = report.firstOpen.sheets
      .filter((file) => /\.(?:js|css)$/.test(file))
      .reduce((total, file) => total + (brotli.get(file) ?? 0), 0)
    if (sheets > SHEETS_FIRST_OPEN_BROTLI)
      errors.push(
        `Sheets first open is ${sheets} bytes Brotli, over ${SHEETS_FIRST_OPEN_BROTLI / 1024} KiB.`,
      )
  }
  if (report.firstOpen?.docs) {
    const brotli = new Map((report.sizes ?? []).map((entry) => [entry.file, entry.brotli]))
    const docs = [...new Set(report.firstOpen.docs)]
      .filter((file) => /\.(?:js|css)$/.test(file))
      .reduce((total, file) => total + (brotli.get(file) ?? 0), 0)
    if (docs > DOCS_FIRST_OPEN_BROTLI)
      errors.push(
        `Docs first open is ${docs} bytes Brotli, over ${DOCS_FIRST_OPEN_BROTLI / 1024} KiB.`,
      )
  }
  // the .gladdoc and .gladsheet codecs load only when such a file is opened or saved
  // (docs/spec/gladdoc.md, docs/spec/gladsheet.md); the light `sniff` subpaths may stay
  for (const [kind, files] of Object.entries(report.firstOpen ?? {}))
    for (const file of files)
      for (const id of report.modules[file] ?? []) {
        const path = id.replaceAll('\\', '/').split('?')[0]
        if (/(?:^|\/)packages\/gladdoc\/|apps\/docs\/src\/web\/gladdoc-format\.ts$/.test(path))
          errors.push(`The .gladdoc codec entered ${kind} first open: ${id}`)
        if (
          /(?:^|\/)packages\/gladsheet\/(?!src\/sniff\.ts$)|apps\/sheets\/src\/web\/gladsheet-format\.ts$/.test(
            path,
          )
        )
          errors.push(`The .gladsheet codec entered ${kind} first open: ${id}`)
      }
  for (const file of report.firstOpen?.docs ?? []) {
    if (/(?:^|\/)harfbuzz-subset[^/]*\.wasm$/.test(file))
      errors.push(`The font subsetter's WASM entered Docs first open: ${file}`)
    for (const id of report.modules[file] ?? []) {
      const path = id.replaceAll('\\', '/')
      if (docsOtherLanguage.test(path))
        errors.push(`Another language's dictionary entered Docs first open: ${id}`)
      if (docsOnUse.test(path.split('?')[0]) || docsWholeEngine.test(path))
        errors.push(`A part Docs loads on use entered Docs first open: ${id}`)
      if (path.endsWith('packages/pdf-text/src/subset.ts'))
        errors.push(`The font subsetter entered Docs first open: ${id}`)
      if (path.endsWith('node_modules/@noble/hashes/sha2.js'))
        errors.push(`The SHA-256 code of a save entered Docs first open: ${id}`)
    }
  }
  // the parse worker's own chunks count in the opening; it needs the parser, not the readers
  for (const file of report.firstOpen?.docs ?? [])
    for (const id of report.modules[`worker:${file}`] ?? [])
      if (docxReaders.test(id.replaceAll('\\', '/')))
        errors.push(`A part Docs loads on use entered its parse worker: ${id}`)
  for (const [chunk, modules] of Object.entries(report.modules)) {
    for (const id of modules) {
      if (banned.test(id)) errors.push(`${chunk} contains forbidden module ${id}`)
      if (templateContent.test(id.replaceAll('\\', '/')))
        errors.push(`${chunk} has template content ${id}; templates are served as files`)
      if (musicLibraryContent.test(id.replaceAll('\\', '/')))
        errors.push(`${chunk} has music library content ${id}; the library is served as files`)
      if (hostedFontFile.test(id.replaceAll('\\', '/')))
        errors.push(`${chunk} has font file ${id}; fonts are served as files`)
    }
  }
  for (const initial of report.initialJavaScript) {
    for (const id of report.modules[initial.file] ?? [])
      if (editorCode.test(id.replaceAll('\\', '/')))
        errors.push(`Editor dependency entered the initial shell: ${id}`)
      else if (lateShellCode.test(id.replaceAll('\\', '/')))
        errors.push(`On-demand code entered the initial shell: ${id}`)
  }
  return errors
}

/**
 * editor-preload.json (architecture.md, Build and hosting): every file exists, the opening
 * sizes match the files (the shell's download progress counts against them), and an editor's
 * opening files are among its prefetched ones, and so are its likely and on-use files
 * (shell.md, No editor before the first open), which its opening does not download, nor a
 * worker it starts only on use (`workersOnUse`). `sizeOf` gives a file's size in bytes, or
 * undefined; the list records KiB, rounded up.
 */
export function preloadErrors(preload, sizeOf, workersOnUse = WORKERS_ON_USE) {
  const errors = []
  const openingFiles = new Set(Object.values(preload.opening ?? {}).flat())
  for (const [kind, files] of Object.entries(preload.editors))
    for (const file of files) {
      const size = sizeOf(file)
      if (size === undefined) errors.push(`Preload for ${kind} names missing ${file}`)
      else if (openingFiles.has(file) && preload.sizes?.[file] !== Math.ceil(size / 1024))
        errors.push(`${file} is ${size} bytes, recorded as ${preload.sizes?.[file]} KiB`)
    }
  for (const file of Object.keys(preload.sizes ?? {}))
    if (!openingFiles.has(file))
      errors.push(`Size recorded for ${file}, which no opening downloads`)
  for (const [kind, files] of Object.entries(preload.opening ?? {}))
    for (const file of files)
      if (!preload.editors[kind]?.includes(file))
        errors.push(`The opening of ${kind} names ${file}, which its prefetch does not list`)
  // what an opened editor fetches while idle, and the on-use parts the idle preload
  // fetches for it: kept for offline use, never part of its opening
  for (const [list, name] of [
    [preload.likely, 'likely'],
    [preload.onUse, 'on-use'],
  ])
    for (const [kind, files] of Object.entries(list ?? {}))
      for (const file of files)
        if (!preload.editors[kind]?.includes(file))
          errors.push(`The ${name} list of ${kind} names ${file}, which its prefetch does not list`)
        else if (preload.opening?.[kind]?.includes(file))
          errors.push(`The ${name} list of ${kind} names ${file}, which its opening downloads`)
  // a worker an editor starts only on use is never part of its opening
  for (const [kind, rules] of Object.entries(workersOnUse))
    for (const file of preload.opening?.[kind] ?? [])
      if (rules.some(({ worker }) => worker.test(file)))
        errors.push(`The opening of ${kind} downloads ${file}, a worker it starts only on use`)
  return errors
}

/**
 * Each kind's opening list (`editor-opening/<kind>.json`, which an opening reads instead of
 * editor-preload.json): its files and their sizes as editor-preload.json has them.
 * `readList(kind)` gives the parsed list, or undefined.
 */
export function openingListErrors(preload, readList) {
  const errors = []
  for (const [kind, files] of Object.entries(preload.opening ?? {})) {
    const list = readList(kind)
    const sizes = Object.fromEntries(files.map((file) => [file, preload.sizes?.[file]]))
    if (!list) errors.push(`No opening list written for ${kind}`)
    else if (
      JSON.stringify(list.files) !== JSON.stringify(files) ||
      JSON.stringify(list.sizes) !== JSON.stringify(sizes)
    )
      errors.push(`The opening list of ${kind} differs from editor-preload.json`)
  }
  return errors
}

/** each kind's workers started on use (`workersOnUse`, apps/web/src/shell-registry.ts) */
export const WORKERS_ON_USE = Object.fromEntries(
  Object.entries(kindBuild).flatMap(([kind, build]) =>
    'workersOnUse' in build ? [[kind, build.workersOnUse]] : [],
  ),
)

/**
 * the 3D editor's own code: in no chunk of a build with 3D off (architecture.md, Feature
 * switches). The model library's browser (`@gladoffice/scene3d/library`: its picker, its
 * strings and the catalogue) stays, loaded on use for the 3D model element and the 3D model
 * fly-through of Slides and Website & App (fly-through.md, 3.2); the scenes browser does not.
 */
const feature3dOnly =
  /apps\/scene3d\/src\/(?!library\/(?:pick|browser|files|place|strings\.en)\.ts$|library\/LibraryBrowser\.svelte|i18n\.ts$|locales\/)/

/** A build with 3D off (`feature3d: false`) emits no chunk holding the 3D editor. */
export function feature3dOffErrors(report) {
  if (report.feature3d !== false) return []
  const errors = []
  for (const [file, ids] of Object.entries(report.modules ?? {}))
    for (const id of ids)
      if (feature3dOnly.test(id.replaceAll('\\', '/')))
        errors.push(`3D is off but ${file} holds ${id}.`)
  return errors
}

/**
 * the SVG editor's own code (its entry, mount and components): in no chunk of a build with
 * SVG off; the artwork reader Design and Video share and the SVG assets source (its manifest,
 * picker and file fetch, which the shell's library dialog holds) stay (architecture.md,
 * Feature switches; svg-editor.md, SVG assets; libraries.md)
 */
const featureSvgOnly = /apps\/svg\/src\/(?:index\.ts|mount\.ts|App\.svelte|components\/)/

/** A build with SVG off (`featureSvg: false`) emits no chunk holding the SVG editor. */
export function featureSvgOffErrors(report) {
  if (report.featureSvg !== false) return []
  const errors = []
  for (const [file, ids] of Object.entries(report.modules ?? {}))
    for (const id of ids)
      if (featureSvgOnly.test(id.replaceAll('\\', '/')))
        errors.push(`SVG is off but ${file} holds ${id}.`)
  return errors
}

/**
 * Living Photo's runtime, analysis, brush and panel: in no chunk of a build with Living Photo
 * off; its data model, cleaning and plan stay, so documents that hold `living` open and save
 * unchanged (living-photo.md, 1)
 */
const featureLivingOnly =
  /packages\/living-photo\/src\/(?:runtime|near-field|brush|analyse\/)|packages\/artboard\/src\/components\/panels\/living\//

/** A build with Living Photo off (`featureLiving: false`) emits no chunk holding its live parts. */
export function featureLivingOffErrors(report) {
  if (report.featureLiving !== false) return []
  const errors = []
  for (const [file, ids] of Object.entries(report.modules ?? {}))
    for (const id of ids)
      if (featureLivingOnly.test(id.replaceAll('\\', '/')))
        errors.push(`Living Photo is off but ${file} holds ${id}.`)
  return errors
}

/**
 * A package folder's code (the browser's and the desktop app's) loads only when a folder is
 * opened or saved (docs/spec/gladdoc.md, Folder form): it is in no editor's first open, where
 * the shared platform chunk would carry it into every one.
 */
export function packageFolderOpeningErrors(preload, report) {
  const errors = []
  for (const [kind, files] of Object.entries(preload.opening ?? {}))
    for (const file of new Set(files))
      for (const id of report.modules?.[file] ?? [])
        if (
          /packages\/platform\/src\/(?:package|desktop)-folder\.ts$/.test(id.replaceAll('\\', '/'))
        )
          errors.push(`${kind} first open holds the package-folder code: ${id}`)
  return errors
}

/**
 * What the SVG editor loads on use, never at its opening (svg-editor.md, Export and Inspector
 * tabs; Trace image; svg-asset-library.md, 10): the Embed fonts list, the inspector tabs other
 * than Properties, Animate mode's timeline, the motion library and Trace image.
 * @type {[RegExp, string][]}
 */
const svgOnUse = [
  [/apps\/svg\/src\/utils\/font-embed-keys\.ts$/, 'the font embedding list'],
  [
    /apps\/svg\/src\/components\/(?:LayersPanel\/LayersPanel|BonesPanel\/BonesPanel|SwatchesPanel\/SwatchesPanel)\.svelte$/,
    'an inspector tab but Properties',
  ],
  [/apps\/svg\/src\/components\/Timeline\//, 'the timeline'],
  // the motion library's code, with the Bones panel (svg-asset-library.md, 10)
  [/apps\/svg\/src\/library\/(?:motion|clips)\.ts$/, 'the motion library'],
  // Trace image: the dialog, its strings, client, worker and tracer (svg-editor.md, Trace image)
  [/(?:apps\/svg\/src\/(?:trace|i18n\/trace)\/|packages\/trace-wasm\/)/, 'the image tracer'],
]

/**
 * What the Music editor loads on use, never at its opening (music/editor.md, Selection): the
 * reader of MusicXML from another application's clipboard, and the ZIP code of a compressed one.
 * @type {[RegExp, string][]}
 */
const musicOnUse = [
  [
    /packages\/music-core\/src\/interchange\/(?:musicxml|musicxml-import|musicxml-notes|musicxml-directions|musicxml-parts|musicxml-tab|mscx)\.ts$/,
    'the MusicXML reader',
  ],
  [/node_modules\/fflate\//, 'the ZIP code'],
]

/**
 * What the PDF editor loads on use (editors/pdf.md, Loaded on use): node-forge as a whole, for
 * signatures, and the runner of form scripts, whose Worker holds QuickJS.
 * @type {[RegExp, string][]}
 */
const pdfOnUse = [
  [/node_modules\/node-forge\/lib\/index\.js$/, 'all of node-forge'],
  [/apps\/pdf\/src\/engine\/forms\/scriptRunner\.ts$/, 'the runner of form scripts'],
]

/** @type {[string, string, [RegExp, string][]][]} */
const onUseOfKinds = [
  ['svg', 'SVG', svgOnUse],
  ['music', 'Music', musicOnUse],
  ['pdf', 'PDF', pdfOnUse],
]

export function onUseOpeningErrors(preload, report) {
  const errors = []
  for (const [kind, name, onUse] of onUseOfKinds)
    for (const file of new Set(preload.opening?.[kind] ?? []))
      for (const id of report.modules?.[file] ?? [])
        for (const [pattern, what] of onUse)
          if (pattern.test(id.replaceAll('\\', '/')))
            errors.push(`${name} first open holds ${what}: ${id}`)
  return errors
}

/**
 * The effect runner's Worker, and the effect runner with the effect dialog (one chunk,
 * `effect-run`), load with the first effect, never at Audio's opening; nor does it hold the
 * unit field they draw, the save code or a Select (audio.md, Budgets).
 */
export function audioEffectOpeningErrors(preload) {
  return (preload.opening?.audio ?? []).flatMap((file) =>
    /(?:^|\/)effect\.worker-[\w-]+\.js$/.test(file)
      ? [`Audio's first open holds the effect Worker ${file}.`]
      : /(?:^|\/)effect-run-[\w-]+\.js$/.test(file)
        ? [`Audio's first open holds the effect runner and dialog ${file}.`]
        : /(?:^|\/)(?:unit-field|sound-tags|menu-select)-[\w-]+\.js$/.test(file)
          ? [`Audio's first open holds ${file.split('/').pop()}.`]
          : [],
  )
}

/**
 * Audio's offline copy, its likely and on-use parts with it, holds no 3D, artboard export or
 * canvas, or image editor code: Rollup can group an Audio part with the video export (the MP3
 * encoder's shared chunk), which brings three.js and the artboard into Audio's idle preload
 * (config/shared-helpers.ts, oggOpus and audioFlac; audio.md, Budgets).
 */
export function audioOfflineErrors(preload, report) {
  // the artboard's strings-in shares the chunk of the sounds' names (config/shared-helpers.ts)
  const foreign =
    /(?:^|\/)(?:node_modules\/three\/|packages\/image-editor\/|packages\/artboard\/src\/(?:export|components)\/)/
  return (preload.editors?.audio ?? []).flatMap((file) => {
    const module = (report.modules?.[file] ?? []).find((id) =>
      foreign.test(id.replaceAll('\\', '/')),
    )
    return module ? [`Audio's offline copy holds ${file}, with ${module}.`] : []
  })
}

/**
 * The platform's entry chunk is in the shell and most editors' first opens: the agent RPC (the shell's and
 * the editor frame's, imported from `@gladoffice/platform/agent-rpc`) stays out of it, so a
 * page editor (a viewer, Audio, Image, SVG) does not load it (docs/spec/agent-rpc.md).
 */
export function platformEntryErrors(report) {
  const errors = []
  for (const [chunk, modules] of Object.entries(report.modules ?? {})) {
    const ids = modules.map((id) => id.replaceAll('\\', '/'))
    if (
      chunk.startsWith('worker:') ||
      !ids.some((id) => id.endsWith('packages/platform/src/index.ts'))
    )
      continue
    for (const id of ids)
      if (id.endsWith('packages/platform/src/agent-rpc.ts'))
        errors.push(`The platform's entry chunk ${chunk} holds the agent RPC: ${id}`)
  }
  return errors
}

/**
 * The rule for middle, Ctrl and ⌘ clicks loads after the first paint (apps/web/config/
 * shared-helpers.ts, middleClick; coordinator, owner-delegated, 2026-11-20): its chunk is in no
 * editor's first open.
 */
export function middleClickOpeningErrors(preload) {
  const errors = []
  for (const [kind, files] of Object.entries(preload.opening ?? {}))
    for (const file of files)
      if (/(?:^|\/)middle-click-[\w-]+\.js$/.test(file))
        errors.push(`${kind} first open loads ${file}, which loads after the first paint.`)
  return errors
}
