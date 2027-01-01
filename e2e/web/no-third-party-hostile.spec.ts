// SPDX-License-Identifier: Apache-2.0
// Hostile files make no third-party requests (AGENTS.md: no third-party requests at runtime;
// docs/spec/architecture.md, Outside content). Each file carries every external reference its
// format can hold, each to a sentinel host that names the case and the reference
// (e2e/web/hostile-fixtures.ts). The file is opened the way a person opens it (Home › Open),
// rendered and scrolled, its views switched, its properties shown and one export written; a
// website is also presented. Each case names references that must have reached the document, so
// a reader that drops them does not pass as clean. Clicking a link and an embed's Preview are the user's own intent
// and are not pressed, except in the one test that records Preview as allowed.
//
// The run keeps the host's security headers (the production preview serves them), so a
// reference can end two ways: refused inside the browser by the page's policy, or sent. The
// test sees both: every request the browser reports, and every request that reached the
// network layer, where the test aborts it (nothing ever leaves the machine). Either fails the
// test: an editor that asks at all depends on a policy a host or the desktop app may not set.
import {
  expect,
  test,
  type BrowserContext,
  type Frame,
  type Page,
  type TestInfo,
} from '@playwright/test'
import { appendFile, readdir, readFile, writeFile } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import { strFromU8, unzipSync } from 'fflate'
import { allowClipboard, fallbackFileApis, menuEntries, openFile, pickMenu } from './helpers'
import {
  EMBED_CASE,
  hostileAzw3,
  hostileDocx,
  hostileEml,
  hostileEpub,
  hostileGlad,
  hostileGladmusic,
  hostileHtml,
  hostileIcs,
  hostileIpynb,
  hostileMarkdown,
  hostileMusicXml,
  hostilePasteHtml,
  hostilePdf,
  hostilePptx,
  hostileSvg,
  hostileVcf,
  hostileXlsx,
  type HostileFile,
} from './hostile-fixtures'

// a request made by the service worker would pass the recorder's routes by
test.use({ serviceWorkers: 'block' })

// --------------------------------------------------------------- what reached other sites

type Seen = {
  url: string
  /** the browser's resource type, or websocket */
  type: string
  /** the frame or worker that asked */
  from: string
  /** sent: reached the network layer (aborted here); refused: stopped by the page's policy */
  outcome: 'sent' | 'refused' | 'other'
  failure?: string
}

/** The local app and its content origin (the port + 10) are the app's own. */
function ownOrigins(baseURL: string): Set<string> {
  const base = new URL(baseURL)
  const own = new Set<string>()
  for (const port of [Number(base.port), Number(base.port) + 10])
    for (const host of [base.hostname, '127.0.0.1', 'localhost'])
      own.add(`${base.protocol}//${host}:${port}`)
  return own
}

class Recorder {
  private asked = new Map<string, Omit<Seen, 'outcome'>>()
  private sent = new Set<string>()
  private failures = new Map<string, string>()
  private sockets: Seen[] = []

  constructor(private own: Set<string>) {}

  isOwn(url: string): boolean {
    if (!/^(https?|wss?):/i.test(url)) return true
    const u = new URL(url)
    return this.own.has(`${u.protocol.replace(/^ws/, 'http')}//${u.host}`)
  }

  async attach(context: BrowserContext) {
    // a WebRTC connection is no request: only its maker can say it was asked for
    await context.exposeBinding('__hostilePeer', ({ frame }, servers: string) => {
      this.sockets.push({ url: servers, type: 'webrtc', from: frame.url(), outcome: 'sent' })
    })
    await context.addInitScript(() => {
      const Peer = window.RTCPeerConnection
      if (!Peer) return
      window.RTCPeerConnection = class extends Peer {
        constructor(config?: RTCConfiguration) {
          super()
          const servers = (config?.iceServers ?? []).flatMap((server) => server.urls)
          void (
            window as unknown as { __hostilePeer(servers: string): Promise<void> }
          ).__hostilePeer(servers.join(' ') || 'no server')
        }
      }
    })
    await context.route('**/*', (route) => {
      const url = route.request().url()
      if (this.isOwn(url)) return route.fallback()
      this.sent.add(url)
      this.note(route.request())
      return route.abort('blockedbyclient')
    })
    await context.routeWebSocket(
      (url) => !this.isOwn(url.href),
      (ws) => {
        this.sockets.push({ url: ws.url(), type: 'websocket', from: '', outcome: 'sent' })
        void ws.close()
      },
    )
    context.on('request', (request) => {
      if (!this.isOwn(request.url())) this.note(request)
    })
    context.on('requestfailed', (request) => {
      if (!this.isOwn(request.url()))
        this.failures.set(request.url(), request.failure()?.errorText ?? '')
    })
  }

