// SPDX-License-Identifier: Apache-2.0
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { createHash } from 'node:crypto'
import { builtinModules, createRequire } from 'node:module'
import {
  readdirSync,
  readFileSync,
  existsSync,
  mkdirSync,
  writeFileSync,
  cpSync,
  rmSync,
} from 'node:fs'
import { resolve, dirname, relative, isAbsolute, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { brotliCompressSync, gzipSync, constants } from 'node:zlib'
import { defineConfig, type Plugin, type Alias } from 'vite'
import type { OutputBundle, OutputChunk } from 'rollup'
import { findSourceChunk, hasLazyProvenance } from './config/chunk-graph'
import { precomputedCjkRegex } from './config/cjk-regex'
import { headersForPath, missingFile, staticHeadersFile } from './config/static-headers'
import { ttReportCollector } from './config/tt-report'
import { musicLibraryOut, writeMusicLibrary, writeSvgSamples } from './config/music-library'
import {
  allowSiteFetch,
  allowTemplateImages,
  templateSiteBase,
  writeTemplateFiles,
  writeTemplateSite,
} from './config/template-site'
import { allowFontSite, writeFontFiles, writeFontSite } from './config/font-site'
import { allowPictureSite, writePictureSites } from './config/picture-site'
import { stylepickData, writeStylepickData } from './config/stylepick-data'
import { html2docxExtractor } from './config/html2docx-extractor'
import { serviceWorkerSource } from './config/service-worker'
import { buildVersion } from './config/build-version'
import { converterFolders, writeConverterFiles } from './config/convert-files'
import { writeOfflinePlan } from './config/offline-plan'
import { newLinks } from './config/new-links'
import { localSites } from './config/local-sites'
import { DEFAULT_SITE_URL, siteLangs, sitePages } from './config/site-pages'
import { siteMeta } from './config/site-meta'
import { assertPackedFiles, sparseBuild } from './config/packed-files'
import { scene3dChunk } from './config/scene3d-chunks'
import { trimPreloads } from './config/preload-deps'
import { sharedHelpers, uiShapes } from './config/shared-helpers'
// Template text translation shards, zh-TW generated (docs/spec/template-semantics.md)
import { translationsPlugin } from '../../packages/templates/scripts/build-translations.mjs'
// The PDF editor brings its own Tailwind and engine resolution.
import { gladofficePdf, pdfResolve, tessdataFolder } from '../pdf/vite.gladoffice'
import { cutoutDevFiles, cutoutFolder, writeCutoutFiles } from '../../packages/cutout/files'

const require = createRequire(import.meta.url)
const browserBuffer = require.resolve('buffer/')
const CFB_NO_FS = '\0gladoffice-cfb-no-fs'
const appRoot = dirname(fileURLToPath(import.meta.url))
// a dynamic import's preload list without what its importer already loaded (config/preload-deps.ts)
const preloads = trimPreloads()
const repoRoot = resolve(appRoot, '../..')
const outDir = resolve(repoRoot, 'dist')
/** The chunk of a library Rollup would otherwise cut into many tiny shared chunks. */
function sharedLibraryChunk(id: string): string | undefined {
  const path = id.replaceAll('\\', '/')
  // Svelte's client runtime and what it imports (not the mode flags, internal/flags/ but
  // its index, which switch a mode on when imported, so they stay with their importers),
  // with the shell's language helpers, Vite's preload helper and the shared scroll and
  // yield helpers: the shell and every first open load them all
  if (
    svelteRuntime.test(path) ||
    shellLanguage.test(path) ||
    sharedHelpers.test(path) ||
    path === preloadHelper
  )
    return 'svelte'
  // what Docs and Code & Text load for work off the main thread: the Markdown converters
  // they and the e-book viewer load on use share the diagram languages with it
  if (offThread.test(path)) return 'off-thread'
  // React's core, which only the editors written in React load: on its own, it stays out
  // of the shared chunks Docs opens with (quality.md, Budgets)
  if (reactCore.test(path)) return 'react'
  // the shape gallery and its clip paths: one request for Sheets' opening (config/shared-helpers.ts)
  if (uiShapes.test(path)) return 'shapes'
  // the File menu, the quick-access group beside it with its icons and the icon component
  // they draw with: every editor's opening loads them all, so one request instead of several
  if (fileMenuParts.test(path)) return 'FileMenu'
  // the artboard's export fonts and the list markers they read: Design's and Slides' first
  // open loads them, and the SVG editor's SVG export too, from outside the artboard; one
  // chunk instead of two split off the artboard's
  if (exportFonts.test(path)) return 'export-fonts'
  // three.js (config/scene3d-chunks.ts)
  return scene3dChunk(path)
}
const svelteRuntime =
  /\/node_modules\/(?:svelte\/src\/(?:internal\/(?:client|shared)\/|internal\/flags\/index\.js|attachments\/|store\/|legacy\/legacy-client\.js|reactivity\/(?:create-subscriber|media-query|reactive-value)\.js|(?:constants|utils|escaping|index-client)\.js)|esm-env\/|clsx\/)/
const preloadHelper = '\0vite/preload-helper.js'
const reactCore =
  /\/node_modules\/react\/(?:index|jsx-runtime|cjs\/react(?:-jsx-runtime)?\.production)\.js/
const shellLanguage = /\/packages\/i18n\/src\/(?:index|key-names)\.ts$/
const offThread =
  /\/packages\/markdown-docx\/src\/(?:off-thread|markup-jobs|diagrams-core)\.ts$|\/packages\/platform\/src\/timed-worker\.ts$|\/node_modules\/w3c-keyname\//
const exportFonts = /\/packages\/artboard\/src\/(?:fonts\/embed|text\/list)\.ts$/
const fileMenuParts =
  /\/packages\/ui\/src\/(?:FileMenu\.svelte|QuickAccess\.svelte|svelte\/Icon\.svelte|strings-file-menu\.ts|file-menu\.css)(?:\?|$)|\/node_modules\/lucide\/dist\/esm\/icons\/(?:save|undo-2|redo-2)\.mjs\?lucide-for=ui$/
// The template site, built beside dist (docs/spec/architecture.md, Templates).
const templateSiteDir = resolve(repoRoot, 'dist-tmpl')
const templatesUrl = process.env.GLADOFFICE_TEMPLATES_URL
  ? templateSiteBase(process.env.GLADOFFICE_TEMPLATES_URL)
  : undefined
// Without a template site, a build serves the template files from dist/templates/,
// relative to the page; dev servers read the package's own files.
const ownTemplates = 'templates/'
// The picture sites, in order, built beside dist (docs/spec/architecture.md, Pictures
// site): site 0 in dist-img/, site N in dist-img<N>/. Without them the pictures stay with
// the template files, in their img/ folder (dist/templates/img/ or dist-tmpl/img/).
const imagesUrls = process.env.GLADOFFICE_IMAGES_URL
  ? process.env.GLADOFFICE_IMAGES_URL.split(',').map((url) => templateSiteBase(url.trim()))
  : undefined
const pictureSiteDirs = (imagesUrls ?? []).map((_, n) =>
  resolve(repoRoot, n ? `dist-img${n}` : 'dist-img'),
)
const templatePictures = resolve(repoRoot, 'packages/templates/assets/img')
// A sparse worktree has no template pictures (docs/spec/architecture.md, Sparse worktrees):
// with GLADOFFICE_SPARSE_BUILD=1 the build leaves them out and marks gladoffice-build.json,
// so check-web-build skips their checks and every deploy step refuses the build.
const sparse = sparseBuild(process.env)
// the 3D editor's switch (docs/spec/architecture.md, Feature switches): off unless set to on
const feature3d = process.env.GLADOFFICE_FEATURE_3D === 'on'
// the SVG editor's and Video's switches: on unless set to off
const featureSvg = process.env.GLADOFFICE_FEATURE_SVG !== 'off'
const featureVideo = process.env.GLADOFFICE_FEATURE_VIDEO !== 'off'
// the music library's served files (docs/spec/music-library.md, Served files), from their
// own origin (an R2 bucket, written to dist-music/) when set, else beside the template files
const musicLibrary = resolve(repoRoot, 'packages/music-library/library')
const musicUrl = process.env.GLADOFFICE_MUSIC_URL
  ? templateSiteBase(process.env.GLADOFFICE_MUSIC_URL)
  : undefined
// the model library's GLBs and thumbnails, copied the same way into the template files'
// models/ folder (docs/spec/scene3d.md, Model library); absent until fetched
const modelLibrary = resolve(repoRoot, 'packages/model-library/files')
const writeModelLibrary = (outDir: string) =>
  existsSync(modelLibrary) ? writeMusicLibrary(modelLibrary, outDir) : 0
// the SVG editor's sample files, copied the same way into the template files' svg/ folder
// (docs/spec/svg-editor.md, Samples)
const svgSamples = resolve(repoRoot, 'apps/svg/samples/files')
// The font site, built beside dist (docs/spec/architecture.md, Fonts site); without it a
// build serves the font files from dist/fonts/, and dev servers read the package's own.
const fontSiteDir = resolve(repoRoot, 'dist-font')
const hostedFonts = resolve(repoRoot, 'packages/fonts/hosted')
const fontsUrl = process.env.GLADOFFICE_FONTS_URL
  ? templateSiteBase(process.env.GLADOFFICE_FONTS_URL)
  : undefined
const ownFonts = 'fonts/'
// stylepick's style data, made before the engine is bundled, served beside the template
// files (config/stylepick-data.ts)
const styleData = stylepickData(resolve(repoRoot, 'packages/stylepick'))
// Islands load from apps/<kind>/src/web/index.ts; page editors from their package entry.
const editorSources: Record<string, string> = {
  docs: '/apps/docs/src/web/index.ts',
  sheets: '/apps/sheets/src/web/index.ts',
  slides: '/apps/web/src/artboard-island.ts',
  pdf: '/apps/pdf/src/web/index.ts',
  design: '/apps/web/src/artboard-island.ts',
  code: '/apps/code/src/index.ts',
  music: '/apps/music/src/index.ts',
  image: '/packages/image-editor/src/shell.svelte.ts',
  // only in a build with SVG on: off, the SVG editor is in no chunk (Feature switches)
  ...(featureSvg ? { svg: '/apps/svg/src/index.ts' } : {}),
  audio: '/apps/audio/src/index.ts',
  // only in a build with 3D on: off, the 3D editor is in no chunk (Feature switches)
  ...(feature3d ? { scene3d: '/apps/scene3d/src/index.ts' } : {}),
  // the viewers (docs/spec/viewers.md, Kinds)
  ebook: '/packages/ebook/src/index.ts',
  archive: '/packages/viewer-archive/src/index.ts',
  font: '/packages/viewer-font/src/index.ts',
  email: '/packages/viewer-email/src/index.ts',
  calendar: '/packages/viewer-calendar/src/index.ts',
  notebook: '/packages/viewer-notebook/src/index.ts',
  video: '/packages/viewer-video/src/index.ts',
  model: '/packages/viewer-model/src/index.ts',
  paged: '/packages/viewer-paged/src/index.ts',
  cad: '/packages/viewer-cad/src/index.ts',
  hex: '/packages/viewer-hex/src/index.ts',
}
/**
 * What an opened editor fetches while idle once it has loaded (docs/spec/shell.md, No editor
 * before the first open): the lazy parts it is very likely to need soon, each a module path
 * with its reason. Rare or heavy parts (OCR, the office converter, AI, other languages, rare
 * dialogs) load on first use. A matching chunk brings its static imports; its own lazy
 * imports count only when they match too.
 */
const pdfOutput = [
  { module: /\/node_modules\/pdf-lib\//, why: 'writes the PDF of Print and Export as PDF' },
  { module: /\/packages\/pdf-text\/src\//, why: 'embeds the fonts of an exported PDF' },
  { module: /\/node_modules\/modern-screenshot\//, why: 'draws pages for PDF and PNG export' },
]
/**
 * What an open editor loads on first use, never at its opening, and very likely soon: the
 * idle preload fetches it first for the editors of open tabs, on an unmetered connection
 * only (docs/spec/shell.md, Idle preload of the main editors). Same form as below.
 */
const onUseAfterOpen: Record<string, { module: RegExp; why: string }[]> = {
  docs: [
    {
      module:
        /\/apps\/docs\/src\/web-svelte\/(?:Insert|Draw|Design|Layout|References|Review|View|HeaderFooterTools|TableDesign|TableLayout|PictureTab|ShapeFormatTab)\.svelte$/,
      why: 'the ribbon tabs other than Home (Ribbon.svelte)',
    },
    {
      module:
        /\/apps\/docs\/src\/web-svelte\/(?:Shortcuts|InsertDialog|FieldDialog|Zoom|InsertEquation|ImageViewer|FontDialog|ParagraphDialog|TablePropertiesDialog|TableCellsDialog|DefineBulletDialog|DefineNumberFormatDialog|DefineMultilevelDialog|SetNumberingValueDialog|AdjustListIndentsDialog|PromptModal|PagePreview|Print|WordCount|AutoCorrect|Preferences|ProtectDialog|PasteSpecial|StyleDialog|CropDialog)\.svelte$/,
      why: 'the dialogs (docs-dialogs.ts); not the password prompt, which only an encrypted file needs',
    },
    {
      module:
        /\/apps\/docs\/src\/web-svelte\/(?:NavigationPane|CommentsPanel|StylesPane|ComparePanel)\.svelte$/,
      why: 'the side panels (docs-panels.ts); not Markdown tools, which only a Markdown file shows',
    },
  ],
}
const likelyAfterOpen: Record<string, { module: RegExp; why: string }[]> = {
  docs: [
    { module: /\/apps\/docs\/src\/web\/pdf-export\//, why: 'Print and Export as PDF (File menu)' },
    {
      module: /\/packages\/pdf-text\/src\/subset\.ts$/,
      why: 'the font subsetter and its WASM, for Export as PDF',
    },
  ],
  sheets: [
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
  pdf: [
    {
      module: /\/packages\/pdf-text\/src\/subset\.ts$|\/packages\/fonts\/src\/index\.ts$/,
      why: 'embeds fonts when a text edit is saved',
    },
  ],
  slides: [
    {
      module: /\/packages\/artboard\/src\/export\/(?:pdf|rasterize)\.ts$/,
      why: 'Export as PDF or PNG, page thumbnails',
    },
    ...pdfOutput,
  ],
  design: [
    {
      module: /\/packages\/artboard\/src\/export\/(?:pdf|rasterize)\.ts$/,
      why: 'Export as PDF or PNG, page thumbnails',
    },
    ...pdfOutput,
  ],
  // Code & Text saves plain text, which needs nothing more
  code: [],
  music: [
    {
      module: /\/apps\/music\/src\/score-export\.ts$/,
      why: 'Export the score as PDF or PNG (File menu)',
    },
    ...pdfOutput,
  ],
}
const workerModuleGraph: Record<string, string[]> = {}
const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]))
const forbidden =
  /(?:^|[/\\])(?:ee|electron|electron-updater|electron-vite)(?:[/\\]|$)|\/src\/(?:main|preload)\//

// Resolve every workspace export against this checkout rather than following a
// shared node_modules symlink into another worktree. Preserve browser conditions.
function workspaceAliases(): Alias[] {
  const aliases: Alias[] = []
  const packages = resolve(repoRoot, 'packages')
  for (const directory of readdirSync(packages)) {
    const manifest = resolve(packages, directory, 'package.json')
    if (!existsSync(manifest)) continue
    const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as {
      name: string
      exports?: Record<string, unknown> | string
    }
    const select = (entry: unknown): string | undefined => {
      if (typeof entry === 'string') return entry
      if (!entry || typeof entry !== 'object') return undefined
      const conditions = entry as Record<string, unknown>
      return select(conditions.browser) ?? select(conditions.import) ?? select(conditions.default)
    }
    const entries =
      typeof pkg.exports === 'string'
        ? { '.': pkg.exports }
        : (pkg.exports ?? { '.': './src/index.ts' })
    for (const [subpath, entry] of Object.entries(entries)) {
      const destination = select(entry)
      if (!destination) continue
      const source = `${pkg.name}${subpath === '.' ? '' : subpath.slice(1)}`
      if (source.includes('*')) {
        const escaped = source
          .split('*')
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('(.*)')
        aliases.push({
          find: new RegExp(`^${escaped}$`),
          replacement: resolve(packages, directory, destination).replace('*', '$1'),
        })
      } else aliases.push({ find: source, replacement: resolve(packages, directory, destination) })
    }
  }
  // Specific exports precede package roots (Vite string aliases match subpaths).
  const sorted = aliases.sort((a, b) => String(b.find).length - String(a.find).length)
  return sorted
}

/**
 * Mediabunny (the video export's muxer) reads files from paths only in Node, through its
 * own `node.js` (node:fs). The browser build gets an empty module in its place instead of
 * Vite's browser-external stub, which the boundary below forbids.
 */
/**
 * Each package draws with its own copy of the lucide icons it imports (docs/spec/quality.md,
 * Budgets: requests per first open). An icon module is a few dozen bytes; shared between two
 * packages it becomes a chunk of its own, one more request in every first open that needs
 * it, each time another editor or viewer starts using the same icon.
 */
function ownLucideIcons(): Plugin {
  const tag = '?lucide-for='
  return {
    name: 'gladoffice-own-lucide-icons',
    apply: 'build',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer) return null
      const from = importer.replaceAll('\\', '/')
      const owner =
        source === 'lucide'
          ? /\/(?:apps|packages)\/([\w-]+)\/src\//.exec(from)?.[1]
          : source.startsWith('./') && from.includes(tag)
            ? from.slice(from.indexOf(tag) + tag.length)
            : undefined
      if (!owner) return null
      const file = importer.includes(tag) ? importer.slice(0, importer.indexOf(tag)) : importer
      const resolved = await this.resolve(source, file, { ...options, skipSelf: true })
      return resolved && { id: `${resolved.id}${tag}${owner}`, moduleSideEffects: false }
    },
    load(id) {
      return id.includes(tag) ? readFileSync(id.slice(0, id.indexOf(tag)), 'utf8') : null
    },
  }
}

function mediabunnyWithoutNode(): Plugin {
  const empty = '\0mediabunny-node'
  return {
    name: 'gladoffice-mediabunny-without-node',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === './node.js' && importer && /[\\/]mediabunny[\\/]dist[\\/]/.test(importer))
        return empty
      return null
    },
    load(id) {
      return id === empty ? 'export {}' : null
    },
  }
}

