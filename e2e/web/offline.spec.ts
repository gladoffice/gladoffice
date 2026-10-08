// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, dropFile } from './helpers'

// Playwright's WebKit fails every navigation while context.setOffline(true) is
// active, even one a service worker answers without touching the network (a
// bare page reproduces it). Run the online half there, then stop explicitly.
function webkitCannotEmulateOffline(browserName: string): boolean {
  if (browserName !== 'webkit') return false
  test.info().annotations.push({
    type: 'limitation',
    description: 'Offline navigation is not emulable in Playwright WebKit; offline half not run.',
  })
  return true
}

test('loaded shell and editor reopen offline; service worker stores only build assets', async ({
  page,
  context,
  browserName,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        }),
      )
  })
  await dropFile(
    page,
    'offline.md',
    Buffer.from('# Offline document\n\nKept in this browser.\n'),
    'text/markdown',
  )
  const frame = await editor(page, 'markdown')
  await expect(frame.locator('.tiptap').first()).toContainText('Offline document')
  // Wait for the real local recovery/session write, not a timing approximation.
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const names = await caches.keys()
        const keys = (
          await Promise.all(
            names.map(async (name) =>
              (await (await caches.open(name)).keys()).map((request) => request.url),
            ),
          )
        ).flat()
        return keys.some((url) => url.includes('editor') && url.endsWith('.js'))
      }),
    )
    .toBe(true)
  const cached = await page.evaluate(async () => {
    const names = await caches.keys()
    return (
      await Promise.all(
        names.map(async (name) =>
          (await (await caches.open(name)).keys()).map((request) => request.url),
        ),
      )
    ).flat()
  })
  expect(
    cached.every(
      (url) => new URL(url).origin === new URL(page.url()).origin && !new URL(url).search,
    ),
  ).toBe(true)
  expect(cached.some((url) => url.endsWith('offline.md'))).toBe(false)
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  if (webkitCannotEmulateOffline(browserName)) return
  await context.setOffline(true)
  await page.reload()
  if (browserName === 'chromium') {
    // Chromium's network emulation does not carry navigator.onLine into a
    // document created while offline (a bare page shows the same). Re-apply it
    // so the shell's offline indicator is checked against a real offline state.
    await context.setOffline(false)
    await context.setOffline(true)
  }
  await expect(page.getByRole('heading', { name: 'What will you make today?' })).toBeVisible()
  await page
    .getByRole('button')
    .filter({ has: page.locator('.recent-file-name', { hasText: 'offline.md' }) })
    .click()
  const offline = await editor(page, 'markdown')
  await expect(offline.locator('.tiptap').first()).toContainText('Offline document')
  await expect(page.locator('#connection')).toHaveText('Offline')
})

test('an editor prefetched on Home can be opened for the first time offline', async ({
  page,
  context,
  browserName,
}) => {
  await fallbackFileApis(page)
  const completed = new Set<string>()
  context.on('requestfinished', (request) => completed.add(request.url()))
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        }),
      )
  })
  await page.getByRole('button', { name: 'New Markdown', exact: true }).hover()
  const required = await page.evaluate(async () => {
    const manifest = (await (await fetch('editor-preload.json')).json()) as {
      editors: { markdown: string[] }
    }
    return manifest.editors.markdown.map((path) => new URL(path, document.baseURI).href)
  })
  await expect
    .poll(() => required.every((url) => completed.has(url)), { timeout: 60_000 })
    .toBe(true)
  // Reading cached editor.html does not execute its script. The bootstrap must
  // already be in the shell cache, before any editor frame has ever existed.
  const bootstrapCached = await page.evaluate(async () => {
    const response = await caches.match(new URL('editor.html', document.baseURI).href, {
      ignoreVary: true,
    })
    if (!response) return false
    const html = new DOMParser().parseFromString(await response.text(), 'text/html')
    const source = html
      .querySelector<HTMLScriptElement>('script[type="module"][src]')
      ?.getAttribute('src')
    return (
      !!source &&
      !!(await caches.match(new URL(source, document.baseURI).href, { ignoreVary: true }))
    )
  })
  expect(bootstrapCached).toBe(true)
  await expect(page.locator('iframe')).toHaveCount(0)
  if (webkitCannotEmulateOffline(browserName)) return
  await context.setOffline(true)
  await page.getByRole('button', { name: 'New Markdown', exact: true }).click()
  const offline = await editor(page, 'markdown')
  const text = offline.locator('.tiptap').first()
  await text.click()
  await page.keyboard.type('First open works offline')
  await expect(text).toContainText('First open works offline')
})

for (const item of [
  { kind: 'docs' as const, action: 'New Doc', ready: '.tiptap' },
  { kind: 'sheets' as const, action: 'New Sheet', ready: '#univer-container canvas' },
  { kind: 'slides' as const, action: 'New Slides', ready: '.stage-wrap .konvajs-content canvas' },
  { kind: 'html' as const, action: 'New HTML', ready: '.cm-content, iframe' },
]) {
  test(`${item.kind}: prefetched on Home, then created for the first time offline`, async ({
    page,
    context,
    browserName,
  }) => {
    await fallbackFileApis(page)
    const completed = new Set<string>()
    context.on('requestfinished', (request) => completed.add(request.url()))
    await page.goto('/')
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
      if (!navigator.serviceWorker.controller)
        await new Promise<void>((resolve) =>
          navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
            once: true,
          }),
        )
    })
    await page.getByRole('button', { name: item.action, exact: true }).hover()
    // Firefox's rel=prefetch fills the HTTP cache rather than Cache Storage;
    // both serve immutable assets offline, so wait for the fetches themselves.
    const required = await page.evaluate(async (kind) => {
      const manifest = (await (await fetch('editor-preload.json')).json()) as {
        editors: Record<string, string[]>
      }
      return manifest.editors[kind].map((path) => new URL(path, document.baseURI).href)
    }, item.kind)
    await expect
      .poll(() => required.every((url) => completed.has(url)), { timeout: 60_000 })
      .toBe(true)
    await expect(page.locator('iframe')).toHaveCount(0)
    if (webkitCannotEmulateOffline(browserName)) return
    await context.setOffline(true)
    await page.getByRole('button', { name: item.action, exact: true }).click()
    const frame = await editor(page, item.kind)
    await expect(frame.locator(item.ready).first()).toBeVisible()
    await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
  })
}
