// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { brotliDecompressSync } from 'node:zlib'
import { DENOISE_MODEL_FILE, MODEL_FILE } from '@gladoffice/cutout/folder'
import type { HolidayFile } from '@gladoffice/tools-core/holidays'
import { PDF_FALLBACK_FAMILIES } from './bundled-font-families.mjs'
import { scopeEnv } from './open-files'

/**
 * Two layouts. The published package: the chunks in `dist/` (entry `dist/gladoffice.mjs`)
 * with their runtime assets copied next to them by build.mjs (`dist/pdfium.wasm`,
 * `dist/gladoffice_xlsx_wasm_bg.wasm`, `dist/skills/<name>/` (the gladoffice and gladoffice-design skills),
 * `dist/diagram-page.js`). A checkout
 * running the sources (tests) or a local build: the same files are found in
 * the workspace (`node_modules`, `packages/xlsx-wasm/generated`, `skills/`).
 */
function scriptDir(): string {
  if (typeof __dirname === 'string') return __dirname
  return dirname(fileURLToPath(import.meta.url))
}

/** packages/cli (or the installed package root): the parent of `src/` or `dist/`. */
function packageRoot(): string {
  return resolve(scriptDir(), '..')
}

/** The `bin/gladoffice` script of this installation. */
export function launcherPath(): string {
  return join(packageRoot(), 'bin', 'gladoffice')
}

/** The monorepo root when the running module is in the checkout's CLI src/ or dist/. */
function checkoutRoot(from = scriptDir()): string | undefined {
  const root = resolve(from, '..', '..', '..')
  return existsSync(join(root, 'packages', 'cli', 'package.json')) ? root : undefined
}

/** The monorepo root when this runs inside a checkout, else null. */
function workspaceRoot(): string | null {
  return checkoutRoot() ?? null
}

export const MODEL_LIBRARY_HINT =
  'set GLADOFFICE_MODEL_LIBRARY to the model library folder (the one holding models/<id>.glb), or run from a checkout after `bun run assets:fetch`'

/**
 * The fetched model library's files (`packages/model-library/files/` of the checkout this
 * runs in; docs/spec/scene3d.md, AI and outside agents), found from the package root, so
 * the sources in `src/` and the bundle's chunks in `dist/` agree; undefined outside a
 * checkout, where GLADOFFICE_MODEL_LIBRARY names it. `from` is the running module's folder
 * (a test passes either layout).
 */
export function modelLibraryDir(
  from = scriptDir(),
  env: NodeJS.ProcessEnv = scopeEnv(),
): string | undefined {
  if (env.GLADOFFICE_MODEL_LIBRARY) return env.GLADOFFICE_MODEL_LIBRARY
  const root = checkoutRoot(from)
  return root && join(root, 'packages', 'model-library', 'files')
}

/**
 * A file of the maps' data (docs/spec/map-element.md, 1): from GLADOFFICE_GEO_DIR or the
 * checkout's `packages/geo/files/` (the geo pack, `bun run assets:fetch`).
 */
export function geoReader(env: NodeJS.ProcessEnv): (file: string) => Promise<unknown> {
  return async (file) => {
    const root = checkoutRoot()
    const dir = env.GLADOFFICE_GEO_DIR ?? (root && join(root, 'packages', 'geo', 'files'))
    if (!dir) throw new Error('the map data is not installed (set GLADOFFICE_GEO_DIR)')
    return JSON.parse(await readFile(join(dir, file), 'utf8'))
  }
}

/** The speech files in GLADOFFICE_TTS_DIR or the checkout's packages/tts/files/. */
export function speechFilesDir(env: NodeJS.ProcessEnv, from = scriptDir()): string | undefined {
  if (env.GLADOFFICE_TTS_DIR) return env.GLADOFFICE_TTS_DIR
  const root = checkoutRoot(from)
  return root && join(root, 'packages', 'tts', 'files')
}

/** The speech-to-text files in GLADOFFICE_STT_DIR or the checkout's packages/stt/files/. */
export function sttFilesDir(env: NodeJS.ProcessEnv, from = scriptDir()): string | undefined {
  if (env.GLADOFFICE_STT_DIR) return env.GLADOFFICE_STT_DIR
  const root = checkoutRoot(from)
  return root && join(root, 'packages', 'stt', 'files')
}

