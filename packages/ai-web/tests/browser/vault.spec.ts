// SPDX-License-Identifier: Apache-2.0
import { test, expect, type Page, type Frame } from '@playwright/test'
import type {} from './harness'

const fakeConfig = {
  provider: 'openai' as const,
  apiKey: 'gladoffice-test-not-a-real-key',
  model: 'fake-browser-model',
  remember: false,
  // passed its connection test: only a usable configuration sends (ai.md)
  verified: true,
}
/** what an editor frame holds instead of the key (docs/spec/ai.md, Keys stay in the shell) */
const frameConfig = { ...fakeConfig, apiKey: 'gladoffice-key-held-by-the-shell' }
async function frames(page: Page): Promise<[Frame, Frame]> {
  await page.goto('/')
  await expect
    .poll(() => page.frames().filter((frame) => /^editor-/.test(frame.name())).length)
    .toBe(2)
  const a = page.frame({ name: 'editor-a' })!
  const b = page.frame({ name: 'editor-b' })!
  await Promise.all([a, b].map((frame) => frame.waitForFunction(() => !!window.aiVaultHarness)))
  return [a, b]
}
async function interceptProviders(page: Page) {
  const calls: { authorization: string | undefined; body: unknown }[] = []
  const unexpected: string[] = []
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === 'http://127.0.0.1:4197') return route.continue()
    if (url.href === 'https://api.openai.com/v1/chat/completions' && request.method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        },
      })
    if (url.href === 'https://api.openai.com/v1/chat/completions' && request.method() === 'POST') {
      calls.push({ authorization: request.headers().authorization, body: request.postDataJSON() })
      return route.fulfill({
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({
          choices: [{ message: { content: 'Intercepted synthetic reply' }, finish_reason: 'stop' }],
        }),
      })
    }
    unexpected.push(request.url())
    return route.abort()
  })
  return { calls, unexpected }
}

test('same-origin editor frames share a memory-only key with unavailable IndexedDB', async ({
  page,
}) => {
  const network = await interceptProviders(page)
  const [a, b] = await frames(page)
  await page.evaluate(() => window.aiVaultHarness.denyStorage())
  await Promise.all(
    [a, b].map((frame) => frame.evaluate(() => window.aiVaultHarness.denyStorage())),
  )
  // the shell saves (its key tab); only the shell's own test verifies (ai.md, Keys stay in
  // the shell)
  const configured = await page.evaluate((config) => window.aiVaultHarness.set(config), fakeConfig)
  expect(configured.warning).toContain('previously saved key may remain')
  // key-free everywhere, the shell's own view included
  expect(configured.configuration).toEqual(frameConfig)
  expect(await b.evaluate(() => window.aiVaultHarness.get())).toEqual(frameConfig)
  // only the shell touches the remembered store
  expect(await b.evaluate(() => window.aiVaultHarness.storageAttempts())).toBe(0)
  expect(await a.evaluate(() => window.aiVaultHarness.storageAttempts())).toBe(0)
  expect(await page.evaluate(() => window.aiVaultHarness.storageAttempts())).toBe(1)
  for (const frame of [a, b])
    expect(await frame.evaluate(() => window.aiVaultHarness.chat())).toEqual({
      ok: true,
      content: 'Intercepted synthetic reply',
    })
  expect(network.calls).toHaveLength(2)
  expect(network.calls.map((call) => call.authorization)).toEqual([
    `Bearer ${fakeConfig.apiKey}`,
    `Bearer ${fakeConfig.apiKey}`,
  ])
  expect(JSON.stringify(network.calls.map((call) => call.body))).not.toContain(fakeConfig.apiKey)
  expect(network.unexpected).toEqual([])
})