/**
 * The glTF decoders (docs/spec/scene3d.md, Saving and opening): three's DRACOLoader also
 * names its default, non-glTF decoder files, which the 3D model code never uses (it sets
 * DRACO_GLTF_CONFIG); dropping those three references keeps the files out of the build.
 * The glTF build's files and KTX2Loader's Basis transcoder stay: Vite emits them into
 * assets/ from three's own `new URL(…, import.meta.url)`.
 */
function dracoGltfOnly(): Plugin {
  const defaults =
    /new URL\( '\.\.\/libs\/draco\/draco_\w+\.(?:js|wasm)', import\.meta\.url \)\.toString\(\)/g
  return {
    name: 'gladoffice-draco-gltf-only',
    enforce: 'pre',
    transform(code, id) {
      if (!/[\\/]three[\\/]examples[\\/]jsm[\\/]loaders[\\/]DRACOLoader\.js$/.test(id)) return null
      if (code.match(defaults)?.length !== 3)
        this.error('DRACOLoader no longer names its three default decoder files as expected')
      return code.replace(defaults, "''")
    },
  }
}

function webBoundary(): Plugin {
  let serving = false
  return {
    name: 'gladoffice-browser-boundary',
    enforce: 'pre',
    configResolved(config) {
      serving = config.command === 'serve'
    },
    resolveId(source, importer) {
      // The explicit npm buffer implementation is browser JavaScript, not the
      // Node built-in. Keep node:buffer forbidden to prevent accidental fallback.
      // The dev server instead pre-bundles the bare import (optimizeDeps below):
      // an absolute path skips that step and serves CommonJS without exports.
      if (source === 'buffer') return serving ? null : browserBuffer
      // cfb (the compound-file reader behind encrypted Word files) touches `fs` only
      // when given a file path; the browser passes bytes, so `fs` is an empty module.
      if (source === 'fs' && importer && /[\\/]node_modules[\\/]cfb[\\/]/.test(importer))
        return CFB_NO_FS
      if (
        builtins.has(source) ||
        source === 'electron' ||
        source.startsWith('electron/') ||
        source === 'electron-updater'
      ) {
        this.error(
          `Browser graph cannot import ${source}${importer ? ` from ${relative(repoRoot, importer)}` : ''}. Provide a real browser adapter.`,
        )
      }
      return null
    },
    load(id) {
      return id === CFB_NO_FS ? 'export default {}' : null
    },
    moduleParsed(info) {
      if (
        forbidden.test(info.id.replaceAll('\\', '/')) ||
        info.id.includes('__vite-browser-external')
      ) {
        this.error(`Forbidden desktop module in browser graph: ${info.id}`)
      }
    },
  }
}