/** The offline translation's files in GLADOFFICE_TRANSLATE_DIR or the checkout's packages/translate/files/. */
export function translateFilesDir(env: NodeJS.ProcessEnv, from = scriptDir()): string | undefined {
  if (env.GLADOFFICE_TRANSLATE_DIR) return env.GLADOFFICE_TRANSLATE_DIR
  const root = checkoutRoot(from)
  return root && join(root, 'packages', 'translate', 'files')
}

function firstExisting(candidates: (string | null)[]): string | null {
  return candidates.find((p): p is string => !!p && existsSync(p)) ?? null
}

export function pdfiumWasmPath(): string {
  if (process.env.GLADOFFICE_PDFIUM_WASM) return process.env.GLADOFFICE_PDFIUM_WASM
  const bundled = firstExisting([join(scriptDir(), 'pdfium.wasm')])
  if (bundled) return bundled
  try {
    return createRequire(join(packageRoot(), 'package.json')).resolve(
      '@embedpdf/pdfium/pdfium.wasm',
    )
  } catch {}
  throw new Error('pdfium.wasm not found (set GLADOFFICE_PDFIUM_WASM)')
}

/** resvg's WebAssembly build, which draws the image text op (formats/image-text.ts). */
export function resvgWasmPath(): string {
  return (
    firstExisting([join(scriptDir(), 'resvg.wasm')]) ??
    createRequire(join(packageRoot(), 'package.json')).resolve('@resvg/resvg-wasm/index_bg.wasm')
  )
}

/** The PDF editor's fallback font programs, shipped beside the CLI bundle. */
export function pdfFallbackFontsDir(): string {
  const root = workspaceRoot()
  return root ? join(root, 'apps', 'pdf', 'assets', 'fonts') : join(scriptDir(), 'pdf-fonts')
}

/**
 * The folder holding `slug`'s face folder when the package carries that family
 * (bundled-font-families.mjs), else null: pdf-fonts/ beside the bundle, or in a checkout
 * the hosted fonts build.mjs copies them from, so the sources with an empty
 * GLADOFFICE_FONTS_DIR draw what the npm package draws.
 */
export function bundledFontsDir(slug: string): string | null {
  if (!PDF_FALLBACK_FAMILIES.includes(slug)) return null
  const root = workspaceRoot()
  return root ? join(root, 'packages', 'fonts', 'hosted') : join(scriptDir(), 'pdf-fonts')
}

/** The metric-compatible faces of the Office families (`Carlito-Bold.woff2`), which build.mjs ships for the Word and Excel pages. */
export function officeFacesDir(): string {
  const root = workspaceRoot()
  return root ? join(root, 'packages', 'ui', 'src', 'fonts') : join(scriptDir(), 'office-files')
}

/** The spreadsheet engine (packages/xlsx-wasm, built by `bun run build:wasm`). */
export function xlsxWasmPath(): string | null {
  if (process.env.GLADOFFICE_XLSX_WASM) return process.env.GLADOFFICE_XLSX_WASM
  const root = workspaceRoot()
  return firstExisting([
    join(scriptDir(), 'gladoffice_xlsx_wasm_bg.wasm'),
    root ? join(root, 'packages', 'xlsx-wasm', 'generated', 'gladoffice_xlsx_wasm_bg.wasm') : null,
  ])
}

/**
 * The native OCR helper pdf2docx can use for scanned pages (macOS Vision or
 * Windows.Media.Ocr). It is built separately from packages/pdf2docx/ocr-helper
 * and never shipped; set GLADOFFICE_OCR_HELPER to use one.
 */
export function ocrHelperPath(): string | null {
  const helper = process.env.GLADOFFICE_OCR_HELPER
  return helper && existsSync(helper) ? helper : null
}

/** tesseract.js's Node worker build.mjs bundles into `dist/ocr/` with its core; undefined in the sources, which use the package's own. */
export function ocrWorkerPath(): string | undefined {
  return firstExisting([join(scriptDir(), 'ocr', 'worker.cjs')]) ?? undefined
}

/** The checkout's OCR language files (`apps/pdf/assets/tessdata`); null in the package. */
export function checkoutTessdataDir(): string | null {
  const root = workspaceRoot()
  return root ? firstExisting([join(root, 'apps', 'pdf', 'assets', 'tessdata')]) : null
}

