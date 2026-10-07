// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, dropFile } from './helpers'

test('loaded shell and editor reopen offline; service worker stores only build assets', async ({
  page,
  context,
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
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'What will you make today?' })).toBeVisible()
  await page
    .getByRole('button')
    .filter({ has: page.locator('.recent-file-name', { hasText: 'offline.md' }) })
    .click()
  const offline = await editor(page, 'markdown')
  await expect(offline.locator('.tiptap').first()).toContainText('Offline document')
  await expect(page.locator('#connection')).toHaveText('Offline')
})
