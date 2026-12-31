// SPDX-License-Identifier: Apache-2.0
// Viewer, 3D, video, SVG, Code & Text conversion, unknown-file and picture batch checks, split
// out of tools/check-web-build.mjs.
import { kindBuild } from '../../apps/web/src/shell-registry.ts'

/**
 * The viewers and Audio (viewers.md and audio.md, Budgets): each kind's own code, three.js
 * and foliate-js with theirs (`ownCode` in apps/web/src/shell-registry.ts); the frame every
 * viewer shares.
 */
const viewerCode = Object.fromEntries(
  Object.entries(kindBuild).flatMap(([kind, build]) =>
    'ownCode' in build ? [[kind, build.ownCode]] : [],
  ),
)
const viewerKit = /packages\/viewer-kit\/src\//
/**
 * What the 3D viewer and the 3D editor share (scene3d.md, Budgets): three.js and core's
 * `./io` and `./view`; each counts it in its own first open.
 */
const shared3d = /node_modules\/three\/|packages\/scene3d-core\/src\/(?:io|view)\//
const sharing3d = new Set(['model', 'scene3d'])
/**
 * first-open code of each kind, Brotli: its own chunks (viewers.md, Budgets;
 * `firstOpenBrotli` in apps/web/src/shell-registry.ts)
 */
export const VIEWER_FIRST_OPEN_BROTLI = Object.fromEntries(
  Object.entries(kindBuild).flatMap(([kind, build]) =>
    'firstOpenBrotli' in build ? [[kind, build.firstOpenBrotli]] : [],
  ),
)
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
export const decoderFile =
  /(?:^|\/)(?:draco_decoder|draco_wasm_wrapper|basis_transcoder)[^/]*\.(?:js|wasm)$/

/**
 * The 3D model element of Design and Slides (scene3d-embed.md, Budgets) and the 3D model
 * fly-through (fly-through.md, 3.2 and 7): three.js, core, the 3D editor's model library
 * (apps/scene3d, its catalogue), the element's drawing, live view, insert, linked-tab and
 * website modules and the fly-through's model kind load on use, so none is in the initial shell
 * or in Design's or Slides' first open.
 */
const model3dLazyModule =
  /node_modules\/three\/|packages\/scene3d-core\/src\/|apps\/scene3d\/src\/|packages\/model-library\/|packages\/artboard\/src\/(?:model3d\/(?:(?:draw|live|insert|linked)\.ts$|site\/)|fly-through\/model\/)/

const isVideoPanel = (id) =>
  /packages\/artboard\/src\/components\/video\//.test(id.replaceAll('\\', '/'))