function moduleProvenance(id: string): string {
  const source = id.split('\0').join('')
  if (isAbsolute(source)) return relative(repoRoot, source)
  return id.includes('\0') ? `virtual:${source}` : relative(repoRoot, source)
}

function captureWorkerGraph(): Plugin {
  return {
    name: 'gladoffice-worker-provenance',
    generateBundle(_options, bundle) {
      for (const entry of Object.values(bundle)) {
        if (entry.type === 'chunk')
          workerModuleGraph[`worker:${entry.fileName}`] = Object.keys(entry.modules).map(
            moduleProvenance,
          )
      }
    },
  }
}

function chunksFor(bundle: OutputBundle, file: string, result = new Set<string>()): Set<string> {
  if (result.has(file)) return result
  result.add(file)
  const chunk = bundle[file]
  if (!chunk || chunk.type !== 'chunk') return result
  for (const imported of chunk.imports) chunksFor(bundle, imported, result)
  const metadata = (
    chunk as OutputChunk & {
      viteMetadata?: { importedCss: Set<string>; importedAssets: Set<string> }
    }
  ).viteMetadata
  for (const css of metadata?.importedCss ?? []) result.add(css)
  for (const asset of metadata?.importedAssets ?? []) result.add(asset)
  return result
}

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(resolve(directory, entry.name)) : [resolve(directory, entry.name)],
  )
}

