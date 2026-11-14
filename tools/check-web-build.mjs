// SPDX-License-Identifier: Apache-2.0
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { resolve, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompress, constants, gzipSync } from 'node:zlib'
import { promisify } from 'node:util'
import { categoryFileBudget } from '../packages/templates/scripts/catalog-files.mjs'
import { pictureSite } from '../packages/templates/scripts/picture-sites.mjs'
import { libraryBudget, musicLibraryErrors } from '../packages/music-library/scripts/budgets.mjs'

export { musicLibraryErrors }

const banned =
  /(?:^|[/\\])(?:ee|electron|electron-updater|electron-vite)(?:[/\\]|$)|[/\\]src[/\\](?:main|preload)[/\\]|__vite-browser-external|node:/
// editor code: the apps (the SVG editor among them), the Design and Slides editor with its pptx engines, the font
// catalogue, and the editors' large dependencies
const editorCode =
  /apps\/(?:docs|sheets|pdf|code|music|svg)\/src\/|packages\/(?:docs-core|artboard|fonts|music-core|music-library|pptx-[\w-]+)\/src\/|node_modules\/(?:react|react-dom|pdfjs-dist|@codemirror|@univerjs|vexflow|@vexflow-fonts|@tonaljs)\//

/** quality.md (Budgets): Sheets first-open JavaScript and CSS, the engine WASM excluded. */
export const SHEETS_FIRST_OPEN_BROTLI = 1664 * 1024
/** quality.md (Budgets): Docs first-open JavaScript and CSS, measured 918 KiB plus 3 %. */
export const DOCS_FIRST_OPEN_BROTLI = 946 * 1024

/**
 * quality.md (Budgets): the files an editor's first open downloads, one request each
 * (`editor-preload.json` → `opening`, the editor's own files after the shell and the
 * editor bootstrap). Set on 2026-11-10 at the measured count plus one or two; a new
 * chunk that pushes an editor over is merged or deferred, never budgeted in.
 */
export const FIRST_OPEN_REQUESTS = {
  docs: 70,
  sheets: 34,
  slides: 128,
  design: 128,
  pdf: 42,
  code: 21,
  music: 25,
  picture: 20,
  // the SVG editor (svg-editor.md, Shell): measured 13 on 2026-11-12, plus one
  svg: 14,
  // the viewers and Audio (viewers.md, Budgets): measured 2026-11-12 plus two, at most 12
  audio: 12,
  ebook: 10,
  archive: 11,
  font: 11,
  email: 12,
  calendar: 11,
  notebook: 12,
  video: 10,
  model: 10,
  // the Beta viewers (viewers.md, Budgets): measured 8 each on 2026-11-12, plus two
  paged: 10,
  cad: 10,
  // the 3D editor (scene3d.md, Budgets): measured 12 on 2026-11-12
  scene3d: 12,
  // the hex viewer (conversions.md, Budgets)
  hex: 20,
}

/**
 * What Docs loads on use, never at its opening (editors.md, Docs, First open; quality.md,
 * Budgets): the picture decoders, the ribbon tabs but Home, the dialogs, the side panels,
 * React, the pptx writer and the language detector of the exports.
 */
const docsOnUse =
  /packages\/docx-engine\/src\/(?:metafile|tiff)\.ts$|packages\/docx-engine\/src\/vendor\/emf-converter\/|node_modules\/utif2\/|apps\/docs\/src\/web-svelte\/(?:Insert|Draw|Design|Layout|References|Review|View|HeaderFooterTools|TableDesign|TableLayout|PictureTab|ShapeFormatTab|Shortcuts|InsertDialog|FieldDialog|Zoom|InsertEquation|ImageViewer|FontDialog|ParagraphDialog|TablePropertiesDialog|TableCellsDialog|DefineBulletDialog|DefineNumberFormatDialog|DefineMultilevelDialog|SetNumberingValueDialog|AdjustListIndentsDialog|PromptModal|PagePreview|Print|WordCount|AutoCorrect|Preferences|ProtectDialog|PasswordDialog|PageNumberFormat|PasteSpecial|StyleDialog|CropDialog|NavigationPane|MarkdownTools|CommentsPanel|StylesPane|ComparePanel)\.svelte$|node_modules\/react\/|packages\/pptx-engine\/src\/generate\.ts$|packages\/templates\/scripts\/detect-lang\.mjs$/

/** Docs dictionaries of another language than English (editors.md, Docs, First open). */
const docsOtherLanguage =
  /packages\/docs-core\/src\/i18n\/(?:ai|app|ribbon)\/(?!en\.ts$)[\w-]+\.ts$/

const sheetsDeferred =
  /@univerjs\/sheets-formula\/lib\/(?:es|cjs)\/locale\/en-US\.js|apps\/sheets\/src\/renderer\/(?:plan-operations|op-executor|print-html|print-visuals|table-export|WorkbookVisuals|ai\/(?:app-agent|shared-agent|tools|workbook-skill|workbook-readers|workbook-search|formula-audit|aggregate-range))\.tsx?$|apps\/sheets\/src\/shared\/json-table\.ts$/

/**
 * The main site (`dist`): one Cloudflare static-assets Workers project, 100,000 files a
 * version, checked against 99,000 (docs/spec/architecture.md, Build and hosting).
 */
export const MAIN_SITE_FILES = 99_000
/** each asset site (templates, pictures, fonts, thumbnails, previews): a free Pages project */
const HOST_FILES = 20_000
/** both hosts serve at most 25 MiB a file */
const HOST_FILE_BYTES = 25 * 1024 * 1024
// template content: every build serves it as files (docs/spec/architecture.md, Templates)
const templateContent =
  /packages\/templates\/(?:templates\/|assets\/img\/|generated\/|src\/(?:bundled\.ts|catalog-bundled\.ts|catalog\/|search\/|library\/))/

// music library content: every build serves it as files beside the templates
// (docs/spec/music-library.md, Served files)
const musicLibraryContent = /packages\/music-library\/(?:library|translations)\//

// hosted font files other than the catalogue: every build serves them as files
// (docs/spec/architecture.md, Fonts site)
const hostedFontFile = /packages\/fonts\/hosted\/(?!manifest\.json(?:$|\?))/

/** quality.md (Budgets): stylepick's picker data per language and its entry, gzip */
export const PICKER_BROWSE_GZIP = 80 * 1024
export const PICKER_SEARCH_GZIP = 320 * 1024
export const PICKER_NAMES_GZIP = 32 * 1024
export const PICKER_GZIP = 20 * 1024
export const PROMPT_GZIP = 20 * 1024
const promptModule = /packages\/stylepick\/src\/prompt\//
const pickerModule = /packages\/stylepick\/src\/picker\//
// stylepick itself, and the picker dialog with the modules only it uses (loaded on demand)
const stylepickOrPicker =
  /packages\/stylepick\/|packages\/artboard\/src\/stylepicker\/(?:StylePicker|StyleCardView|search|filter|virtual|storage)\b/
/** quality.md (Budgets): stylepick's engine chunk, gzip */
export const ENGINE_GZIP = 42 * 1024
// its data hash is shared with the picker entry, so it may be a chunk of its own
const engineModule = /packages\/stylepick\/src\/engine\/(?!data-hash\.)/
// Start blank (stylepick.md 5.8.13): its own entry, loaded on the first Start blank
const blankModule = /packages\/stylepick\/src\/engine\/blank\./
const catalogueIndex = /packages\/templates\/src\/index\.json(?:$|\?)/

/**
 * quality.md (Budgets): each file of the template catalogue and search data within its
 * own Brotli ceiling (`categoryFileBudget`), counted per category; `files` as
 * `{ path, brotli }` below the template files (`catalog/…`, `search/…`). No ceiling covers
 * every category: Template library is their sum (`templateDataSizes`).
 */
export function templateDataErrors(files) {
  if (!files.some((file) => file.path.startsWith('catalog/')))
    return ['Missing the template catalogue (catalog/<category>.json)']
  const errors = []
  for (const { path, brotli } of files) {
    const budget = categoryFileBudget(path)
    if (budget !== undefined && brotli >= budget)
      errors.push(
        `${path} is ${(brotli / 1024).toFixed(1)} KiB Brotli, over its budget of ${budget / 1024} KiB.`,
      )
  }
  return errors
}

/**
 * Each category's catalogue and search file sizes (`{ brotli, gzip }`), the totals that
 * Template library fetches (every category's catalogue, then every category's search file),
 * and the per-language lexicon shards; names files are left out (one language's at a time).
 */
export function templateDataSizes(files) {
  const zero = () => ({ brotli: 0, gzip: 0 })
  const byCategory = new Map()
  const all = { catalogue: zero(), search: zero() }
  const shards = { count: 0, brotli: 0, largest: 0 }
  for (const { path, brotli, gzip } of files) {
    if (/^search\/lexicon\.[a-zA-Z-]+\.\d+\.json$/.test(path)) {
      shards.count++
      shards.brotli += brotli
      shards.largest = Math.max(shards.largest, brotli)
      continue
    }
    const match = path.match(/^(catalog|search)\/([a-z-]+)\.json$/)
    if (!match) continue
    const kind = match[1] === 'catalog' ? 'catalogue' : 'search'
    const category = match[2]
    if (!byCategory.has(category))
      byCategory.set(category, { category, catalogue: zero(), search: zero() })
    byCategory.get(category)[kind] = { brotli, gzip }
    all[kind].brotli += brotli
    all[kind].gzip += gzip
  }
  const categories = [...byCategory.values()].sort((a, b) => (a.category < b.category ? -1 : 1))
  return { categories, all, shards }
}

const brotli11 = promisify(brotliCompress)