/** skills/<name>/SKILL.md as shipped beside the bundle or in the checkout. */
export function bundledSkillPath(name = 'gladoffice'): string | null {
  const root = workspaceRoot()
  return firstExisting([
    join(scriptDir(), 'skills', name, 'SKILL.md'),
    root ? join(root, 'skills', name, 'SKILL.md') : null,
  ])
}

/** The MCP tools' typed op schemas build.mjs writes beside the bundle; absent in the sources. */
export function mcpSchemasPath(): string | null {
  return firstExisting([join(scriptDir(), 'mcp-schemas.json')])
}

/**
 * The GladOffice fonts' files (`packages/fonts/hosted`: `manifest.json` and a folder per
 * family), set by `GLADOFFICE_FONTS_DIR` or found in the checkout; null when absent.
 */
export function hostedFontsDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const root = workspaceRoot()
  const dir = firstExisting([
    env.GLADOFFICE_FONTS_DIR ? join(env.GLADOFFICE_FONTS_DIR, 'manifest.json') : null,
    join(scriptDir(), 'fonts', 'manifest.json'),
    root ? join(root, 'packages', 'fonts', 'hosted', 'manifest.json') : null,
  ])
  return dir ? dirname(dir) : null
}

/**
 * The font subsetter the PDF export runs in the design page (`harfbuzz-subset.wasm`, which
 * `@gladoffice/pdf-text` fetches): beside the bundle (build.mjs) or in the checkout.
 */
export function subsetWasmPath(): string | null {
  const root = workspaceRoot()
  return firstExisting([
    join(scriptDir(), 'harfbuzz-subset.wasm'),
    root ? join(root, 'node_modules', 'harfbuzzjs', 'dist', 'harfbuzz-subset.wasm') : null,
  ])
}

let localFiles = false
/**
 * The font core, reading the GladOffice fonts and the subsetter from disk: it fetches
 * `hosted/<slug>/<file>` and `harfbuzz-subset.wasm` by URL, and Node's fetch has no
 * `file:` URLs (in a bundle those URLs do not even point at the files). Other URLs go to
 * Node's own fetch.
 */
export function configureLocalFontFiles(): void {
  if (!localFiles) {
    localFiles = true
    const fetchUrl = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (!url.startsWith('file:')) return fetchUrl(input, init)
      const path = fileURLToPath(url)
      const hosted = /[/\\]hosted[/\\]([^/\\]+)[/\\]([^/\\]+)$/.exec(path)
      const dir = hostedFontsDir()
      const local = path.endsWith('harfbuzz-subset.wasm')
        ? subsetWasmPath()
        : hosted && dir
          ? join(dir, hosted[1]!, hosted[2]!)
          : path
      try {
        return new Response(await readFile(local ?? path))
      } catch {
        const bundled = hosted && bundledFontsDir(hosted[1]!)
        if (bundled) {
          const bytes = await readFile(join(bundled, hosted[1]!, hosted[2]!)).catch(() => null)
          if (bytes) return new Response(bytes)
        }
        return new Response(null, { status: 404 })
      }
    }
  }
}

/** The checkout's design template library (packages/templates), when there is one. */
export function templatesDir(): string | null {
  const root = workspaceRoot()
  return firstExisting([root ? join(root, 'packages', 'templates', 'templates') : null])
}

/** The distilled search lexicon, generated on demand when running the checkout's sources. */
export async function readGuideLexicon(matcher: () => Promise<(term: string) => boolean>) {
  type Generator = typeof import('../guide-lexicon.mjs')
  const bundled = join(scriptDir(), 'guide-lexicon.json.br')
  if (!workspaceRoot() || existsSync(bundled))
    return JSON.parse(brotliDecompressSync(readFileSync(bundled)).toString('utf8')) as Awaited<
      ReturnType<Generator['buildGuideLexicon']>
    >
  const builder = pathToFileURL(join(packageRoot(), 'guide-lexicon.mjs')).href
  const { buildGuideLexicon } = (await import(/* @vite-ignore */ builder)) as Generator
  return buildGuideLexicon(await matcher())
}

