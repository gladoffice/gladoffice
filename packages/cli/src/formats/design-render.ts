// SPDX-License-Identifier: Apache-2.0
/**
 * Designs (.glad) and presentations (.pptx) as one PNG per page (docs/spec/agent-editors.md,
 * Render): a .pptx goes through the Slides editor's import (pptx-artboard), then every
 * page is drawn by the canvas's own PageRenderer in a local Chrome, Chromium or Edge
 * (design-page.ts), which lays out text as the editor does, and captured with the
 * browser's screenshot. The page fetches nothing: GladOffice fonts come from their files
 * as data URLs (design-fonts.ts), other families are the machine's own.
 */
import { mkdirSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { assertAllowed, extension, readInput, writeChecked, type PathContext } from '../fs'
import {
  aacWasmPath,
  designPageScript,
  hostedFontsDir,
  siteRuntime,
  subsetWasmPath,
} from '../resources'
import { CliError, EXIT, unavailable, BROWSER_INSTALL_HINT } from '../result'
import {
  codePoints,
  designFontFamilies,
  FONT_FALLBACK,
  hostedFaceRules,
  localHostedFamilies,
  officeFaceRules,
  type FontReport,
} from './design-fonts'
import { metricCompatible } from '@gladoffice/fonts/metric-compatible'
import { readDesignFile } from './design'
import { frameAt, frameTimes } from './design-video'
import { isVideo } from '@gladoffice/artboard/video/model'
import { flyThroughOf } from '@gladoffice/artboard/fly-through/edit'
import { forEachElement } from '@gladoffice/artboard/utils/pages'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { mapLimited } from '@gladoffice/platform/map-limited'
import { poolSize } from '../commands/convert-pool'
import { DiagramBrowser, fileType, findBrowser, localFile, type PageFiles } from './diagrams'
import type { RenderedFile, RenderOptions } from './render'
import { codePage } from '../code-page'

/**
 * Drawn by the editor's renderer in a local browser: a design, and the PowerPoint files the
 * Slides editor opens through its import (apps/web/src/shell-registry.ts; ppt, odp and key
 * need the app's office converter).
 */
export const DESIGN_RENDERABLE = ['glad', 'pptx', 'pptm', 'ppsx', 'potx']

/** The document a design or presentation file opens as in the editor. */
export async function openDesign(path: string) {
  if (extension(path) === 'glad') return readDesignFile(path, basename(path))
  // the browser draws these once it has the document (openBrowser)
  const rasterize = async (bytes: Uint8Array, ext: string) =>
    bytesToDataUrl(bytes, `image/x-${ext}`)
  return (await openPresentation(path, { rasterize })).doc
}

/** A PowerPoint file through the Slides editor's import, named after the file as the app names it. */
export async function openPresentation(
  path: string,
  options: { rasterize?: (bytes: Uint8Array, ext: string) => Promise<string | null> } = {},
) {
  const bytes = readInput(path)
  const { importPptx } = await import('@gladoffice/pptx-artboard/import')
  try {
    return await importPptx(bytes, { name: basename(path, extname(path)), ...options })
  } catch (err) {
    throw new CliError(
      EXIT.file,
      `${basename(path)} could not be opened as a presentation: ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      { reason: 'invalid_file' },
    )
  }
}

/** From this many pages a second browser is worth its 380 MB (native-compute.md, Page pictures). */
const PAGES_FOR_TWO = 24

/**
 * `draw` for every item, each browser one item at a time; the results in the items' order. A
 * failure is thrown once the other browser's page is written, so no file comes after the answer.
 */
export async function drawOn<B, T, R>(
  browsers: readonly B[],
  items: readonly T[],
  draw: (browser: B, item: T) => Promise<R>,
): Promise<R[]> {
  const idle = [...browsers]
  let failed: { error: unknown } | undefined
  const drawn = await mapLimited(items, browsers.length, async (item) => {
    if (failed) return undefined
    const browser = idle.pop()!
    try {
      return await draw(browser, item)
    } catch (error) {
      failed ??= { error }
      return undefined
    } finally {
      idle.push(browser)
    }
  })
  if (failed) throw (failed as { error: unknown }).error
  return drawn as R[]
}

/**
 * One PNG per page (`<stem>-NN.png`, NN 1-based) of a .glad or .pptx in `outDir`; `fonts`
 * says where each family the text uses was drawn from.
 */
export async function renderDesignToPngs(
  path: string,
  ctx: PathContext,
  opts: RenderOptions,
  find: () => string | null = () => findBrowser(ctx.env),
  limit = poolSize(),
): Promise<{ files: RenderedFile[]; fonts: FontReport }> {
  const doc = await openDesign(path)
  const count = doc.pages.length
  if (opts.only !== undefined && (opts.only < 0 || opts.only >= count)) {
    const flag = opts.range?.flag ?? 'page'
    const base = opts.range?.oneBased === false ? 0 : 1
    throw new CliError(
      EXIT.usage,
      `--${flag} ${opts.only + base} is out of range: the document has ${count} page(s)`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: `pass --${flag} ${base} to ${count - 1 + base}${base ? '' : ' (0-based)'}`,
      },
    )
  }
  // a video's clips are decoded as the MP4 export decodes them: WebCodecs needs a secure page;
  // code runs in the code page that only a secure page frames (code-page.ts)
  const runCode = !!opts.runCode && (opts.time !== undefined || !!opts.frames)
  // a frame at a time, or frames over time (docs/spec/video.md, 6): pages at their moments
  const times = opts.frames
    ? frameTimes(doc, opts.frames, opts.only)
    : opts.time === undefined
      ? undefined
      : [opts.time]
  const shots: { index: number; local?: number; time?: number }[] = times
    ? times.map((time) => ({ ...frameAt(doc, time, opts.only), time }))
    : (opts.only === undefined ? doc.pages.map((_, i) => i) : [opts.only]).map((index) => ({
        index,
      }))
  const secure = hasVideoClips(doc) || runCode
  // a video's clips and 3D models are heavy in every browser that holds them: one
  const two = !times && !secure && !hasModel3d(doc) && shots.length >= PAGES_FOR_TWO && limit > 1
  const [first, second] = await Promise.allSettled([
    openBrowser(doc, path, ctx, find, secure),
    // without `warn`: the first says what the document lacks
    ...(two ? [openBrowser(doc, path, { cwd: ctx.cwd, env: ctx.env }, find)] : []),
  ])
  // a second browser that does not start leaves its pages to the first
  const extra = second?.status === 'fulfilled' ? second.value.browser : undefined
  if (first!.status === 'rejected') {
    await extra?.close()
    throw first!.reason
  }
  const { browser: main, fonts } = first!.value
  const browsers = extra ? [main, extra] : [main]
  let idle = !runCode && hasCode(doc, opts.only)
  try {
    if (runCode) await main.evaluate('globalThis.gladofficeRunCode = true')
    mkdirSync(opts.outDir, { recursive: true })
    const stem = basename(path, extname(path))
    // with transitions, a frame of a video's clock inside one draws it (render --transitions);
    // a deck with a fly-through plays on its video export's clock, its moves drawn (fly-through.md, 5)
    const moments =
      !!opts.transitions && opts.only === undefined && (isVideo(doc) || !!flyThroughOf(doc))
    const files = await drawOn(browsers, shots, async (browser, { index, local, time }) => {
      const size = (await browser.limit(
        browser.evaluate(
          moments && time !== undefined
            ? `gladofficeRenderMoment(globalThis.gladofficeDoc, ${time})`
            : local !== undefined
              ? `gladofficeRenderFrame(globalThis.gladofficeDoc, ${index}, ${local})`
              : `gladofficeRenderPage(globalThis.gladofficeDoc, ${index})`,
        ),
        // code that stops answers by its watchdogs (code/runner.ts: 15 s to start, 5 s a
        // frame), for the page and the one under it in a transition, before the picture is taken;
        // a long recording has no index, and is read up to the frame's place
        runCode || isVideo(doc) ? 90_000 : undefined,
      )) as { width: number; height: number; idle?: boolean }
      idle ||= !!size.idle
      const png = await browser.screenshot(size.width, size.height, opts.scale)
      const name =
        time !== undefined
          ? `${stem}-t${Math.round(time)}.png`
          : `${stem}-${String(index + 1).padStart(2, '0')}.png`
      const out = assertAllowed(join(opts.outDir, name), ctx.env, 'write')
      await writeChecked(out, png)
      return {
        page: index,
        path: out,
        width: Math.round(size.width * opts.scale),
        height: Math.round(size.height * opts.scale),
        ...(local !== undefined ? { time: local } : {}),
        ...(opts.frames && time !== undefined ? { at: time } : {}),
      } satisfies RenderedFile
    })
    if (idle) ctx.warn?.(codeNotRun(runCode))
    return { files, fonts: fonts.report }
  } finally {
    await Promise.all(browsers.map((browser) => browser.close()))
  }
}

/** Every warning code the design renderer adds (docs/spec/agent-connector.md). */
export const DESIGN_RENDER_WARNING_CODES = ['stand_in', 'code_not_run'] as const

/** a page (`only`, else any) with a code element */
function hasCode(doc: Awaited<ReturnType<typeof openDesign>>, only?: number): boolean {
  let found = false
  doc.pages.forEach((page, i) => {
    if (only === undefined || only === i)
      forEachElement(page, (el) => void (found ||= el.type === 'code'))
  })
  return found
}

/**
 * The code that showed its poster (docs/spec/code-layer.md, 8): never run without
 * `--run-code`; with it, code that is not `seek`, of an unknown runtime, or stopped.
 */
export function codeNotRun(asked: boolean) {
  return {
    code: 'code_not_run',
    message: asked
      ? 'some code did not run (stopped, failed, or not written for this version): its poster is shown'
      : 'code elements show their poster: their code runs only with --run-code',
    ...(asked
      ? {}
      : {
          suggestion:
            'pass --run-code if you trust the code in this file (it runs sandboxed, offline)',
        }),
  }
}

/**
 * A 3D model whose poster could not be drawn, and a video without a poster outside a video
 * (whose clips are decoded), show a placeholder box in every picture and export: said in the
 * result, by id (docs/spec/video.md, 12, Outside agents).
 */
function warnStandIns(
  doc: Awaited<ReturnType<typeof openDesign>>,
  undrawn: string[],
  ctx: PathContext,
): void {
  const boxes = [...undrawn.map((id) => `3D model ${id}`)]
  if (!isVideo(doc))
    for (const page of doc.pages)
      forEachElement(page, (el) => {
        if (el.type === 'media' && el.kind === 'video' && !el.poster) boxes.push(`video ${el.id}`)
      })
  if (boxes.length)
    ctx.warn?.({
      code: 'stand_in',
      message: `drawn as a placeholder box, not its picture: ${boxes.join(', ')}`,
      suggestion:
        'a 3D model needs WebGL in the local browser; a video needs a poster (open and save it in the GladOffice app, which draws one)',
    })
}

/** a document with a 3D model on any page */
function hasModel3d(doc: Awaited<ReturnType<typeof openDesign>>): boolean {
  let found = false
  for (const page of doc.pages) forEachElement(page, (el) => void (found ||= el.type === 'model3d'))
  return found
}

/** a video document with a video clip on any page (render draws its frames) */
function hasVideoClips(doc: Awaited<ReturnType<typeof openDesign>>): boolean {
  if (!isVideo(doc)) return false
  let found = false
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      if (el.type === 'media' && el.kind === 'video') found = true
    })
  return found
}

/**
 * A .glad as a HyperFrames composition zip (docs/spec/video.md, 6): the editor's writer run
 * in the local browser with the HTML export's markup; the GladOffice fonts the text uses are
 * inline as data URLs, other families are left to the machine that renders it.
 */
export async function designToHyperFrames(
  path: string,
  ctx: PathContext,
  find: () => string | null = () => findBrowser(ctx.env),
): Promise<{ bytes: Uint8Array; lossy: unknown[]; fonts: FontReport }> {
  const doc = await openDesign(path)
  // a moving 3D model's viewer comes from the secure page's own files (video.md, 12)
  const { browser, fonts } = await openBrowser(doc, path, ctx, find, hasModel3d(doc))
  try {
    const made = (await browser.limit(
      browser.evaluate(
        `gladofficeComposition(globalThis.gladofficeDoc, ${JSON.stringify(fonts.css)})`,
      ),
    )) as { zip: string; lossy: unknown[] }
    return {
      bytes: new Uint8Array(Buffer.from(made.zip, 'base64')),
      lossy: made.lossy,
      fonts: fonts.report,
    }
  } finally {
    await browser.close()
  }
}

/** characters: a text this long is an embedded file */
const LONG_TEXT = 1024 * 1024
/** characters of a file in one message */
const PIECE = 32 * LONG_TEXT

/**
 * `value`'s JSON with each long text once, beside it: a duplicated scene holds its recording
 * again, and a string of Node's holds 512 MB at most.
 */
function jsonAndFiles(value: unknown): { json: string; files: string[] } {
  const files: string[] = []
  const json = JSON.stringify(value, (_, item: unknown) => {
    if (typeof item !== 'string' || item.length < LONG_TEXT) return item
    const known = files.indexOf(item)
    return `\0${known < 0 ? files.push(item) - 1 : known}`
  })
  return { json, files }
}

/** The scripts that give the browser's page `doc` as `globalThis.gladofficeDoc`, run in order. */
export function* documentMessages(doc: object): Generator<string> {
  const { json, files } = jsonAndFiles(doc)
  yield 'globalThis.gladofficeFiles = []; 0'
  for (const [i, text] of files.entries())
    for (let at = 0; at < text.length; at += PIECE)
      yield `gladofficeFiles[${i}] = (gladofficeFiles[${i}] ?? '') + ${JSON.stringify(text.slice(at, at + PIECE))}; 0`
  yield `globalThis.gladofficeDoc = JSON.parse(${JSON.stringify(json)}, (_, item) => typeof item === 'string' && item[0] === '\\0' ? gladofficeFiles[item.slice(1)] : item); delete globalThis.gladofficeFiles; 0`
}

/**
 * a local browser with the page script and the document loaded, its fonts declared;
 * `secure`: a page with a secure context (WebCodecs, for the MP4 export), which can fetch
 * the GladOffice fonts and the font subsetter from this process (`pageFiles`)
 */
export async function openBrowser(
  doc: Awaited<ReturnType<typeof openDesign>>,
  path: string,
  ctx: PathContext,
  find: () => string | null,
  secure = false,
) {
  const executable = find()
  if (!executable)
    throw unavailable(
      `rendering .${extname(path).slice(1).toLowerCase()} needs Chrome, Chromium or Edge, and none was found`,
      'browser',
      {
        suggestion:
          'install Chrome or Chromium (or set CHROME_PATH), or export a PDF in the GladOffice app and render that',
        install_hint: BROWSER_INSTALL_HINT,
      },
    )
  const files = secure ? pageFiles(ctx.env) : undefined
  const browser = await DiagramBrowser.launch(executable, designPageScript, {
    secure,
    files,
    ...(secure ? { content: codePage } : {}),
  }).catch((err) => {
    throw new CliError(
      EXIT.conversion,
      `the browser did not start (${err instanceof Error ? err.message : String(err)})`,
      undefined,
      { reason: 'conversion_failed' },
    )
  })
  try {
    for (const message of documentMessages(doc)) await browser.evaluate(message)
    // a 3D model the CLI added has no poster yet: drawn here, as the editor draws it
    const undrawn = hasModel3d(doc)
      ? ((await browser.limit(
          browser.evaluate('gladofficeFillPosters(globalThis.gladofficeDoc)'),
        )) as string[])
      : []
    warnStandIns(doc, undrawn, ctx)
    const fonts = await useFonts(browser, designFontFamilies(doc), designFaceRules(doc, ctx.env))
    // a metafile's words are drawn in the fonts declared
    if (extension(path) !== 'glad')
      await browser.limit(browser.evaluate('gladofficeDrawMetafiles(globalThis.gladofficeDoc)'))
    return { browser, fonts }
  } catch (err) {
    await browser.close()
    throw err
  }
}

function designFaceRules(doc: Awaited<ReturnType<typeof openDesign>>, env: NodeJS.ProcessEnv) {
  const dir = hostedFontsDir(env)
  return dir
    ? hostedFaceRules(
        dir,
        designFontFamilies(doc),
        codePoints(jsonAndFiles([doc.pages, doc.captions]).json),
      )
    : { css: '', declared: [] }
}

/** Which families the export renderer can draw, also used without rendering in design check. */
async function useFonts(
  browser: DiagramBrowser | undefined,
  families: string[],
  { css, declared }: { css: string; declared: string[] },
): Promise<{ report: FontReport; css: string }> {
  const rest = families.filter((f) => !declared.includes(f))
  const installed = browser
    ? ((await browser.evaluate(
        `gladofficeUseFonts(${JSON.stringify(css)}, ${JSON.stringify(rest)})`,
      )) as string[])
    : []
  const missing = browser ? rest.filter((f) => !installed.includes(f)) : []
  const office = officeFaceRules(missing)
  if (office) await browser!.evaluate(`gladofficeUseFonts(${JSON.stringify(office)}, [])`)
  return {
    css: [css, office].filter(Boolean).join('\n'),
    report: {
      gladoffice: declared,
      machine: installed,
      missing: missing.map((family) => ({
        family,
        fallback: metricCompatible(family) ?? FONT_FALLBACK,
      })),
    },
  }
}

/** With a document, check the exact families it draws with. The guide lists local faces. */
export async function designFontAvailability(
  env: NodeJS.ProcessEnv,
  doc?: Awaited<ReturnType<typeof openDesign>>,
): Promise<{ report: FontReport; checked: boolean }> {
  const families = doc ? designFontFamilies(doc) : []
  const faces = doc
    ? designFaceRules(doc, env)
    : { css: '', declared: localHostedFamilies(hostedFontsDir(env)) }
  if (doc && families.every((family) => faces.declared.includes(family)))
    return { report: (await useFonts(undefined, families, faces)).report, checked: true }
  const executable = findBrowser(env)
  const browser = executable
    ? await DiagramBrowser.launch(executable, designPageScript, { secure: !doc }).catch(
        () => undefined,
      )
    : undefined
  try {
    if (browser && !doc) {
      await browser.allowLocalFonts()
      const machine = (await browser.limit(
        browser.evaluate('gladofficeDeviceFontFamilies()'),
      )) as string[]
      return { report: { gladoffice: faces.declared, machine, missing: [] }, checked: true }
    }
    return { report: (await useFonts(browser, families, faces)).report, checked: !!browser }
  } catch {
    return { report: (await useFonts(undefined, families, faces)).report, checked: false }
  } finally {
    await browser?.close()
  }
}

/**
 * The local files a secure design page may fetch (docs/spec/conversions.md, Headless
 * exports), by the addresses its bundle gives them (design-page.mjs): the GladOffice fonts
 * under `/hosted/`, Office faces under `/asset/`, the font subsetter for PDF and the website
 * runtimes the HTML export writes into a site under `/runtimes/`. Nothing else.
 */
export function pageFiles(env: NodeJS.ProcessEnv): PageFiles {
  const fonts = hostedFontsDir(env)
  const wasm = subsetWasmPath()
  const aac = aacWasmPath()
  return (path) => {
    if (path === '/node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm')
      return wasm ? localFile(dirname(wasm), basename(wasm)) : undefined
    // the bundled AAC encoder, which an MP4's sound needs where Chrome has no AAC encoder
    // (fdk-aac.ts asks for it beside the page's script)
    if (path.endsWith('/fdk_aac.wasm'))
      return aac ? localFile(dirname(aac), basename(aac)) : undefined
    if (path.startsWith('/hosted/')) return localFile(fonts, path.slice('/hosted/'.length))
    if (/^\/asset\/[\w-]+\.(ttf|woff2)$/.test(path))
      return import('../exports/office').then(({ officeAsset }) => officeAsset(path))
    if (path.startsWith('/runtimes/'))
      return siteRuntime(path.slice('/runtimes/'.length)).then(
        (bytes) => bytes && { type: fileType(path), bytes },
      )
    return undefined
  }
}
