// SPDX-License-Identifier: Apache-2.0
// AI in the viewers (docs/spec/viewers.md, AI): the shared dock is hidden until a provider
// is configured, and an outside client reads a viewer's file over the browser bridge.
import { expect, test, type Page } from '@playwright/test'
import { configureProvider } from './agent-helpers'
import { dropFile, editor, fallbackFileApis } from './helpers'

const email = [
  'From: Ann <ann@example.com>',
  'To: Bob <bob@example.com>',
  'Subject: Quarterly numbers',
  'Date: Tue, 10 Nov 2026 09:30:00 +0100',
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset="utf-8"',
  '',
  'Hello Bob, the numbers are in.',
  '',
].join('\r\n')

async function openEmail(page: Page) {
  await page.goto('/')
  await dropFile(page, 'numbers.eml', Buffer.from(email), 'message/rfc822')
  const root = await editor(page, 'email')
  await expect(root).toContainText('Quarterly numbers')
  return root
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('the dock is hidden in a viewer until AI is configured', async ({ page }) => {
  await openEmail(page)
  await page.waitForTimeout(500)
  await expect(page.locator('#agent-dock-button')).toHaveCount(0)
  await expect(page.locator('#agent-dock')).toHaveCount(0)
  await configureProvider(page)
  await expect(page.locator('#agent-dock-button')).toBeVisible()
  await page.locator('#agent-dock-button').click()
  const dock = page.locator('#agent-dock')
  await expect(dock).toBeVisible()
  await expect(dock.getByRole('textbox', { name: 'Your message' })).toBeFocused()
})

type Msg = Record<string, unknown> & { type: string }
type Bridge = { received: Msg[]; send(msg: Record<string, unknown>): void }

test('a viewer answers viewer_read over the browser bridge', async ({ page }) => {
  // the extension's content script, simulated as in page-bridge.spec.ts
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
  const send = (msg: Record<string, unknown>) =>
    page.evaluate((m) => (window as unknown as { __bridge: Bridge }).__bridge.send(m), msg)
  async function answer(type: string, id: string): Promise<Msg> {
    let found: Msg | undefined
    await expect
      .poll(async () => {
        const received = await page.evaluate(
          () => (window as unknown as { __bridge: Bridge }).__bridge.received,
        )
        found = received.find((msg) => msg.type === type && msg.id === id)
        return found !== undefined
      })
      .toBe(true)
    return found!
  }

  await openEmail(page)
  await send({
    type: 'hello',
    id: 'h',
    session: 's1',
    client: { name: 'Test Harness', version: '1.0' },
  })
  await page.locator('#bridge-dialog').getByRole('button', { name: 'Allow' }).click()
  await answer('welcome', 'h')

  await send({ type: 'call', id: 'l', session: 's1', tool: 'tabs_list', input: {} })
  const listed = (await answer('result', 'l')).reply as {
    value: { tabs: { id: string; kind: string }[] }
  }
  const tab = listed.value.tabs.find((entry) => entry.kind === 'email')!
  expect(tab).toBeDefined()

  await send({
    type: 'call',
    id: 'r',
    session: 's1',
    tool: 'tab_execute',
    input: { tabId: tab.id, tool: 'viewer_read', input: { part: 'body' } },
  })
  const read = (await answer('result', 'r')).reply as { ok: boolean; value: { output: string } }
  expect(read.ok).toBe(true)
  expect(JSON.parse(read.value.output)).toMatchObject({
    part: 'body',
    text: 'Hello Bob, the numbers are in.',
  })
})