test('an actual opaque HTML preview cannot access the parent memory vault or browser storage', async ({
  page,
}) => {
  const network = await interceptProviders(page)
  await frames(page)
  await page.evaluate((config) => window.aiVaultHarness.set(config), fakeConfig)
  await page.evaluate(() => window.aiVaultHarness.addOpaquePreview())
  const selector = 'iframe[name="opaque-preview"]'
  await expect(page.frameLocator(selector).locator('h1')).toHaveText('Untrusted preview')
  const preview = (await (await page.locator(selector).elementHandle())!.contentFrame())!
  const access = await preview.evaluate(() => {
    const attempt = (read: () => unknown) => {
      try {
        read()
        return 'accessible'
      } catch (error) {
        return (error as Error).name
      }
    }
    return {
      vault: attempt(() => (window.top as unknown as Record<string, unknown>).__gladofficeAiShell),
      parentDocument: attempt(() => window.parent.document),
      indexedDb: attempt(() => indexedDB.open('untrusted-preview')),
    }
  })
  expect(access).toEqual({
    vault: 'SecurityError',
    parentDocument: 'SecurityError',
    indexedDb: 'SecurityError',
  })
  expect(await page.evaluate(() => Object.hasOwn(window, 'stolen'))).toBe(false)
  expect(network.calls).toEqual([])
  expect(network.unexpected).toEqual([])
})

test('Forget revokes both editor frames even when a remembered key cannot be deleted', async ({
  page,
}) => {
  const network = await interceptProviders(page)
  const [a, b] = await frames(page)
  // the shell saves and forgets (its key tab): frames never write settings
  await page.evaluate(
    (config) => window.aiVaultHarness.set({ ...config, remember: true }),
    fakeConfig,
  )
  expect((await b.evaluate(() => window.aiVaultHarness.get()))?.apiKey).toBe(frameConfig.apiKey)
  await page.evaluate(() => window.aiVaultHarness.denyStorage())
  await Promise.all(
    [a, b].map((frame) => frame.evaluate(() => window.aiVaultHarness.denyStorage())),
  )
  const forgotten = await page.evaluate(() => window.aiVaultHarness.forget())
  expect(forgotten.warning).toContain('previously saved key may remain')
  for (const frame of [a, b]) {
    expect(await frame.evaluate(() => window.aiVaultHarness.get())).toBeNull()
    expect(await frame.evaluate(() => window.aiVaultHarness.get())).toBeNull()
    expect((await frame.evaluate(() => window.aiVaultHarness.chat())).ok).toBe(false)
  }
  expect(network.calls).toEqual([])
  expect(network.unexpected).toEqual([])
  // A separate, unpatched realm confirms the warning is truthful: persistent
  // deletion failed. These are synthetic test credentials in a disposable profile.
  const probe = await page.context().newPage()
  await probe.goto('/?frame=probe')
  expect(
    await probe.evaluate(
      () =>
        new Promise<boolean>((resolve, reject) => {
          const open = indexedDB.open('gladoffice-browser-v1')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const db = open.result
            const request = db
              .transaction('settings', 'readonly')
              .objectStore('settings')
              .get('gladoffice.ai.configuration')
            request.onsuccess = () => {
              resolve(request.result?.value?.remember === true)
              db.close()
            }
            request.onerror = () => {
              reject(request.error)
              db.close()
            }
          }
        }),
    ),
  ).toBe(true)
})

test('an editor frame cannot read the key: it is on no global and requests go through the shell', async ({
  page,
}) => {
  const network = await interceptProviders(page)
  const [a, b] = await frames(page)
  await page.evaluate((config) => window.aiVaultHarness.set(config), fakeConfig)
  for (const frame of [a, b]) {
    const found = await frame.evaluate(async (key) => {
      const top = window.top as unknown as Record<string, unknown>
      const hits: string[] = []
      for (const name of Object.getOwnPropertyNames(top)) {
        try {
          const value = top[name]
          const text =
            typeof value === 'string'
              ? value
              : value &&
                  typeof value === 'object' &&
                  Object.getPrototypeOf(value) === Object.prototype
                ? JSON.stringify(value)
                : ''
          if (text?.includes(key)) hits.push(name)
        } catch {
          /* not readable */
        }
      }
      const offered = top.__gladofficeAiShell as { configuration(): Promise<{ apiKey: string }> }
      return {
        hits,
        offered: (await offered.configuration()).apiKey,
        old: '__gladofficeAiSessionVault' in top,
      }
    }, fakeConfig.apiKey)
    expect(found).toEqual({ hits: [], offered: frameConfig.apiKey, old: false })
  }
  // the request a frame starts carries the key: the shell added it
  expect(await b.evaluate(() => window.aiVaultHarness.chat())).toEqual({
    ok: true,
    content: 'Intercepted synthetic reply',
  })
  expect(network.calls.map((call) => call.authorization)).toEqual([`Bearer ${fakeConfig.apiKey}`])
  expect(network.unexpected).toEqual([])
})
