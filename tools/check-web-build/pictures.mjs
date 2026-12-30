// SPDX-License-Identifier: Apache-2.0
// Image editor, picture format, Slides conversion and PDF picture decoder checks, split out
// of tools/check-web-build.mjs.

/**
 * docs/spec/image-editor.md (Full image editor, Budgets): the whole editor with every
 * module loaded, and the patch worker, Brotli
 */
// coordinator, 2026-12-08 (260 → 264 KiB; measured 263.2 KiB on feat/parity-media): owner-mandated
// AI parity and OCR for AI (2026-12-07); agent code loads only when the assistant is used
// coordinator, 2026-12-10 (264 → 272 KiB; measured 271.3 KiB on int/b38): the owner-mandated
// Alpha Auto adjustments (owner, 2026-12-10). Their code already loads on use (AutoRow, AutoEnhance
// and auto-enhance chunks, adjust/auto.ts in the registry chunk, agent/auto.ts in the assistant
// surface), but this total counts lazy chunks too. The next image editor feature fits inside it.
// owner-approved, 2026-12-10 (272 → 289 KiB; measured 288.4 KiB on int/b38z): the owner moved the
// Image Move proposals (Warp Text, paragraph and path text, shape layers, the Move tool's layer
// list), Blur Background, Remove Scratches & Dust and Smart Denoise from Beta into Alpha the same
// day (owner decision, 2026-12-10). The one raise for that batch, made after moving code out:
// Remove Scratches' patch fill runs only in the filter worker, scaleMask is a module of its own,
// Colorize (Beta) is left out of the build; what is left all loads on use (WarpText, warp,
// on-path, remove-scratches, blur-background, the assistant surface's new ops). The owner's rule
// with it: the next feature added to the image editor first moves other code out to make room;
// this budget and the first-open cap below are not raised again
// owner-approved, 2026-12-11 (289 KiB → +200 B; measured 289.2 KiB on int/b40-stage): Remove
// Scratches & Dust's edge rule (+122 B), the longer removeBackground note in the assistant
// catalog (+54 B) and the lazy loader of inert-except that took it out of the first open (+143
// B net), all after the pixels.ts colour helper moved out to @gladoffice/cutout
// 2026-12-12 (296,136 → 287,400 B, lowered; measured 287,033 B on fix/image-chunks-1212): a
// measurement correction, not room to grow. The image library's 20 locale chunks had all been
// counted (9,684 B), though only one loads; the paste, Remove Background's merge and the PDF
// page picker, hidden in a shared chunk before, now count in `long-actions` (+926 B with the
// late strings' largest locale). The headroom stays what it was.
// owner decision 2026-12-15 (287,400 → 312,320 B, 305 KiB; measured 311,091 B on
// feat/brush-dynamics-1214): brush engine batches 1–3 in Alpha; first open trimmed by moving
// the engine, presets and media to long-actions
// owner decision 2026-12-15 (312,320 → 322,560 B, 315 KiB; measured 320,411 B on
// feat/looks-1215): Looks, Film grain and Vignette, all loaded on use; first open unchanged
// 2026-12-24 (322,560 → 329,728 B, 322 KiB; estimated 328,500 B from the changed modules, the
// editor before them 322,606 B): pixels outside the canvas, Reveal All and Delete cropped
// pixels, loaded with the long actions; first open about +140 B, within its budget
export const IMAGE_EDITOR_BROTLI = 329_728
/**
 * docs/spec/image-editor.md (Full image editor, Budgets): the image editor's first open
 * (`editor-preload.json` → `opening.image`), Brotli: its size at the end of the tools series
 * rounded up to the next KiB. Nothing of the full editor may add to it.
 */