/** The category data files below `root` with their Brotli (quality 11) and gzip sizes. */
async function measureTemplateData(root) {
  const paths = ['catalog', 'search'].flatMap((folder) =>
    existsSync(resolve(root, folder))
      ? readdirSync(resolve(root, folder))
          .filter((name) => name.endsWith('.json'))
          .map((name) => `${folder}/${name}`)
      : [],
  )
  // the thread pool compresses several files at once
  return Promise.all(
    paths.map(async (path) => {
      const bytes = readFileSync(resolve(root, path))
      const brotli = await brotli11(bytes, {
        params: {
          [constants.BROTLI_PARAM_QUALITY]: 11,
          [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
        },
      })
      return { path, brotli: brotli.length, gzip: gzipSync(bytes, { level: 9 }).length }
    }),
  )
}

/**
 * The style picker's rules (quality.md, Budgets: stylepick picker): the chunk with the picker
 * entry within 20 KB gzip; no stylepick or picker UI in the initial JavaScript or the
 * template catalogue index's chunk.
 */
export function pickerErrors(report) {
  const errors = []
  const gzip = new Map((report.sizes ?? []).map((entry) => [entry.file, entry.gzip]))
  const initial = new Set((report.initialJavaScript ?? []).map((entry) => entry.file))
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const ids = modules.map((id) => id.replaceAll('\\', '/'))
    const size = gzip.get(chunk)
    if (ids.some((id) => pickerModule.test(id)) && size !== undefined && size > PICKER_GZIP)
      errors.push(
        `${chunk} (stylepick's picker) is ${size} bytes gzip, over its budget of ${PICKER_GZIP / 1024} KB.`,
      )
    if (ids.some((id) => promptModule.test(id)) && size !== undefined && size > PROMPT_GZIP)
      errors.push(
        `${chunk} (stylepick's prompt) is ${size} bytes gzip, over its budget of ${PROMPT_GZIP / 1024} KB.`,
      )
    const styled = ids.find((id) => stylepickOrPicker.test(id))
    if (styled && initial.has(chunk))
      errors.push(`Style picker code entered the initial shell: ${styled}`)
    if (styled && ids.some((id) => catalogueIndex.test(id)))
      errors.push(`Style picker code entered the template catalogue index's chunk: ${styled}`)
  }
  return errors
}

/** quality.md (Budgets): each file of the picture library's browser index, gzip */
export const PICTURE_INDEX_GZIP = 48 * 1024
const pictureLibraryModule = /packages\/templates\/src\/picture-(?:library|rank)\.ts/

/**
 * The picture library (quality.md, Budgets; editors.md, Library pictures): its module
 * stays out of the initial JavaScript and the template catalogue index's chunk.
 */
export function pictureLibraryErrors(report) {
  const errors = []
  const initial = new Set((report.initialJavaScript ?? []).map((entry) => entry.file))
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const ids = modules.map((id) => id.replaceAll('\\', '/'))
    const found = ids.find((id) => pictureLibraryModule.test(id))
    if (!found) continue
    if (initial.has(chunk)) errors.push(`The picture library entered the initial shell: ${found}`)
    if (ids.some((id) => catalogueIndex.test(id)))
      errors.push(`The picture library entered the template catalogue index's chunk: ${found}`)
  }
  return errors
}

/**
 * The picture library's browser index (IMAGES.md §12), `files` as `{ path, gzip }` below
 * the template files' `library/` folder: each within 48 KB gzip (the shards, the extra
 * shards, the sentence files and the names files alike); an error without `index.json`
 * and, given its content `head`, for each file it lists (every part of a shard, every
 * extra shard, each with its sentence file) that is missing.
 */
export function pictureIndexErrors(files, head) {
  const errors = []
  if (!files.some(({ path }) => path === 'index.json'))
    errors.push('Missing the picture index (library/index.json)')
  const have = new Set(files.map(({ path }) => path))
  const listed = [...(head?.parts ?? []).flat(), ...(head?.extra ?? [])]
  for (const stem of listed)
    for (const path of [`${stem}.json`, `${stem}.text.json`])
      if (!have.has(path)) errors.push(`Missing library/${path}, which library/index.json lists`)
  for (const { path, gzip } of files)
    if (gzip > PICTURE_INDEX_GZIP)
      errors.push(
        `library/${path} is ${gzip} bytes gzip, over the picture index budget of ${PICTURE_INDEX_GZIP / 1024} KB.`,
      )
  return errors
}

/**
 * The picker's data files (quality.md, Budgets; stylepick.md 7.1), `files` as
 * `{ path, gzip }` below the template files' `stylepick/` folder: each language's
 * `browse-<lang>.json` within 80 KB gzip, `search-<lang>.json` within 320 KB and
 * `style-names-<lang>.json` within 32 KB; an error when the English browse or names file is
 * missing.
 */
export function pickerDataErrors(files) {
  const errors = []
  const budgets = {
    browse: PICKER_BROWSE_GZIP,
    search: PICKER_SEARCH_GZIP,
    'style-names': PICKER_NAMES_GZIP,
  }
  const picker = files.flatMap(({ path, gzip }) => {
    const kind = /(?:^|\/)picker\/(browse|search|style-names)-[\w-]+\.json$/.exec(path)?.[1]
    return kind ? [{ path, gzip, kind }] : []
  })
  for (const kind of ['browse', 'style-names'])
    if (!picker.some(({ path }) => path.endsWith(`picker/${kind}-en.json`)))
      errors.push(`Missing stylepick's picker data (picker/${kind}-en.json)`)
  for (const { path, gzip, kind } of picker) {
    const budget = budgets[kind]
    if (gzip > budget)
      errors.push(
        `stylepick/${path} is ${gzip} bytes gzip, over the picker ${kind} budget of ${budget / 1024} KB.`,
      )
  }
  return errors
}

/**
 * stylepick's engine (quality.md, Budgets: the engine chunk): errors when a worker bundles
 * its own copy (the preview worker imports the page's chunk, so the second load is a cache
 * hit), when more than one chunk holds it (Start blank, `engine/blank.ts`, may be one chunk of
 * its own beside the entry), or when a chunk is over 42 KB gzip (the entry is code only; the
 * style data is static files); `sizes` for the build's summary.
 */
export function engineChecks(report) {
  const errors = []
  const sizes = []
  const gzip = new Map((report.sizes ?? []).map((entry) => [entry.file, entry]))
  const chunks = Object.entries(report.modules).filter(([, modules]) =>
    modules.some((id) => engineModule.test(id.replaceAll('\\', '/'))),
  )
  for (const [chunk] of chunks) {
    if (chunk.startsWith('worker:')) {
      errors.push(`${chunk} bundles stylepick's engine; the worker must import the page's chunk`)
      continue
    }
    const size = gzip.get(chunk)
    if (!size) continue
    sizes.push(size)
    if (size.gzip > ENGINE_GZIP)
      errors.push(
        `${chunk} (stylepick's engine) is ${(size.gzip / 1024).toFixed(1)} KB gzip, over its budget of ${ENGINE_GZIP / 1024} KB.`,
      )
  }
  // a chunk whose only engine module is Start blank's may stand beside the entry's
  const page = chunks.filter(([chunk]) => !chunk.startsWith('worker:'))
  const onlyBlank = ([, modules]) =>
    modules
      .map((id) => id.replaceAll('\\', '/'))
      .every((id) => !engineModule.test(id) || blankModule.test(id))
  const blank = page.filter(onlyBlank).length
  const entry = page.length - blank
  if (entry > 1 || blank > 1)
    errors.push(
      `stylepick's engine is in ${entry} chunks besides Start blank (${blank}): ${page.map(([c]) => c).join(', ')}`,
    )
  return { errors, sizes }
}

/**
 * docs/spec/picture-editor.md (Full picture editor, Budgets): the whole editor with every
 * module loaded, and the patch worker, Brotli
 */
export const PICTURE_EDITOR_BROTLI = 260 * 1024
/**
 * docs/spec/picture-editor.md (Full picture editor, Budgets): the picture editor's first open
 * (`editor-preload.json` → `opening.picture`), Brotli: its size at the end of the tools series
 * rounded up to the next KiB. Nothing of the full editor may add to it.
 */
export const PICTURE_FIRST_OPEN_BROTLI = 93 * 1024
const PICTURE_PATCH_BROTLI = 20 * 1024
const pictureModule = /packages\/picture-editor\/src\//
const patchModule = /packages\/picture-editor\/src\/patch(?:match|\.worker)\.ts/

/**
 * The picture editor (picture-editor.md, Budgets): its own page chunks together within
 * 120 KiB Brotli, the patch worker within 20 KiB; `sizes` for the build's summary.
 */
export function pictureEditorChecks(report) {
  const errors = []
  const size = new Map((report.sizes ?? []).map((entry) => [entry.file, entry]))
  let editor = 0
  let patch = 0
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const ids = modules.map((id) => id.replaceAll('\\', '/'))
    if (!ids.some((id) => pictureModule.test(id))) continue
    const file = chunk.replace(/^worker:/, '')
    const brotli = size.get(file)?.brotli ?? 0
    if (chunk.startsWith('worker:')) {
      if (ids.some((id) => patchModule.test(id))) patch += brotli
      continue
    }
    if (ids.some((id) => patchModule.test(id)))
      errors.push(`${chunk} bundles the patch fill on the page; it belongs in its worker`)
    // the editor's own chunks: mostly its modules (a shared chunk is counted elsewhere)
    if (ids.filter((id) => pictureModule.test(id)).length * 2 >= ids.length) editor += brotli
  }
  if (editor > PICTURE_EDITOR_BROTLI)
    errors.push(
      `The picture editor is ${(editor / 1024).toFixed(1)} KiB Brotli, over its budget of ${PICTURE_EDITOR_BROTLI / 1024} KiB.`,
    )
  if (patch > PICTURE_PATCH_BROTLI)
    errors.push(
      `The picture patch worker is ${(patch / 1024).toFixed(1)} KiB Brotli, over its budget of ${PICTURE_PATCH_BROTLI / 1024} KiB.`,
    )
  return { errors, sizes: { editor, patch } }
}

/** the picture editor's first open in Brotli bytes, and an error when it is over `cap` */
export function pictureFirstOpen(preload, report, cap = PICTURE_FIRST_OPEN_BROTLI) {
  const size = new Map((report.sizes ?? []).map((entry) => [entry.file, entry.brotli ?? 0]))
  const bytes = [...new Set(preload.opening?.picture ?? [])].reduce(
    (sum, file) => sum + (size.get(file) ?? 0),
    0,
  )
  const errors =
    bytes > cap
      ? [
          `The picture editor's first open is ${(bytes / 1024).toFixed(1)} KiB Brotli, over its cap of ${cap / 1024} KiB.`,
        ]
      : []
  return { errors, bytes }
}