/** The checkout's image library (docs/spec/ai.md, Outside agents, Library pictures). */
export interface PictureLibraryFiles {
  /** the pictures (`packages/templates/assets/img`, filled by `bun run assets:fetch`) */
  img: string
  /** the browser index (`packages/templates/src/library`) */
  index: string
  /** the picture records with their subject sentences (`packages/templates/assets/library.json`) */
  records: string
  /** the picture subjects (`packages/stylepick/data/subjects.json`) */
  subjects: string
  /** the template search lexicon's shards (`packages/templates/src/search/lexicon.<lang>.<n>.json`) */
  lexicon: string
  /** how many shards each language's lexicon has (`packages/templates/src/lexicon-shards.json`) */
  lexiconShards: string
}

/** The image library, when the checkout has its index and its pictures are fetched; else null. */
export function pictureLibrary(): PictureLibraryFiles | null {
  const root = workspaceRoot()
  if (!root) return null
  const templates = join(root, 'packages', 'templates')
  const files = {
    img: join(templates, 'assets', 'img'),
    index: join(templates, 'src', 'library'),
    records: join(templates, 'assets', 'library.json'),
    subjects: join(root, 'packages', 'stylepick', 'data', 'subjects.json'),
    lexicon: join(templates, 'src', 'search'),
    lexiconShards: join(templates, 'src', 'lexicon-shards.json'),
  }
  if (
    ![
      join(files.index, 'index.json'),
      files.records,
      files.subjects,
      files.lexiconShards,
      files.img,
    ].every(existsSync)
  )
    return null
  // a checkout before `bun run assets:fetch` has the folder with only its .gitkeep
  return readdirSync(files.img).some((name) => /\.(webp|svg|png|jpg)$/.test(name)) ? files : null
}

/** The SVG assets on disk (docs/spec/ai.md, Outside agents, Library SVG assets). */
export interface SvgAssetFiles {
  /** the library: `index.json`, `bundles/`, `translations/` */
  library: string
  /** the SVG Vector editor's samples (`apps/svg/samples/files`), in a checkout */
  samples: string | null
  /** the template search lexicon's shards and their counts, in a checkout */
  lexicon: { dir: string; shards: string } | null
}

/**
 * The SVG asset library: `GLADOFFICE_SVG_LIBRARY`, else the checkout's `apps/svg/library`
 * (filled by `bun run assets:fetch`), with the checkout's samples and search lexicon; null
 * without the library's `index.json`.
 */
export function svgAssetLibrary(env: NodeJS.ProcessEnv): SvgAssetFiles | null {
  const root = workspaceRoot()
  const library = env.GLADOFFICE_SVG_LIBRARY ?? (root ? join(root, 'apps', 'svg', 'library') : null)
  if (!library || !existsSync(join(library, 'index.json'))) return null
  const search = root ? join(root, 'packages', 'templates', 'src') : null
  return {
    library,
    samples: firstExisting([root ? join(root, 'apps', 'svg', 'samples', 'files') : null]),
    lexicon:
      search && existsSync(join(search, 'lexicon-shards.json'))
        ? { dir: join(search, 'search'), shards: join(search, 'lexicon-shards.json') }
        : null,
  }
}

let svgAssets: Map<string, string> | null = null

/**
 * The SVG asset library's texts by id (its `bundles`): what a fly-through's layer preset
 * copies in (docs/spec/fly-through.md, 12.7); undefined for an id it does not have, or
 * without the library
 */
export async function readSvgAsset(id: string): Promise<string | undefined> {
  if (!svgAssets) {
    svgAssets = new Map()
    const library = svgAssetLibrary(process.env)?.library
    const dir = library ? join(library, 'bundles') : null
    if (dir && existsSync(dir))
      for (const name of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
        const bundle = JSON.parse(readFileSync(join(dir, name), 'utf8')) as {
          assets?: Record<string, string>
        }
        for (const [key, svg] of Object.entries(bundle.assets ?? {})) svgAssets.set(key, svg)
      }
  }
  return svgAssets.get(id)
}

/** Remove Background's cut-out model's folder: `dist/cutout/` beside the bundle, or `packages/cutout/assets`. */
export function cutoutModelDir(): string | null {
  const root = workspaceRoot()
  const file = firstExisting([
    join(scriptDir(), 'cutout', MODEL_FILE),
    root ? join(root, 'packages', 'cutout', 'assets', MODEL_FILE) : null,
  ])
  return file && dirname(file)
}

