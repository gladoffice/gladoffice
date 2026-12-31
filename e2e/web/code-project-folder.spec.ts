// SPDX-License-Identifier: Apache-2.0
// Code & Text's project folder (docs/spec/editors/code-text.md, Project folder). The folder
// picker is stubbed with a real FileSystemDirectoryHandle of the origin private file system.
import { writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis, openFile } from './helpers'

/** showDirectoryPicker answers with the OPFS folder `project`, holding a small tree */
async function stubProject(page: Page): Promise<void> {
  await page.addInitScript(() => {
    ;(window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker = async () => {
      const root = await navigator.storage.getDirectory()
      const project = await root.getDirectoryHandle('project', { create: true })
      const put = async (dir: FileSystemDirectoryHandle, name: string, text: string) => {
        const writable = await (await dir.getFileHandle(name, { create: true })).createWritable()
        await writable.write(text)
        await writable.close()
      }
      await put(project, 'README.md', '# Hello\n')
      const src = await project.getDirectoryHandle('src', { create: true })
      await put(src, 'main.ts', 'export const x = 1\n')
      await project.getDirectoryHandle('node_modules', { create: true })
      return project
    }
  })
}

const projectFile = (page: Page, path: string[]) =>
  page.evaluate(async (parts) => {
    let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('project')
    for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part)
    const handle = await dir.getFileHandle(parts.at(-1)!).catch(() => undefined)
    return handle ? (await handle.getFile()).text() : undefined
  }, path)

test('a project folder opens, edits and saves a file in its tree', async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'only Chromium has showDirectoryPicker')
  await fallbackFileApis(page)
  await stubProject(page)
  await page.goto('/')
  const path = testInfo.outputPath('scratch.txt')
  await writeFile(path, 'scratch\n')
  await openFile(page, path)
  const code = await editor(page, 'code')
  await code.locator('[data-command="toolbar.project"]').click()
  const panel = code.locator('[data-code-project]')
  await panel.locator('.code-project-open').click()

  await expect(panel.locator('[data-project-path="src"]')).toBeVisible()
  await expect(panel.locator('[data-project-path="README.md"]')).toBeVisible()
  await expect(panel.locator('[data-project-path="node_modules"]')).toHaveCount(0)

  await panel.locator('[data-project-path="src"]').click()
  await panel.locator('[data-project-path="src/main.ts"]').click()
  const text = panel.locator('[data-project-text="src/main.ts"] .cm-content')
  await expect(text).toHaveText('export const x = 1')
  await text.click()
  await page.keyboard.press('ControlOrMeta+Home')
  await page.keyboard.press('Shift+End')
  await page.keyboard.type('export const x = 2')
  await expect(panel.locator('[data-project-tab="src/main.ts"] .code-project-dot')).toBeVisible()
  await panel.locator('[data-project-action="save"]').click()
  await expect(panel.locator('[data-project-tab="src/main.ts"] .code-project-dot')).toHaveCount(0)
  await expect.poll(() => projectFile(page, ['src', 'main.ts'])).toBe('export const x = 2\n')
  // the project's own edits never mark the shell's tab as unsaved
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)

  await panel.locator('[data-project-action="new"]').click()
  await panel.getByRole('textbox', { name: 'File name' }).fill('util.ts')
  await panel.getByRole('textbox', { name: 'File name' }).press('Enter')
  await expect(panel.locator('[data-project-path="src/util.ts"]')).toBeVisible()
  await expect.poll(() => projectFile(page, ['src', 'util.ts'])).toBe('')

  await panel.locator('[data-project-action="rename"]').click()
  await panel.getByRole('textbox', { name: 'File name' }).fill('helpers.ts')
  await panel.getByRole('textbox', { name: 'File name' }).press('Enter')
  await expect(panel.locator('[data-project-path="src/helpers.ts"]')).toBeVisible()
  await expect.poll(() => projectFile(page, ['src', 'util.ts'])).toBeUndefined()

  await panel.locator('[data-project-action="delete"]').click()
  await page.getByRole('dialog').getByRole('button', { name: 'OK' }).click()
  await expect(panel.locator('[data-project-path="src/helpers.ts"]')).toHaveCount(0)
  await expect.poll(() => projectFile(page, ['src', 'helpers.ts'])).toBeUndefined()

  // the keyboard: Down from src/main.ts reaches README.md, Enter opens it
  await panel.locator('[data-project-path="src/main.ts"]').click()
  await page.keyboard.press('ArrowDown')
  await expect(panel.locator('[data-project-path="README.md"]')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(panel.locator('[data-project-tab="README.md"]')).toBeVisible()
})

test('the project folder comes back after a reload', async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'only Chromium has showDirectoryPicker')
  await fallbackFileApis(page)
  await stubProject(page)
  await page.goto('/')
  const path = testInfo.outputPath('scratch.txt')
  await writeFile(path, 'scratch\n')
  await openFile(page, path)
  let code = await editor(page, 'code')
  await code.locator('[data-command="toolbar.project"]').click()
  await code.locator('[data-code-project] .code-project-open').click()
  await expect(code.locator('[data-project-path="src"]')).toBeVisible()
  // the reload opens the file's tab again by itself
  await page.reload()
  code = await editor(page, 'code')
  await code.locator('[data-command="toolbar.project"]').click()
  // the origin private file system needs no permission prompt: the tree is back at once
  await expect(code.locator('[data-project-path="src"]')).toBeVisible()
})
