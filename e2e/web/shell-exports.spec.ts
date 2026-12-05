// SPDX-License-Identifier: Apache-2.0
// Every editor export goes through the shell (docs/spec/shell.md, Exports): the editor
// hands the bytes to `EditorContext.exportFile`, and the shell page writes them with its
// own save picker. A save picker stands in for the user's choice: it is closed first
// (nothing is written, nothing fails), then a file is picked. The editor frame never
// opens a picker or starts a download of its own, and the export never becomes a recent
// file.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { confirmHtmlExport, dropFile, editor } from './helpers'
import { openPdf } from './pdf-helpers'

type Recorder = Window & {
  __gladofficeDebugHooks?: boolean
  __pickMode?: 'cancel' | 'save'
  __shellPicks?: string[]
  __shellWrites?: { name: string; size: number }[]
  __framePicks?: string[]
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as Recorder
    w.__gladofficeDebugHooks = true
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true })
    const aborted = () => new DOMException('The user aborted a request.', 'AbortError')
    if (window !== window.top) {
      // an editor frame's own picker: an export must never come here
      Object.defineProperty(window, 'showSaveFilePicker', {
        configurable: true,
        value: async (options?: { suggestedName?: string }) => {
          ;(w.__framePicks ??= []).push(options?.suggestedName ?? '')
          throw aborted()
        },
      })
      return
    }
    w.__pickMode = 'cancel'
    w.__shellPicks = []
    w.__shellWrites = []
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async (options?: { suggestedName?: string }) => {
        const name = options?.suggestedName ?? ''
        w.__shellPicks!.push(name)
        // the user closes the dialog after it showed: an abort within 500 ms is a broken
        // picker, which downloads instead (docs/spec/shell.md, Saving)
        if (w.__pickMode === 'cancel') {
          await new Promise((resolve) => setTimeout(resolve, 800))
          throw aborted()
        }
        let size = 0
        return {
          kind: 'file',
          name,
          // a new file from the save picker reads back empty (the newer-project check reads
          // the target before writing over it, gladaudio.md, Versions)
          getFile: async () => new File([], name),
          createWritable: async () => ({
            write: async (data: Uint8Array) => {
              size += data.byteLength
            },
            close: async () => {
              w.__shellWrites!.push({ name, size })
            },
            abort: async () => {},
          }),
        }
      },
    })
  })
  await page.goto('/')
})

const shellPicks = (page: Page) => page.evaluate(() => (window as Recorder).__shellPicks ?? [])
const shellWrites = (page: Page) => page.evaluate(() => (window as Recorder).__shellWrites ?? [])
const framePicks = async (page: Page) => {
  const picks: string[] = []
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue
    // a frame sandboxed without scripts (Code's preview) cannot pick, and Firefox never
    // settles an evaluate in it
    const sandbox = await (await frame.frameElement()).getAttribute('sandbox')
    if (sandbox !== null && !sandbox.split(/\s+/).includes('allow-scripts')) continue
    picks.push(
      ...(await frame.evaluate(() => (window as Recorder).__framePicks ?? []).catch(() => [])),
    )
  }
  return picks
}

/**
 * Runs one export through the shell twice: closed at the picker, then saved. `start`
 * begins the export; `settled` (optional) waits for the editor to take a cancel back.
 * Returns the name the shell's picker suggested.
 */
async function exportsThroughShell(
  page: Page,
  start: () => Promise<void>,
  extension: RegExp,
): Promise<string> {
  let downloads = 0
  page.on('download', () => (downloads += 1))
  const continueSave = page.locator('#continue-save')
  /** wait for the shell's picker, giving the click the shell asks for after slow work */
  const picked = async (count: number) => {
    await expect
      .poll(
        async () => {
          if (await continueSave.isVisible()) await continueSave.click()
          return (await shellPicks(page)).length
        },
        { timeout: 150_000 },
      )
      .toBe(count)
  }

  // closed at the destination: nothing written, no error, the tab stays clean
  await start()
  await picked(1)
  await page.waitForTimeout(500)
  expect(await shellWrites(page)).toEqual([])
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)

  // picked: the shell writes the bytes and says so
  await page.evaluate(() => ((window as Recorder).__pickMode = 'save'))
  await start()
  await picked(2)
  await expect.poll(async () => (await shellWrites(page)).length).toBe(1)
  const [write] = await shellWrites(page)
  expect(write!.name).toMatch(extension)
  expect(write!.size).toBeGreaterThan(0)
  await expect(page.locator('#notices')).toContainText(`Saved “${write!.name}”.`)
  await expect(page.locator('#notices [role="alert"]')).toHaveCount(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)

  // the editor frame never asked for a destination or downloaded by itself
  expect(await framePicks(page)).toEqual([])
  expect(downloads).toBe(0)

  // an export is not a recent file: not stored, not listed on Home
  expect(await storedNames(page)).not.toContain(write!.name)
  await page.locator('.shell-bar .brand').click()
  await expect
    .poll(async () =>
      (await page.locator('#recent-list .recent-file-name').allTextContents()).sort(),
    )
    .toEqual((await storedNames(page)).sort())
  expect(await page.locator('#recent-list .recent-file-name').allTextContents()).not.toContain(
    write!.name,
  )
  return write!.name
}

