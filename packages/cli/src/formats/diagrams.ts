// SPDX-License-Identifier: Apache-2.0
// Mermaid and WaveDrom diagrams for `md → docx`. Mermaid lays text out with a browser's
// measurements and the PNG fallback Word needs comes from a canvas, so the diagrams are
// drawn in a local Chrome, Chromium or Edge, started headless and driven over its
// DevTools pipe (no port, no npm dependency). Without one the diagrams stay code and
// the result says why. The page loads nothing: the network goes to a dead proxy.
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, isAbsolute, join, relative } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import type { DiagramBlock, DiagramRenderer } from '@gladoffice/markdown-docx'
import type { NewImage } from '@gladoffice/docx-engine'
import { browserCandidates, findBrowser } from '../browser-path'
import { diagramPageScript } from '../resources'

// a busy machine starts Chrome slowly: GitHub's runner, with the other test workers, needed
// more than 20 s, and the PNG of a score failed with "the browser did not start" (2026-12-20)
const LAUNCH_TIMEOUT_MS = 60_000
const DIAGRAM_TIMEOUT_MS = 30_000
/**
 * The address a page that needs a secure context opens at (WebCodecs; the MP4 export of
 * formats/design-export.ts): its one request is answered by this process, nothing leaves.
 */
export const SECURE_PAGE = 'https://page.gladoffice.invalid/'
/** the secure page's content origin, as the app's `contentOrigin()` names it from its host */
const CONTENT_PAGE = 'https://usercontent.page.gladoffice.invalid/'

// the browser lookup is light: --version and MCP initialize report it (api-version.ts)
export { browserCandidates, findBrowser }

/** a file a secure page fetches: its media type and bytes */
export interface PageFile {
  type: string
  bytes: Uint8Array
  /** response headers beside its type (a content page's policy) */
  headers?: Record<string, string>
}

/**
 * a local file a secure page asks for by its path (`/hosted/inter/faces.json`), or nothing;
 * one that has to be made first (`/runtimes/strip.js` in a checkout) answers in a promise
 */
export type PageFiles = (path: string) => PageFile | undefined | Promise<PageFile | undefined>

const FILE_TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

/** The media type a secure page is given for a file named `name`. */
export function fileType(name: string): string {
  return FILE_TYPES[extname(name).toLowerCase()] ?? 'application/octet-stream'
}

/** The file `rel` inside `dir` for a secure page; nothing outside `dir` or not a file. */
export function localFile(dir: string | null, rel: string): PageFile | undefined {
  if (!dir) return undefined
  const file = join(dir, rel)
  const inside = relative(dir, file)
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) return undefined
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return undefined
  // a symlink inside the folder may point out of it; the folder itself may be a link
  const real = relative(realpathSync(dir), realpathSync(file))
  if (real.startsWith('..') || isAbsolute(real)) return undefined
  return { type: fileType(file), bytes: readFileSync(file) }
}

interface CdpReply {
  id?: number
  result?: Record<string, unknown>
  error?: { message: string }
  /** an event's name and fields */
  method?: string
  params?: Record<string, unknown>
}

/**
 * One headless browser page with a page script loaded: by default Mermaid, WaveDrom and
 * the rasterizer; the design renderer loads its own (formats/design-render.ts).
 */
export class DiagramBrowser {
  private next = 0
  private readonly pending = new Map<number, (reply: CdpReply) => void>()
  private sessionId = ''