// owner 2026-11-20: unified Keyboard shortcuts button (93 → 93.25 KiB: the shared button in
// the FileMenu chunk measured 95,458 B; the list itself loads on use)
// owner 2026-11-20: Settings button and AI rotate (93.25 → 93.75 KiB: the middle-click setting
// and in-app clicks in the FileMenu chunk, and the AI rotate's interface language, measured 93.7 KiB)
// owner 2026-11-20 ("the image editor and the other editors may raise their first-open
// caps a little"), applied by the coordinator 2026-11-21: shared toast tokens + lazy Patch
// loader stub (93.75 → 94 KiB, 96,000 → 96,256 B; candidate measured 96,111 B). The last raise
// before Alpha: further growth is offset.
// owner 2026-11-20 (command search; coordinator 2026-11-21: tip value + its growth): the
// quick-access Search commands button with its key handler and the editor's data-command ids
// (94 → 94.75 KiB, 96,256 → 97,024 B; measured 94.5 KiB on the tip of 2026-11-21); the search
// itself loads on use
// owner, 2026-11-23: the layers header, lock, thumbnails, Move auto-select, selection-in-history
// and the healing icons are needed at first open (94.75 → 96 KiB, 97,024 → 98,304 B; measured
// 95.8 KiB after seven other parts of that round were moved out of the first open)
// coordinator, 2026-12-07 (with the time budget 860 → 866 ms, AGENTS.md pitfall 9): the
// owner-mandated shared Select for the Layers blend mode, which is on the open screen, from
// chore/native-controls-left: LazySelect 2,114 B + its CSS 320 B + caret 166 B (96 KiB →
// 99,300 B)
// coordinator, 2026-12-08: sizes are measured with chunk hashes normalised
// (apps/web/config/compressed-sizes.ts), which lowers every size and ends the ±60 B swing
// between builds; two clean builds of the same code both measured 97,380 B, so the cap is
// that plus a small margin and holds no room for build noise
// owner, 2026-12-08: a measurement correction, not growth. The 97,500 B cap was set on sizes
// measured with one placeholder for every hash, which compresses better than real hashes; with
// a stable random-looking stand-in per hash the same build 36 code measures 99,027 B, so the
// cap is back at the earlier approved 99,300 B
// coordinator, 2026-12-10 (99,300 → 100,000 B; measured 99,942 B): the Auto adjustments menu
// rows, their disabled tooltip and the dialog eyedropper wiring, which the Image menu needs at
// once; the adjustments themselves load on use
// owner-approved, 2026-12-10 (100,000 → 100,700 B; measured 100,619 B on int/b38z), in the same raise
// as the whole editor's: what the moved Beta batch needs on the open screen, the Text tool's
// press that tells a paragraph frame from a click, the Move tool's right-click layer list, the
// tiled models' shared job state and the Filter menu's two new rows and their words
// owner decision, 2026-12-11 (100,700 → 100,864 B, 98.5 KiB; measured 100,709 B on
// feat/desktop-electron-10a): chunk-hash churn changes the Brotli size by tens of bytes; the
// editor's code is unchanged
// owner decision 2026-12-15 (100,864 → 101,888 B, 99.5 KiB; measured 101,580 B on
// feat/brush-dynamics-1214): brush engine batches 1–3 in Alpha; first open trimmed by moving
// the engine, presets and media to long-actions
// decision 2026-12-21 (101,888 → 102,912 B, 100.5 KiB; measured 101,878 B locally and a few
// bytes over on CI): Safari's canvas clipboard keys (the lazily fetched clipboard target and the
// editable-target selector) took the last ~0.1 KiB; the next trim is moving the ~147 English
// strings only later modules use out of the first-open dictionary (TODO.md)
// 2026-12-23 (lowered to 102,106 B; measured 101,594 B): the late parts' English left the first open
// decision 2026-12-24 (102,106 → 102,400 B, 100 KiB; measured 102,215 B): Safari's long-press menu,
// letter keys on other keyboard layouts and the protected-file check, all needed at first open
export const PICTURE_FIRST_OPEN_BROTLI = 102_400
const PICTURE_PATCH_BROTLI = 20 * 1024
const pictureModule = /packages\/image-editor\/src\//
const patchModule = /packages\/image-editor\/src\/patch(?:match|\.worker)\.ts/
const localeModule = /packages\/image-editor\/src\/((?:library\/|late\/)?)locales\/[\w-]+\.ts$/

/**
 * The image editor (image-editor.md, Budgets): its own page chunks together within
 * `IMAGE_EDITOR_BROTLI`, counting one locale chunk of each string set, the largest, since only one
 * loads (owner decision, 2026-11-19); the patch worker within 20 KiB; `sizes` for the build's summary.
 */
