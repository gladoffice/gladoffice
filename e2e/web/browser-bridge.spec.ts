// SPDX-License-Identifier: Apache-2.0
// The browser bridge through the real extension (docs/spec/browser-bridge.md): Chromium
// loads the unpacked development build, and a fake native host (fixtures/
// fake-bridge-host.mjs, registered in the profile's NativeMessagingHosts folder, where
// Chromium looks on Linux and macOS) relays the native port to this test over TCP.
import {
  CHROME_DEV_EXTENSION_ID,
  CHUNK_THRESHOLD_BYTES,
  NATIVE_HOST_NAME,
  chromeAllowedOrigins,
  chunkMessage,
  createLineDecoder,
  createReassembler,
  encodeLine,
  message,
  type BridgeMessage,
  type Unversioned,
} from '@gladoffice/bridge-protocol'
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test'
import { execFile, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { editor, repoRoot } from './helpers'

test.skip(
  ({ browserName }) => browserName !== 'chromium' || process.platform === 'win32',
  'Chromium loads unpacked extensions; Windows registers native hosts in the registry',
)

const POPUP = `chrome-extension://${CHROME_DEV_EXTENSION_ID}/popup.html`

/** The test's end of the fake native host: NDJSON over one TCP connection, chunked. */
class FakeRelay {
  readonly server: Server
  private socket: Socket | undefined
  private inbox: BridgeMessage[] = []
  private wake: (() => void) | undefined
  connections = 0
  constructor() {
    this.server = createServer((socket) => {
      this.connections++
      this.socket = socket
      const reassembler = createReassembler()
      const decoder = createLineDecoder((result) => {
        if (!result.ok) throw new Error(`the extension sent a bad message: ${result.message}`)
        const whole = reassembler.push(result.message)
        if (whole && !whole.ok) throw new Error(`bad chunks: ${whole.message}`)
        if (whole) this.inbox.push(whole.message)
        this.wake?.()
      })
      socket.on('data', (data) => decoder.push(data))
      socket.on('close', () => {
        if (this.socket === socket) this.socket = undefined
        this.wake?.()
      })
    })
  }
  async listen(): Promise<number> {
    await new Promise<void>((done) => this.server.listen(0, '127.0.0.1', done))
    const address = this.server.address()
    if (!address || typeof address === 'string') throw new Error('no port')
    return address.port
  }
  get connected() {
    return !!this.socket
  }
  send(fields: Unversioned) {
    if (!this.socket) throw new Error('the extension is not connected')
    for (const part of chunkMessage(message(fields))) this.socket.write(encodeLine(part))
  }
  /** The next message the extension sends that matches. */
  async next<M extends BridgeMessage>(
    match: (m: BridgeMessage) => m is M,
    timeout = 15_000,
  ): Promise<M> {
    const end = Date.now() + timeout
    for (;;) {
      const at = this.inbox.findIndex(match)
      if (at >= 0) return this.inbox.splice(at, 1)[0] as M
      const left = end - Date.now()
      if (left <= 0) throw new Error(`no matching message; got ${JSON.stringify(this.inbox)}`)
      await new Promise<void>((done) => {
        const timer = setTimeout(done, Math.min(left, 250))
        this.wake = () => {
          clearTimeout(timer)
          done()
        }
      })
    }
  }
  /** Ask `pages` until the extension lists `count` of them (or the time is up). */
  async pages(count: number, timeout = 15_000) {
    const end = Date.now() + timeout
    for (let n = 0; ; n++) {
      if (this.connected) {
        this.send({ type: 'pages', id: `pages-${n}`, session: 'probe' })
        const answer = await this.next(
          (m): m is BridgeMessage & { type: 'pages' } =>
            m.type === 'pages' && m.id === `pages-${n}`,
        )
        if ((answer.pages ?? []).length === count || Date.now() > end) return answer.pages ?? []
      } else if (Date.now() > end) return []
      await new Promise((done) => setTimeout(done, 250))
    }
  }
  close() {
    this.socket?.destroy()
    this.server.close()
  }
}

const of =
  <T extends BridgeMessage['type']>(type: T, session?: string) =>
  (m: BridgeMessage): m is Extract<BridgeMessage, { type: T }> =>
    m.type === type && (session === undefined || m.session === session)

let root: string
let extension: string

test.beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'gladoffice-bridge-e2e-'))
  const out = join(root, 'build')
  execFileSync('bun', ['apps/extension/scripts/build.ts', '--out', out], {
    cwd: repoRoot,
    stdio: 'pipe',
  })
  extension = join(out, 'dev-chrome')
})
// Playwright runs afterAll even when the skip above kept beforeAll from running.
test.afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true })
})

/**
 * A Chromium profile with the development extension and, given one, a native host: the
 * fake host relaying to a port of this test, or a shell line that starts another one.
 */