// The dev server shares its origin with `bun run preview`. A production worker
// left there keeps answering navigations from its cache, so the dev page never
// loads. Serve a worker that clears GladOffice caches, unregisters itself and
// reloads its pages; the browser installs it on its next update check.
const retiringServiceWorker = `// SPDX-License-Identifier: Apache-2.0
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  const names = await caches.keys();
  await Promise.all(names.filter(name => name.startsWith('gladoffice-')).map(name => caches.delete(name)));
  await self.registration.unregister();
  for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url);
})()));
`

function retireServiceWorkerInDev(): Plugin {
  return {
    name: 'gladoffice-retire-service-worker-in-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (new URL(request.url ?? '/', 'http://localhost').pathname !== '/sw.js') return next()
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8')
        response.setHeader('Cache-Control', 'no-cache')
        response.end(retiringServiceWorker)
      })
    },
  }
}

function productionPreviewHeaders(): Plugin {
  return {
    name: 'gladoffice-production-preview-headers',
    configurePreviewServer(server) {
      const path = resolve(outDir, '_headers')
      if (!existsSync(path))
        throw new Error('Build the static distribution before previewing its security headers.')
      const rules = staticHeadersFile(path)
      const served = resolve(server.config.root, server.config.build.outDir)
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
        for (const [name, value] of Object.entries(headersForPath(rules(), pathname)))
          response.setHeader(name, value)
        if (missingFile(served, pathname)) {
          response.statusCode = 404
          response.end()
          return
        }
        next()
      })
      // Trusted Types collection (docs/spec/architecture.md, Trusted Types, step 2)
      const ttReport = process.env.GLADOFFICE_TT_REPORT
      if (ttReport) server.middlewares.use(ttReportCollector(ttReport))
    },
  }
}

