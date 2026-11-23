// SPDX-License-Identifier: Apache-2.0
// The converter offline (docs/spec/architecture.md, Heavy files on use): the service
// worker keeps the files a conversion used, so a doc opens again with no connection. Runs
// only on a build made with GLADOFFICE_CONVERT_DIR, in Chromium (offline emulation).
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { closeActive, converterManifest, dropFile, fallbackFileApis, repoRoot } from './helpers'

test.setTimeout(240_000)
const SLOW = 200_000

async function serviceWorkerInControl(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        }),
      )
  })
}

/** Opens a doc and waits for its Docs tab to show its File menu. */
async function openDoc(page: Page, name: string, bytes: Buffer) {
  await dropFile(page, name, bytes, 'application/msword')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText(name)
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: SLOW,
  })
  await expect(
    page
      .frameLocator('iframe[data-editor-kind="docs"]')
      .last()
      .locator('.gladoffice-file-menu-trigger'),
  ).toBeVisible({ timeout: SLOW })
}

test('a doc opens offline after the converter was used once', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'offline emulation of the worker: Chromium')
  page.setDefaultTimeout(SLOW)
  await fallbackFileApis(page)
  await page.goto('/')
  const manifest = await converterManifest(page)
  test.skip(!manifest, 'built without GLADOFFICE_CONVERT_DIR')
  await serviceWorkerInControl(page)
  const doc = await readFile(
    resolve(repoRoot, 'packages/file-parse/tests/fixtures/legacy-sample.doc'),
  )
  await openDoc(page, 'First.doc', doc)
  // the worker kept every packed piece of the Writer module, and its frame
  const writer = new URL(manifest!.modules.writer!, page.url()).href
  await expect
    .poll(
      () =>
        page.evaluate(async (folder) => {
          const cache = await caches.open('gladoffice-convert')
          const urls = (await cache.keys()).map((request) => request.url)
          const { wasm, data } = await (await fetch(`${folder}parts.json`)).json()
          return [...wasm, ...data, 'runner.html', 'runner.js', 'soffice.js'].every((file) =>
            urls.includes(folder + file),
          )
        }, writer),
      { timeout: 60_000 },
    )
    .toBe(true)
  await closeActive(page)

  await context.setOffline(true)
  await page.reload()
  // Chromium applies the offline state to the worker only after a toggle
  await context.setOffline(false)
  await context.setOffline(true)
  await serviceWorkerInControl(page)
  await openDoc(page, 'Second.doc', doc)
  await context.setOffline(false)

  // Install › Storage shows what the kept files take, and Clear offline downloads frees
  // it (docs/spec/shell.md, Install › Storage); speech's files joined the Tool files part
  // (owner decision, amended 2026-11-20: "Tool files (older formats, OCR, background
  // removal, AI fill, speech)")
  await page.locator('#download-button').click()
  const install = page.getByRole('dialog', { name: 'Download & storage' })
  const parts = install.locator('#install-storage-parts')
  await expect(parts).toContainText(
    /Tool files \(older formats, OCR, background removal, AI fill, speech\): about [\d.,]+\s?MB/,
  )
  await install.locator('#install-clear-offline').click()
  await expect(install.locator('#install-storage-parts li', { hasText: 'Tool files' })).toHaveCount(
    0,
  )
  expect(await page.evaluate(() => caches.has('gladoffice-convert'))).toBe(false)
})