async function launch(name: string, host?: number | { exec: string }): Promise<BrowserContext> {
  const profile = join(root, name)
  if (host !== undefined) {
    const hosts = join(profile, 'NativeMessagingHosts')
    mkdirSync(hosts, { recursive: true })
    const launcher = join(root, `${name}-host.sh`)
    const fake = resolve(repoRoot, 'e2e/web/fixtures/fake-bridge-host.mjs')
    const line =
      typeof host === 'number' ? `exec "${process.execPath}" "${fake}" ${host} "$@"` : host.exec
    writeFileSync(launcher, `#!/bin/sh\n${line}\n`, { mode: 0o755 })
    writeFileSync(
      join(hosts, `${NATIVE_HOST_NAME}.json`),
      JSON.stringify({
        name: NATIVE_HOST_NAME,
        description: 'GladOffice bridge test host',
        path: launcher,
        type: 'stdio',
        allowed_origins: chromeAllowedOrigins(),
      }),
    )
  }
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  })
  if (!context.serviceWorkers().length) await context.waitForEvent('serviceworker')
  return context
}

/** A page on the GladOffice origin that speaks hop D the way the page bridge does. */
const STUB = `<!doctype html><title>Bridge stub</title><script>
const post = (msg) => window.postMessage({ gladofficeBridge: 1, dir: 'to-ext', msg }, location.origin)
window.addEventListener('message', (event) => {
  const data = event.data
  if (event.source !== window || !data || data.gladofficeBridge !== 1 || data.dir !== 'to-page') return
  const m = data.msg
  const session = m.session
  if (m.type === 'ext_ready') post({ v: 1, type: 'page_ready' })
  if (m.type === 'hello')
    post({ v: 1, type: 'welcome', id: m.id, session, app: { kind: 'web', version: '0', controlVersion: 1 } })
  if (m.type === 'call')
    post({ v: 1, type: 'result', id: m.id, session, reply: { ok: true, value: { tool: m.tool, input: m.input, pageId: m.pageId } } })
})
post({ v: 1, type: 'page_ready' })
</script>`

async function openStub(context: BrowserContext, baseURL: string): Promise<Page> {
  const url = new URL('/bridge-stub.html', baseURL).href
  await context.route(url, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: STUB }),
  )
  const page = await context.newPage()
  await page.goto(url)
  return page
}

test('the extension relays a page and a fake relay, with chunks both ways', async ({ baseURL }) => {
  const relay = new FakeRelay()
  const context = await launch('relay', await relay.listen())
  try {
    const page = await openStub(context, baseURL!)
    const pages = await relay.pages(1)
    expect(pages).toEqual([{ pageId: expect.any(String), title: 'Bridge stub', focused: true }])
    const pageId = pages[0]!.pageId

    relay.send({ type: 'hello', id: 'h', session: 's1', client: { name: 'Test', version: '1' } })
    expect(await relay.next(of('welcome', 's1'))).toMatchObject({ id: 'h', pageId })

    // a file over the 1 MB native limit crosses hop C as chunks, both ways
    const bytesBase64 = 'QUJD'.repeat(CHUNK_THRESHOLD_BYTES)
    relay.send({
      type: 'call',
      id: 'c1',
      session: 's1',
      tool: 'file_open',
      input: { name: 'big.docx', bytesBase64 },
    })
    const result = await relay.next(of('result', 's1'))
    expect(result.reply).toEqual({
      ok: true,
      value: { tool: 'file_open', input: { name: 'big.docx', bytesBase64 }, pageId },
    })

    // the popup lists the tab
    const popup = await context.newPage()
    await popup.goto(POPUP)
    await expect(popup.locator('body')).toHaveAttribute('data-host', 'connected')
    await expect(popup.locator('#pages li')).toHaveText([/Bridge stub/])
    await popup.close()

    // closing the tab ends the session
    await page.close()
    expect(await relay.next(of('bye', 's1'))).toMatchObject({ reason: 'page-closed' })
  } finally {
    await context.close()
    relay.close()
  }
})

test('the popup shows how to install a missing connector', async ({ baseURL }) => {
  const context = await launch('missing')
  try {
    await openStub(context, baseURL!)
    const popup = await context.newPage()
    await popup.goto(POPUP)
    await expect(popup.locator('body')).toHaveAttribute('data-host', 'missing')
    await expect(popup.locator('#install')).toBeVisible()
    await expect(popup.locator('#command')).toHaveText('npx gladoffice setup')
    const download = popup.locator('#download')
    await expect(download).toBeVisible()
    await expect(download).toHaveAttribute('href', 'https://gladoffice.com/connector')
    await expect(download).toHaveAttribute('target', '_blank')
    await expect(download).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(popup.locator('#pages li')).toHaveText([/Bridge stub/])
  } finally {
    await context.close()
  }
})