/**
 * Smart Denoise's model's folder (docs/spec/image-editor.md, Smart Denoise): `dist/cutout/`
 * beside the bundle when a package carries it, or the checkout's `packages/cutout/denoise`
 * (the `denoise` pack); null without it
 */
export function denoiseModelDir(): string | null {
  const root = workspaceRoot()
  const file = firstExisting([
    join(scriptDir(), 'cutout', DENOISE_MODEL_FILE),
    root ? join(root, 'packages', 'cutout', 'denoise', DENOISE_MODEL_FILE) : null,
  ])
  return file && dirname(file)
}

/** The music synthesizer's data files: `dist/music-models/` beside the bundle, or `packages/music-core/models`. */
export function musicModelsDir(): string | null {
  const root = workspaceRoot()
  return firstExisting([
    join(scriptDir(), 'music-models'),
    root ? join(root, 'packages', 'music-core', 'models') : null,
  ])
}

/**
 * The Draco decoder's files (three's glTF build: wrapper and WebAssembly) as file URLs:
 * `dist/draco/` beside the bundle, or three's own in the checkout (docs/spec/scene3d.md,
 * CLI packaging).
 */
export function dracoDecoderFiles(): { js: string; wasm: string } | null {
  const NAMES = { js: 'draco_wasm_wrapper.js', wasm: 'draco_decoder.wasm' }
  const root = workspaceRoot()
  const dir = firstExisting([
    join(scriptDir(), 'draco'),
    root ? join(root, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'draco', 'gltf') : null,
  ])
  if (!dir || !existsSync(join(dir, NAMES.wasm))) return null
  return {
    js: pathToFileURL(join(dir, NAMES.js)).href,
    wasm: pathToFileURL(join(dir, NAMES.wasm)).href,
  }
}

/** Trace image's curve tracer (svg_apply traceImage), beside the bundle or built in the checkout. */
export function traceWasmPath(): string | null {
  const root = workspaceRoot()
  return firstExisting([
    join(scriptDir(), 'trace.wasm'),
    root ? join(root, 'packages', 'trace-wasm', 'generated', 'trace.wasm') : null,
  ])
}

/**
 * The public holidays `everyday` reads, a file a country or region (docs/spec/holidays.md):
 * compressed beside the bundle, plain in the checkout.
 */
function holidayFiles(): { dir: string; end: string } {
  const bundled = join(scriptDir(), 'holidays')
  if (existsSync(bundled)) return { dir: bundled, end: '.json.br' }
  const dir = join(workspaceRoot() ?? '', 'packages/tools-core/src/holidays/data')
  return { dir, end: '.json' }
}

export function holidayCodes(): string[] {
  const { dir, end } = holidayFiles()
  return readdirSync(dir).flatMap((name) => (name.endsWith(end) ? name.slice(0, -end.length) : []))
}

/** `code` is one of `holidayCodes` */
export function holidayFile(code: string): HolidayFile {
  const { dir, end } = holidayFiles()
  const bytes = readFileSync(join(dir, code + end))
  return JSON.parse((end === '.json' ? bytes : brotliDecompressSync(bytes)).toString('utf8'))
}

/** The QR code reader's WebAssembly (`everyday qr_read`), beside the bundle or in the checkout. */
export function zxingWasmPath(): string {
  const tools = join(workspaceRoot() ?? '', 'packages/tools-core/package.json')
  return (
    firstExisting([join(scriptDir(), 'zxing_reader.wasm')]) ??
    createRequire(tools).resolve('zxing-wasm/reader/zxing_reader.wasm')
  )
}

/** The music editor's MP3 encoder (rusty_mp3 WASM), beside the bundle or in the checkout. */
export function mp3WasmPath(): string | null {
  const root = workspaceRoot()
  return firstExisting([
    join(scriptDir(), 'rusty_mp3.wasm'),
    root ? join(root, 'packages', 'audio-core', 'src', 'encoders', 'rusty_mp3.wasm') : null,
  ])
}