/**
 * the picture formats loaded on use (picture-editor.md, Formats) and their libraries, and
 * the PDF editor's renderer, which draws a PDF page as a picture
 */
const pictureFormatModule =
  /packages\/picture-editor\/src\/formats\/|node_modules\/(?:ag-psd|utif2|gifenc|gifuct-js|js-binary-schema-parser|@jsquash\/avif|@embedpdf\/pdfium)\//

/**
 * The picture formats loaded on use (picture-editor.md, Budgets): none of their code is in
 * the picture editor's first open or the initial shell; `sizes` gives each format's own
 * chunks (Brotli) and the AVIF encoder's WebAssembly, for the build's summary.
 */
export function pictureFormatChecks(report) {
  const errors = []
  const size = new Map((report.sizes ?? []).map((entry) => [entry.file, entry]))
  const firstOpen = new Set(report.firstOpen?.picture ?? [])
  const initial = new Set((report.initialJavaScript ?? []).map((entry) => entry.file))
  const sizes = {}
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const ids = modules.map((id) => id.replaceAll('\\', '/'))
    const found = ids.find((id) => pictureFormatModule.test(id))
    if (!found) continue
    const file = chunk.replace(/^worker:/, '')
    if (firstOpen.has(file))
      errors.push(`A picture format entered the picture editor's first open: ${found}`)
    if (initial.has(file)) errors.push(`A picture format entered the initial shell: ${found}`)
    const own = ids
      .map((id) => /packages\/picture-editor\/src\/formats\/([\w-]+)/.exec(id)?.[1])
      .find(Boolean)
    if (!own) continue
    const name = own.startsWith('avif')
      ? 'avif'
      : own === 'formats'
        ? 'worker'
        : own === 'run'
          ? 'loader'
          : own
    sizes[name] = (sizes[name] ?? 0) + (size.get(file)?.brotli ?? 0)
  }
  for (const file of firstOpen)
    if (/avif_enc.*\.wasm$/.test(file))
      errors.push(`The AVIF encoder entered the picture editor's first open: ${file}`)
  const wasm = (report.sizes ?? []).find((entry) => /avif_enc[^/]*\.wasm$/.test(entry.file))
  if (wasm) sizes['avif wasm'] = wasm.brotli ?? 0
  return { errors, sizes }
}

/**
 * the parts of the picture editor loaded on use (picture-editor.md, Budgets), and the
 * templates package's picture library module, which only its library browser loads
 */
const pictureLazyModule =
  /packages\/picture-editor\/src\/(?:agent\/(?!lazy\.ts)|adjust\/|library\/|layers\/|filters\/|warp\/|size\/|tools\/(?:magnetic|quick-select)\.ts|tools\/pen[^/]*\.ts|ShortcutsDialog\.svelte)|packages\/templates\/src\/picture-(?:library|rank|search)\.ts/

/**
 * The adjustments, the magnetic lasso, the Keyboard shortcuts list, the library browser
 * with the picture library module, the AI's agent surface (all of `src/agent/` but its small
 * lazy loader; picture-editor.md, AI) and the full editor's parts (the layer model, filters,
 * warps, quick selection, the pen and Image size; picture-editor.md, Budgets) load on use: none of
 * their modules is in the picture editor's first open.
 */
export function pictureLazyErrors(report) {
  const firstOpen = new Set(report.firstOpen?.picture ?? [])
  const errors = []
  for (const [chunk, modules] of Object.entries(report.modules)) {
    if (!firstOpen.has(chunk.replace(/^worker:/, ''))) continue
    for (const id of modules.map((m) => m.replaceAll('\\', '/')))
      if (pictureLazyModule.test(id))
        errors.push(`A part loaded on use entered the picture editor's first open: ${id}`)
  }
  return errors
}

/**
 * Slides and Design conversions (conversions.md, Budgets): the handouts writer and the
 * Design → Word exporter (with pdf2docx) load on their export, never in the initial
 * shell or in the Slides or Design first open (the build's first-open list and the
 * preload's opening list).
 */
const slidesConversion =
  /packages\/artboard\/src\/export\/(?:handouts|docx)\.ts$|packages\/pdf2docx\/src\//
export function slidesConversionErrors(report, preload = {}) {
  const errors = []
  const initial = new Set((report.initialJavaScript ?? []).map((entry) => entry.file))
  const opening = new Set(
    ['slides', 'design'].flatMap((kind) => [
      ...(report.firstOpen?.[kind] ?? []),
      ...(preload.opening?.[kind] ?? []),
    ]),
  )
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const file = chunk.replace(/^worker:/, '')
    if (!initial.has(file) && !opening.has(file)) continue
    for (const id of modules.map((m) => m.replaceAll('\\', '/')))
      if (slidesConversion.test(id))
        errors.push(
          initial.has(file)
            ? `A Slides or Design conversion entered the initial shell: ${id}`
            : `A Slides or Design conversion entered the Slides or Design first open: ${id}`,
        )
  }
  return errors
}

/**
 * The picture editor's decoder (conversions.md, 8. PDF, and Budgets): the PDF editor loads
 * it only when an AVIF, TIFF, HEIC/HEIF or PSD picture becomes a page, so none of the
 * picture editor's code or format libraries is in the PDF editor's first open.
 */
