// SPDX-License-Identifier: Apache-2.0
// A design's folder form in Chromium (docs/spec/editors/design.md, The folder form): Save As › the
// folder type writes the package's entries as files, and the folder document comes back from
// Recent files. The directory picker is stubbed with a real FileSystemDirectoryHandle of the
// origin private file system.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { closeActive, dropFile, editor, pickMenu, repoRoot } from './helpers'

const fixture = resolve(repoRoot, 'e2e/web/fixtures/glad/photo.glad')
/** the fixture's one element: a picture, the only user of its medium */
const PICTURE = 'MBnyFgSYb2'

/** showDirectoryPicker answers with the OPFS folder `repo` */
async function stubDirectoryPicker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    ;(window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle('repo', { create: true })
  })
}

/** the names in `repo/photo.glad` and in its `pages` and `media` folders, and its mimetype's text */
function folderContents(page: Page) {
  return page
    .evaluate(async () => {
      const names = async (dir: FileSystemDirectoryHandle) => {
        const out: string[] = []
        for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys())
          out.push(name)
        return out.sort()
      }
      // undefined until the save has written them: the poll waits (a save that embeds fonts
      // takes a few seconds), where a thrown NotFoundError would end it at once
      const root = await navigator.storage.getDirectory()
      const repo = await root.getDirectoryHandle('repo').catch(() => undefined)
      const folder = await repo?.getDirectoryHandle('photo.glad').catch(() => undefined)
      if (!folder) return undefined
      const media = await folder.getDirectoryHandle('media').catch(() => undefined)
      const pages = await folder.getDirectoryHandle('pages').catch(() => undefined)
      const handle = await folder.getFileHandle('mimetype').catch(() => undefined)
      if (!handle) return undefined
      const mimetype = await handle.getFile()
      const pageFile = await pages?.getFileHandle('t5umzGhhuh.json').catch(() => undefined)
      return {
        top: await names(folder),
        pages: pages ? await names(pages) : [],
        media: media ? await names(media) : [],
        mimetype: await mimetype.text(),
        page: pageFile ? await (await pageFile.getFile()).text() : '',
      }
    })
    .catch((error: Error) => {
      // a file the save replaces between its handle and its read: the poll looks again
      if (/NotFoundError|NotReadableError/.test(error.message)) return undefined
      throw error
    })
}

/** the save is over: its last file written, a close asks nothing */
const saved = (page: Page) =>
  expect(page.locator('.tab.is-dirty, .tab:has(.tab-saving)')).toHaveCount(0)

test('a design saved as a folder in Chromium holds mimetype, kind, document.json and media and reopens from Recent', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium has showDirectoryPicker')
  test.slow()
  await stubDirectoryPicker(page)
  await page.goto('/')
  await dropFile(page, 'photo.glad', readFileSync(fixture), 'application/vnd.gladoffice.design+zip')
  const design = await editor(page, 'design')
  await design.locator('.gladoffice-file-menu-trigger').click()
  await design.getByRole('menuitem', { name: /^Save As…/ }).click()
  const chooser = page.locator('#save-format-dialog')
  await expect(chooser).toBeVisible()
  await pickMenu(chooser, 'glad_folder')
  await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  await expect
    .poll(() => folderContents(page), { timeout: 30_000 })
    .toEqual({
      top: ['document.json', 'kind', 'media', 'mimetype', 'pages'],
      pages: ['t5umzGhhuh.json'],
      media: ['c414cd0e204de974.png'],
      mimetype: 'application/vnd.gladoffice.design+zip',
      page: expect.stringContaining(PICTURE),
    })
  await saved(page)
  // the folder document comes back from Recent files: the folder form is written under its own
  // id, so the dropped file keeps its entry too, and the folder, last opened, comes first
  // (shell.md, Save As: "the source keeps its Recent entry and the written file gets its own")
  await closeActive(page)
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  const recent = page.locator('.recent-file', { hasText: 'photo.glad' })
  await expect(recent).toHaveCount(2)
  await recent.first().click()
  const again = await editor(page, 'design')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText(/photo/i)
  // an edit in a fresh session: the picture deleted (the shell's own package formats say what
  // the folder's previous design owns: docs/spec/gladdoc.md, Ownership)
  const picture = again.locator(`.artboard-viewport [data-el-id="${PICTURE}"]`)
  await picture.click()
  await page.keyboard.press('Delete')
  await expect(picture).toHaveCount(0)
  // Save As preselects the folder form it came from
  await again.locator('.gladoffice-file-menu-trigger').click()
  await again.getByRole('menuitem', { name: /^Save As…/ }).click()
  await expect(page.locator('#save-format-dialog .menu-select > button').first()).toContainText(
    'GladOffice Design Folder (.glad)',
  )
  // and saving on that type writes the edit into the same folder, not a ZIP file: the page
  // without the picture, and the medium only it used removed with its folder
  await page
    .locator('#save-format-dialog')
    .getByRole('button', { name: 'Save', exact: true })
    .click()
  await expect(page.locator('#save-format-dialog')).toBeHidden()
  // the folder picked holds photo.glad already: asked, as a file picker asks
  const question = page.locator('#confirm-dialog')
  await expect(question).toContainText('photo.glad already exists in this folder. Replace it?')
  await question.getByRole('button', { name: 'Replace', exact: true }).click()
  await expect
    .poll(() => folderContents(page), { timeout: 30_000 })
    .toEqual({
      top: ['document.json', 'kind', 'mimetype', 'pages'],
      pages: ['t5umzGhhuh.json'],
      media: [],
      mimetype: 'application/vnd.gladoffice.design+zip',
      page: expect.not.stringContaining(PICTURE),
    })
  await saved(page)
  // reopened, the edit is there
  await closeActive(page)
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await expect(recent).toHaveCount(2)
  await recent.first().click()
  const third = await editor(page, 'design')
  await expect(third.locator('.artboard-viewport .artboard-page-shell').first()).toBeVisible()
  await expect(third.locator(`[data-el-id="${PICTURE}"]`)).toHaveCount(0)
})