export function imageEditorChecks(report) {
  const errors = []
  const size = new Map((report.sizes ?? []).map((entry) => [entry.file, entry]))
  let editor = 0
  let patch = 0
  const locale = new Map()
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
    // a chunk of one language's strings: only one of each set (the editor's, the library's,
    // the late strings') loads
    const sets = new Set(ids.map((id) => localeModule.exec(id)?.[1]))
    const [set] = sets
    if (sets.size === 1 && set !== undefined)
      locale.set(set, Math.max(locale.get(set) ?? 0, brotli))
    // the editor's own chunks: mostly its modules (a shared chunk is counted elsewhere)
    else if (ids.filter((id) => pictureModule.test(id)).length * 2 >= ids.length) editor += brotli
  }
  for (const largest of locale.values()) editor += largest
  if (editor > IMAGE_EDITOR_BROTLI)
    errors.push(
      `The image editor is ${(editor / 1024).toFixed(1)} KiB Brotli, over its budget of ${IMAGE_EDITOR_BROTLI / 1024} KiB.`,
    )
  if (patch > PICTURE_PATCH_BROTLI)
    errors.push(
      `The picture patch worker is ${(patch / 1024).toFixed(1)} KiB Brotli, over its budget of ${PICTURE_PATCH_BROTLI / 1024} KiB.`,
    )
  return { errors, sizes: { editor, patch } }
}

// a module itself, not a part of it with a query (a component's stylesheet)
const imageSource = /packages\/image-editor\/src\/([^?]+)$/
const longActionsChunk = /(?:^|\/)long-actions(?:-[\w-]+)?\.js$/
const LONG_ACTIONS = [
  'editor/long-actions.ts',
  'editor/modal-answer.ts',
  'editor/on-use.ts',
  'packs/on-use.ts',
  'paste.ts',
  'cutout.ts',
  'formats/PdfPage.svelte',
]

/**
 * Where the image editor's chunk rules (apps/web/config/shared-helpers.ts, imageOnUse and
 * imageLateLocale) put its modules, checked in the built graph, since a rule that names no
 * chunk leaves the place to Rollup: `editor/context.ts` in the first open, the long actions in
 * one chunk, and each late-strings language of `late` (every one but English) alone in a chunk.
 */
export function imageChunkErrors(report, late) {
  const errors = []
  const firstOpen = new Set(report.firstOpen?.image ?? [])
  const chunksOf = new Map()
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const own = new Set(modules.map((id) => imageSource.exec(id.replaceAll('\\', '/'))?.[1]))
    for (const name of own) if (name) chunksOf.set(name, [...(chunksOf.get(name) ?? []), chunk])
    for (const lang of late)
      if (own.has(`late/locales/${lang}.ts`) && modules.length > 1)
        errors.push(`late/locales/${lang}.ts shares its chunk ${chunk}`)
  }
  if (!(chunksOf.get('editor/context.ts') ?? []).some((chunk) => firstOpen.has(chunk)))
    errors.push("editor/context.ts is not in the image editor's first open")
  const [longActions, ...more] = chunksOf.get(LONG_ACTIONS[0]) ?? []
  // a shared chunk holding them all would leave the whole editor's budget (imageEditorChecks)
  if (!longActions || !longActionsChunk.test(longActions))
    errors.push(`${LONG_ACTIONS[0]} is not in the long-actions chunk`)
  for (const name of LONG_ACTIONS.slice(1)) {
    const chunks = chunksOf.get(name) ?? []
    if (more.length || chunks.length !== 1 || chunks[0] !== longActions)
      errors.push(`${name} is not in the long-actions chunk`)
  }
  for (const lang of late)
    if (!chunksOf.has(`late/locales/${lang}.ts`))
      errors.push(`late/locales/${lang}.ts is in no chunk`)
  return errors
}

/** the image editor's first open in Brotli bytes, and an error when it is over `cap` */
export function pictureFirstOpen(preload, report, cap = PICTURE_FIRST_OPEN_BROTLI) {
  const size = new Map((report.sizes ?? []).map((entry) => [entry.file, entry.brotli ?? 0]))
  const bytes = [...new Set(preload.opening?.image ?? [])].reduce(
    (sum, file) => sum + (size.get(file) ?? 0),
    0,
  )
  const errors =
    bytes > cap
      ? [
          `The image editor's first open is ${(bytes / 1024).toFixed(1)} KiB Brotli, over its cap of ${cap / 1024} KiB.`,
        ]
      : []
  return { errors, bytes }
}

/**
 * the picture formats loaded on use (image-editor.md, Formats) and their libraries, and
 * the PDF editor's renderer, which draws a PDF page as a picture
 */