export function pdfPictureDecoderErrors(report) {
  const errors = []
  for (const file of new Set(report.firstOpen?.pdf ?? []))
    for (const id of [...(report.modules[file] ?? []), ...(report.modules[`worker:${file}`] ?? [])])
      // PDFium is the PDF editor's own renderer (the picture editor borrows it for a PDF page)
      if (
        pictureModule.test(id.replaceAll('\\', '/')) ||
        (pictureFormatModule.test(id) && !/node_modules\/@embedpdf\/pdfium\//.test(id))
      )
        errors.push(`The picture decoder entered the PDF editor's first open: ${id}`)
  return errors
}

/**
 * The viewers and Audio (viewers.md and audio.md, Budgets): each kind's own code, three.js
 * and foliate-js with theirs; the frame every viewer shares.
 */
const viewerCode = {
  ebook: /packages\/ebook\/src\//,
  archive: /packages\/viewer-archive\/src\//,
  font: /packages\/viewer-font\/src\//,
  email: /packages\/viewer-email\/src\//,
  calendar: /packages\/viewer-calendar\/src\//,
  notebook: /packages\/viewer-notebook\/src\//,
  video: /packages\/viewer-video\/src\//,
  model: /packages\/viewer-model\/src\//,
  // Beta: DjVu & XPS with the DjVu decoder, CAD drawing (viewers.md, Budgets)
  paged: /packages\/viewer-paged\/src\/|packages\/djvu\/src\//,
  cad: /packages\/viewer-cad\/src\//,
  audio: /apps\/audio\/src\/|packages\/audio-core\/src\//,
  scene3d:
    /apps\/scene3d\/src\/|packages\/scene3d-core\/src\/(?:doc|recipe|render|anim|agent|mesh)\/|packages\/model-library\/|node_modules\/three-(?:bvh-csg|mesh-bvh)\//,
  // the hex viewer (conversions.md, Budgets)
  hex: /packages\/viewer-hex\/src\//,
}
const viewerKit = /packages\/viewer-kit\/src\//
/**
 * What the 3D viewer and the 3D editor share (scene3d.md, Budgets): three.js and core's
 * `./io` and `./view`; each counts it in its own first open.
 */
const shared3d = /node_modules\/three\/|packages\/scene3d-core\/src\/(?:io|view)\//
const sharing3d = new Set(['model', 'scene3d'])
/** first-open code of each kind, Brotli: its own chunks (viewers.md, Budgets) */
export const VIEWER_FIRST_OPEN_BROTLI = {
  ebook: 250 * 1024,
  archive: 60 * 1024,
  font: 60 * 1024,
  email: 60 * 1024,
  calendar: 60 * 1024,
  notebook: 60 * 1024,
  video: 60 * 1024,
  model: 250 * 1024,
  paged: 60 * 1024,
  cad: 60 * 1024,
  audio: 150 * 1024,
  // measured 189.8 KiB on 2026-11-12 (scene3d.md, Budgets)
  scene3d: 200 * 1024,
  hex: 20 * 1024,
}
/**
 * the parts each loads on the action that needs it: the 7z reader, the KF8, EPUB and PDF
 * writers and the other converters, the three.js exporters, the video muxers and GIF
 * encoder, the audio encoders, noise reduction and the tempo and pitch code, the Audio agent,
 * the email sanitizer and the Notebook's highlighter, the 3D editor's parts of scene3d-core
 * (the document, recipes, rendering, the gizmo), and the viewers' agent surface and readers
 * (viewers.md, AI)
 */
const viewerLazyModule = new RegExp(
  [
    /packages\/viewer-archive\/src\/(?:sevenzip|lzma)\.ts/,
    /packages\/ebook\/src\/(?:kf8-write|epub-write|html-epub|convert\/(?:azw3|pdf|docx))\.ts/,
    // the sanitizer loads for an HTML body and with the Notebook's Markdown tools
    /packages\/viewer-email\/src\/(?:text-pdf|email-pdf|eml-write|sanitize)\.ts/,
    /packages\/viewer-calendar\/src\/xlsx\.ts/,
    // the Notebook's highlighter loads with a parser for the notebook's language
    /packages\/viewer-notebook\/src\/(?:pdf|py)\.ts|node_modules\/@lezer\/highlight\//,
    /packages\/viewer-font\/src\/woff2-write\.ts/,
    // DjVu & XPS: the DjVu decoder and its worker, the XPS reader (each for its format), the
    // PDF and PNG writers; CAD drawing: its PNG and PDF writers (viewers.md, Budgets)
    /packages\/djvu\/src\/|packages\/viewer-paged\/src\/(?:djvu(?:-decoder|-server|-worker)?|convert|png)\.ts|packages\/viewer-paged\/src\/xps\//,
    /packages\/viewer-cad\/src\/(?:png|pdf)\.ts/,
    /node_modules\/three\/examples\/jsm\/exporters\//,
    /packages\/scene3d-core\/src\/(?:doc|recipe|render|anim|agent|mesh)\/|packages\/scene3d-core\/src\/view\/(?:gizmo|edit-overlay)\.ts|node_modules\/three\/examples\/jsm\/controls\/TransformControls/,
    /packages\/viewer-video\/src\/(?:encode|gif|media)\.ts|node_modules\/(?:mediabunny|gifenc)\//,
    /packages\/audio-core\/src\/(?:encoders\/|flac\.ts|noise\.ts|stretch\.ts)|apps\/audio\/src\/encode\//,
    // the Audio editor's agent, loaded with the first agent call (audio.md, AI)
    /apps\/audio\/src\/agent\/surface\.ts|packages\/audio-core\/src\/inspect\.ts/,
    /node_modules\/pdf-lib\//,
    /packages\/viewer-kit\/src\/agent\.ts|packages\/(?:ebook|viewer-[a-z]+)\/src\/reader\.ts/,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
)
/**
 * the 3D editor's parts loaded on use (scene3d.md, Budgets): CSG, the OBJ and STL writers,
 * the decoders, the library browser and catalogue, the render dialog and rendering, the
 * gallery recipes, the timeline and the player, the video export with the Video viewer's
 * muxers and GIF writer, edit mode and the polygon tools, and the agent
 */
const scene3dLazyModule = new RegExp(
  [
    /node_modules\/three-(?:bvh-csg|mesh-bvh)\//,
    /node_modules\/three\/examples\/jsm\/(?:exporters\/(?:OBJ|STL)Exporter|loaders\/(?:DRACO|KTX2)Loader|libs\/(?:draco|basis|meshopt))/,
    /apps\/scene3d\/src\/(?:library|render|timeline|video|editmode)\/|packages\/model-library\//,
    /packages\/viewer-video\/src\/(?:formats|gif|media)\.ts|node_modules\/(?:mediabunny|gifenc)\//,
    /packages\/scene3d-core\/src\/(?:render\/|recipe\/gallery\/|agent\/|mesh\/|anim\/(?:index|player)\.ts|doc\/mesh-node\.ts|view\/edit-overlay\.ts)/,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
)

/**
 * The glTF decoders (scene3d.md, Budgets): Draco, meshopt and KTX2/Basis, loaded only for a
 * file that lists them; their modules and their emitted files are in no first open (the 3D
 * viewer and the 3D editor included) and not in the initial shell.
 */
const decoderModule =
  /packages\/scene3d-core\/src\/io\/decoders\.ts$|node_modules\/three\/examples\/jsm\/(?:loaders\/(?:DRACOLoader|KTX2Loader)\.js|libs\/(?:meshopt_decoder|ktx-parse|zstddec)\.module\.js)$/
const decoderFile =
  /(?:^|\/)(?:draco_decoder|draco_wasm_wrapper|basis_transcoder)[^/]*\.(?:js|wasm)$/

/**
 * The 3D model element of Design and Slides (scene3d-embed.md, Budgets): three.js, core,
 * the 3D editor's model library (apps/scene3d, its catalogue) and the element's drawing,
 * live view, insert, linked-tab and website modules load on use, so none is in
 * the initial shell or in Design's or Slides' first open.
 */
const model3dLazyModule =
  /node_modules\/three\/|packages\/scene3d-core\/src\/|apps\/scene3d\/src\/|packages\/model-library\/|packages\/artboard\/src\/model3d\/(?:(?:draw|live|insert|linked)\.ts$|site\/)/

const isVideoPanel = (id) =>
  /packages\/artboard\/src\/components\/video\//.test(id.replaceAll('\\', '/'))

/** Errors for any lazy part of the 3D model element in the shell or a design kind's, a video's or Docs' first open */
export function model3dLazyErrors(report) {
  const errors = []
  const opens = [
    ['the initial shell', (report.initialJavaScript ?? []).map(({ file }) => file)],
    ['design', report.firstOpen?.design ?? []],
    ['slides', report.firstOpen?.slides ?? []],
    ['docs', report.firstOpen?.docs ?? []],
    // a video's first open (video.md, 12): Design's (above) and the timeline's and its stage's chunks
    [
      'video',
      Object.entries(report.modules ?? {})
        .filter(([file, ids]) => !file.startsWith('worker:') && ids.some(isVideoPanel))
        .map(([file]) => file),
    ],
  ]
  for (const [where, files] of opens)
    for (const file of new Set(files))
      for (const id of report.modules?.[file] ?? [])
        if (model3dLazyModule.test(id.replaceAll('\\', '/')))
          errors.push(`A part of the 3D model element loaded on use entered ${where}: ${id}`)
  return errors
}

/** docs/spec/scene3d-embed.md (Live 3D on exported websites): the website viewer, Brotli */
export const MODEL3D_VIEWER_BROTLI = 200 * 1024
const model3dViewerModule = /packages\/artboard\/src\/model3d\/site\/viewer\.ts$/

/**
 * The exported website's 3D viewer (scene3d-embed.md, Budgets): one chunk of the worker
 * pipeline (`?worker&url`), never a page chunk, within 200 KiB Brotli; `bytes` for the summary.
 */
export function model3dViewerChecks(report) {
  const errors = []
  const size = new Map((report.sizes ?? []).map((entry) => [entry.file, entry.brotli ?? 0]))
  const chunks = Object.entries(report.modules ?? {}).filter(([, modules]) =>
    modules.some((id) => model3dViewerModule.test(id.replaceAll('\\', '/'))),
  )
  let bytes = 0
  for (const [chunk, modules] of chunks) {
    // one three.js: a second copy's objects are refused by the first's scene
    const threes = new Set(
      modules
        .map((id) => id.replaceAll('\\', '/'))
        .filter((id) => /\/three\/build\/three\.core\.js$/.test(id)),
    )
    if (threes.size > 1)
      errors.push(
        `${chunk} holds ${threes.size} copies of three.js; the website 3D viewer must hold one`,
      )
    if (!chunk.startsWith('worker:')) {
      errors.push(`${chunk} bundles the website 3D viewer; it must be a file of its own`)
      continue
    }
    bytes += size.get(chunk.replace(/^worker:/, '')) ?? 0
  }
  if (!chunks.length) errors.push('No chunk of the website 3D viewer was built')
  if (chunks.length > 1)
    errors.push(`The website 3D viewer is in ${chunks.length} chunks; it must be one file`)
  if (bytes > MODEL3D_VIEWER_BROTLI)
    errors.push(
      `The website 3D viewer is ${(bytes / 1024).toFixed(1)} KiB Brotli, over its budget of ${MODEL3D_VIEWER_BROTLI / 1024} KiB.`,
    )
  return { errors, bytes }
}

/** Errors for any glTF decoder in the initial shell or in a first open */
export function decoderErrors(report) {
  const errors = []
  const opens = [
    ['the initial shell', (report.initialJavaScript ?? []).map(({ file }) => file)],
    ...Object.entries(report.firstOpen ?? {}).map(([kind, files]) => [
      `${kind}'s first open`,
      files,
    ]),
  ]
  for (const [where, files] of opens)
    for (const file of new Set(files)) {
      if (decoderFile.test(file)) errors.push(`A glTF decoder file entered ${where}: ${file}`)
      for (const id of report.modules?.[file] ?? [])
        if (decoderModule.test(id.replaceAll('\\', '/')))
          errors.push(`A glTF decoder entered ${where}: ${id}`)
    }
  return errors
}

/**
 * The viewers and Audio (viewers.md, Budgets): none of their code in the initial shell or
 * in another kind's first open, each kind's own first-open code within its Brotli budget,
 * and the parts loaded on use out of its first open. `sizes`: each kind's own first-open
 * code, Brotli, for the build's summary.
 */
export function viewerChecks(report) {
  const errors = []
  const brotli = new Map((report.sizes ?? []).map((entry) => [entry.file, entry.brotli ?? 0]))
  const modulesOf = (file) => (report.modules[file] ?? []).map((id) => id.replaceAll('\\', '/'))
  const kindsOf = (id) => [
    ...Object.entries(viewerCode)
      .filter(([, pattern]) => pattern.test(id))
      .map(([kind]) => kind),
    ...(viewerKit.test(id) ? ['viewer'] : []),
    ...(shared3d.test(id) ? ['3d'] : []),
  ]
  for (const { file } of report.initialJavaScript ?? [])
    for (const id of modulesOf(file))
      if (kindsOf(id).length)
        errors.push(`A viewer, Audio or the 3D editor entered the initial shell: ${id}`)
  const sizes = {}
  for (const [kind, files] of Object.entries(report.firstOpen ?? {})) {
    const own = viewerCode[kind]
    const lazy = kind === 'scene3d' ? scene3dLazyModule : viewerLazyModule
    const counts = (id) => own.test(id) || (sharing3d.has(kind) && shared3d.test(id))
    let size = 0
    for (const file of new Set(files)) {
      const ids = modulesOf(file)
      for (const id of ids) {
        // the shared frame belongs in every viewer's first open, nowhere else
        const shares = (other) =>
          other === kind ||
          (other === 'viewer' && own && kind !== 'audio' && kind !== 'scene3d') ||
          (other === '3d' && sharing3d.has(kind))
        if (!kindsOf(id).every(shares))
          errors.push(`Another kind's code entered ${kind}'s first open: ${id}`)
        if (own && lazy.test(id))
          errors.push(`A part loaded on use entered ${kind}'s first open: ${id}`)
      }
      if (own && /\.(?:js|css)$/.test(file) && ids.some(counts)) size += brotli.get(file) ?? 0
    }
    if (!own) continue
    sizes[kind] = size
    const budget = VIEWER_FIRST_OPEN_BROTLI[kind]
    if (size > budget)
      errors.push(
        `${kind}'s own first-open code is ${(size / 1024).toFixed(1)} KiB Brotli, over ${budget / 1024} KiB.`,
      )
  }
  return { errors, sizes }
}

/**
 * Video (video.md, 2, Budgets): the timeline, the audio lanes and pickers, the preview's and
 * the export's sound, the captions (video.md, 10), HyperFrames, the AI's video ops, audio-core and anime.js load only
 * for a video document or on use, never in Design's, Slides' (Website & App is the design
 * editor) or the PDF editor's first open: the build's first-open list and the preload's
 * opening list. The document model (video/model.ts) is every design's.
 */
const videoOnlyModule =
  /packages\/artboard\/src\/(?:components\/video\/|video\/(?!model\.ts)|export\/video\/(?:audio-(?:plan|mix|read)|captions|caption-frames)\.ts|export\/hyperframes\/|agent\/video-(?:ops|audio|captions)\.ts)|packages\/audio-core\/|node_modules\/(?:animejs|@?hyperframes)\//

export function videoFirstOpenErrors(report, preload = {}) {
  const errors = []
  for (const kind of ['design', 'slides', 'pdf'])
    for (const file of new Set([
      ...(report.firstOpen?.[kind] ?? []),
      ...(preload.opening?.[kind] ?? []),
    ]))
      for (const id of report.modules[file] ?? []) {
        const path = id.replaceAll('\\', '/')
        if (videoOnlyModule.test(path))
          errors.push(`Video code entered ${kind}'s first open: ${path}`)
      }
  return errors
}

/** the SVG editor's code: `@gladoffice/svg/artwork` and everything it imports */
const svgEditorModule = /apps\/svg\/src\//

/**
 * The SVG artwork code (svg-editor.md, Artwork in Design and Video) loads only when a
 * document needs it: `@gladoffice/svg/artwork` is a chunk the artboard loads with
 * `import()`, never in the initial shell nor in Design's, Slides' or the PDF editor's first
 * open (the build's first-open list and the preload's opening list). Runs against dist.
 */
export function svgArtworkErrors(report, preload = {}) {
  const errors = []
  const opens = [['the initial shell', (report.initialJavaScript ?? []).map(({ file }) => file)]]
  for (const kind of ['design', 'slides', 'pdf'])
    opens.push([
      `${kind}'s first open`,
      [...(report.firstOpen?.[kind] ?? []), ...(preload.opening?.[kind] ?? [])],
    ])
  for (const [where, files] of opens)
    for (const file of new Set(files))
      for (const id of report.modules?.[file] ?? []) {
        const path = id.replaceAll('\\', '/')
        if (svgEditorModule.test(path)) errors.push(`SVG artwork code entered ${where}: ${path}`)
      }
  const built = Object.values(report.modules ?? {}).some((modules) =>
    modules.some((id) => id.replaceAll('\\', '/').endsWith('apps/svg/src/artwork.ts')),
  )
  if (!built) errors.push('No chunk carries @gladoffice/svg/artwork (apps/svg/src/artwork.ts)')
  return errors
}

/** Code & Text's Save As conversions and their libraries (conversions.md, Budgets) */
const codeConvertModule = /apps\/code\/src\/convert\/|node_modules\/(?:yaml|smol-toml)\//

/**
 * The data and subtitle conversions load on a Save As (conversions.md, Budgets): none of
 * their modules, `yaml` or `smol-toml` is in the initial shell or any editor's first open.
 */
export function codeConvertErrors(report) {
  const errors = []
  const initial = new Set((report.initialJavaScript ?? []).map((entry) => entry.file))
  const firstOpen = new Map()
  for (const [kind, files] of Object.entries(report.firstOpen ?? {}))
    for (const file of files) firstOpen.set(file, [...(firstOpen.get(file) ?? []), kind])
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const found = modules
      .map((id) => id.replaceAll('\\', '/'))
      .find((id) => codeConvertModule.test(id))
    if (!found) continue
    const file = chunk.replace(/^worker:/, '')
    if (initial.has(file)) errors.push(`A Save As conversion entered the initial shell: ${found}`)
    for (const kind of firstOpen.get(file) ?? [])
      errors.push(`A Save As conversion entered the ${kind} first open: ${found}`)
  }
  return errors
}

/**
 * What reads a file its name does not place (conversions.md, Budgets): the magic-byte table,
 * the legacy text reader and the unknown-file routing load only for such a file, so none
 * is in the initial shell or any editor's or viewer's first open. The hex viewer names a
 * file's type with the magic table, which is then its own first-open code.
 */
const unknownFileModules = [
  { name: 'The magic-byte table', pattern: /packages\/platform\/src\/magic\.ts$/, owner: 'hex' },
  { name: 'The legacy text reader', pattern: /packages\/platform\/src\/text-legacy\.ts$/ },
  { name: 'The unknown-file routing', pattern: /apps\/web\/src\/unknown-file\.ts$/ },
]

export function unknownFileErrors(report) {
  const errors = []
  const initial = new Set((report.initialJavaScript ?? []).map((entry) => entry.file))
  const firstOpen = new Map()
  for (const [kind, files] of Object.entries(report.firstOpen ?? {}))
    for (const file of files) firstOpen.set(file, [...(firstOpen.get(file) ?? []), kind])
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const file = chunk.replace(/^worker:/, '')
    for (const id of modules.map((id) => id.replaceAll('\\', '/')))
      for (const { name, pattern, owner } of unknownFileModules) {
        if (!pattern.test(id)) continue
        if (initial.has(file)) errors.push(`${name} entered the initial shell: ${id}`)
        for (const kind of firstOpen.get(file) ?? [])
          if (kind !== owner) errors.push(`${name} entered the ${kind} first open: ${id}`)
      }
  }
  return errors
}

/** the picture batch dialog and its logic (conversions.md, 4 and Budgets) */
const pictureBatchModule = /packages\/picture-editor\/src\/batch\//

/**
 * Batch convert loads on its menu item or the Other viewers page's tool (conversions.md,
 * Budgets): none of `packages/picture-editor/src/batch/` is in the initial shell or any
 * editor's first open (the build's first-open lists and the preload's opening lists).
 */
export function pictureBatchErrors(report, preload = {}) {
  const errors = []
  const initial = new Set((report.initialJavaScript ?? []).map((entry) => entry.file))
  const firstOpen = new Map()
  for (const lists of [report.firstOpen ?? {}, preload.opening ?? {}])
    for (const [kind, files] of Object.entries(lists))
      for (const file of files)
        firstOpen.set(file, [...new Set([...(firstOpen.get(file) ?? []), kind])])
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const found = modules
      .map((id) => id.replaceAll('\\', '/'))
      .find((id) => pictureBatchModule.test(id))
    if (!found) continue
    const file = chunk.replace(/^worker:/, '')
    if (initial.has(file)) errors.push(`Batch convert entered the initial shell: ${found}`)
    for (const kind of firstOpen.get(file) ?? [])
      errors.push(`Batch convert entered the ${kind} first open: ${found}`)
  }
  return errors
}