function staticOutput(): Plugin {
  let initialAssets: string[] = []
  let runtimeAssets: string[] = []
  let homeAssets: string[] = []
  let moduleGraph: Record<string, string[]> = {}
  let editorAssets: Record<string, string[]> = {}
  let firstOpenAssets: Record<string, string[]> = {}
  let bundleWritten = false
  return {
    name: 'gladoffice-static-output',
    // Run after Vite's own generateBundle cleanup: vite:css-post deletes the
    // JS shells of CSS-only chunks there, and naming one of those here would
    // put a missing file in the preload manifest and the shell precache.
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const chunks = Object.values(bundle).filter(
          (entry): entry is OutputChunk => entry.type === 'chunk',
        )
        const shell = chunks.find((chunk) => chunk.facadeModuleId?.endsWith('/index.html'))
        if (!shell) this.error('The initial shell entry is missing.')
        initialAssets = [...chunksFor(bundle, shell.fileName)]
        const runtime = chunks.find((chunk) => chunk.facadeModuleId?.endsWith('/editor.html'))
        if (!runtime) this.error('The isolated editor bootstrap entry is missing.')
        runtimeAssets = [...chunksFor(bundle, runtime.fileName)]
        const shelf = findSourceChunk(chunks, '/apps/web/src/components/TemplateShelf.svelte')
        if (!shelf) this.error('The lazy template shelf entry is missing.')
        homeAssets = [...chunksFor(bundle, shelf.fileName)].filter((file) =>
          /\.(?:js|css)$/.test(file),
        )
        moduleGraph = {
          ...workerModuleGraph,
          ...Object.fromEntries(
            chunks.map((chunk) => [
              chunk.fileName,
              Object.keys(chunk.modules).map(moduleProvenance),
            ]),
          ),
        }
        editorAssets = Object.fromEntries(
          Object.entries(editorSources).map(([kind, source]) => {
            const chunk = findSourceChunk(chunks, source)
            if (!chunk) this.error(`Missing editor source in emitted graph: ${kind}`)
            if (!hasLazyProvenance(chunks, chunk.fileName))
              this.error(`Editor ${kind} has no dynamic-import provenance.`)
            if (initialAssets.includes(chunk.fileName))
              this.error(`Editor ${kind} entered the initial shell dependency graph.`)
            // Fonts remain demand-loaded, including CJK unicode-range subsets.
            return [
              kind,
              [...chunksFor(bundle, chunk.fileName)].filter((file) =>
                /\.(?:js|css|wasm)$/.test(file),
              ),
            ]
          }),
        )
        // What opening an editor downloads before its own import() calls: the budget
        // in quality.md is measured on this list, the prefetch list grows below.
        firstOpenAssets = Object.fromEntries(
          Object.entries(editorAssets).map(([kind, files]) => [kind, [...files]]),
        )
        // Sheets imports its dialogs, panels, other languages' dictionaries, the
        // metafile converter and the gateway's CSV, blank-workbook and save code on
        // first use; a first offline use (a new sheet too) still needs them.
        const sheetsLazy =
          /\/apps\/sheets\/src\/|\/packages\/xlsx-gateway\/src\/|\/packages\/docx-engine\/src\/metafile\.ts$/
        // what opening Sheets waits for: the lazy parts below come on first use
        const sheetsOpening = [...editorAssets.sheets!]
        const pending = [...editorAssets.sheets!]
        while (pending.length) {
          const chunk = bundle[pending.pop()!]
          if (chunk?.type !== 'chunk') continue
          for (const lazy of chunk.dynamicImports) {
            const target = bundle[lazy]
            if (target?.type !== 'chunk') continue
            if (
              !Object.keys(target.modules).some((id) => sheetsLazy.test(id.replaceAll('\\', '/')))
            )
              continue
            for (const file of chunksFor(bundle, lazy))
              if (/\.(?:js|css)$/.test(file) && !editorAssets.sheets!.includes(file)) {
                editorAssets.sheets!.push(file)
                pending.push(file)
              }
          }
        }
        // The design island reaches its editor and template index through import(),
        // so the shell never parses them; a first offline open still needs both. The
        // template library and PowerPoint come through the capabilities it registers
        // first (artboard-capabilities.ts, a chunk it may share with the shell's modules);
        // of those loaders the SVG editor's and the picture editor's load on use, as when
        // the editor imported them itself (docs/spec/architecture.md, Artboard capabilities).
        const island = findSourceChunk(chunks, editorSources.design!)
        const capabilities = findSourceChunk(chunks, '/apps/web/src/artboard-capabilities.ts')
        const loadedOnUse = /\/apps\/svg\/src\/|\/packages\/image-editor\/src\//
        const islandLazy = [
          ...new Set([...(island?.dynamicImports ?? []), ...(capabilities?.dynamicImports ?? [])]),
        ].filter((lazy) => {
          const target = bundle[lazy]
          return !(
            target?.type === 'chunk' &&
            loadedOnUse.test((target.facadeModuleId ?? '').replaceAll('\\', '/'))
          )
        })
        for (const lazy of islandLazy)
          for (const file of chunksFor(bundle, lazy))
            if (/\.(?:js|css)$/.test(file) && !editorAssets.design!.includes(file))
              editorAssets.design!.push(file)
        // Slides is the design island on a deck: a first offline open needs the same files.
        for (const file of editorAssets.design!)
          if (!editorAssets.slides!.includes(file)) editorAssets.slides!.push(file)
        // the lazy parts an opened editor fetches while idle (likelyAfterOpen above)
        const openingAssets: Record<string, string[]> = {
          ...Object.fromEntries(
            Object.entries(editorAssets).map(([kind, files]) => [kind, [...files]]),
          ),
          sheets: sheetsOpening,
        }
        // the lazy chunks reached from `start` that match `rules`, with their static imports
        const lazyParts = (rules: { module: RegExp }[], start: string[]) => {
          const parts: string[] = []
          const pending = [...start]
          const seen = new Set(start)
          while (pending.length) {
            const chunk = bundle[pending.pop()!]
            if (chunk?.type !== 'chunk') continue
            for (const lazy of chunk.dynamicImports) {
              const target = bundle[lazy]
              if (target?.type !== 'chunk' || seen.has(lazy)) continue
              const ids = Object.keys(target.modules).map((id) => id.replaceAll('\\', '/'))
              if (!rules.some(({ module }) => ids.some((id) => module.test(id)))) continue
              for (const file of chunksFor(bundle, lazy))
                if (/\.(?:js|css|wasm)$/.test(file) && !seen.has(file)) {
                  seen.add(file)
                  parts.push(file)
                  pending.push(file)
                }
            }
          }
          return parts
        }
        const likelyAssets: Record<string, string[]> = {}
        const onUseAssets: Record<string, string[]> = {}
        for (const [kind, rules] of Object.entries(likelyAfterOpen)) {
          const opening = openingAssets[kind]!
          const likely = lazyParts(rules, opening)
          likelyAssets[kind] = likely
          // the on-use parts (onUseAfterOpen above) also start from the likely ones
          const onUse = lazyParts(onUseAfterOpen[kind] ?? [], [...opening, ...likely])
          if (onUse.length) onUseAssets[kind] = onUse
          // the installed app's offline copy holds them too
          for (const file of [...likely, ...onUse])
            if (!editorAssets[kind]!.includes(file)) editorAssets[kind]!.push(file)
        }
        // Vite worker binaries are emitted assets and may not appear in the
        // parent chunk's importedAssets metadata. Include the known engine binary
        // explicitly so precompile remains after-paint and off the main thread.
        for (const file of Object.keys(bundle)) {
          if (/gladoffice_xlsx_wasm_bg[^/]*\.wasm$/.test(file)) {
            editorAssets.sheets!.push(file)
            firstOpenAssets.sheets!.push(file)
            sheetsOpening.push(file)
          }
        }
        // Worker scripts are emitted assets too, reached only through
        // new URL('<name>.js', import.meta.url) in chunk code. Without them a
        // prefetched editor still cannot start its engine for a first offline open.
        const workerScripts = Object.values(bundle)
          .filter((entry) => entry.type === 'asset' && /\.m?js$/.test(entry.fileName))
          .map((entry) => entry.fileName)
        for (const files of [
          ...Object.values(editorAssets),
          ...Object.values(firstOpenAssets),
          ...Object.values(likelyAssets),
          ...Object.values(onUseAssets),
          ...Object.values(openingAssets),
        ]) {
          for (const file of [...files]) {
            const entry = bundle[file]
            if (entry?.type !== 'chunk') continue
            for (const worker of workerScripts)
              if (!files.includes(worker) && entry.code.includes(`"${worker.split('/').pop()}"`))
                files.push(worker)
          }
        }
        this.emitFile({
          type: 'asset',
          fileName: 'editor-preload.json',
          source: JSON.stringify({
            license: 'SPDX-License-Identifier: Apache-2.0',
            editors: editorAssets,
            // the files an editor's opening waits for, and each one's size, from which
            // the shell shows its download progress (docs/spec/shell.md, Opening)
            opening: openingAssets,
            // what an opened editor fetches while idle (docs/spec/shell.md, No editor
            // before the first open)
            likely: likelyAssets,
            // what an open editor loads on first use, fetched first by the idle preload
            onUse: onUseAssets,
            sizes: Object.fromEntries(
              [...new Set(Object.values(editorAssets).flat())].map((file) => {
                const entry = bundle[file]!
                const content = entry.type === 'chunk' ? entry.code : entry.source
                return [
                  file,
                  typeof content === 'string' ? Buffer.byteLength(content) : content.byteLength,
                ]
              }),
            ),
          }),
        })
      },
    },
    writeBundle() {
      bundleWritten = true
    },
    async closeBundle() {
      if (!bundleWritten || !initialAssets.length) return
      if (templatesUrl) {
        // the template site's pictures (when no picture site serves them), the model
        // library's and the SVG samples' thumbnails, and the samples themselves
        const headers = resolve(outDir, '_headers')
        let main = allowSiteFetch(readFileSync(headers, 'utf8'), templatesUrl)
        if (musicUrl) main = allowSiteFetch(main, musicUrl)
        main = allowTemplateImages(main, templatesUrl)
        writeFileSync(headers, main)
        const count = writeTemplateSite(resolve(repoRoot, 'packages/templates'), templateSiteDir, {
          pictures: !imagesUrls && !sparse,
        })
        const styles = writeStylepickData(styleData.data(), templateSiteDir)
        // the music library beside the templates, or on its own origin (music-library.md)
        const music = writeMusicLibrary(
          musicLibrary,
          musicLibraryOut(repoRoot, templateSiteDir, musicUrl),
        )
        const models = writeModelLibrary(resolve(templateSiteDir, 'models'))
        const samples = writeSvgSamples(svgSamples, resolve(templateSiteDir, 'svg'))
        console.log(
          `\nTemplate site for ${templatesUrl}: ${count + styles + music + models + samples} files in ${templateSiteDir}`,
        )
      }
      if (imagesUrls) {
        const headers = resolve(outDir, '_headers')
        let next = readFileSync(headers, 'utf8')
        for (const url of imagesUrls) next = allowPictureSite(next, url)
        writeFileSync(headers, next)
        const counts = sparse ? [] : writePictureSites(templatePictures, pictureSiteDirs)
        counts.forEach((count, n) =>
          console.log(
            `\nPicture site for ${imagesUrls[n]}: ${count} files in ${pictureSiteDirs[n]}`,
          ),
        )
      }
      if (fontsUrl) {
        const headers = resolve(outDir, '_headers')
        writeFileSync(headers, allowFontSite(readFileSync(headers, 'utf8'), fontsUrl))
        const count = writeFontSite(hostedFonts, fontSiteDir, fontsUrl)
        console.log(`\nFont site for ${fontsUrl}: ${count} files in ${fontSiteDir}`)
      }
      const pdfRoot = resolve(repoRoot, 'node_modules/pdfjs-dist')
      if (existsSync(resolve(pdfRoot, 'package.json'))) {
        const version = JSON.parse(readFileSync(resolve(pdfRoot, 'package.json'), 'utf8')).version
        for (const directory of ['cmaps', 'standard_fonts', 'wasm']) {
          const source = resolve(pdfRoot, directory)
          if (existsSync(source)) {
            const destination = resolve(outDir, 'pdfjs', version, directory)
            mkdirSync(dirname(destination), { recursive: true })
            cpSync(source, destination, {
              recursive: true,
              filter: (path) => !/(?:^|[/\\])quickjs-eval\.(?:wasm|js)$/.test(path),
            })
          }
        }
      }
      const licenses = resolve(outDir, 'licenses')
      mkdirSync(licenses, { recursive: true })
      for (const filename of [
        'LICENSE',
        'LICENSE-APACHE',
        'LICENSE-APACHE',
        'NOTICE',
        'LICENSE-UNICODE.txt',
        'ASSET-MODIFICATIONS.md',
      ]) {
        const source = resolve(repoRoot, filename)
        if (existsSync(source)) cpSync(source, resolve(licenses, filename))
      }
      // notices of shipped data and assets that the root NOTICE names by repository path
      for (const filename of [
        'packages/music-library/library/LICENSE-CONTENT',
        'packages/stylepick/LICENSE',
        'packages/stylepick/NOTICE',
        'apps/pdf/THIRD_PARTY_NOTICES.md',
        'packages/pptx-artboard/data/table-styles/MICROSOFT-LICENSE.txt',
      ]) {
        const source = resolve(repoRoot, filename)
        if (!existsSync(source)) continue
        mkdirSync(dirname(resolve(licenses, filename)), { recursive: true })
        cpSync(source, resolve(licenses, filename))
      }
      for (const directory of [
        'apps/docs/src/renderer/fonts',
        'packages/ui/src/fonts',
        'packages/docx-engine/src/vendor',
        'packages/pptx-engine/src/vendor',
        'apps/web/src/vendor',
      ]) {
        const sourceRoot = resolve(repoRoot, directory)
        if (!existsSync(sourceRoot)) continue
        for (const file of walk(sourceRoot).filter((path) =>
          /[/\\](?:LICENSE|NOTICE|OFL|COPYING)(?:[.-]|$)/i.test(path),
        )) {
          const destination = resolve(licenses, relative(repoRoot, file))
          mkdirSync(dirname(destination), { recursive: true })
          cpSync(file, destination)
        }
      }
      // The web distribution has a different dependency graph from desktop.
      // Generate mandatory notices from exactly these main and worker modules,
      // copied codecs/fonts, and the compiled WASM crate graph.
      const { generateWebNotices } = (await import(
        pathToFileURL(resolve(repoRoot, 'tools/gen-web-notices.mjs')).href
      )) as {
        generateWebNotices(options: {
          root: string
          graph: { modules: Record<string, string[]> }
          output: string
          dist: string
          fonts?: string
          cutout?: boolean
        }): unknown
      }
      const noticeGraphPath = resolve(outDir, '.gladoffice-notice-graph.json')
      writeFileSync(
        noticeGraphPath,
        JSON.stringify({ license: 'SPDX-License-Identifier: Apache-2.0', modules: moduleGraph }),
      )
      generateWebNotices({
        root: repoRoot,
        graph: { modules: moduleGraph },
        output: resolve(licenses, 'THIRD-PARTY-NOTICES.txt'),
        dist: outDir,
        // every hosted font is served, from the font site or dist/fonts/
        fonts: hostedFonts,
        // Remove Background's runtime and model, written after the notices
        cutout: true,
      })
      rmSync(noticeGraphPath)
      const styleSite = resolve(outDir, 'styles') + sep
      const files = walk(outDir).filter(
        (file) =>
          // the style site, merged in after this build (docs/spec/styles-site.md), is never
          // precached or hashed into the version
          !file.startsWith(styleSite) &&
          !file.endsWith('.br') &&
          !file.endsWith('.gz') &&
          !file.endsWith('/sw.js') &&
          !file.endsWith('/gladoffice-build.json'),
      )
      const version = createHash('sha256')
      for (const file of files.sort())
        version.update(relative(outDir, file)).update(readFileSync(file))
      const hash = version.digest('hex').slice(0, 16)
      const shellFiles = [
        ...new Set([
          'index.html',
          'editor.html',
          'favicon.svg',
          'manifest.webmanifest',
          'icon-192.png',
          'editor-preload.json',
          ...initialAssets,
          // Fetching editor.html alone does not fetch its module script. Cache
          // the lightweight bootstrap too so prefetched editors can start offline.
          ...runtimeAssets,
          // Home may load the shelf before the first worker controls the page.
          ...homeAssets,
        ]),
      ]
      const allAssets = files
        .map((file) => relative(outDir, file).replaceAll('\\', '/'))
        .filter((file) => !file.startsWith('.') && !file.endsWith('.map'))
      writeFileSync(
        resolve(outDir, 'sw.js'),
        serviceWorkerSource(
          hash,
          shellFiles,
          allAssets,
          templatesUrl ?? ownTemplates,
          fontsUrl ?? ownFonts,
          // the music library's own origin shares the template cache with the picture sites
          [...(imagesUrls ?? []), ...(musicUrl ? [musicUrl] : [])],
          {
            converter: converterFolders(process.env.GLADOFFICE_CONVERT_DIR),
            ocr: tessdataFolder(),
            cutout: cutoutFolder(),
          },
        ),
      )
      const sizes = files
        .filter((file) => /\.(?:js|css|wasm|html|json|svg)$/.test(file))
        .map((file) => {
          const bytes = readFileSync(file)
          const brotli = brotliCompressSync(bytes, {
            params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
          })
          // Measured only: Cloudflare Pages compresses responses itself, and
          // compressed copies would double the deployed file count.
          const gzip = gzipSync(bytes, { level: 9 })
          return {
            file: relative(outDir, file),
            raw: bytes.length,
            gzip: gzip.length,
            brotli: brotli.length,
          }
        })
      const initialJavaScript = sizes.filter(
        (entry) => initialAssets.includes(entry.file) && entry.file.endsWith('.js'),
      )
      const report = {
        license: 'SPDX-License-Identifier: Apache-2.0',
        version: hash,
        templateSite: templatesUrl ?? null,
        fontSite: fontsUrl ?? null,
        pictureSites: imagesUrls ?? null,
        sparse,
        feature3d,
        featureSvg,
        featureVideo,
        musicSite: musicUrl ?? null,
        initialJavaScript,
        initialJavaScriptBrotli: initialJavaScript.reduce(
          (total, entry) => total + entry.brotli,
          0,
        ),
        editors: editorAssets,
        firstOpen: firstOpenAssets,
        sizes,
        modules: moduleGraph,
      }
      writeFileSync(resolve(outDir, 'gladoffice-build.json'), JSON.stringify(report, null, 2))
      if (report.initialJavaScriptBrotli > 150 * 1024)
        throw new Error(
          `Initial JavaScript exceeds 150 KB Brotli: ${report.initialJavaScriptBrotli} bytes`,
        )
      console.log(
        `\nGladOffice shell: ${(report.initialJavaScriptBrotli / 1024).toFixed(1)} KB Brotli JS. Static output: ${outDir}`,
      )
      // The template files, when there is no template site: written last, like the
      // converter below, so they are neither precached nor hashed into the version nor
      // measured; the service worker keeps them in its template cache once fetched.
      if (!templatesUrl) {
        const count = writeTemplateFiles(
          resolve(repoRoot, 'packages/templates'),
          resolve(outDir, ownTemplates),
          { pictures: !imagesUrls && !sparse },
        )
        const styles = writeStylepickData(styleData.data(), resolve(outDir, ownTemplates))
        const music = writeMusicLibrary(
          musicLibrary,
          musicLibraryOut(repoRoot, resolve(outDir, ownTemplates), musicUrl),
        )
        const models = writeModelLibrary(resolve(outDir, ownTemplates, 'models'))
        const samples = writeSvgSamples(svgSamples, resolve(outDir, ownTemplates, 'svg'))
        console.log(
          `Templates: ${count + styles} files, the music library's ${music}, the model library's ${models} and the SVG samples' ${samples} in ${resolve(outDir, ownTemplates)}`,
        )
      }
      // The font files, when there is no font site: written last for the same reasons.
      if (!fontsUrl) {
        const count = writeFontFiles(hostedFonts, resolve(outDir, ownFonts))
        console.log(`Fonts: ${count} files in ${resolve(outDir, ownFonts)}`)
      }
      // Remove Background's model and runtime, loaded on first use: written last for the
      // same reasons (packages/cutout/files.ts; docs/spec/architecture.md, Heavy files on use).
      console.log(`Cutout: ${writeCutoutFiles(outDir)} files in ${resolve(outDir, cutoutFolder())}`)
      // The office-format converter (tools/lo-wasm/package.mjs output), when given: written
      // last, in packed pieces under the host's file limit (config/convert-files.ts), so
      // it is not precached, not hashed into the build version and not measured (hundreds
      // of MB, loaded only when a legacy file is opened; the worker keeps it once used).
      const convert = process.env.GLADOFFICE_CONVERT_DIR
      if (convert) {
        const modules = writeConverterFiles(
          convert,
          resolve(outDir, 'convert'),
          resolve(repoRoot, 'tools/lo-wasm/runtime'),
        )
        console.log(`Converter: ${modules.join(', ')}`)
      }
      // What the installed web app keeps, light and full, for the Install dialog's sizes
      // and the full offline download (config/offline-plan.ts): written last, never precached.
      const plan = writeOfflinePlan(outDir, {
        light: [...shellFiles, ...Object.values(editorAssets).flat()],
        ocr: tessdataFolder(),
        cutout: cutoutFolder(),
      })
      console.log(`Offline plan: light ${plan.light} bytes, full adds ${plan.files.length} files`)
    },
  }
}