/** The image editor's AVIF encoder (jSquash's single-threaded libavif build), beside the bundle or in the checkout. */
export function avifWasmPath(): string | null {
  const root = workspaceRoot()
  return firstExisting([
    join(scriptDir(), 'avif_enc.wasm'),
    root ? join(root, 'node_modules', '@jsquash', 'avif', 'codec', 'enc', 'avif_enc.wasm') : null,
  ])
}

/** The bundled AAC-LC encoder (fdk-aac-free WASM) the design page's MP4 export may load, beside the bundle or in the checkout. */
export function aacWasmPath(): string | null {
  const root = workspaceRoot()
  return firstExisting([
    join(scriptDir(), 'fdk_aac.wasm'),
    root ? join(root, 'packages', 'audio-core', 'src', 'encoders', 'fdk_aac.wasm') : null,
  ])
}

/** The music font (Bravura WOFF2, OFL) the score export outlines, beside the bundle or in the checkout. */
export function bravuraPath(): string | null {
  let installed: string | null = null
  try {
    installed = createRequire(
      join(packageRoot(), '..', '..', 'apps', 'music', 'package.json'),
    ).resolve('@vexflow-fonts/bravura/bravura.woff2')
  } catch {}
  return firstExisting([join(scriptDir(), 'bravura.woff2'), installed])
}

/**
 * The music library's served files (catalog.json, search.json, i18n/, pieces/): not in the
 * npm package (57 MB); GLADOFFICE_MUSIC_LIBRARY, else the checkout's.
 */
export function musicLibraryDir(env: NodeJS.ProcessEnv): string | null {
  if (env.GLADOFFICE_MUSIC_LIBRARY)
    return existsSync(join(env.GLADOFFICE_MUSIC_LIBRARY, 'catalog.json'))
      ? env.GLADOFFICE_MUSIC_LIBRARY
      : null
  const root = workspaceRoot()
  return firstExisting([root ? join(root, 'packages', 'music-library', 'library') : null])
}

/**
 * The style data `style_prompt`, `design create --style` and `guide style` read: the English
 * prompts and briefs the package carries (dist/stylepick, build.mjs), else in a checkout
 * stylepick's static data (`packages/stylepick/dist/static`, written by the web build).
 */
export function stylepickDataDir(): string | null {
  const root = workspaceRoot()
  return firstExisting([
    join(scriptDir(), 'stylepick'),
    root ? join(root, 'packages', 'stylepick', 'dist', 'static') : null,
  ])
}

/** whether this installation has the style data (named styles; features.libraries.styles) */
export function stylesAvailable(env: NodeJS.ProcessEnv): boolean {
  return !!(env.GLADOFFICE_STYLEPICK_DATA || stylepickDataDir())
}

/**
 * The page script that draws Mermaid and WaveDrom diagrams in a local browser
 * (src/diagram-page.ts): beside the bundle, or bundled from the sources in a checkout.
 */
export async function diagramPageScript(): Promise<string> {
  const bundled = firstExisting([join(scriptDir(), 'diagram-page.js')])
  if (bundled) return readFileSync(bundled, 'utf8')
  // a checkout only: the published package always has the bundled file
  const builder = pathToFileURL(join(packageRoot(), 'diagram-page.mjs')).href
  const { bundleDiagramPage } = (await import(/* @vite-ignore */ builder)) as {
    bundleDiagramPage(): Promise<{ code: string }>
  }
  return (await bundleDiagramPage()).code
}

/** the design page built from the sources: its script and the website runtimes it names */
interface DesignPageBuild {
  code: string
  runtimes: Map<string, string>
  bundleSiteRuntime(entry: string): Promise<{ code: string }>
}

let designPageBuild: Promise<DesignPageBuild> | undefined

/** a checkout's design page, bundled in memory on first use (design-page.mjs) */
function builtDesignPage(): Promise<DesignPageBuild> {
  designPageBuild ??= (async () => {
    const builder = pathToFileURL(join(packageRoot(), 'design-page.mjs')).href
    const mod = (await import(/* @vite-ignore */ builder)) as {
      bundleDesignPage(): Promise<Omit<DesignPageBuild, 'bundleSiteRuntime'>>
      bundleSiteRuntime: DesignPageBuild['bundleSiteRuntime']
    }
    return { ...(await mod.bundleDesignPage()), bundleSiteRuntime: mod.bundleSiteRuntime }
  })()
  designPageBuild.catch(() => (designPageBuild = undefined))
  return designPageBuild
}