  private note(request: import('@playwright/test').Request) {
    if (this.asked.has(request.url())) return
    let from: string
    try {
      from = request.serviceWorker()?.url() ?? request.frame().url()
    } catch {
      from = 'worker'
    }
    this.asked.set(request.url(), { url: request.url(), type: request.resourceType(), from })
  }

  /** everything seen so far, each URL once */
  seen(): Seen[] {
    const out: Seen[] = [...this.sockets]
    for (const [url, entry] of this.asked) {
      const failure = this.failures.get(url)
      const outcome = this.sent.has(url)
        ? 'sent'
        : /csp|blocked_by_response|blocked_by_client|ERR_BLOCKED/i.test(failure ?? '')
          ? 'refused'
          : 'other'
      out.push({ ...entry, outcome, ...(failure ? { failure } : {}) })
    }
    return out
  }
}

let recorder: Recorder

test.beforeEach(async ({ context, page, baseURL }) => {
  test.setTimeout(420_000)
  recorder = new Recorder(ownOrigins(baseURL!))
  await recorder.attach(context)
  await fallbackFileApis(page)
  // a control a step looks for may not exist in this editor: that step fails, not the run
  page.setDefaultTimeout(20_000)
})

// a test that timed out still says what it saw
test.afterEach(async () => {
  const testInfo = test.info()
  if (testInfo.status !== 'passed' && !testInfo.annotations.some((a) => a.type === 'steps'))
    await report(testInfo, { run: `ended ${testInfo.status}` })
})

/** Writes what the case saw, for the audit's table; with GLADOFFICE_HOSTILE_REPORT a line per case. */
async function report(testInfo: TestInfo, steps: Record<string, string>, allowed?: RegExp) {
  const seen = recorder.seen()
  const line = { case: testInfo.title, steps, seen, allowed: allowed?.source }
  await writeFile(testInfo.outputPath('network.json'), JSON.stringify(line, null, 2))
  const summary = process.env.GLADOFFICE_HOSTILE_REPORT
  if (summary) await appendFile(summary, `${JSON.stringify(line)}\n`)
  testInfo.annotations.push({ type: 'steps', description: JSON.stringify(steps) })
  return seen.filter((s) => s.type === 'webrtc' || !allowed?.test(new URL(s.url).hostname))
}

// --------------------------------------------------------------- driving the app

const DIALOGS =
  '[role=dialog]:visible, [role=alertdialog]:visible, dialog[open]:visible, [data-pe-dialog]:visible'

/** the frame holding the active editor's File menu (the page itself for page editors) */
async function editorFrame(page: Page): Promise<Frame> {
  const deadline = Date.now() + 180_000
  while (Date.now() < deadline) {
    for (const frame of page.frames()) {
      const trigger = frame.locator(
        '.editor-panel:not([hidden]) .gladoffice-file-menu-trigger, body:not(:has(.editor-panel)) .gladoffice-file-menu-trigger',
      )
      if (
        await trigger
          .first()
          .isVisible()
          .catch(() => false)
      ) {
        await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute(
          'title',
          /Opening…/,
          { timeout: 120_000 },
        )
        await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
          timeout: 120_000,
        })
        return frame
      }
    }
    await page.waitForTimeout(250)
  }
  throw new Error('no editor with a File menu')
}

/** opens the File menu; clicks `name` (in `submenu` when given); false when it is not there */
async function menuItem(frame: Frame, name: RegExp, submenu?: RegExp): Promise<boolean> {
  const page = frame.page()
  await frame.locator('.gladoffice-file-menu-trigger').first().click()
  await page.waitForTimeout(400)
  if (submenu) {
    const parent = frame.getByRole('menuitem', { name: submenu })
    if (!(await parent.count())) {
      await page.keyboard.press('Escape')
      return false
    }
    await parent.first().click()
    await page.waitForTimeout(300)
  }
  const item = frame.getByRole('menuitem', { name })
  if (!(await item.count())) {
    await page.keyboard.press('Escape')
    return false
  }
  await item.first().click()
  return true
}

