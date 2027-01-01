// SPDX-License-Identifier: Apache-2.0
/**
 * A headless export (docs/spec/video.md, 6, MP4 from the CLI and MCP): one of the app's own
 * exports run on the CLI's design page (src/design-page.ts) in a local Chrome, Chromium or
 * Edge, and its file brought back to Node. Not tied to one format: the MP4 export uses it
 * (design-export.ts), and so can any export the page script exposes.
 *
 * The page opens at an https address this process answers itself (`DiagramBrowser` with
 * `secure`), so it has a secure context (WebCodecs and other APIs need one) and still
 * fetches nothing. The document (a .glad, or a .pptx through the Slides import) is loaded
 * as `globalThis.gladofficeDoc` with its fonts declared (GladOffice fonts as data URLs).
 *
 * The page-side contract (src/design-page-export.ts): the export function is a global
 * `fn(doc, args, { fontCss })` that calls `startExport()`, reports `exportProgress(done,
 * total)` as it goes, keeps its file with `keepExport(bytes)` and resolves to a JSON object
 * whose `bytes` is the file's size (what `keepExport` returned), plus whatever it wants to
 * report. The file comes back in base64 chunks of 4 MB, under any DevTools message limit.
 */
import { exportPages } from '@gladoffice/artboard/export/print'
import type { PathContext } from '../fs'
import { CliError, EXIT } from '../result'
import type { FontReport } from './design-fonts'
import { openBrowser, openDesign } from './design-render'
import { designPageScript } from '../resources'
import { DiagramBrowser, findBrowser } from './diagrams'

/** bytes per chunk read back or handed in (base64 makes a DevTools message of about 5.6 MB) */
const CHUNK_BYTES = 4 * 1024 * 1024

/**
 * The design page in the local browser `find` gives, for the file `name`; without a browser
 * `missing()`'s error, one that does not start `conversion_failed`. `secure`: for what WebCodecs
 * decodes.
 */
export async function launchDesignPage(
  name: string,
  find: () => string | null,
  missing: () => CliError,
  secure = false,
): Promise<DiagramBrowser> {
  const executable = find()
  if (!executable) throw missing()
  return DiagramBrowser.launch(executable, designPageScript, { secure }).catch((err) => {
    throw new CliError(
      EXIT.conversion,
      `${name}: the browser did not start (${err instanceof Error ? err.message : String(err)})`,
      undefined,
      { reason: 'conversion_failed' },
    )
  })
}

/**
 * Hands `bytes` to the page in base64 pieces under the DevTools message limit; the page's
 * export takes them whole (`takeFileIn`, src/design-page-export.ts). A sound to decode
 * (audio-decode.ts) and a video to convert (video-gif.ts) come in this way.
 */
export async function handFileIn(browser: DiagramBrowser, bytes: Uint8Array): Promise<void> {
  await browser.evaluate('gladofficeFileIn(null)')
  for (let at = 0; at < bytes.length; at += CHUNK_BYTES)
    await browser.limit(
      browser.evaluate(
        `gladofficeFileIn(${JSON.stringify(Buffer.from(bytes.subarray(at, at + CHUNK_BYTES)).toString('base64'))})`,
      ),
    )
}

export interface PageExportOptions {
  /** the page's progress, each time it moves */
  onProgress?: (done: number, total: number) => void
  /** stop an export whose progress has not moved for this long (default 120 s) */
  stallMs?: number
}

interface HeadlessExportOptions extends PageExportOptions {
  /** the browser to run (default: Chrome, Chromium or Edge found on this machine) */
  find?: () => string | null
  /** `--pages` (`1-3, 5`): the page function gets their indexes as `args.pages` */
  pages?: string
  /** a video or an animated picture (a Video document's is always all its scenes) */
  motion?: boolean
}

interface HeadlessExport<T> {
  /** what the page's export function answered */
  made: T
  /** the file it kept */
  bytes: Uint8Array
  /** where each font family was drawn from (`detail.fonts`) */
  fonts: FontReport
}

/**
 * Runs the page's export function `fn` on the document at `path` with `args` (JSON) and
 * returns its answer and its file. Without a browser: `unsupported`; an export that throws
 * or stalls: `conversion_failed`.
 */