test('an outside client edits a document through the extension and a fake relay', async ({
  baseURL,
}) => {
  const relay = new FakeRelay()
  const context = await launch('app', await relay.listen())
  try {
    const page = await context.newPage()
    await page.goto(baseURL!)
    const pages = await relay.pages(1, 20_000)
    expect(pages).toHaveLength(1)
    const pageId = pages[0]!.pageId

    relay.send({ type: 'hello', id: 'h', session: 's1', client: { name: 'Test AI', version: '1' } })
    const prompt = page.locator('#bridge-dialog')
    await expect(prompt).toContainText('Test AI wants to control GladOffice.')
    await prompt.getByRole('button', { name: 'Allow' }).click()
    expect(await relay.next(of('welcome', 's1'))).toMatchObject({ id: 'h', pageId })
    const status = page.locator('#bridge-status')
    await expect(status).toContainText('Outside AI connected: Test AI')

    relay.send({ type: 'list_tools', id: 'l', session: 's1' })
    const tools = await relay.next(of('tools', 's1'))
    expect(tools.tools.map((tool) => tool.name)).toContain('document_new')

    relay.send({
      type: 'call',
      id: 'c1',
      session: 's1',
      tool: 'document_new',
      input: { kind: 'docs' },
    })
    const created = await relay.next(of('result', 's1'), 60_000)
    expect(created.reply).toMatchObject({ ok: true, value: { kind: 'docs' } })
    const { tabId } = (created.reply as unknown as { value: { tabId: string } }).value

    relay.send({ type: 'call', id: 'c2', session: 's1', tool: 'tabs_list', input: {} })
    const listed = await relay.next(of('result', 's1'))
    expect(listed.reply).toMatchObject({ ok: true })
    const tabs = (listed.reply as unknown as { value: { tabs: { id: string; kind: string }[] } })
      .value.tabs
    expect(tabs).toContainEqual(expect.objectContaining({ id: tabId, kind: 'docs' }))

    // the client leaves: the indicator goes, and a later call is refused
    relay.send({ type: 'bye', session: 's1', reason: 'disconnect' })
    await expect(status).toBeHidden()
    relay.send({ type: 'call', id: 'c3', session: 's1', tool: 'tabs_list', input: {} })
    expect((await relay.next(of('result', 's1'))).reply).toMatchObject({
      ok: false,
      code: 'forbidden',
    })
  } finally {
    await context.close()
    relay.close()
  }
})

test('the real CLI works in the page through the real relay and the extension', async ({
  baseURL,
}) => {
  test.setTimeout(240_000)
  const cli = resolve(repoRoot, 'packages/cli/bin/gladoffice')
  // the launcher builds the bundle from the checkout when it is missing or stale
  execFileSync(process.execPath, [cli, '--version'], { stdio: 'pipe' })
  // the relay's endpoint directory, apart from the user's own
  const xdg = mkdtempSync(join(root, 'xdg-'))
  const env = { ...process.env, XDG_RUNTIME_DIR: xdg }
  const live = (...args: string[]) =>
    new Promise<Record<string, unknown>>((done, fail) =>
      execFile(process.execPath, [cli, 'live', ...args], { env }, (error, stdout, stderr) =>
        error
          ? fail(new Error(`live ${args[0]}: ${stderr || error.message}`))
          : done(JSON.parse(stdout) as Record<string, unknown>),
      ),
    )
  const context = await launch('cli', {
    exec: `XDG_RUNTIME_DIR="${xdg}" exec "${process.execPath}" "${cli}" bridge-host "$@"`,
  })
  try {
    const page = await context.newPage()
    await page.goto(baseURL!)
    // the browser starts the relay once the page is up; status asks the user nothing
    type Status = { endpoints: { kind: string; pages?: { pageId: string }[] }[] }
    await expect
      .poll(async () => ((await live('status')) as Status).endpoints[0]?.pages?.length ?? 0, {
        timeout: 30_000,
      })
      .toBe(1)
    expect(((await live('status')) as Status).endpoints[0]!.kind).toBe('web')

    const created = live('call', 'document_new', '{"kind":"code"}')
    const prompt = page.locator('#bridge-dialog')
    await expect(prompt).toContainText('gladoffice CLI wants to control GladOffice.')
    await prompt.getByRole('button', { name: 'Allow' }).click()
    const { tabId } = (await created) as { tabId: string }
    expect(tabId).toEqual(expect.any(String))

    // a new connection of an allowed client: no prompt this time
    await live(
      'run',
      tabId,
      'text_apply',
      '{"ops":[{"op":"insert","line":1,"text":"From the CLI"}]}',
    )
    const code = await editor(page, 'code')
    await expect(code.locator('.cm-content')).toContainText('From the CLI')
    const tabs = (await live('tabs')) as { tabs: { id: string; dirty: boolean }[] }
    expect(tabs.tabs).toContainEqual(expect.objectContaining({ id: tabId, dirty: true }))
    // each command was one connection: the indicator goes when it ends
    await expect(page.locator('#bridge-status')).toBeHidden()
  } finally {
    await context.close()
  }
})
