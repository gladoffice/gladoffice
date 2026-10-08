// SPDX-License-Identifier: Apache-2.0
import {
  expect,
  type Download,
  type FrameLocator,
  type Page,
  type TestInfo,
} from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export type Kind = 'docs' | 'sheets' | 'slides' | 'pdf' | 'markdown' | 'html'
export const repoRoot = resolve(__dirname, '../..')

export async function fallbackFileApis(page: Page): Promise<void> {
  // Deliberately exercise the real input + download path on every engine.
  await page.addInitScript(() => {
    ;(window as Window & { __gladofficeDebugHooks?: boolean }).__gladofficeDebugHooks = true
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true })
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })
  })
}

// The editor shown in the active tab.
function activeEditor(page: Page): FrameLocator {
  return page.frameLocator('.editor-panel:not([hidden]) iframe').last()
}

async function fileMenuItem(page: Page, name: RegExp): Promise<void> {
  const frame = activeEditor(page)
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name }).click()
}

export async function openFile(page: Page, path: string): Promise<void> {
  const chooser = page.waitForEvent('filechooser')
  const home = page.getByRole('button', { name: 'Open file', exact: false })
  if (await home.isVisible()) await home.click()
  else await fileMenuItem(page, /^Open…/)
  await (await chooser).setFiles(path)
}

export async function editor(page: Page, kind: Kind): Promise<FrameLocator> {
  await expect(page.locator(`iframe[data-editor-kind="${kind}"]`).last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0)
  const frame = page.frameLocator(`iframe[data-editor-kind="${kind}"]`).last()
  await expect(frame.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute('title', /Opening…/)
  return frame
}

export async function saveDownload(
  page: Page,
  testInfo: TestInfo,
  filename: string,
): Promise<{ path: string; bytes: Buffer; download: Download }> {
  const next = page.waitForEvent('download')
  await fileMenuItem(page, /^Save As…/)
  const download = await next
  const path = testInfo.outputPath(filename)
  await download.saveAs(path)
  expect(await download.failure()).toBeNull()
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute('title', /Saving…/)
  return { path, bytes: await readFile(path), download }
}

export async function closeActive(page: Page): Promise<void> {
  await page.locator('.tab[aria-selected="true"] .tab-close').click()
}

export async function dropFile(
  page: Page,
  name: string,
  bytes: Buffer,
  mimeType: string,
): Promise<void> {
  const data = await page.evaluateHandle(
    ({ name, bytes, mimeType }) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([new Uint8Array(bytes)], name, { type: mimeType }))
      return transfer
    },
    { name, bytes: [...bytes], mimeType },
  )
  await page.dispatchEvent('body', 'drop', { dataTransfer: data })
  await data.dispose()
}