export async function headlessExport<T extends { bytes: number }>(
  path: string,
  ctx: PathContext,
  fn: string,
  args: unknown,
  opts: HeadlessExportOptions = {},
): Promise<HeadlessExport<T>> {
  const doc = await openDesign(path)
  if (opts.pages !== undefined) {
    const pages = exportPages(doc, opts.pages, opts.motion === true)
    if (typeof pages === 'string')
      throw new CliError(EXIT.usage, `--pages: ${pages}`, undefined, {
        reason: 'invalid_argument',
      })
    args = { ...(args as object), pages }
  }
  const find = opts.find ?? (() => findBrowser(ctx.env))
  const { browser, fonts } = await openBrowser(doc, path, ctx, find, true)
  try {
    const { made, bytes } = await runPageExport<T>(
      browser,
      `${fn}(globalThis.gladofficeDoc, ${JSON.stringify(args)}, ${JSON.stringify({ fontCss: fonts.css })})`,
      opts,
    )
    return { made, bytes, fonts: fonts.report }
  } finally {
    await browser.close()
  }
}

/**
 * Runs `call`, an expression calling an export function of the page (the contract above),
 * on a page already open, and reads its file back (none when the answer has no `bytes`); the
 * browser stays open. The work of other pages comes in here: the SVG editor's media
 * (formats/svg-media.ts), the Docs and Sheets PDF (exports/office.ts) and the Audio
 * editor's decoder (formats/audio-decode.ts).
 */
export async function runPageExport<T extends { bytes?: number }>(
  browser: DiagramBrowser,
  call: string,
  opts: PageExportOptions = {},
): Promise<{ made: T; bytes: Uint8Array }> {
  const running = browser.evaluate(call) as Promise<T>
  // a stopped export leaves the call to fail when the browser quits
  running.catch(() => undefined)
  const made = await watch(browser, running, opts).catch((err: unknown) => {
    if (err instanceof CliError) throw err
    throw new CliError(
      EXIT.conversion,
      `the export failed: ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      { reason: 'conversion_failed' },
    )
  })
  const parts: Buffer[] = []
  for (let at = 0; at < (made.bytes ?? 0); at += CHUNK_BYTES)
    parts.push(
      Buffer.from(
        (await browser.limit(
          browser.evaluate(`gladofficeExportChunk(${at}, ${CHUNK_BYTES})`),
        )) as string,
        'base64',
      ),
    )
  return { made, bytes: new Uint8Array(Buffer.concat(parts)) }
}

/**
 * Waits for the page's export, passing on its progress; refuses one that stalls. A frame may
 * hold the page longer than any fixed wait (a heavy blur on a loaded machine): a slow answer
 * to the progress question is no failure, only `stallMs` without progress is.
 */
async function watch<T>(
  browser: DiagramBrowser,
  running: Promise<T>,
  { onProgress, stallMs = 120_000 }: PageExportOptions,
): Promise<T> {
  type Progress = { done: number; total: number }
  let last: Progress = { done: -1, total: 0 }
  let since = Date.now()
  const finished = running.then((made) => ({ made }))
  const wait = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))
  for (;;) {
    // asked often, so a short run of frames between two answers still shows (MCP throttles)
    const done = await Promise.race([finished, wait(250)])
    if (done) return done.made
    const asked = browser.evaluate('gladofficeExportProgress()') as Promise<Progress>
    // an answer that never comes is let go when the browser quits
    asked.catch(() => undefined)
    const answer = await Promise.race([
      finished,
      asked.then((p) => ({ p })),
      wait(Math.max(1000, stallMs - (Date.now() - since))),
    ])
    if (answer && 'made' in answer) return answer.made
    const p = answer?.p
    if (p && p.done !== last.done) {
      last = p
      since = Date.now()
      if (p.total) onProgress?.(p.done, p.total)
    } else if (Date.now() - since > stallMs)
      throw new CliError(
        EXIT.conversion,
        `the export made no progress for ${Math.round(stallMs / 1000)} s (at ${last.done} of ${last.total})`,
        undefined,
        { reason: 'conversion_failed' },
      )
  }
}
