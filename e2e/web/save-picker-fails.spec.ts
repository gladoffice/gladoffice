// SPDX-License-Identifier: Apache-2.0
// A save picker that fails to open is never silent (docs/spec/shell.md, Saving): Chrome on
// Linux with a broken file-chooser portal rejects showSaveFilePicker with AbortError at
// once, with no dialog. Save, Save As and exports then download the file and say why.
// The other suites stub the picker away (fallbackFileApis), which hid this (2026-11-13).
import { chromium, expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { dropFile, menuEntries, pickMenu, repoRoot } from './helpers'

const said = /save dialog did not open/

/** the picker rejects as a closed dialog would, at once: what the broken portal does */
async function failingPicker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    ;(window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker = () =>
      Promise.reject(new DOMException('The user aborted a request.', 'AbortError'))
  })
}

async function saveAsDownloads(page: Page, format: RegExp): Promise<string> {
  const host = page.locator('.editor-panel:not([hidden])')
  // a viewer mounts in the page, an editor in a frame: wait for either before choosing, or
  // a slow mount (a loaded machine) sends the click into a frame that never comes
  await expect(host.locator('.editor-page, iframe[data-editor-kind]').first()).toBeAttached()
  const root = (await host.locator('.editor-page').count())
    ? host.locator('.editor-page')
    : page.frameLocator('.editor-panel:not([hidden]) iframe[data-editor-kind]').last()
  await root.locator('.gladoffice-file-menu-trigger').click()
  await root.getByRole('menuitem', { name: /^Save As…/ }).click()
  const chooser = page.locator('#save-format-dialog')
  await expect(chooser).toBeVisible()
  const entry = (await menuEntries(chooser)).find(({ label }) => format.test(label))
  await pickMenu(chooser, entry!.value)
  const download = page.waitForEvent('download')
  await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  const name = (await download).suggestedFilename()
  await expect(page.locator('#notices')).toContainText(said)
  return name
}

test('a save picker that aborts at once falls back to a download and says so', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium has showSaveFilePicker')
  test.setTimeout(120_000)
  await failingPicker(page)
  await page.goto('/')
  const clip = await readFile(resolve(repoRoot, 'e2e/fixtures/conversion-matrix/viewers/clip.webm'))
  await dropFile(page, 'clip.webm', clip, 'video/webm')
  expect(await saveAsDownloads(page, /WebM/)).toBe('clip.webm')
})

test('an empty document exported to PDF downloads when the picker aborts at once', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium has showSaveFilePicker')
  test.setTimeout(120_000)
  await failingPicker(page)
  await page.goto('/')
  await page.getByRole('link', { name: /^New Doc$/ }).click()
  const docs = page.frameLocator('iframe[data-editor-kind="docs"]')
  await docs.locator('.gladoffice-file-menu-trigger').click()
  const download = page.waitForEvent('download')
  await docs.getByRole('menuitem', { name: /^Export PDF/ }).click()
  expect((await download).suggestedFilename()).toBe('Untitled.pdf')
  await expect(page.locator('#notices')).toContainText(said)
})

// The real Google Chrome, unstubbed: headless Chrome cannot show the picker and rejects it
// at once, as the owner's Chrome did with its broken portal. Skipped where Chrome is not
// installed, so CI stays portable.
test('in Google Chrome, Save As with the real picker never does nothing', async ({
  browserName,
  baseURL,
}) => {
  test.skip(browserName !== 'chromium', 'Google Chrome is a Chromium browser')
  let chrome
  try {
    chrome = await chromium.launch({ channel: 'chrome' })
  } catch {
    test.skip(true, 'Google Chrome is not installed here')
    return
  }
  test.setTimeout(120_000)
  try {
    const page = await (await chrome.newContext({ acceptDownloads: true })).newPage()
    await page.goto(baseURL!)
    const clip = await readFile(
      resolve(repoRoot, 'e2e/fixtures/conversion-matrix/viewers/clip.webm'),
    )
    await dropFile(page, 'clip.webm', clip, 'video/webm')
    expect(await saveAsDownloads(page, /WebM/)).toBe('clip.webm')
  } finally {
    await chrome.close()
  }
})