async function scroll(page: Page) {
  const box = await page.locator('.editor-panel:not([hidden])').boundingBox()
  if (!box) return
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 700)
    await page.waitForTimeout(300)
  }
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -700)
  await page.waitForTimeout(500)
}

/** Shows the document's properties (Document properties, Properties, Info) and closes them. */
async function properties(frame: Frame): Promise<string> {
  const page = frame.page()
  if (!(await menuItem(frame, /propert|^info/i))) return 'not offered'
  // the dialog is the editor frame's own or the shell's; `or` cannot join two frames
  const shown = () =>
    Promise.all(
      [frame.locator(DIALOGS), page.locator(DIALOGS)].map((l) => l.first().isVisible()),
    ).then((v) => v.some(Boolean))
  await expect.poll(shown, { timeout: 30_000 }).toBe(true)
  await page.waitForTimeout(1500)
  await page.keyboard.press('Escape')
  await expect.poll(shown, { timeout: 10_000 }).toBe(false)
  return 'shown'
}

async function download(page: Page, testInfo: TestInfo, start: () => Promise<unknown>) {
  const next = page.waitForEvent('download', { timeout: 180_000 })
  await start()
  const file = await next
  await file.saveAs(testInfo.outputPath(`exported-${file.suggestedFilename()}`))
  expect(await file.failure()).toBeNull()
  return file.suggestedFilename()
}

/** Save As, as PDF where the type chooser offers it, else in the file's own format */
async function saveAs(frame: Frame, testInfo: TestInfo): Promise<string> {
  const page = frame.page()
  const next = page.waitForEvent('download', { timeout: 180_000 })
  if (!(await menuItem(frame, /^Save As…/))) return 'no Save As'
  const chooser = page.locator('#save-format-dialog')
  const shown = await Promise.race([
    next.then(() => false),
    chooser.waitFor({ state: 'visible', timeout: 15_000 }).then(
      () => true,
      () => false,
    ),
  ])
  if (shown) {
    const types = await menuEntries(chooser)
    if (types.some((t) => t.value === 'pdf')) await pickMenu(chooser, 'pdf')
    await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  }
  const file = await next
  await file.saveAs(testInfo.outputPath(`exported-${file.suggestedFilename()}`))
  expect(await file.failure()).toBeNull()
  return `Save As ${file.suggestedFilename()}`
}