/** the chunks of the initial shell and of a design kind's, Docs' and a video's first open */
const firstOpens = (report) => [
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

/** an error for every module matching `lazy` in a first open: `what` loaded on use entered it */
export function lazyErrors(report, lazy, what) {
  const errors = []
  for (const [where, files] of firstOpens(report))
    for (const file of new Set(files))
      for (const id of report.modules?.[file] ?? [])
        if (lazy.test(id.replaceAll('\\', '/')))
          errors.push(`A part of ${what} loaded on use entered ${where}: ${id}`)
  return errors
}

/** Errors for any lazy part of the 3D model element in the shell or a design kind's, a video's or Docs' first open */
export const model3dLazyErrors = (report) =>
  lazyErrors(report, model3dLazyModule, 'the 3D model element')

/**
 * A light field's drawing (video.md, 14, Budgets): `lightfield/draw.ts`, its formulas
 * (`forms.ts`), its dust and flow (`specks.ts`, `flow.ts`) and its targets' sampling
 * (`sample.ts`) load with `import()` in the stage, the export and the element's picture, so
 * none is in the shell or any first open.
 */
const lightfieldLazyModule =
  /packages\/artboard\/src\/lightfield\/(?:draw|forms|specks|flow|sample)\.ts$/
export const lightfieldLazyErrors = (report) =>
  lazyErrors(report, lightfieldLazyModule, "the light field's drawing")

/**
 * The code layer (code-layer.md, 9): all but the element's body and the reader's checks load
 * on use (the `code-layer` chunk), so none is in the shell or any first open.
 */
const codeLayerLazyModule =
  /packages\/artboard\/src\/code\/(?:CodeLive\.svelte|CodeControls\.svelte|runner\.ts|protocol\.ts|trust\.svelte\.ts|model\.ts|ui\.svelte\.ts|insert\.ts|bootstrap\.ts)/
export const codeLayerLazyErrors = (report) =>
  lazyErrors(report, codeLayerLazyModule, 'the code layer')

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
  const modulesOf = (file) => report.modules[file] ?? []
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
 * file's type with the magic table, which is then its own first-open code. The look at an
 * `.html` or `.zip` for a HyperFrames composition shares the routing's chunk.
 */
const unknownFileModules = [
  { name: 'The magic-byte table', pattern: /packages\/platform\/src\/magic\.ts$/, owner: 'hex' },
  { name: 'The legacy text reader', pattern: /packages\/platform\/src\/text-legacy\.ts$/ },
  { name: 'The unknown-file routing', pattern: /apps\/web\/src\/unknown-file\.ts$/ },
  { name: 'The HyperFrames check', pattern: /apps\/web\/src\/hyperframes\.ts$/ },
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
const pictureBatchModule = /packages\/image-editor\/src\/batch\//

/**
 * The picture batch loads on its menu item or with the Batch convert page (conversions.md,
 * 4 and 10.6): none of `packages/image-editor/src/batch/` is in the initial shell or any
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

/** Batch convert's own code (conversions.md 10.6): the page's runner, the hidden host, the table */
const convertModules = [
  { name: 'The Batch convert runner', pattern: /apps\/web\/src\/convert\// },
  { name: 'The batch recipes', pattern: /packages\/platform\/src\/recipes\.ts$/ },
  { name: 'The hidden editor host', pattern: /apps\/web\/src\/hidden-editor\.ts$/ },
  { name: 'The conversion table', pattern: /packages\/platform\/src\/conversions\.json$/ },
  // several editors zip in their first open already (Design, Slides, PDF, Music)
  { name: 'fflate', pattern: /node_modules\/fflate\//, initialOnly: true },
]

/**
 * Batch convert loads with its page (conversions.md 10.6): its runner, the hidden editor
 * host and the conversion table are in neither the initial shell nor any editor's first
 * open (the build's first-open lists and the preload's opening lists), and fflate is not in
 * the initial shell. An island's Office to PDF loads the host on use, which is no first open.
 */
export function convertErrors(report, preload = {}) {
  return onUseErrors(report, preload, convertModules)
}

const aiMarkPattern = /packages\/ui\/src\/(?:ai-mark(?:\.ts|-locales\/)|svelte\/AiMark\.svelte)/

/**
 * The shared mark and its language files load with the first visible provider control: not
 * in the initial shell or a first open, and not in the idle preload either (its `likely` and
 * `onUse` lists), which fetches them for an open tab without a provider.
 */
export function aiMarkErrors(report, preload = {}) {
  const errors = onUseErrors(report, preload, [{ name: 'The AI mark', pattern: aiMarkPattern }])
  for (const [list, lists] of [
    ['likely', preload.likely ?? {}],
    ['on-use', preload.onUse ?? {}],
  ])
    for (const [kind, files] of Object.entries(lists))
      for (const file of files) {
        const modules = report.modules[file] ?? report.modules[`worker:${file}`] ?? []
        const found = modules
          .map((id) => id.replaceAll('\\', '/'))
          .find((id) => aiMarkPattern.test(id))
        if (found) errors.push(`The AI mark entered the ${kind} ${list} preload: ${found}`)
      }
  return errors
}

/** Version history's store, actions and dialog (docs/spec/version-history.md, Code and budgets) */
const versionHistoryModules = [
  {
    name: 'Version history',
    pattern: /apps\/web\/src\/(?:versions\/|components\/VersionHistoryDialog\.svelte)/,
  },
]

/**
 * Version history loads on the first save or its first open: none of it is in the initial
 * shell or any editor's first open.
 */
export function versionHistoryErrors(report, preload = {}) {
  return onUseErrors(report, preload, versionHistoryModules)
}

/** The same-file lock and its strip (docs/spec/shell.md, Same file in several windows) */
const fileLockModules = [
  {
    name: 'The same-file lock',
    pattern: /apps\/web\/src\/(?:lib\/workspace\/file-lock|components\/OpenElsewhereStrip\.svelte)/,
  },
  // the tab's playback popover, a chunk of its own loaded on the first hover or focus of a
  // speaker: also in neither the shell nor a first open (shell.md, Playback control on the tab)
  {
    name: "The tab's playback popover",
    pattern: /apps\/web\/src\/components\/TabPlaybackPanel\.svelte/,
  },
]

/**
 * Lazy shell parts that must work offline, so their chunks are in the service worker's shell
 * precache: the tab's playback popover, loaded on first hover (docs/spec/shell.md, Playback
 * control on the tab), and Version history, loaded by the session's first save
 * (docs/spec/version-history.md, Code and budgets).
 */
const lazyShellParts = [
  {
    name: "The tab's playback popover",
    pattern: /apps\/web\/src\/components\/TabPlaybackPanel\.svelte/,
  },
  { name: 'Version history', pattern: /apps\/web\/src\/versions\/store\.ts/ },
]

export function lazyShellPrecacheErrors(report, shellFiles) {
  // a Windows build names modules and files with backslashes
  const slashes = (path) => path.replaceAll('\\', '/')
  const precached = new Set(shellFiles.map(slashes))
  return lazyShellParts.flatMap(({ name, pattern }) => {
    const chunks = Object.entries(report.modules)
      .filter(([, modules]) => modules.some((id) => pattern.test(slashes(id))))
      .map(([chunk]) => slashes(chunk.replace(/^worker:/, '')))
    if (!chunks.length) return [`${name} is in no chunk`]
    return chunks
      .filter((file) => !precached.has(file))
      .map((file) => `${name} (${file}) is not in the shell precache`)
  })
}

/** The same-file lock loads after a file opens: none of it is in the initial shell or a first open. */
export function fileLockErrors(report, preload = {}) {
  return onUseErrors(report, preload, fileLockModules)
}

/**
 * Modules that load on use: in neither the initial shell nor any first open (the build's
 * first-open lists and the preload's opening lists); `initialOnly` ones only out of the shell.
 */
function onUseErrors(report, preload, watched) {
  const errors = []
  const initial = new Set((report.initialJavaScript ?? []).map((entry) => entry.file))
  const firstOpen = new Map()
  for (const lists of [report.firstOpen ?? {}, preload.opening ?? {}])
    for (const [kind, files] of Object.entries(lists))
      for (const file of files)
        firstOpen.set(file, [...new Set([...(firstOpen.get(file) ?? []), kind])])
  for (const [chunk, modules] of Object.entries(report.modules)) {
    const file = chunk.replace(/^worker:/, '')
    for (const { name, pattern, initialOnly } of watched) {
      const found = modules.map((id) => id.replaceAll('\\', '/')).find((id) => pattern.test(id))
      if (!found) continue
      if (initial.has(file)) errors.push(`${name} entered the initial shell: ${found}`)
      if (!initialOnly)
        for (const kind of firstOpen.get(file) ?? [])
          errors.push(`${name} entered the ${kind} first open: ${found}`)
    }
  }
  return errors
}