  private constructor(
    private readonly child: ChildProcess,
    private readonly profile: string,
    private readonly script: () => Promise<string>,
    private readonly secure = false,
    private readonly files?: PageFiles,
    private readonly content?: PageFiles,
  ) {
    let buffer = ''
    ;(child.stdio[4] as Readable).on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8')
      for (let end = buffer.indexOf('\0'); end >= 0; end = buffer.indexOf('\0')) {
        const reply = JSON.parse(buffer.slice(0, end)) as CdpReply
        buffer = buffer.slice(end + 1)
        if (reply.id !== undefined) this.pending.get(reply.id)?.(reply)
        if (reply.id !== undefined) this.pending.delete(reply.id)
        if (reply.method === 'Fetch.requestPaused') this.answer(reply.params ?? {})
      }
    })
    // a browser that dies resets its pipes (ECONNRESET): without a listener Node throws that
    // and the whole command crashes; the exit below answers every pending call instead
    for (const pipe of [child.stdio[3], child.stdio[4]]) pipe?.on('error', () => {})
    child.once('exit', () => {
      for (const resolve of this.pending.values())
        resolve({ error: { message: 'the browser quit' } })
      this.pending.clear()
    })
  }

  /**
   * `secure`: the page opens at an https address this process answers (SECURE_PAGE), not
   * about:blank, so it has a secure context and the APIs that need one (WebCodecs).
   * `files`: what a secure page may fetch from this process (local files, by their path).
   * `viewport`: the page's size in CSS px.
   * `content`: the pages a secure page frames from its content origin (CONTENT_PAGE), by path.
   */
  static async launch(
    executable: string,
    script: () => Promise<string> = diagramPageScript,
    {
      secure = false,
      files,
      viewport,
      content,
    }: {
      secure?: boolean
      files?: PageFiles
      viewport?: { width: number; height: number }
      content?: PageFiles
    } = {},
  ): Promise<DiagramBrowser> {
    const profile = mkdtempSync(join(tmpdir(), 'gladoffice-diagrams-'))
    const child = spawn(
      executable,
      [
        '--headless=new',
        '--remote-debugging-pipe',
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-sync',
        '--disable-background-networking',
        '--disable-component-update',
        // nothing to fetch: every request goes to a port nobody listens on
        '--proxy-server=127.0.0.1:9',
        '--proxy-bypass-list=<-loopback>',
        // a machine without a GPU (a CI runner, a server) has WebGL only through SwiftShader,
        // which Chrome no longer falls back to by itself: without it every 3D model stays its
        // stand-in (docs/spec/video.md, 12, Outside agents). The page reaches no network.
        '--enable-unsafe-swiftshader',
        // Chrome refuses its sandbox to root (containers, CI)
        ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true },
    )
    const browser = new DiagramBrowser(child, profile, script, secure, files, content)
    try {
      await new Promise<void>((resolve, reject) => {
        child.once('error', reject)
        child.once('spawn', resolve)
      })
      await browser.withTimeout(browser.open(), LAUNCH_TIMEOUT_MS)
      if (viewport) {
        const sized = await browser.send(
          'Emulation.setDeviceMetricsOverride',
          { ...viewport, deviceScaleFactor: 1, mobile: false },
          true,
        )
        if (sized.error) throw new Error(sized.error.message)
      }
      return browser
    } catch (error) {
      await browser.close()
      throw error
    }
  }

  private send(method: string, params: object = {}, session = false): Promise<CdpReply> {
    const id = ++this.next
    return new Promise((resolve) => {
      if (this.child.exitCode !== null || this.child.signalCode !== null)
        return resolve({ error: { message: 'the browser quit' } })
      this.pending.set(id, resolve)
      ;(this.child.stdio[3] as Writable).write(
        `${JSON.stringify({ id, method, params, ...(session ? { sessionId: this.sessionId } : {}) })}\0`,
      )
    })
  }

  async evaluate(expression: string): Promise<unknown> {
    const reply = await this.send(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      true,
    )
    const result = reply.result as
      | {
          result?: { value?: unknown }
          exceptionDetails?: { text?: string; exception?: { description?: string } }
        }
      | undefined
    const exception = result?.exceptionDetails
    if (reply.error || exception)
      throw new Error(
        reply.error?.message ??
          exception?.exception?.description?.split('\n')[0] ??
          exception?.text ??
          'script failed',
      )
    return result?.result?.value
  }

  /** Local Font Access in the disposable browser used by the explicit font guide. */
  async allowLocalFonts(): Promise<void> {
    const reply = await this.send('Browser.grantPermissions', {
      origin: new URL(SECURE_PAGE).origin,
      permissions: ['localFonts'],
    })
    if (reply.error) throw new Error(reply.error.message)
  }

  private async open(): Promise<void> {
    const target = await this.send('Target.createTarget', { url: 'about:blank' })
    if (target.error) throw new Error(target.error.message)
    const attached = await this.send('Target.attachToTarget', {
      targetId: target.result?.targetId,
      flatten: true,
    })
    if (attached.error) throw new Error(attached.error.message)
    this.sessionId = String(attached.result?.sessionId)
    if (this.secure) {
      await this.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, true)
      const went = await this.send('Page.navigate', { url: SECURE_PAGE }, true)
      if (went.error) throw new Error(went.error.message)
      await this.evaluate(
        "document.readyState === 'complete' || new Promise((r) => addEventListener('load', r))",
      )
    }
    await this.evaluate(`${await this.script()};0`)
  }

  /**
   * a request of a secure page: the empty page itself, a file `files` gives for its path, a
   * page `content` gives on the content origin, every other address refused
   */
  private answer(params: Record<string, unknown>): void {
    const url = String((params.request as { url?: string } | undefined)?.url ?? '')
    const requestId = params.requestId
    const file: PageFile | undefined | Promise<PageFile | undefined> =
      url === SECURE_PAGE
        ? {
            type: 'text/html; charset=utf-8',
            bytes: Buffer.from('<!doctype html><meta charset="utf-8"><title>GladOffice</title>'),
          }
        : url.startsWith(SECURE_PAGE)
          ? this.files?.(decodeURIComponent(new URL(url).pathname))
          : url.startsWith(CONTENT_PAGE)
            ? this.content?.(new URL(url).pathname)
            : undefined
    void Promise.resolve(file)
      .catch(() => undefined)
      .then((found) =>
        found
          ? this.send(
              'Fetch.fulfillRequest',
              {
                requestId,
                responseCode: 200,
                responseHeaders: [
                  { name: 'Content-Type', value: found.type },
                  ...Object.entries(found.headers ?? {}).map(([name, value]) => ({ name, value })),
                ],
                body: Buffer.from(found.bytes).toString('base64'),
              },
              true,
            )
          : this.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, true),
      )
  }

  /** The top-left `width` × `height` CSS px of the page as a PNG, `scale` device px a CSS px. */
  async screenshot(width: number, height: number, scale: number): Promise<Uint8Array> {
    const metrics = await this.send(
      'Emulation.setDeviceMetricsOverride',
      {
        width: Math.ceil(width),
        height: Math.ceil(height),
        deviceScaleFactor: scale,
        mobile: false,
      },
      true,
    )
    if (metrics.error) throw new Error(metrics.error.message)
    const shot = await this.withTimeout(
      this.send(
        'Page.captureScreenshot',
        {
          format: 'png',
          clip: { x: 0, y: 0, width, height, scale: 1 },
          captureBeyondViewport: true,
        },
        true,
      ),
      DIAGRAM_TIMEOUT_MS,
    )
    if (shot.error) throw new Error(shot.error.message)
    return Buffer.from(String(shot.result?.data ?? ''), 'base64')
  }

  /** `work` within the diagram time limit. */
  limit<T>(work: Promise<T>, ms = DIAGRAM_TIMEOUT_MS): Promise<T> {
    return this.withTimeout(work, ms)
  }

  private withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined
    return Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('the browser did not answer')), ms)
      }),
    ]).finally(() => clearTimeout(timer))
  }

  draw(block: DiagramBlock): Promise<NewImage | null> {
    return this.withTimeout(
      this.evaluate(`gladofficeDrawDiagram(${JSON.stringify(block)})`) as Promise<NewImage | null>,
      DIAGRAM_TIMEOUT_MS,
    )
  }

  /** A finished SVG as a PNG (base64) at twice its width, or null. */
  raster(svg: string, width: number): Promise<string | null> {
    return this.withTimeout(
      this.evaluate(
        `gladofficeRasterSvg(${JSON.stringify(svg)}, ${JSON.stringify(width)})`,
      ) as Promise<string | null>,
      DIAGRAM_TIMEOUT_MS * 4,
    )
  }

  async close(): Promise<void> {
    const running = () => this.child.exitCode === null && this.child.signalCode === null
    const exit = (ms: number) =>
      Promise.race([
        new Promise((resolve) => this.child.once('exit', resolve)),
        new Promise((resolve) => setTimeout(resolve, ms)),
      ])
    if (running()) {
      // asked to quit, Chrome removes its own temp folder (com.google.Chrome.*), which a
      // killed browser leaves behind in the OS temp dir
      const exited = exit(2000)
      void this.send('Browser.close')
      await exited
    }
    if (running()) {
      const exited = exit(5000)
      this.child.kill()
      await exited
    }
    rmSync(this.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

interface DiagramSession {
  /** for markdownToDocx: draws each fence, or null to keep its code */
  draw: DiagramRenderer
  /** how many fences were drawn, and why the others were not */
  report(): { fences: number; drawn: number; reason?: string }
  close(): Promise<void>
}

/**
 * Draws the diagrams of one conversion. The browser starts on the first diagram fence,
 * so a document without one never launches it.
 */
export function diagramSession(
  find: () => string | null = () => findBrowser(),
  launch: (executable: string) => Promise<{
    draw(block: DiagramBlock): Promise<NewImage | null>
    close(): Promise<void>
  }> = (executable) => DiagramBrowser.launch(executable),
): DiagramSession {
  let fences = 0
  let drawn = 0
  let reason: string | undefined
  let browser: ReturnType<typeof launch> | undefined
  return {
    async draw(block) {
      fences++
      if (!browser) {
        const executable = find()
        if (!executable) reason = 'drawing them needs Chrome, Chromium or Edge, and none was found'
        browser = executable ? launch(executable) : Promise.reject(new Error(reason))
        browser.catch((error: unknown) => {
          reason ??= `the browser did not start (${error instanceof Error ? error.message : String(error)})`
        })
      }
      const image = await browser.then((open) => open.draw(block)).catch(() => null)
      if (image) drawn++
      else reason ??= 'Mermaid or WaveDrom could not draw them (check the diagram source)'
      return image
    },
    report: () => ({ fences, drawn, ...(fences > drawn && reason ? { reason } : {}) }),
    async close() {
      await browser?.then((open) => open.close()).catch(() => {})
    },
  }
}

/**
 * Finished SVGs (the music score's pages) as PNGs at twice their viewBox width, drawn in
 * one headless browser page, the diagrams' page; the reason when there is none.
 */
export async function rasterizeSvgs(
  svgs: string[],
  find: () => string | null = () => findBrowser(),
): Promise<{ bytes: Uint8Array[] } | { reason: string }> {
  const executable = find()
  if (!executable) return { reason: 'needs Chrome, Chromium or Edge, and none was found' }
  const widths = svgs.map((svg) => Number(/<svg\b[^>]*\bwidth="([\d.]+)"/.exec(svg)?.[1]))
  if (!widths.every((width) => width > 0)) return { reason: 'needs an SVG with a width' }
  let browser: DiagramBrowser | undefined
  try {
    browser = await DiagramBrowser.launch(executable)
    const bytes: Uint8Array[] = []
    for (const [i, svg] of svgs.entries()) {
      const png = await browser.raster(svg, widths[i]!)
      if (!png) return { reason: 'could not be drawn by the browser' }
      bytes.push(Buffer.from(png, 'base64'))
    }
    return { bytes }
  } catch (error) {
    return {
      reason: `could not be drawn: the browser did not start (${error instanceof Error ? error.message : String(error)})`,
    }
  } finally {
    await browser?.close()
  }
}