/**
 * Errors for a deployed site (`files`: every path and size) over the host's limits: at most
 * `limit` files (an asset site's 20,000 unless given) and 25 MiB a file.
 */
export function hostLimitErrors(site, files, limit = HOST_FILES) {
  const errors = []
  if (files.length > limit)
    errors.push(
      `${site} has ${files.length.toLocaleString('en')} files, over ${limit.toLocaleString('en')}.`,
    )
  for (const file of files)
    if (file.size > HOST_FILE_BYTES) errors.push(`${site}/${file.path} is over 25 MiB.`)
  return errors
}

/**
 * The host's limits for a `_headers` file (`source`; Cloudflare static assets, as Pages):
 * at most 100 rules (a line that starts with `/`) and 2,000 characters a line.
 */
export function headerFileErrors(source, site = 'dist') {
  const lines = source.split(/\r?\n/)
  const errors = []
  const rules = lines.filter((line) => line.startsWith('/')).length
  if (rules > 100) errors.push(`${site}/_headers has ${rules} rules, over 100.`)
  lines.forEach((line, i) => {
    if (line.length > 2_000)
      errors.push(
        `${site}/_headers line ${i + 1} has ${line.length.toLocaleString('en')} characters, over 2,000.`,
      )
  })
  return errors
}

/** The most a packed converter piece may hold (apps/web/config/convert-files.ts). */
export const CONVERTER_PIECE_BYTES = 20 * 1024 * 1024

/**
 * Errors for the converter in `files` (every path and size of `dist`), whose module
 * lists are `parts` (`convert/<module>/parts.json` path to its contents): each piece a
 * list names must be there and hold at most 20 MiB (docs/spec/architecture.md, Deploying
 * the converter).
 */
export function converterErrors(files, parts) {
  const sizes = new Map(files.map((file) => [file.path, file.size]))
  const errors = []
  for (const [list, { wasm = [], data = [] }] of Object.entries(parts)) {
    const folder = list.slice(0, list.lastIndexOf('/') + 1)
    if (!wasm.length || !data.length) errors.push(`dist/${list} lists no wasm or data pieces`)
    for (const piece of [...wasm, ...data]) {
      const size = sizes.get(folder + piece)
      if (size === undefined) errors.push(`dist/${list} names a missing piece ${piece}`)
      else if (size > CONVERTER_PIECE_BYTES) errors.push(`dist/${folder}${piece} is over 20 MiB`)
    }
  }
  return errors
}

/**
 * The site a file of `dist` deploys to, as `siteLimitErrors` names it (`ownSites` deepest
 * first). Pictures (`templates/img/`) split over their picture sites by name, as the
 * deploy splits them (docs/spec/architecture.md, Pictures site): `img<N>-` names and their
 * thumbnails on site N.
 */
function siteOfFile(path, deepestFirst) {
  const folder = deepestFirst.find((own) => path.startsWith(own))
  if (!folder) return { site: 'dist', folder: '' }
  const site = `dist/${folder.replace(/\/$/, '')}`
  if (folder !== 'templates/img/') return { site, folder }
  return { site: `${site} (img${pictureSite(path.slice(path.lastIndexOf('/') + 1))})`, folder }
}

/**
 * The host's limits for `dist` (`files`: every path and size). `ownSites` are its folders
 * that a deploy serves from a site of their own (`templates/`, `templates/img/`, `fonts/`
 * in a build without that site): each is counted as that site (pictures as their picture
 * sites), a file for the deepest folder it is in, and `dist` without them as the main site.
 */
export function siteLimitErrors(files, ownSites) {
  const deepestFirst = [...ownSites].sort((a, b) => b.length - a.length)
  const sites = new Map([['dist', []]])
  for (const file of files) {
    const { site, folder } = siteOfFile(file.path, deepestFirst)
    if (!sites.has(site)) sites.set(site, [])
    sites.get(site).push({ ...file, path: file.path.slice(folder.length) })
  }
  return [...sites].flatMap(([site, list]) =>
    hostLimitErrors(site, list, site === 'dist' ? MAIN_SITE_FILES : HOST_FILES),
  )
}