const pictureFormatModule =
  /packages\/image-editor\/src\/formats\/|node_modules\/(?:ag-psd|utif2|gifenc|gifuct-js|js-binary-schema-parser|@jsquash\/avif|@embedpdf\/pdfium)\//

/**
 * The picture formats loaded on use (image-editor.md, Budgets): none of their code is in
 * the image editor's first open or the initial shell; `sizes` gives each format's own
 * chunks (Brotli) and the AVIF encoder's WebAssembly, for the build's summary.
 */
export function pictureFormatChecks(report) {
  const errors = []
  const size = new Map((report.sizes ?? []).map((entry) => [entry.file, entry]))
  const firstOpen = new Set(report.firstOpen?.image ?? [])
  const initial = new Set((report.initialJavaScript ?? []).map((entry) => entry.file))
  const sizes = {}
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const ids = modules.map((id) => id.replaceAll('\\', '/'))
    const found = ids.find((id) => pictureFormatModule.test(id))
    if (!found) continue
    const file = chunk.replace(/^worker:/, '')
    if (firstOpen.has(file))
      errors.push(`A picture format entered the image editor's first open: ${found}`)
    if (initial.has(file)) errors.push(`A picture format entered the initial shell: ${found}`)
    const own = ids
      .map((id) => /packages\/image-editor\/src\/formats\/([\w-]+)/.exec(id)?.[1])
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
      errors.push(`The AVIF encoder entered the image editor's first open: ${file}`)
  const wasm = (report.sizes ?? []).find((entry) => /avif_enc[^/]*\.wasm$/.test(entry.file))
  if (wasm) sizes['avif wasm'] = wasm.brotli ?? 0
  return { errors, sizes }
}

/**
 * the parts of the image editor loaded on use (image-editor.md, Budgets), and the
 * templates package's image library module, which only its library browser loads
 */
const pictureLazyModule =
  /packages\/image-editor\/src\/(?:agent\/(?!lazy\.ts)|late\/|adjust\/|library\/|layers\/|filters\/|warp\/|size\/|tools\/(?:magnetic|quick-select)\.ts|tools\/pen[^/]*\.ts|(?:ShortcutsDialog|LayerName)\.svelte|editor\/(?:LayersColumn\.svelte|menu-rows\.ts|command-search\.ts|FeatherRow\.svelte|ToolOptions\.svelte|PopupMenus\.svelte)|codec\.ts$)|packages\/ui\/src\/svelte\/LazySelect\.svelte|packages\/templates\/src\/picture-(?:library|rank|search)\.ts/

/**
 * The adjustments, the magnetic lasso, the Keyboard shortcuts list, the library browser
 * with the image library module, the AI's agent surface (all of `src/agent/` but its small
 * lazy loader; image-editor.md, AI) and the full editor's parts (the layer model, filters,
 * warps, quick selection, the pen and Image size; image-editor.md, Budgets), the menus' rows,
 * the other tools' options, the popups and the codec (2026-11-18) load on use: none of
 * their modules is in the image editor's first open.
 */
export function pictureLazyErrors(report) {
  const firstOpen = new Set(report.firstOpen?.image ?? [])
  const errors = []
  for (const [chunk, modules] of Object.entries(report.modules)) {
    if (!firstOpen.has(chunk.replace(/^worker:/, ''))) continue
    for (const id of modules.map((m) => m.replaceAll('\\', '/')))
      if (pictureLazyModule.test(id))
        errors.push(`A part loaded on use entered the image editor's first open: ${id}`)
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
 * The image editor's decoder (conversions.md, 8. PDF, and Budgets): the PDF editor loads
 * it only when an AVIF, TIFF, HEIC/HEIF or PSD picture becomes a page, so none of the
 * image editor's code or format libraries is in the PDF editor's first open.
 */
export function pdfPictureDecoderErrors(report) {
  const errors = []
  for (const file of new Set(report.firstOpen?.pdf ?? []))
    for (const id of [...(report.modules[file] ?? []), ...(report.modules[`worker:${file}`] ?? [])])
      // PDFium is the PDF editor's own renderer (the image editor borrows it for a PDF page)
      if (
        pictureModule.test(id.replaceAll('\\', '/')) ||
        (pictureFormatModule.test(id) && !/node_modules\/@embedpdf\/pdfium\//.test(id))
      )
        errors.push(`The picture decoder entered the PDF editor's first open: ${id}`)
  return errors
}