/** The names of the files the browser keeps for Recent files. */
const storedNames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open('gladoffice-browser-v1')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const all = db.transaction('files').objectStore('files').getAll()
          all.onerror = () => reject(all.error)
          all.onsuccess = () => {
            db.close()
            resolve((all.result as { file: { name: string } }[]).map((entry) => entry.file.name))
          }
        }
      }),
  )

async function fileMenu(frame: FrameLocator | Locator, item: RegExp): Promise<void> {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: item }).click()
}

test('Docs Export HTML goes through the shell and stays out of recent files', async ({ page }) => {
  await page.locator('.create-card.docs').click()
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.tiptap').first()).toBeVisible()
  await exportsThroughShell(
    page,
    async () => {
      await fileMenu(frame, /^Export$/)
      await frame.getByRole('menuitem', { name: 'HTML (single file)', exact: true }).click()
      await confirmHtmlExport(frame)
    },
    /\.html$/,
  )
})

test('Sheets Export CSV goes through the shell and stays out of recent files', async ({ page }) => {
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  await exportsThroughShell(page, () => fileMenu(frame, /^Export CSV/), /\.csv$/)
})

test('PDF Convert to images goes through the shell and stays out of recent files', async ({
  page,
}) => {
  const frame = await openPdf(page)
  await frame.getByTestId('tab-convert').click()
  await exportsThroughShell(
    page,
    async () => {
      await frame.getByTestId('convert-to-images').click()
      await frame.getByTestId('to-images-submit').click()
    },
    /\.(zip|png)$/,
  )
  expect(await storedNames(page)).toContain('sample.pdf')
})

test('Code Export as Word goes through the shell and stays out of recent files', async ({
  page,
}) => {
  await dropFile(page, 'report.md', Buffer.from('# Report\n\n- one\n'), 'text/markdown')
  const code = await editor(page, 'code')
  const name = await exportsThroughShell(page, () => fileMenu(code, /^Export as Word…/), /\.docx$/)
  expect(name).toBe('report.docx')
  expect(await storedNames(page)).toContain('report.md')
})

test('Design Export PNG goes through the shell and stays out of recent files', async ({ page }) => {
  await page.locator('.create-card.design').click()
  const frame = await editor(page, 'design')
  await exportsThroughShell(
    page,
    async () => {
      // a closed save dialog leaves the Export dialog open, as a desktop app does
      const dialog = frame.getByRole('dialog', { name: 'Export' })
      if (!(await dialog.isVisible())) await fileMenu(frame, /^Export design/)
      await dialog.getByTitle('Export as PNG').click()
      await dialog.getByRole('button', { name: '1x', exact: true }).click()
      await dialog.getByRole('button', { name: 'Export', exact: true }).click()
    },
    /\.png$/,
  )
})

test('Slides Export PowerPoint goes through the shell and stays out of recent files', async ({
  page,
}) => {
  await page.locator('.create-card.slides').click()
  const frame = await editor(page, 'slides')
  await exportsThroughShell(
    page,
    async () => {
      const dialog = frame.getByRole('dialog', { name: 'Export' })
      if (!(await dialog.isVisible())) await fileMenu(frame, /^Export design/)
      // a deck's Export dialog starts on PowerPoint
      await dialog.getByRole('button', { name: 'Export', exact: true }).click()
    },
    /\.pptx$/,
  )
})
