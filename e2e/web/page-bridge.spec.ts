// SPDX-License-Identifier: Apache-2.0
// The page side of the browser bridge (docs/spec/browser-bridge.md, Page side). The
// extension's content script is simulated: an init script posts and reads hop D envelopes
// in the page, as the real one does from its isolated world.
import { expect, test, type Frame, type Page } from '@playwright/test'
import { configureProvider } from './agent-helpers'
import { editor } from './helpers'

type Msg = Record<string, unknown> & { type: string }
type Bridge = { received: Msg[]; send(msg: Record<string, unknown>): void }

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const bridge = {
      received: [] as unknown[],
      send: (msg: Record<string, unknown>) =>
        window.postMessage(
          { gladofficeBridge: 1, dir: 'to-page', msg: { v: 1, ...msg } },
          location.origin,
        ),
    }
    ;(window as unknown as { __bridge: typeof bridge }).__bridge = bridge
    addEventListener('message', (event) => {
      const data = event.data as { gladofficeBridge?: number; dir?: string; msg?: unknown }
      if (event.source !== window || event.origin !== location.origin) return
      if (data?.gladofficeBridge === 1 && data.dir === 'to-ext') bridge.received.push(data.msg)
    })
    bridge.send({ type: 'ext_ready' })
  })
})

const send = (page: Page, msg: Record<string, unknown>) =>
  page.evaluate((msg) => (window as unknown as { __bridge: Bridge }).__bridge.send(msg), msg)
const received = (page: Page) =>
  page.evaluate(() => (window as unknown as { __bridge: Bridge }).__bridge.received)
/** The page's answer with this type (and id). */
async function answer(page: Page, type: string, id?: string): Promise<Msg> {
  let found: Msg | undefined
  await expect
    .poll(async () => {
      found = (await received(page)).find(
        (msg) => msg.type === type && (id === undefined || msg.id === id),
      )
      return found !== undefined
    })
    .toBe(true)
  return found!
}
const hello = (name: string, id = 'h') => ({
  type: 'hello',
  id,
  session: 's1',
  client: { name, version: '1.0' },
})

test('an outside client edits a document through the page bridge', async ({ page }) => {
  await page.goto('/')
  await answer(page, 'page_ready')

  await send(page, hello('Test Harness'))
  const prompt = page.locator('#bridge-dialog')
  await expect(prompt).toBeVisible()
  await expect(prompt).toContainText('Test Harness wants to control GladOffice.')
  await prompt.getByRole('button', { name: 'Allow' }).click()
  const welcome = await answer(page, 'welcome', 'h')
  expect(welcome).toMatchObject({ session: 's1', app: { kind: 'web', controlVersion: 1 } })
  const status = page.locator('#bridge-status')
  await expect(status).toContainText('Outside AI connected: Test Harness')

  await send(page, { type: 'list_tools', id: 't', session: 's1' })
  const tools = (await answer(page, 'tools', 't')).tools as { name: string }[]
  expect(tools.map((tool) => tool.name)).toEqual(
    expect.arrayContaining(['document_new', 'tab_execute', 'document_mark_saved']),
  )

  await send(page, {
    type: 'call',
    id: 'c1',
    session: 's1',
    tool: 'document_new',
    input: { kind: 'code' },
  })
  const created = (await answer(page, 'result', 'c1')).reply as {
    ok: boolean
    value: { tabId: string }
  }
  expect(created.ok).toBe(true)
  // an AI looks at a document before it edits it (docs/spec/agent-rpc.md, Places)
  await send(page, {
    type: 'call',
    id: 'look',
    session: 's1',
    tool: 'tab_inspect',
    input: { tabId: created.value.tabId },
  })
  expect((await answer(page, 'result', 'look')).reply).toMatchObject({ ok: true })
  await send(page, {
    type: 'call',
    id: 'c2',
    session: 's1',
    tool: 'tab_execute',
    input: {
      tabId: created.value.tabId,
      tool: 'text_apply',
      input: { ops: [{ op: 'insert', line: 1, text: 'Written from outside' }] },
    },
  })
  expect((await answer(page, 'result', 'c2')).reply).toMatchObject({ ok: true })
  // a bridge caller's new document comes to the front
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('Written from outside')

  await status.getByRole('button', { name: 'Disconnect' }).click()
  expect(await answer(page, 'bye')).toMatchObject({ session: 's1', reason: 'disconnect' })
  await expect(status).toBeHidden()
  await send(page, { type: 'call', id: 'c3', session: 's1', tool: 'tabs_list', input: {} })
  expect((await answer(page, 'result', 'c3')).reply).toMatchObject({ ok: false, code: 'forbidden' })
})