export default defineConfig(({ command }) => ({
  root: appRoot,
  base: './',
  publicDir: resolve(appRoot, 'public'),
  plugins: [
    // the template pictures and hosted fonts come from release packs: fail before bundling
    {
      name: 'gladoffice-packed-files',
      apply: 'build',
      buildStart: () => {
        assertPackedFiles(repoRoot, { sparse })
        if (sparse)
          console.warn(
            'GLADOFFICE_SPARSE_BUILD=1: a build without the template pictures, marked sparse in gladoffice-build.json; never deploy it.',
          )
      },
    },
    // the style and Knowledge sites from dist-styles/ and dist-knowledge/ on the paths a deploy
    // routes to their Workers (docs/spec/styles-site.md, Local review)
    localSites(repoRoot),
    translationsPlugin(),
    svelte(),
    ...gladofficePdf(),
    cutoutDevFiles(),
    mediabunnyWithoutNode(),
    dracoGltfOnly(),
    ownLucideIcons(),
    webBoundary(),
    precomputedCjkRegex(),
    html2docxExtractor(),
    // /new/<type> to the app's hash route (docs/spec/shell.md, New links)
    newLinks(),
    // Static site pages (docs/spec/site-pages.md)
    sitePages({
      version: buildVersion(repoRoot),
      siteUrl: templateSiteBase(process.env.GLADOFFICE_SITE_URL ?? DEFAULT_SITE_URL),
    }),
    // JSON-LD, sitemap.xml and the .glad JSON Schema (docs/spec/architecture.md, Site metadata)
    siteMeta({
      siteUrl: templateSiteBase(process.env.GLADOFFICE_SITE_URL ?? DEFAULT_SITE_URL),
    }),
    staticOutput(),
    productionPreviewHeaders(),
    retireServiceWorkerInDev(),
    styleData,
    preloads.plugin,
  ],
  resolve: {
    alias: [
      ...workspaceAliases(),
      // WaveDrom's renderer alone: its package root also bundles an eval-based parser
      {
        find: 'wavedrom/render-any',
        replacement: resolve(dirname(require.resolve('wavedrom')), 'render-any.js'),
      },
    ],
    conditions: ['browser', 'module', 'import', 'default', 'development|production'],
  },
  define: {
    'import.meta.env.GLADOFFICE_TEMPLATES_URL': JSON.stringify(
      templatesUrl ?? (command === 'build' ? ownTemplates : ''),
    ),
    // the picture sites, comma-separated; empty: the pictures are with the template files
    'import.meta.env.GLADOFFICE_IMAGES_URL': JSON.stringify(imagesUrls?.join(',') ?? ''),
    // the music library's own origin; empty: it is with the template files
    'import.meta.env.GLADOFFICE_MUSIC_URL': JSON.stringify(musicUrl ?? ''),
    'import.meta.env.GLADOFFICE_FONTS_URL': JSON.stringify(
      fontsUrl ?? (command === 'build' ? ownFonts : ''),
    ),
    // the 3D editor's switch (docs/spec/architecture.md, Feature switches)
    __GLADOFFICE_FEATURE_3D__: JSON.stringify(feature3d ? 'on' : 'off'),
    __GLADOFFICE_FEATURE_SVG__: JSON.stringify(featureSvg ? 'on' : 'off'),
    __GLADOFFICE_FEATURE_VIDEO__: JSON.stringify(featureVideo ? 'on' : 'off'),
    'import.meta.env.GLADOFFICE_VERSION': JSON.stringify(buildVersion(repoRoot)),
    // the OCR language files' content-named folder (apps/pdf/vite.gladoffice.ts)
    'import.meta.env.GLADOFFICE_TESSDATA': JSON.stringify(tessdataFolder()),
    // Remove Background's model and runtime folder (packages/cutout/files.ts)
    'import.meta.env.GLADOFFICE_CUTOUT': JSON.stringify(cutoutFolder()),
    'import.meta.env.GLADOFFICE_SITE_LANGS': JSON.stringify(siteLangs()),
  },
  esbuild: { jsx: 'automatic' },
  optimizeDeps: {
    include: ['buffer'],
    // three's decoder loaders find their files by `new URL(…, import.meta.url)`, which
    // pre-bundling would point into .vite/deps
    exclude: [
      'three/examples/jsm/loaders/DRACOLoader.js',
      'three/examples/jsm/loaders/KTX2Loader.js',
    ],
  },
  worker: {
    format: 'es',
    plugins: () => [pdfResolve(), mediabunnyWithoutNode(), webBoundary(), captureWorkerGraph()],
  },
  build: {
    outDir,
    emptyOutDir: true,
    target: ['es2022', 'chrome120', 'firefox120', 'safari17'],
    assetsInlineLimit: 0,
    sourcemap: false,
    manifest: true,
    modulePreload: { resolveDependencies: preloads.resolveDependencies },
    rollupOptions: {
      input: {
        home: resolve(appRoot, 'index.html'),
        editor: resolve(appRoot, 'editor.html'),
        // Code & Text's HTML → Word (src/html2docx-host.ts)
        html2docx: resolve(appRoot, 'html2docx.html'),
      },
      output: {
        // A library split into dozens of tiny shared chunks costs a request each (docs/spec/
        // quality.md, Budgets: requests per first open): Svelte's client runtime is one
        // chunk, loaded once by whatever needs it; so is three.js.
        manualChunks: sharedLibraryChunk,
        // only the modules named there: a named chunk would otherwise take in everything
        // its modules import (the File menu the shell's i18n and platform code)
        onlyExplicitManualChunks: true,
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    fs: { allow: [repoRoot] },
    watch: {
      // Library data stays available to imports and /@fs/ requests without HMR.
      ignored: [
        '**/packages/templates/{templates,assets,translations,generated}/**',
        '**/packages/music-library/{library,classical,translations}/**',
        '**/packages/fonts/hosted/**',
        '**/dist{,-*}/**',
      ],
    },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
}))