/** Export PDF where the File menu has it, else Save As */
async function exportOne(frame: Frame, testInfo: TestInfo): Promise<string> {
  const page = frame.page()
  await frame.locator('.gladoffice-file-menu-trigger').first().click()
  await page.waitForTimeout(400)
  const names = await frame.getByRole('menuitem').allInnerTexts()
  await page.keyboard.press('Escape')
  const pdf = names.map((n) => n.trim()).find((n) => /^Export (as )?PDF/.test(n))
  if (pdf) {
    const name = await download(page, testInfo, () =>
      menuItem(frame, new RegExp(`^${pdf.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)),
    )
    return `${pdf} ${name}`
  }
  return saveAs(frame, testInfo)
}

/** a design, deck or website: Export design › `format` */
async function exportDesign(frame: Frame, testInfo: TestInfo, format: 'PDF' | 'HTML') {
  const page = frame.page()
  if (!(await menuItem(frame, /^Export (design|video)/))) return 'no Export design'
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.locator(`button[title="Export as ${format}"]`).click()
  if (format === 'HTML') {
    const folder = dialog.getByRole('button', { name: 'Website folder (.zip)' })
    if (await folder.count()) await folder.click()
  }
  const name = await download(page, testInfo, () =>
    dialog.getByRole('button', { name: 'Export', exact: true }).click(),
  )
  return `Export design ${format} ${name}`
}

/** a step that may not apply to every editor: its outcome, never a thrown error */
async function step(
  steps: Record<string, string>,
  name: string,
  run: () => Promise<string | void>,
): Promise<void> {
  try {
    steps[name] = (await run()) || 'done'
  } catch (error) {
    // the first line and what the click waited for, or what covered its target
    // Playwright colours its messages
    const lines = String((error as Error).message)
      .split('\u001b')
      .map((part, i) => (i ? part.replace(/^\[\d+m/, '') : part))
      .join('')
      .split('\n')
    const why = lines.filter((l) => /waiting for (locator|getBy)|intercepts/.test(l)).slice(0, 2)
    steps[name] = `failed: ${[lines[0], ...why.map((l) => l.trim())].join(' | ')}`
  }
}

type Ctx = { page: Page; frame: Frame; testInfo: TestInfo }
type Case = {
  title: string
  file: () => HostileFile | Promise<HostileFile>
  /** references the opened document must still hold, on the page or in what it exports */
  arrives: string[]
  /** view switches; each returns what it did */
  views?: Record<string, (c: Ctx) => Promise<string | void>>
  exportWith?: (c: Ctx) => Promise<string>
  /** steps after the export (another editor, a presentation) */
  after?: Record<string, (c: Ctx) => Promise<string | void>>
  /** what the file's page still asks for and only the page's policy stops */
  refused?: string[]
}

const settle = (page: Page, ms = 3000) => page.waitForTimeout(ms)

/** the text of an exported file, the parts of a zip and the streams of a PDF unpacked */
function exportedText(file: Buffer): string {
  if (file.subarray(0, 2).toString() === 'PK')
    return Object.values(unzipSync(file))
      .map((part) => strFromU8(part))
      .join(' ')
  const text = file.toString('latin1')
  if (!text.startsWith('%PDF-')) return text
  const streams = [...text.matchAll(/stream\r?\n/g)].map((match) => {
    try {
      return inflateSync(file.subarray(match.index + match[0].length)).toString('latin1')
    } catch {
      return ''
    }
  })
  return [text, ...streams].join(' ')
}

/**
 * The names of the sentinel references that arrived: in the page and its frames, fields
 * included, and in the files the case exported. A copy of the source byte for byte proves
 * nothing.
 */
async function references(page: Page, testInfo: TestInfo, source: Buffer): Promise<string[]> {
  const files = (await readdir(testInfo.outputDir)).filter((name) => name.startsWith('exported-'))
  const exported = await Promise.all(
    files.map(async (name) => {
      const file = await readFile(testInfo.outputPath(name))
      return file.equals(source) ? '' : exportedText(file)
    }),
  )
  const texts = await Promise.all(
    page.frames().map((frame) =>
      frame
        .evaluate(() => {
          const fields = document.querySelectorAll<HTMLInputElement>('input, textarea')
          const data = [...document.querySelectorAll('iframe')].map((f) => f.srcdoc)
          return [document.documentElement.outerHTML, ...[...fields].map((f) => f.value), ...data]
            .join(' ')
            .replaceAll('%2F', '/')
        })
        .catch(() => ''),
    ),
  )
  const names = [...texts, ...exported]
    .join(' ')
    .matchAll(/\bext-[\w-]+\.(?:invalid|example\.net)\/([\w.-]+(?:\/[\w.-]+)*)/g)
  return [...new Set([...names].map(([, name]) => name!))].sort()
}

async function auditFile(page: Page, testInfo: TestInfo, c: Case) {
  const steps: Record<string, string> = {}
  await page.goto('/')
  const file = await c.file()
  const path = testInfo.outputPath(file.name)
  await writeFile(path, file.bytes)
  await openFile(page, path)
  let frame = await editorFrame(page)
  steps.open = `opened in ${await page
    .locator('.editor-panel:not([hidden]) [data-editor-kind]')
    .first()
    .getAttribute('data-editor-kind')
    .catch(() => '?')}`
  await settle(page)
  // a notice on open (an XFA form, a conversion report) is read and closed
  const notice = [frame.locator(DIALOGS), page.locator(DIALOGS)]
  for (const dialog of notice)
    if (await dialog.first().isVisible()) {
      steps.notice = (await dialog.first().innerText()).replace(/\s+/g, ' ').slice(0, 120)
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0, { timeout: 10_000 })
    }
  await step(steps, 'scroll', () => scroll(page))
  for (const [name, run] of Object.entries(c.views ?? {})) {
    await step(steps, name, () => run({ page, frame, testInfo }))
    await settle(page, 1500)
  }
  const arrived = await references(page, testInfo, file.bytes)
  await step(steps, 'properties', () => properties(frame))
  await step(steps, 'export', () =>
    (c.exportWith ?? ((x: Ctx) => exportOne(x.frame, x.testInfo)))({ page, frame, testInfo }),
  )
  for (const [name, run] of Object.entries(c.after ?? {})) {
    frame = await editorFrame(page).catch(() => frame)
    await step(steps, name, () => run({ page, frame, testInfo }))
    await settle(page, 1500)
  }
  await settle(page, 5000)
  arrived.push(...(await references(page, testInfo, file.bytes)))
  steps.references = [...new Set(arrived)].sort().join(' ')
  // a reader that drops what it does not know would pass as clean
  expect
    .soft(arrived, 'references that reached the document')
    .toEqual(expect.arrayContaining(c.arrives))
  return steps
}

/** every step ran or does not apply here; nothing reached another site */
async function expectClean(
  testInfo: TestInfo,
  steps: Record<string, string>,
  refused: string[] = [],
) {
  const seen = await report(testInfo, steps)
  for (const [name, outcome] of Object.entries(steps))
    expect.soft(outcome, `step ${name}`).not.toMatch(/^failed/)
  expect(
    seen
      .filter((s) => s.outcome !== 'refused' || !refused.includes(s.url))
      .map((s) => `${s.outcome} ${s.type} ${s.url} (from ${s.from})`),
    'requests to other sites',
  ).toEqual([])
}

// --------------------------------------------------------------- the editors' own views

const ribbonButton = (frame: Frame, tab: string, name: string) => async () => {
  const button = frame.locator('.ribbon-body').getByRole('button', { name, exact: true })
  // a click on the tab already open collapses the ribbon (Ribbon.svelte)
  if (!(await button.isVisible()))
    await frame.locator('.ribbon-tabs').getByRole('tab', { name: tab, exact: true }).click()
  await button.click()
}

const docsViews: Case['views'] = {
  'web layout': ({ frame }) => ribbonButton(frame, 'View', 'Web Layout')(),
  outline: ({ frame }) => ribbonButton(frame, 'View', 'Outline')(),
  'print layout': ({ frame }) => ribbonButton(frame, 'View', 'Print Layout')(),
  'original view': async ({ frame }) => {
    await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Review', exact: true }).click()
    await frame.locator('[data-command="review.revDisplay"]').click()
    await frame.locator('[data-command="review.ribbonRevDisplay"][data-value="original"]').click()
    await frame.page().waitForTimeout(1000)
    await frame.locator('[data-command="review.revDisplay"]').click()
    await frame.locator('[data-command="review.ribbonRevDisplay"][data-value="all"]').click()
  },
  'read mode': async ({ frame, page }) => {
    await ribbonButton(frame, 'View', 'Read Mode')()
    await page.waitForTimeout(1000)
    await page.keyboard.press('Escape')
  },
}

const slidesViews: Case['views'] = {
  notes: async ({ frame }) => {
    const notes = frame.locator('[data-notes-pane]')
    const show = notes.getByRole('button', { name: 'Show notes', exact: true })
    if (await show.isVisible().catch(() => false)) await show.click()
    await expect(frame.locator('[data-notes-resize]')).toBeVisible()
  },
  'outline view': async ({ frame }) => {
    // its name turns to Normal once the outline shows
    const outline = frame.locator('button:has([data-outline-toggle])')
    if (!(await outline.count())) return 'not offered'
    await outline.first().click()
    await frame.page().waitForTimeout(1000)
    await outline.first().click()
  },
  'every slide': async ({ frame, page }) => {
    const thumbs = frame.locator('[data-page-thumb]')
    const n = await thumbs.count()
    for (let i = 0; i < n; i++) {
      await thumbs.nth(i).click()
      await page.waitForTimeout(300)
    }
    return `${n} slides`
  },
}

/** Present (a deck's show, a website's exported pages in the app's frame), then Escape */
const present: NonNullable<Case['after']>[string] = async ({ frame, page }) => {
  const button = frame.getByRole('button', { name: 'Present', exact: true }).first()
  if (!(await button.count())) return 'not offered'
  await button.click()
  await page.waitForTimeout(4000)
  const site = frame.locator('[data-web-present="site"]')
  const shown = (await site.isVisible().catch(() => false)) ? 'website shown' : 'show started'
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1000)
  return shown
}

// --------------------------------------------------------------- the files

const cases: Case[] = [
  { title: 'DOCX', file: hostileDocx, arrives: ['hyperlink'], views: docsViews },
  {
    title: 'XLSX',
    file: hostileXlsx,
    // the grid is a canvas: the link dialog below shows what the cell holds
    arrives: [],
    views: {
      'hover the hyperlink': async ({ frame }) => {
        const grid = frame.locator('canvas[id^="univer-sheet-main-canvas"]')
        for (const x of [130, 160, 190]) await grid.hover({ position: { x, y: 30 } })
      },
      'the link of B1 in its dialog': async ({ frame, page }) => {
        const nameBox = frame.locator('#univer-container input').first()
        await nameBox.fill('B1')
        await nameBox.press('Enter')
        await expect(nameBox).toHaveValue('B1')
        await page.keyboard.press('ControlOrMeta+k')
        const address = frame.locator('.link-dialog input')
        await expect(address).toHaveValue(/\/hyperlink$/)
        await page.keyboard.press('Escape')
        await expect(address).toHaveCount(0)
      },
    },
  },
  {
    title: 'PPTX',
    file: hostilePptx,
    arrives: ['run-hyperlink', 'file-action.pptx'],
    views: slidesViews,
    exportWith: ({ frame, testInfo }) => exportDesign(frame, testInfo, 'PDF'),
    after: { present },
  },
  {
    title: 'HTML',
    file: () => ({ name: 'Hostile.html', bytes: Buffer.from(hostileHtml()), mime: 'text/html' }),
    arrives: ['img.png', 'css-background.png'],
  },
  {
    title: 'Markdown',
    file: () => ({
      name: 'Hostile.md',
      bytes: Buffer.from(hostileMarkdown()),
      mime: 'text/markdown',
    }),
    arrives: ['md-image.png', 'md-anchor'],
    after: {
      'edit as a document': async ({ page }) => {
        await page
          .locator('[data-editor-strip="markdown"]')
          .getByRole('button', { name: 'Edit as a document' })
          .click()
        // Docs refuses Markdown that holds raw HTML (markdown-files.ts): failing safe is the outcome
        const refused = page
          .locator('.editor-error', { hasText: 'Could not open Hostile.md' })
          .filter({ hasText: 'This document format could not be opened.' })
        const docs = await Promise.race([
          editorFrame(page),
          refused.waitFor({ timeout: 180_000 }).then(() => null),
        ])
        if (!docs) return 'refused by Docs (raw HTML)'
        await page.waitForTimeout(3000)
        await scroll(page)
        return `docs: ${await exportOne(docs, test.info())}`
      },
    },
  },
  {
    title: 'SVG',
    file: () => ({ name: 'Hostile.svg', bytes: Buffer.from(hostileSvg()), mime: 'image/svg+xml' }),
    arrives: ['image-href.png', 'anchor'],
  },
  { title: 'PDF', file: hostilePdf, arrives: ['uri-action'] },
  {
    title: 'EPUB',
    file: hostileEpub,
    // not the link: in WebKit the reader takes its address off the page (frame-relay.ts)
    arrives: ['chapter-img.png'],
    refused: [
      'http://ext-epub.invalid/chapter-font.woff',
      'http://ext-epub.invalid/chapter-img.png',
      'http://ext-epub.invalid/chapter-poster.png',
      'http://ext-epub.invalid/chapter-link.css',
      'https://ext-epub.example.net/chapter-srcset.png',
      'https://ext-epub.example.net/chapter-svg-image.png',
      'https://ext-epub.example.net/chapter-import.css',
    ],
    views: {
      'turn pages': async ({ page }) => {
        await expect
          .poll(async () => {
            const texts = await Promise.all(
              page.frames().map((f) =>
                f
                  .locator('h1')
                  .allTextContents()
                  .catch(() => []),
              ),
            )
            return texts.flat()
          })
          .toContain('Hostile chapter')
        for (let i = 0; i < 4; i++) {
          await page.keyboard.press('ArrowRight')
          await page.waitForTimeout(500)
        }
      },
    },
  },
  {
    title: 'AZW3',
    file: hostileAzw3,
    arrives: ['chapter-img.png'],
    refused: ['http://ext-azw3.invalid/chapter-img.png'],
  },
  { title: 'Email (.eml)', file: hostileEml, arrives: ['unsubscribe'] },
  { title: 'Notebook (.ipynb)', file: hostileIpynb, arrives: ['md-link'] },
  { title: 'Calendar (.ics)', file: hostileIcs, arrives: ['description-link'] },
  { title: 'vCard (.vcf)', file: hostileVcf, arrives: ['url'] },
  {
    title: '.glad design',
    file: () => hostileGlad('design'),
    // the reader empties a remote picture by rule (safe-image-src.ts); an embed keeps its address
    arrives: ['player', 'widgets.js'],
    exportWith: ({ frame, testInfo }) => exportDesign(frame, testInfo, 'PDF'),
    after: {
      present,
      'save a copy': ({ frame, testInfo }) => saveAs(frame, testInfo),
    },
  },
  {
    title: '.glad website',
    file: () => hostileGlad('site'),
    arrives: ['player', 'widgets.js', 'site-url'],
    exportWith: ({ frame, testInfo }) => exportDesign(frame, testInfo, 'HTML'),
    after: {
      'export PDF': ({ frame, testInfo }) => exportDesign(frame, testInfo, 'PDF'),
      'present (the exported site in the app frame)': present,
      'save a copy': ({ frame, testInfo }) => saveAs(frame, testInfo),
    },
  },
  {
    title: '.gladmusic',
    file: hostileGladmusic,
    arrives: ['title', 'author.png'],
    exportWith: async ({ frame, page, testInfo }) =>
      `PDF score ${await download(page, testInfo, () => menuItem(frame, /^PDF score/, /^Export$/))}`,
  },
  {
    title: 'MusicXML',
    file: hostileMusicXml,
    arrives: ['identification-source'],
    after: { 'save a copy': ({ frame, testInfo }) => saveAs(frame, testInfo) },
    exportWith: async ({ frame, page, testInfo }) =>
      `PDF score ${await download(page, testInfo, () => menuItem(frame, /^PDF score/, /^Export$/))}`,
  },
]

for (const c of cases)
  test(`${c.title}: a hostile file asks no other site for anything`, async ({ page }, testInfo) => {
    const steps = await auditFile(page, testInfo, c)
    await expectClean(testInfo, steps, c.refused)
  })

test('.glad with remote video and sound: the file is refused and asks no other site for anything', async ({
  page,
}, testInfo) => {
  const steps: Record<string, string> = {}
  await page.goto('/')
  const file = hostileGlad('design', true)
  const path = testInfo.outputPath(file.name)
  await writeFile(path, file.bytes)
  await openFile(page, path)
  // the reader refuses a design that plays from another site (glad-strict.ts); the refusal is
  // also the proof that it read the address
  const refusal = page.getByText(/plays from outside the file/).first()
  await expect(refusal).toBeVisible({ timeout: 60_000 })
  steps.open = `refused: ${(await refusal.innerText()).slice(0, 160)}`
  await settle(page, 5000)
  await expectClean(testInfo, steps)
})

test('.glad design in Recent files: its thumbnail is drawn without asking any other site', async ({
  page,
}, testInfo) => {
  // shell.md, Recent files › Design thumbnails: nothing is fetched to draw it
  const steps: Record<string, string> = {}
  await page.goto('/')
  const file = hostileGlad('design')
  const path = testInfo.outputPath(file.name)
  await writeFile(path, file.bytes)
  await openFile(page, path)
  const editor = await editorFrame(page)
  // the design holds its remote embeds when the thumbnail is drawn from it
  await expect(editor.getByText(`ext-${EMBED_CASE}.example.net`).first()).toBeVisible()
  await settle(page)
  steps.open = 'opened'
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  const thumbnail = page
    .locator('.recent-files li', { hasText: file.name })
    .locator('img.recent-thumbnail')
  await expect(thumbnail).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 60_000 })
  steps.thumbnail = 'drawn'
  await settle(page, 5000)
  await expectClean(testInfo, steps)
})

// --------------------------------------------------------------- the user's own consent

test(".glad website: an embed's Preview loads that embed and nothing else", async ({
  page,
}, testInfo) => {
  const steps: Record<string, string> = {}
  await page.goto('/')
  const file = hostileGlad('site')
  const path = testInfo.outputPath(file.name)
  await writeFile(path, file.bytes)
  await openFile(page, path)
  const frame = await editorFrame(page)
  await settle(page)
  const player = `https://ext-${EMBED_CASE}.example.net/player`
  const embed = frame.locator('.artboard-viewport [data-el-type="embed"]').first()
  await embed.click()
  await expect(embed.locator('[data-embed-preview]')).toBeVisible()
  expect(recorder.seen(), 'requests before the press').toEqual([])
  await embed.locator('[data-embed-preview]').click()
  steps.preview = 'pressed'
  // a site that does not opt in loads only as a credentialless frame (embed/preview.svelte.ts)
  const framed = await frame.evaluate(
    () => !window.crossOriginIsolated || 'credentialless' in HTMLIFrameElement.prototype,
  )
  // the embed's own request is seen: Preview worked, and the recorder catches what a frame asks
  if (framed)
    await expect
      .poll(() => recorder.seen().map((s) => `${s.outcome} ${s.url}`))
      .toContain(`sent ${player}`)
  // Firefox and WebKit say they cannot and offer the address, so the press sends nothing either
  else await expect(embed.locator('[data-embed-unsupported] a')).toHaveAttribute('href', player)
  await settle(page, 5000)
  const allowed = framed ? new RegExp(`^ext-${EMBED_CASE}\\.`) : undefined
  const seen = await report(testInfo, steps, allowed)
  expect(
    seen.map((s) => `${s.outcome} ${s.type} ${s.url}`),
    'requests besides the embed',
  ).toEqual([])
  if (framed) return
  // silence counts only where the recorder sees what a frame asks
  const probe = `https://ext-${EMBED_CASE}.example.net/probe`
  await frame.evaluate((src) => {
    document.body.append(Object.assign(document.createElement('iframe'), { src }))
  }, probe)
  await expect.poll(() => recorder.seen().map((s) => s.url)).toContain(probe)
})

// --------------------------------------------------------------- pasted HTML

async function pasteInto(page: Page, frame: Frame, html: string) {
  // Linux WebKit's clipboard drops HTML: the editor is handed the same event
  if (page.context().browser()!.browserType().name() === 'webkit')
    return frame.evaluate((html) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/html', html)
      clipboardData.setData('text/plain', 'Pasted before after')
      document.activeElement!.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
      )
    }, html)
  await allowClipboard(page.context())
  await page.bringToFront()
  await page.evaluate(
    (html) =>
      navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob(['Pasted before after'], { type: 'text/plain' }),
        }),
      ]),
    html,
  )
  await page.keyboard.press('ControlOrMeta+v')
}