let designPage: Promise<string> | undefined

/**
 * The design renderer's page script (src/design-page.ts): dist/design-page.js in the
 * package; a checkout bundles it in memory on first use (design-page.mjs).
 */
export function designPageScript(): Promise<string> {
  designPage ??= (async () => {
    const bundled = firstExisting([join(scriptDir(), 'design-page.js')])
    if (bundled) return readFileSync(bundled, 'utf8')
    return (await builtDesignPage()).code
  })()
  designPage.catch(() => (designPage = undefined))
  return designPage
}

const contentScripts = new Map<string, Promise<string>>()

/** a content page's script: `dist/<file>`, or a checkout's built in memory (design-page.mjs) */
function contentScript(file: string, build: 'bundleCodePage' | 'bundleSvgRecordPage') {
  const known = contentScripts.get(file)
  if (known) return known
  const script = (async () => {
    const bundled = firstExisting([join(scriptDir(), file)])
    if (bundled) return readFileSync(bundled, 'utf8')
    const builder = pathToFileURL(join(packageRoot(), 'design-page.mjs')).href
    const page = (await import(/* @vite-ignore */ builder)) as Record<
      typeof build,
      () => Promise<string>
    >
    return page[build]()
  })()
  contentScripts.set(file, script)
  script.catch(() => contentScripts.delete(file))
  return script
}

/** the code layer page's (docs/spec/code-layer.md, 8) */
export const codePageScript = () => contentScript('code-page.js', 'bundleCodePage')
/** the recorder of a drawing's own script (docs/spec/svg-record.md) */
export const svgRecordPageScript = () => contentScript('svg-record-page.js', 'bundleSvgRecordPage')

/**
 * A website runtime the design page's HTML export fetches by name (`fly-through-strip`'s
 * `strip.js`, the 3D viewer's `viewer.js`; design-page.mjs, `siteRuntimes`):
 * `dist/site-runtimes/<name>` in the package; a checkout bundles the one asked for in memory.
 * Nothing for a name the page does not use.
 */
export async function siteRuntime(name: string): Promise<Uint8Array | undefined> {
  if (!/^[\w-]+\.js$/.test(name)) return undefined
  const bundled = firstExisting([join(scriptDir(), 'site-runtimes', name)])
  if (bundled) return readFileSync(bundled)
  const page = await builtDesignPage()
  const entry = page.runtimes.get(name.slice(0, -'.js'.length))
  return entry ? Buffer.from((await page.bundleSiteRuntime(entry)).code) : undefined
}

/**
 * The page modules of Word and Excel to PDF (`office-page-docs.js`, `office-page-sheets.js`),
 * their chunks and the files they fetch, by name.
 */
interface OfficePages {
  file(name: string): Uint8Array | undefined
}

let officePages: Promise<OfficePages> | undefined

/**
 * The Docs and Sheets editors' page files (exports/office.ts): `dist/office-files/` in the
 * package, or bundled in memory by office-page.mjs in a checkout running the sources.
 */
export function officePageFiles(): Promise<OfficePages> {
  officePages ??= (async (): Promise<OfficePages> => {
    const dir = join(scriptDir(), 'office-files')
    if (existsSync(join(dir, 'office-page-docs.js'))) {
      const dirs = [dir, scriptDir()]
      return {
        file: (name) => {
          const path = /^[\w.-]+$/.test(name) && firstExisting(dirs.map((d) => join(d, name)))
          return path ? readFileSync(path) : undefined
        },
      }
    }
    const builder = pathToFileURL(join(packageRoot(), 'office-page.mjs')).href
    const { bundleOfficePages } = (await import(/* @vite-ignore */ builder)) as {
      bundleOfficePages(): Promise<{ files: Map<string, { path?: string; text?: string }> }>
    }
    const { files } = await bundleOfficePages()
    return {
      file: (name) => {
        const found = files.get(name)
        if (found?.text !== undefined) return new TextEncoder().encode(found.text)
        return found?.path ? readFileSync(found.path) : undefined
      },
    }
  })()
  officePages.catch(() => (officePages = undefined))
  return officePages
}