test('a Docs block an outside client wrote shows at once with no AI provider set', async ({
  page,
}) => {
  await page.goto('/')
  await answer(page, 'page_ready')
  await send(page, hello('Test Harness'))
  await page.locator('#bridge-dialog').getByRole('button', { name: 'Allow' }).click()
  await answer(page, 'welcome', 'h')
  await send(page, {
    type: 'call',
    id: 'd1',
    session: 's1',
    tool: 'document_new',
    input: { kind: 'docs' },
  })
  const created = (await answer(page, 'result', 'd1')).reply as { value: { tabId: string } }
  await send(page, {
    type: 'call',
    id: 'look',
    session: 's1',
    tool: 'tab_inspect',
    input: { tabId: created.value.tabId },
  })
  expect((await answer(page, 'result', 'look')).reply).toMatchObject({ ok: true })
  await send(page, {
    type: 'call',
    id: 'd2',
    session: 's1',
    tool: 'tab_execute',
    input: {
      tabId: created.value.tabId,
      tool: 'insert_content',
      input: { html: '<h1>From outside</h1><p>Written by the harness.</p>' },
    },
  })
  expect((await answer(page, 'result', 'd2')).reply).toMatchObject({ ok: true })
  // the edited blocks carry the AI highlight class; the AI gate never hides document content
  const docs = await editor(page, 'docs')
  await expect(docs.locator('.ProseMirror h1.ai-changed')).toBeVisible()
  await expect(docs.locator('.ProseMirror p', { hasText: 'Written by the harness.' })).toBeVisible()
})

test('the page bridge ignores another origin and another frame', async ({ page }) => {
  await page.goto('/')
  await answer(page, 'page_ready')
  // a spy that sees every envelope reach the page, to prove the frames' did
  await page.evaluate(() => {
    const seen: string[] = []
    ;(window as unknown as { __seen: string[] }).__seen = seen
    addEventListener('message', (event) => {
      if ((event.data as { gladofficeBridge?: number })?.gladofficeBridge === 1)
        seen.push(event.origin)
    })
  })
  const frames: Frame[] = []
  for (const sandbox of [false, true]) {
    const handle = await page.evaluateHandle((sandbox) => {
      const frame = document.createElement('iframe')
      // a sandbox without allow-same-origin gives the frame an opaque origin
      if (sandbox) frame.setAttribute('sandbox', 'allow-scripts')
      frame.srcdoc = '<p>frame</p>'
      document.body.append(frame)
      return new Promise<HTMLIFrameElement>((resolve) => (frame.onload = () => resolve(frame)))
    }, sandbox)
    frames.push((await handle.asElement()!.contentFrame())!)
  }
  for (const [index, frame] of frames.entries())
    await frame.evaluate((index) => {
      parent.postMessage(
        {
          gladofficeBridge: 1,
          dir: 'to-page',
          msg: { v: 1, type: 'hello', id: `f${index}`, client: { name: 'Framed', version: '1' } },
        },
        '*',
      )
    }, index)
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen))
    .toEqual(expect.arrayContaining([new URL(page.url()).origin, 'null']))
  await page.waitForTimeout(500)
  await expect(page.locator('#bridge-dialog')).toBeHidden()
  expect((await received(page)).filter((msg) => msg.type !== 'page_ready')).toEqual([])

  // the page's own content script is still heard
  await send(page, hello('Test Harness'))
  await expect(page.locator('#bridge-dialog')).toBeVisible()
  await page.locator('#bridge-dialog').getByRole('button', { name: 'Deny' }).click()
  expect(await answer(page, 'denied', 'h')).toMatchObject({ reason: 'declined' })
  await expect(page.locator('#bridge-status')).toBeHidden()
})

test.describe('one AI at a time', () => {
  // the connection test's mock must not go through the service worker
  test.use({ serviceWorkers: 'block' })

  test("choosing this app's AI disconnects the outside client", async ({ page }) => {
    await page.goto('/')
    await answer(page, 'page_ready')
    // the init script's ext_ready went before the page listened; the real one comes at document_idle
    await send(page, { type: 'ext_ready' })
    await configureProvider(page)
    // this app's AI is in use: refused without asking
    await send(page, hello('Test Harness'))
    expect(await answer(page, 'denied', 'h')).toMatchObject({ reason: 'in-app-ai' })
    await expect(page.locator('#bridge-dialog')).toBeHidden()

    await page.locator('#ai-button').click()
    await page.locator('#agent-dock-key-tab').click()
    const choice = page.locator('.agent-dock-ai-in-use')
    await choice.getByRole('radio', { name: 'Outside AI' }).check()
    await expect(page.locator('#agent-dock-assistant-tab')).toHaveCount(0)
    await send(page, hello('Test Harness', 'h2'))
    await page.locator('#bridge-dialog').getByRole('button', { name: 'Allow' }).click()
    await answer(page, 'welcome', 'h2')

    await choice.getByRole('radio', { name: "This app's AI" }).check()
    expect(await answer(page, 'bye')).toMatchObject({ session: 's1', reason: 'in-app-ai' })
    await expect(page.locator('#bridge-status')).toBeHidden()
    await expect(page.locator('#agent-dock-assistant-tab')).toBeVisible()
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the page bridge prompt and indicator fit a phone', async ({ page }) => {
    await page.goto('/')
    await answer(page, 'page_ready')
    await send(page, hello('A harness with a rather long name'))
    const prompt = page.locator('#bridge-dialog')
    for (const name of ['Deny', 'Allow'])
      await expect(prompt.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
    await prompt.getByRole('button', { name: 'Allow' }).click()
    const status = page.locator('#bridge-status')
    await expect(status.getByRole('status')).toHaveText(
      'Outside AI connected: A harness with a rather long name',
    )
    const disconnect = status.getByRole('button', { name: 'Disconnect' })
    await expect(disconnect).toBeInViewport({ ratio: 1 })
    await expect(page.locator('#bar-menu-button')).toBeInViewport({ ratio: 1 })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1)
    await disconnect.click()
    await expect(status).toBeHidden()
  })
})