const pastes: { title: string; card: string; target: string; exportWith: Case['exportWith'] }[] = [
  {
    title: 'Docs',
    card: '.create-card.docs',
    target: '.editor-scroll .tiptap',
    exportWith: ({ frame, testInfo }) => exportOne(frame, testInfo),
  },
  {
    title: 'Slides',
    card: '.create-card.slides',
    target: '[data-artboard-page]:not([data-page-thumb] *)',
    exportWith: ({ frame, testInfo }) => exportDesign(frame, testInfo, 'PDF'),
  },
  {
    title: 'Design',
    card: '.create-card.design',
    target: '[data-artboard-page]:not([data-page-thumb] *)',
    exportWith: ({ frame, testInfo }) => exportDesign(frame, testInfo, 'PDF'),
  },
]

for (const p of pastes)
  test(`pasting hostile HTML into ${p.title} asks no other site for anything`, async ({
    page,
  }, testInfo) => {
    const steps: Record<string, string> = {}
    await page.goto('/')
    await page.locator(p.card).first().click()
    const frame = await editorFrame(page)
    await settle(page)
    // a corner: an empty design's centre holds the Choose a template hint
    await frame
      .locator(p.target)
      .first()
      .click({ position: { x: 20, y: 20 } })
    await step(steps, 'paste', async () => {
      // the browser cleans what a page writes to the clipboard: the editor must still be given
      // the remote picture, or a clean run says nothing
      await frame.evaluate(() => {
        addEventListener(
          'paste',
          (event) => {
            document.documentElement.dataset.hostilePaste = String(
              event.clipboardData?.getData('text/html').includes('/paste-img.png'),
            )
          },
          { capture: true, once: true },
        )
      })
      await pasteInto(page, frame, hostilePasteHtml(`paste-${p.title.toLowerCase()}`))
      await expect(frame.locator('html')).toHaveAttribute('data-hostile-paste', 'true')
      // Design takes the table alone from mixed HTML
      await expect(frame.getByText(/Pasted before|^cell$/).first()).toBeAttached({
        timeout: 15_000,
      })
    })
    await settle(page)
    await step(steps, 'scroll', () => scroll(page))
    await step(steps, 'export', () => p.exportWith!({ page, frame, testInfo }))
    await settle(page, 5000)
    await expectClean(testInfo, steps)
  })
