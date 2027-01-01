// SPDX-License-Identifier: Apache-2.0
/**
 * OCR without the app (docs/spec/pdf-agent.md, OCR without the app): the language data from
 * our own site, checked against the pins and cached, or from a local folder; the recognizer
 * is `@gladoffice/ocr` through the PDF editor's code (`@gladoffice/pdf/ocr`, its headless ops).
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { ocrLanguagesWith } from '@gladoffice/i18n/ocr-languages'
import type { Pixels } from '@gladoffice/image-editor/pixels'
import type { OcrAssets, OcrPass } from '@gladoffice/ocr'
import { TESSDATA_FOLDER, TESSDATA_SHA256 } from '@gladoffice/ocr/tessdata'
import type { ImageInput } from '@gladoffice/pdf/headless'
import { encodePng } from '@gladoffice/platform/png'
import { flagString, type ParsedArgs } from '../args'
import { ocrWorkers } from '../commands/convert-pool'
import { gladofficeCacheDir } from '../config-dir'
import { readInput } from '../fs'
import { pinnedFile, unavailableFile } from '../pinned-download'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'
import { checkoutTessdataDir, ocrWorkerPath } from '../resources'
import type { PictureBrowser } from './image-browser'
import { assertPdfExportable, configurePdfFonts, engineLoadError, loadPdfium } from './pdf'

const OFFLINE =
  'connect to the internet once, or set GLADOFFICE_TESSDATA_DIR to a folder with the <lang>.traineddata.gz files'

const fileOf = (lang: string) => `${lang}.traineddata.gz`

/** `--ocr-lang`'s codes, joined by + or ,: at most three of the app's 21; English by default */
function ocrLanguages(value: string | undefined): string[] {
  if (value === undefined) return ['eng']
  const langs = [
    ...new Set(
      value
        .split(/[+,]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ]
  const supported = Object.keys(TESSDATA_SHA256)
  if (langs.length && langs.length <= 3 && langs.every((lang) => supported.includes(lang)))
    return langs
  throw new CliError(
    EXIT.usage,
    `--ocr-lang takes one to three OCR language codes joined by + (${value})`,
    { supported },
    {
      reason: 'invalid_argument',
      suggestion: `use codes such as eng+deu: ${supported.join(', ')}`,
    },
  )
}

interface TessdataSource {
  fetch: typeof globalThis.fetch
  /** the checkout's files, read as they are */
  checkout: string | null
  log?: (message: string) => void
}

/** The folder holding `langs`' language files: offline, the checkout's or the checked cache. */
export async function tessdataDir(
  langs: string[],
  env: NodeJS.ProcessEnv,
  source: TessdataSource = { fetch: globalThis.fetch, checkout: checkoutTessdataDir() },
): Promise<string> {
  const offline = env.GLADOFFICE_TESSDATA_DIR
  const local = offline ?? source.checkout
  if (local) {
    const missing = langs.map(fileOf).filter((file) => !existsSync(join(local, file)))
    if (!missing.length) return local
    if (offline)
      throw unavailableFile(
        `the OCR language data ${missing.join(', ')} is not in GLADOFFICE_TESSDATA_DIR (${offline})`,
        'copy the files there, or unset GLADOFFICE_TESSDATA_DIR to download them from gladoffice.com',
      )
  }
  const dir = join(gladofficeCacheDir(env), TESSDATA_FOLDER.replace(/^pdf\//, ''))
  for (const lang of langs) {
    await pinnedFile({
      from: `${TESSDATA_FOLDER}${fileOf(lang)}`,
      sha256: TESSDATA_SHA256[lang]!,
      path: join(dir, fileOf(lang)),
      name: `the OCR language data ${fileOf(lang)}`,
      fetch: source.fetch,
      ...(source.log ? { log: source.log } : {}),
      offline: OFFLINE,
      mismatch:
        'try again later; set GLADOFFICE_TESSDATA_DIR to a folder with checked copies to work offline',
    })
  }
  return dir
}

type OcrContext = Pick<CommandContext, 'env' | 'log'>

/** tesseract.js's files for `langs` in Node: no browser, no cache of its own */
export async function nodeOcrAssets(langs: string[], ctx: OcrContext): Promise<OcrAssets> {
  const langPath = await tessdataDir(langs, ctx.env, {
    fetch: globalThis.fetch,
    checkout: checkoutTessdataDir(),
    log: ctx.log,
  })
  await loadRecognizer()
  const workerPath = ocrWorkerPath()
  return { langPath, cacheMethod: 'none', ...(workerPath ? { workerPath } : {}) }
}

/**
 * tesseract.js decides once, as it loads, that it runs in a browser when a `document` exists,
 * and then reads its file paths as URLs; the jsdom the Docs ops install (dom.ts) is one. It is
 * loaded here, before any OCR code, with that global out of sight.
 */
export async function loadRecognizer(): Promise<void> {
  const g = globalThis as { document?: unknown }
  const own = Object.getOwnPropertyDescriptor(g, 'document')
  if (own) delete g.document
  try {
    await import('@gladoffice/ocr')
  } finally {
    if (own) Object.defineProperty(g, 'document', own)
  }
}

/** recognizeText's languages here: its own and English; English alone without one */
const opLanguages = (language: string | undefined) => ocrLanguagesWith(language ?? 'eng')

/**
 * Why `op`, a recognizeText of a batch, cannot read here (its language data cannot be had), or
 * undefined. A language the op does not take is left to the op's own check.
 */
export async function ocrMissing(op: unknown, ctx: OcrContext): Promise<CliError | undefined> {
  const { language } = op as { language?: string }
  if (language !== undefined && !TESSDATA_SHA256[language]) return undefined
  try {
    await nodeOcrAssets(opLanguages(language), ctx)
    return undefined
  } catch (err) {
    if (err instanceof CliError) return err
    throw err
  }
}

/** `image apply`'s recognizeText: the Image tab's own reading (image-editor.md, One core) */
export async function readPixels(
  pixels: Pixels,
  language: string | undefined,
  ctx: OcrContext,
): Promise<OcrPass> {
  const langs = opLanguages(language)
  const assets = await nodeOcrAssets(langs, ctx)
  const [{ createOcrWorker }, { readPicture }] = await Promise.all([
    import('@gladoffice/ocr'),
    import('@gladoffice/image-editor/ocr-read'),
  ])
  const worker = await createOcrWorker(langs, assets)
  try {
    return await readPicture(worker, pixels, async (p) => encodePng(p.width, p.height, p.data))
  } finally {
    await worker.terminate()
  }
}

/**
 * The text of the picture at `path` (`image read --ocr`): a JPEG goes to PDFium as it is,
 * other pictures are opened as `image read` opens them, every pixel kept.
 */
export async function pictureText(
  path: string,
  args: ParsedArgs,
  ctx: CommandContext,
  browser: PictureBrowser,
) {
  const langs = ocrLanguages(flagString(args, 'ocr-lang'))
  const bytes = readInput(path)
  await loadPdfium()
  const assets = await nodeOcrAssets(langs, ctx)
  const [{ ocrPicture }, { jpegSize }] = await Promise.all([
    import('@gladoffice/pdf/ocr'),
    import('@gladoffice/pdf/headless'),
  ])
  const jpeg = jpegSize(bytes)
  let image: ImageInput
  if (jpeg) image = { ...jpeg, jpeg: bytes }
  else {
    const { loadPicture } = await import('./image-file')
    const flat = (await loadPicture(path, browser, ctx, bytes, false)).doc.flatten()
    image = { width: flat.width, height: flat.height, rgba: flat.data }
  }
  const read = await ocrPicture(image, langs, assets)
  const lines: string[][] = []
  for (const w of read.words) (lines[w.line] ??= []).push(w.text)
  const text = lines
    .filter(Boolean)
    .map((line) => line.join(' '))
    .join('\n')
  return { languages: langs, ...read, text }
}

/**
 * A PDF for `convert` with its scanned pages recognized, as the app's Convert does
 * (pdf-office-ocr.md); unchanged with `--ocr-lang none` or when no page is a scan.
 */
export async function ocrForConversion(
  bytes: Uint8Array,
  password: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<Uint8Array> {
  const value = flagString(args, 'ocr-lang')
  if (value === 'none') return bytes
  const langs = ocrLanguages(value)
  await loadPdfium()
  const { pdfHasScannedPages } = await import('@gladoffice/pdf/headless')
  const scanned = await pdfHasScannedPages(bytes, password).catch((err: unknown) => {
    throw engineLoadError(err)
  })
  if (!scanned) return bytes
  // the recognized copy is saved without security: the copy permission is checked first
  await assertPdfExportable(bytes, password)
  const assets = await nodeOcrAssets(langs, ctx)
  const { prepareOfficePdf } = await import('@gladoffice/pdf/ocr')
  await configurePdfFonts(ctx)
  return prepareOfficePdf(bytes, {
    assets,
    langs,
    workers: ocrWorkers(),
    ...(password !== undefined ? { password } : {}),
    onProgress: (page, total) => ctx.log(`OCR page ${page}/${total}`),
  })
}