/**
 * The style site's folders that a deploy serves from sites of their own: a style site built
 * without `GLADOFFICE_STYLES_THUMBS_URL` or `GLADOFFICE_STYLES_PREVIEWS_URL` keeps its
 * thumbnails and previews there, and the check counts each as the site it stands for
 * (`dist-styles-thumb`, `dist-styles-preview`; docs/spec/styles-site.md, File count).
 */
export const styleSiteOwnFolders = ['styles/thumb/', 'styles/preview/']

/** A local build: count the style site still in dist-styles/ with the app, without its header file. */
export function withStyleSite(files, styles) {
  if (files.some(({ path }) => path.startsWith('styles/'))) return files
  return [...files, ...styles.filter(({ path }) => path !== '_headers')]
}

const headerRule = (source, path) => {
  const lines = source.split(/\r?\n/)
  const start = lines.findIndex((line) => line.trim() === path)
  if (start < 0) return undefined
  const end = lines.findIndex((line, i) => i > start && line.startsWith('/'))
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n')
}

/**
 * The main site's `_headers` with the style site merged (`merged`): a `/styles/*` rule that
 * detaches the app's policy and isolation and sets its own policy, and the app's own rule
 * still `require-corp` (docs/spec/styles-site.md, Header rules).
 */
export function styleSiteHeaderErrors(source, merged) {
  if (!merged) return []
  const errors = []
  const styles = headerRule(source, '/styles/*')
  if (!styles) return ['dist/_headers has no /styles/* rule for the style site']
  for (const line of [
    '! Content-Security-Policy',
    '! Cross-Origin-Embedder-Policy',
    '! Content-Security-Policy-Report-Only',
    'Content-Security-Policy:',
  ])
    if (!styles.includes(line)) errors.push(`dist/_headers: /styles/* lacks "${line}"`)
  if (!headerRule(source, '/*')?.includes('Cross-Origin-Embedder-Policy: require-corp'))
    errors.push("dist/_headers: the app's /* rule lost Cross-Origin-Embedder-Policy: require-corp")
  return errors
}

/**
 * The template pictures a build must hold (`report`, its `gladoffice-build.json`;
 * `exists(site, path)` for `dist` or a site built beside it): in `dist/templates/img/` or
 * `dist-tmpl/img/`, or the picture sites' folders. A build marked `sparse: true`, made in a
 * worktree without the pictures (GLADOFFICE_SPARSE_BUILD=1; docs/spec/architecture.md,
 * Sparse worktrees), skips these checks and names them in `skipped`; it is never deployed.
 */
export function templatePictureErrors(report, exists) {
  const sparse = report.sparse === true
  const errors = []
  const skipped = []
  const pictureSites = (report.pictureSites ?? []).map((_, n) => (n ? `dist-img${n}` : 'dist-img'))
  if (pictureSites.length) {
    if (sparse)
      skipped.push(`the picture sites ${pictureSites.map((name) => `${name}/`).join(', ')}`)
    else
      for (const name of pictureSites)
        if (!exists(name, '_headers')) errors.push(`Missing picture site ${name}/_headers`)
  } else {
    const [site, path] = report.templateSite ? ['dist-tmpl', 'img'] : ['dist', 'templates/img']
    if (sparse) skipped.push(`the template pictures in ${site}/${path}/`)
    else if (!exists(site, path)) errors.push(`Missing the pictures in ${site}/${path}/`)
  }
  return { errors, skipped }
}

/**
 * Pictures in `site` (`files`: its paths) when picture sites serve them
 * (docs/spec/architecture.md, Pictures site): anything in its `folder` (`img/` of the
 * template site, `templates/img/` of the main site).
 */
export function picturesInSiteErrors(site, files, folder) {
  return files
    .filter(({ path }) => path.startsWith(folder))
    .map(({ path }) => `${site}/${path}: pictures belong on the picture site`)
}

/**
 * Hosted font files in a main site that has a font site: its `fonts/` folder, or a file
 * named after a hosted one (`hosted`: their names), with or without the bundler's hash.
 */
export function fontsInSiteErrors(files, hosted) {
  const errors = []
  for (const { path } of files) {
    const name = path.split('/').pop()
    const unhashed = name.replace(/^([a-f0-9]{16})-[\w-]+(\.woff2)$/, '$1$2')
    if (path.startsWith('fonts/')) errors.push(`dist/${path}: fonts belong on the font site`)
    else if (hosted.has(unhashed)) errors.push(`dist/${path} is a hosted font file`)
  }
  return errors
}

/**
 * Raster pictures a site serves (`files`: its paths) that are not WebP (owner decision,
 * 2026-11-10; docs/spec/architecture.md, Pictures are WebP). Icons and line art are SVG; the
 * exceptions are the app icons, which installers and browsers want as PNG or ICO, and the
 * share pictures that link previews read, as JPEG or PNG.
 */
export const RASTER_EXCEPTIONS = [
  // app icons: favicon, apple-touch-icon and the web app manifest's icons
  /^(?:favicon\.ico|apple-touch-icon\.png|icon-(?:192|512|maskable-512)\.png)$/,
  // share pictures (og:image, twitter:image): the app's and each style page's
  /^og-image\.png$/,
  /^(?:styles\/preview\/)?share\/[^/]+\.jpg$/,
]
const RASTER = /\.(?:png|jpe?g|gif|bmp|tiff?|avif|heic|ico)$/i

export function rasterFormatErrors(site, files) {
  return files
    .filter(({ path }) => RASTER.test(path) && !RASTER_EXCEPTIONS.some((ok) => ok.test(path)))
    .map(({ path }) => `${site}/${path} is a raster picture that is not WebP`)
}

/**
 * `@font-face` rules of the built stylesheets (`{ path, text }`, paths under dist) that
 * draw from a TrueType or OpenType file: browsers get WOFF2 (docs/spec/quality.md, Budgets).
 */
export function trueTypeFaceErrors(sheets) {
  const errors = []
  for (const { path, text } of sheets)
    for (const [rule] of text.matchAll(/@font-face\s*\{[^}]*\}/g))
      for (const [, , url] of rule.matchAll(/url\((['"]?)([^'")]+)\1\)/g))
        if (/\.(?:ttf|otf)(?:[?#]|$)/i.test(url))
          errors.push(`dist/${path}: @font-face draws from ${url}; serve it as WOFF2`)
  return errors
}

/**
 * Each family's stylesheet and download in a fonts folder `site` (docs/spec/architecture.md,
 * Fonts site, Stylesheets and downloads), `name` in messages: `<slug>/font.css` for every family of its
 * manifest, each file's URL under `base` on the font site (and beside it a
 * `<slug>-<face>.zip` for every face of its `faces.json`, no `<slug>.zip`), or relative
 * without one.
 */
export function fontStylesheetErrors(name, site, base) {
  const manifest = JSON.parse(readFileSync(resolve(site, 'manifest.json'), 'utf8'))
  const errors = []
  for (const [family, { slug }] of Object.entries(manifest.families)) {
    const css = resolve(site, slug, 'font.css')
    if (!existsSync(css)) {
      errors.push(`${name}/${slug}/font.css is missing (${family})`)
      continue
    }
    const urls = [...readFileSync(css, 'utf8').matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1])
    if (!urls.length) errors.push(`${name}/${slug}/font.css has no font files`)
    for (const url of urls)
      if (base ? !url.startsWith(`${base}${slug}/`) : /^[a-z]+:|^\//i.test(url)) {
        errors.push(
          `${name}/${slug}/font.css: ${url} is not ${base ? `under ${base}` : 'relative'}`,
        )
        break
      }
    if (!base) continue
    if (existsSync(resolve(site, slug, `${slug}.zip`)))
      errors.push(`${name}/${slug}/${slug}.zip: downloads are per face`)
    const faces = JSON.parse(readFileSync(resolve(site, slug, 'faces.json'), 'utf8')).faces
    for (const key of new Set(faces.map(faceKey)))
      if (!existsSync(resolve(site, slug, `${slug}-${key}.zip`)))
        errors.push(`${name}/${slug}/${slug}-${key}.zip is missing (${family})`)
  }
  return errors
}

/** a face's name in a download, as `faceKey` (packages/fonts/src/face-rule.ts) gives it */
const faceKey = ({ weight: [lo, hi], italic }) =>
  `${lo === hi ? lo : `${lo}-${hi}`}${italic ? '-italic' : ''}`

export function siteFiles(root) {
  const walk = (directory) =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? walk(resolve(directory, entry.name)) : [resolve(directory, entry.name)],
    )
  return walk(root).map((path) => ({
    path: relative(root, path).replaceAll('\\', '/'),
    size: statSync(path).size,
  }))
}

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
  for (const file of report.firstOpen?.docs ?? []) {
    if (/(?:^|\/)harfbuzz-subset[^/]*\.wasm$/.test(file))
      errors.push(`The font subsetter's WASM entered Docs first open: ${file}`)
    for (const id of report.modules[file] ?? []) {
      const path = id.replaceAll('\\', '/')
      if (docsOtherLanguage.test(path))
        errors.push(`Another language's dictionary entered Docs first open: ${id}`)
      if (docsOnUse.test(path.split('?')[0]))
        errors.push(`A part Docs loads on use entered Docs first open: ${id}`)
      if (path.endsWith('packages/pdf-text/src/subset.ts'))
        errors.push(`The font subsetter entered Docs first open: ${id}`)
    }
  }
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
  }
  return errors
}

/**
 * editor-preload.json (architecture.md, Build and hosting): every file exists, its recorded
 * size is the file's (the shell's download progress counts against it), and an editor's
 * opening files are among its prefetched ones, and so are its likely and on-use files
 * (shell.md, No editor before the first open), which its opening does not download.
 * `sizeOf` gives a file's size, or undefined.
 */
export function preloadErrors(preload, sizeOf) {
  const errors = []
  for (const [kind, files] of Object.entries(preload.editors))
    for (const file of files) {
      const size = sizeOf(file)
      if (size === undefined) errors.push(`Preload for ${kind} names missing ${file}`)
      else if (preload.sizes?.[file] !== size)
        errors.push(`${file} is ${size} bytes, recorded as ${preload.sizes?.[file]}`)
    }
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
  return errors
}

/** the 3D editor's own code: in no chunk of a build with 3D off (architecture.md, Feature switches) */
const feature3dOnly = /apps\/scene3d\/src\/|packages\/model-library\//

/** A build with 3D off (`feature3d: false`) emits no chunk holding the 3D editor or its library. */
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
 * the SVG editor's own code (its entry, mount, components and samples manifest): in no chunk
 * of a build with SVG off; the artwork reader Design and Video share stays (architecture.md,
 * Feature switches)
 */
const featureSvgOnly =
  /apps\/svg\/src\/(?:index\.ts|mount\.ts|App\.svelte|samples\.ts|components\/)|apps\/web\/src\/svg-samples\.ts/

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
 * Each editor's first open within its request budget (quality.md, Budgets): the distinct
 * files of its opening list.
 */
export function firstOpenRequestErrors(preload, budgets = FIRST_OPEN_REQUESTS) {
  const errors = []
  for (const [kind, budget] of Object.entries(budgets)) {
    const files = new Set(preload.opening?.[kind] ?? [])
    if (files.size > budget)
      errors.push(`${kind} first open downloads ${files.size} files, over ${budget} requests.`)
  }
  return errors
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const dist = resolve(root, process.argv[2] ?? 'dist')
  const report = JSON.parse(readFileSync(resolve(dist, 'gladoffice-build.json'), 'utf8'))
  const errors = checkModuleGraph(report)
  errors.push(...feature3dOffErrors(report))
  errors.push(...featureSvgOffErrors(report))
  errors.push(...pickerErrors(report))
  errors.push(...pictureLibraryErrors(report))
  const engine = engineChecks(report)
  errors.push(...engine.errors)
  const picture = pictureEditorChecks(report)
  errors.push(...picture.errors)
  const previewPreload = JSON.parse(readFileSync(resolve(dist, 'editor-preload.json'), 'utf8'))
  const pictureOpen = pictureFirstOpen(previewPreload, report)
  errors.push(...pictureOpen.errors)
  console.log(
    `Picture editor: first open ${(pictureOpen.bytes / 1024).toFixed(1)} KiB Brotli (cap ${PICTURE_FIRST_OPEN_BROTLI / 1024} KiB), whole editor ${(picture.sizes.editor / 1024).toFixed(1)} KiB Brotli (budget ${PICTURE_EDITOR_BROTLI / 1024} KiB), patch worker ${(picture.sizes.patch / 1024).toFixed(1)} KiB (loaded on use).`,
  )
  const formats = pictureFormatChecks(report)
  errors.push(...formats.errors)
  errors.push(...pictureLazyErrors(report))
  errors.push(...slidesConversionErrors(report, previewPreload))
  errors.push(...codeConvertErrors(report))
  errors.push(...unknownFileErrors(report))
  errors.push(...pictureBatchErrors(report, previewPreload))
  errors.push(...pdfPictureDecoderErrors(report))
  console.log(
    `Picture formats (loaded on use): ${Object.entries(formats.sizes)
      .map(([name, brotli]) => `${name} ${(brotli / 1024).toFixed(1)} KiB`)
      .join(', ')} Brotli.`,
  )
  for (const size of engine.sizes)
    console.log(
      `stylepick engine chunk ${size.file}: ${(size.raw / 1024).toFixed(0)} KB, ${(size.gzip / 1024).toFixed(1)} KB gzip, ${(size.brotli / 1024).toFixed(1)} KB Brotli (loaded on demand).`,
    )
  const viewers = viewerChecks(report)
  errors.push(...viewers.errors)
  errors.push(...decoderErrors(report))
  errors.push(...model3dLazyErrors(report))
  errors.push(...designMdErrors(report))
  const viewer3d = model3dViewerChecks(report)
  errors.push(...viewer3d.errors)
  console.log(
    `Website 3D viewer (exported sites only): ${(viewer3d.bytes / 1024).toFixed(1)} KiB Brotli (budget ${MODEL3D_VIEWER_BROTLI / 1024} KiB).`,
  )
  const decoders = (report.sizes ?? []).filter(({ file }) => decoderFile.test(file))
  if (decoders.length)
    console.log(
      `glTF decoder files (loaded on use): ${decoders
        .map(({ file, brotli }) => `${file} ${(brotli / 1024).toFixed(1)} KiB`)
        .join(', ')} Brotli.`,
    )
  errors.push(...videoFirstOpenErrors(report, previewPreload))
  errors.push(...svgArtworkErrors(report, previewPreload))
  console.log(
    `Viewers and Audio, own first-open code: ${Object.entries(viewers.sizes)
      .map(([kind, size]) => `${kind} ${(size / 1024).toFixed(1)} KiB`)
      .join(', ')} Brotli.`,
  )
  for (const kind of [
    ...['docs', 'sheets', 'slides', 'pdf', 'design', 'code', 'music', 'picture'],
    // the SVG editor only in a build with SVG on (architecture.md, Feature switches)
    ...(report.featureSvg === false ? [] : ['svg']),
    // the 3D editor only in a build with 3D on (architecture.md, Feature switches)
    ...['audio', ...(report.feature3d === false ? [] : ['scene3d'])],
    ...['ebook', 'archive', 'font', 'email', 'calendar', 'notebook', 'video', 'model'],
    ...['paged', 'cad'],
  ]) {
    if (!report.editors[kind]?.some((file) => file.endsWith('.js')))
      errors.push(`No lazy bundle recorded for ${kind}`)
    if (!report.firstOpen?.[kind]?.some((file) => file.endsWith('.js')))
      errors.push(`No first-open list recorded for ${kind}`)
  }
  // The design island imports its editor lazily; offline use needs it prefetched too.
  if (
    !report.editors.design?.some((file) =>
      (report.modules[file] ?? []).some((id) => id.includes('packages/artboard/src/mount.ts')),
    )
  )
    errors.push('The design editor itself is not in the design prefetch list')
  for (const file of ['index.html', 'editor.html', 'sw.js', 'editor-preload.json', '_headers'])
    if (!existsSync(resolve(dist, file))) errors.push(`Missing static output ${file}`)
  // Every speculative or precached path must exist: a dangling preload entry is a
  // wasted 404, and one in the shell precache makes cache.addAll() reject install.
  const preload = JSON.parse(readFileSync(resolve(dist, 'editor-preload.json'), 'utf8'))
  errors.push(
    ...preloadErrors(preload, (file) => {
      const path = resolve(dist, file)
      return existsSync(path) ? statSync(path).size : undefined
    }),
  )
  for (const kind of Object.keys(preload.editors))
    if (!preload.opening?.[kind]?.length) errors.push(`No opening list recorded for ${kind}`)
  errors.push(...firstOpenRequestErrors(preload))
  for (const [kind, files] of Object.entries(preload.opening ?? {}))
    console.log(
      `${kind} first open: ${new Set(files).size} files (budget ${FIRST_OPEN_REQUESTS[kind] ?? 'none'}), ${(
        [...new Set(files)].reduce(
          (total, file) => total + (report.sizes.find((entry) => entry.file === file)?.brotli ?? 0),
          0,
        ) / 1024
      ).toFixed(1)} KiB Brotli.`,
    )
  const worker = readFileSync(resolve(dist, 'sw.js'), 'utf8')
  const shellList = /const SHELL = (\[[^\]]*\])/.exec(worker)
  if (!shellList) errors.push('Service worker shell precache list not found')
  else
    for (const file of JSON.parse(shellList[1]))
      if (!existsSync(resolve(dist, file))) errors.push(`Shell precache names missing ${file}`)
  for (const requirement of [
    'request.method',
    'url.origin',
    'url.search',
    "headers.has('authorization')",
    'ALLOWED.has',
  ])
    if (!worker.includes(requirement))
      errors.push(`Service worker cache allowlist guard missing: ${requirement}`)
  const distFiles = siteFiles(dist)
  const pictureSites = report.pictureSites ?? []
  const ownSites = [
    !report.templateSite && 'templates/',
    !report.templateSite && !pictureSites.length && 'templates/img/',
    !report.fontSite && 'fonts/',
    ...styleSiteOwnFolders,
  ].filter(Boolean)
  const styleSite = resolve(dist, '..', 'dist-styles')
  const deployed = withStyleSite(
    distFiles,
    existsSync(resolve(dist, 'styles')) || !existsSync(resolve(styleSite, 'styles'))
      ? []
      : siteFiles(styleSite),
  )
  errors.push(...siteLimitErrors(deployed, ownSites))
  const headers = readFileSync(resolve(dist, '_headers'), 'utf8')
  errors.push(
    ...headerFileErrors(headers),
    ...styleSiteHeaderErrors(headers, existsSync(resolve(dist, 'styles'))),
  )
  const converterLists = Object.fromEntries(
    distFiles
      .filter((file) => /^convert\/[^/]+\/parts\.json$/.test(file.path))
      .map((file) => [file.path, JSON.parse(readFileSync(resolve(dist, file.path), 'utf8'))]),
  )
  errors.push(...converterErrors(distFiles, converterLists))
  if (Object.keys(converterLists).length)
    console.log(
      `Converter: ${Object.keys(converterLists).length} modules, ${distFiles.filter((file) => file.path.startsWith('convert/')).length} files.`,
    )
  // files per site, as a deploy would split them
  const counts = { dist: 0 }
  const deepestFirst = [...ownSites].sort((a, b) => b.length - a.length)
  for (const file of deployed) {
    const { site } = siteOfFile(file.path, deepestFirst)
    counts[site] = (counts[site] ?? 0) + 1
  }
  // the style pages served with the app
  counts['dist: of which the style site'] = deployed.filter(
    ({ path }) =>
      (path.startsWith('styles/') &&
        !styleSiteOwnFolders.some((folder) => path.startsWith(folder))) ||
      path.startsWith('sitemap-styles-'),
  ).length
  for (const name of [
    'dist-tmpl',
    'dist-font',
    ...pictureSites.map((_, n) => (n ? `dist-img${n}` : 'dist-img')),
    'dist-styles-thumb',
    'dist-styles-preview',
  ]) {
    const site = resolve(dist, '..', name)
    if (
      (name !== 'dist-tmpl' || report.templateSite) &&
      (name !== 'dist-font' || report.fontSite) &&
      existsSync(site)
    )
      counts[name] = siteFiles(site).length
  }
  errors.push(...rasterFormatErrors('dist', deployed))
  // the sites built beside dist (a site counted from dist's own files is in `deployed`)
  for (const name of Object.keys(counts))
    if (name.startsWith('dist-') && existsSync(resolve(dist, '..', name)))
      errors.push(...rasterFormatErrors(name, siteFiles(resolve(dist, '..', name))))
  // the style site's thumbnail and preview sites, when it was built with them
  for (const name of ['dist-styles-thumb', 'dist-styles-preview']) {
    const site = resolve(dist, '..', name)
    if (existsSync(site)) errors.push(...hostLimitErrors(name, siteFiles(site)))
  }
  if (report.templateSite) {
    const site = resolve(dist, '..', 'dist-tmpl')
    if (!existsSync(resolve(site, '_headers')))
      errors.push('Missing template site dist-tmpl/_headers')
    else {
      const files = siteFiles(site)
      errors.push(...hostLimitErrors('dist-tmpl', files))
      if (pictureSites.length) errors.push(...picturesInSiteErrors('dist-tmpl', files, 'img/'))
    }
  } else if (!existsSync(resolve(dist, 'templates', 'catalog')))
    errors.push('Missing the template files in dist/templates/')
  // the template pictures, or the picture sites (docs/spec/architecture.md, Pictures site):
  // site N in dist-img<N>/; a sparse build has none
  const pictureChecks = templatePictureErrors(report, (site, path) =>
    existsSync(resolve(site === 'dist' ? dist : resolve(dist, '..', site), path)),
  )
  errors.push(...pictureChecks.errors)
  if (pictureChecks.skipped.length)
    console.warn(
      `A sparse build (GLADOFFICE_SPARSE_BUILD=1, never deployed): skipped ${pictureChecks.skipped.join('; ')}.`,
    )
  pictureSites.forEach((_, n) => {
    const name = n ? `dist-img${n}` : 'dist-img'
    const site = resolve(dist, '..', name)
    if (existsSync(resolve(site, '_headers')))
      errors.push(...hostLimitErrors(name, siteFiles(site)))
  })
  if (pictureSites.length) errors.push(...picturesInSiteErrors('dist', distFiles, 'templates/img/'))
  errors.push(
    ...trueTypeFaceErrors(
      distFiles
        .filter((file) => file.path.startsWith('assets/') && file.path.endsWith('.css'))
        .map(({ path }) => ({ path, text: readFileSync(resolve(dist, path), 'utf8') })),
    ),
  )
  if (report.fontSite) {
    const site = resolve(dist, '..', 'dist-font')
    if (!existsSync(resolve(site, '_headers'))) errors.push('Missing font site dist-font/_headers')
    else
      errors.push(
        ...hostLimitErrors('dist-font', siteFiles(site)),
        ...fontStylesheetErrors('dist-font', site, report.fontSite),
      )
    const hosted = new Set(
      siteFiles(resolve(root, 'packages/fonts/hosted'))
        .map((file) => file.path.split('/').pop())
        .filter((name) => name.endsWith('.woff2')),
    )
    errors.push(...fontsInSiteErrors(distFiles, hosted))
  } else if (!existsSync(resolve(dist, 'fonts', 'manifest.json')))
    errors.push('Missing the font files in dist/fonts/')
  else errors.push(...fontStylesheetErrors('dist/fonts', resolve(dist, 'fonts')))
  const templateRoot = report.templateSite
    ? resolve(dist, '..', 'dist-tmpl')
    : resolve(dist, 'templates')
  const pickerFolder = resolve(templateRoot, 'stylepick')
  const pickerFiles = existsSync(pickerFolder)
    ? readdirSync(pickerFolder, { recursive: true })
        .map((path) => String(path).replaceAll('\\', '/'))
        .filter((path) => /\/picker\/[^/]+\.json$/.test(path))
        .map((path) => ({
          path,
          gzip: gzipSync(readFileSync(resolve(pickerFolder, path)), { level: 9 }).length,
        }))
    : []
  errors.push(...pickerDataErrors(pickerFiles))
  const libraryFolder = resolve(templateRoot, 'library')
  const libraryFiles = existsSync(libraryFolder)
    ? readdirSync(libraryFolder).map((path) => ({
        path,
        gzip: gzipSync(readFileSync(resolve(libraryFolder, path)), { level: 9 }).length,
      }))
    : []
  const libraryHead = existsSync(resolve(libraryFolder, 'index.json'))
    ? JSON.parse(readFileSync(resolve(libraryFolder, 'index.json'), 'utf8'))
    : undefined
  errors.push(...pictureIndexErrors(libraryFiles, libraryHead))
  console.log(
    `picture index: ${libraryFiles.length} files (${libraryHead?.extra?.length ?? 0} extra shards, ${libraryFiles.filter((f) => f.path.endsWith('.text.json')).length} sentence files), largest ${(Math.max(0, ...libraryFiles.map((f) => f.gzip)) / 1024).toFixed(1)} KB gzip, ${(libraryFiles.reduce((a, f) => a + f.gzip, 0) / 1024).toFixed(1)} KB gzip together.`,
  )
  const largest = (kind) =>
    Math.max(0, ...pickerFiles.filter((f) => f.path.includes(`/${kind}-`)).map((f) => f.gzip))
  console.log(
    `stylepick picker data: ${pickerFiles.length} files, largest browse ${(largest('browse') / 1024).toFixed(1)} KB gzip, largest search ${(largest('search') / 1024).toFixed(1)} KB gzip.`,
  )
  const summary = JSON.parse(
    readFileSync(resolve(root, 'packages/templates/src/index.json'), 'utf8'),
  )
  for (const category of new Set(summary.map((m) => m.category)))
    for (const folder of ['catalog', 'search'])
      if (!existsSync(resolve(templateRoot, folder, `${category}.json`)))
        errors.push(`Missing template ${folder}/${category}.json`)
  for (const [lang, count] of Object.entries(
    JSON.parse(readFileSync(resolve(root, 'packages/templates/src/lexicon-shards.json'), 'utf8')),
  ))
    for (let n = 0; n < count; n++)
      if (!existsSync(resolve(templateRoot, 'search', `lexicon.${lang}.${n}.json`)))
        errors.push(`Missing template search/lexicon.${lang}.${n}.json`)
  const templateData = await measureTemplateData(templateRoot)
  errors.push(...templateDataErrors(templateData))
  const sizes = templateDataSizes(templateData)
  const kib = (size) =>
    `${(size.brotli / 1024).toFixed(1)} KiB Brotli (${(size.gzip / 1024).toFixed(1)} gzip)`
  console.log(
    `template data per category, catalogue / search:\n${sizes.categories
      .map((c) => `  ${c.category}: ${kib(c.catalogue)} / ${kib(c.search)}`)
      .join(
        '\n',
      )}\nTemplate library: catalogue ${kib(sizes.all.catalogue)}, search ${kib(sizes.all.search)}; ${sizes.shards.count} lexicon shards, ${(sizes.shards.brotli / 1024).toFixed(1)} KiB Brotli together, largest ${(sizes.shards.largest / 1024).toFixed(1)}.`,
  )
  // the music library: on its own origin (dist-music/, an R2 bucket), else with the templates
  const musicFolder = report.musicSite
    ? resolve(dist, '..', 'dist-music')
    : resolve(templateRoot, 'music')
  const musicCatalog = resolve(musicFolder, 'catalog.json')
  const musicPieces = existsSync(musicCatalog)
    ? JSON.parse(readFileSync(musicCatalog, 'utf8')).pieces.map((piece) => piece.id)
    : null
  const musicFiles = existsSync(musicFolder)
    ? await Promise.all(
        siteFiles(musicFolder).map(async ({ path, size }) => ({
          path,
          size,
          brotli:
            libraryBudget(path) === undefined
              ? undefined
              : (
                  await brotli11(readFileSync(resolve(musicFolder, path)), {
                    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
                  })
                ).length,
        })),
      )
    : []
  errors.push(...musicLibraryErrors(musicFiles, musicPieces))
  if (musicPieces) {
    const pieceBytes = musicFiles
      .filter((file) => file.path.startsWith('pieces/'))
      .reduce((total, file) => total + file.size, 0)
    console.log(
      `music library: ${musicPieces.length} pieces, ${(pieceBytes / 1024 / 1024).toFixed(1)} MiB; ${musicFiles
        .filter((file) => file.brotli !== undefined)
        .map((file) => `${file.path} ${(file.brotli / 1024).toFixed(1)} KiB`)
        .join(', ')} Brotli.`,
    )
  }
  if (!worker.includes("'gladoffice-templates'"))
    errors.push('Service worker has no template cache')
  if (!worker.includes("'gladoffice-fonts'")) errors.push('Service worker has no font cache')
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  } else
    console.log(
      `Browser graph clean; ${(report.initialJavaScriptBrotli / 1024).toFixed(1)} KiB Brotli initial JavaScript; every editor lazy; static output complete.\nFiles per site: ${Object.entries(
        counts,
      )
        .map(([site, count]) => `${site} ${count.toLocaleString('en')}`)
        .join(', ')}.`,
    )
}

/**
 * The DESIGN.md parser (stylepick.md 8.1, Importing a DESIGN.md as a theme): stylepick's
 * `designmd` modules load on the import action only, so none is in the initial shell or in
 * any editor's first open: errors for each of its modules there.
 */
export function designMdErrors(report) {
  // inside the function: main() runs at load, before a top-level const below it is set
  const designMdModule = /packages\/stylepick\/src\/designmd\//
  const errors = []
  const opens = [
    ['the initial shell', (report.initialJavaScript ?? []).map(({ file }) => file)],
    ...Object.entries(report.firstOpen ?? {}).map(([kind, files]) => [
      `${kind}'s first open`,
      files,
    ]),
  ]
  for (const [where, files] of opens)
    for (const file of new Set(files))
      for (const id of report.modules?.[file] ?? [])
        if (designMdModule.test(id.replaceAll('\\', '/')))
          errors.push(`The DESIGN.md parser entered ${where}: ${id}`)
  return errors
}
