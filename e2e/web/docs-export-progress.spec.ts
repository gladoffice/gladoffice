// SPDX-License-Identifier: Apache-2.0
// Docs File-menu exports end to end, and the rule that a long action shows its progress at
// once and until it ends (docs/spec/shell.md, Long actions give immediate, visible progress;
// docs/spec/docs-pdf-export.md, Progress). The progress tests slow the export with CPU
// throttling and check the order of events, never wall time.
import { expect, test, type Download, type FrameLocator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { confirmHtmlExport, editor, fallbackFileApis } from './helpers'

const TEXT = 'Exports carry this sentence'

async function newDocument(page: Page): Promise<FrameLocator> {
  await page.goto('/')
  await page.locator('.create-card.docs').click()
  const frame = await editor(page, 'docs')
  await frame.locator('.tiptap').first().click()
  await page.keyboard.type(TEXT)
  await expect(frame.locator('.tiptap').first()).toContainText(TEXT)
  return frame
}

async function fileMenu(frame: FrameLocator, ...names: string[]): Promise<void> {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  for (const name of names) await frame.getByRole('menuitem', { name, exact: true }).click()
}

const bytesOf = async (download: Download) => readFile((await download.path())!)

/** Slows the page (and its same-origin editor frame) so an export lasts long enough to watch. */
async function throttle(page: Page, rate = 4): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate })
}

/**
 * Until the download arrives, the export's progress stays visible: in the preview's own
 * bar while the preview shows, otherwise in the status bar. Returns the download.
 */
async function progressUntilDownload(
  page: Page,
  frame: FrameLocator,
  words: RegExp,
  next: Promise<Download>,
  /** checks the export must still be running for (0 once the caller saw it running) */
  minChecks = 1,
): Promise<Download> {
  let download: Download | undefined
  void next.then((d) => (download = d))
  const preview = frame.locator('.pagination-preview')
  const previewStatus = preview.locator('.pv-toolbar [role="status"]')
  const statusBar = frame.locator('.status-msg')
  let checks = 0
  while (!download) {
    const shown = (await preview.count()) > 0 && (await preview.isVisible())
    const status = shown ? previewStatus : statusBar
    // read the text first, then look again: the download may have landed meanwhile
    const text = await status.textContent({ timeout: 1000 }).catch(() => null)
    if (download) break
    // a read that timed out (the throttled frame busy rendering) saw nothing: look again
    if (text === null) continue
    expect(text, 'the running export shows its progress').toMatch(words)
    // the export closes its preview as it ends, a moment before the download event: then
    // the file has arrived, which ends the watch (build-25 run: the wait outlived the file)
    if (shown)
      await expect
        .poll(async () => !!download || (await previewStatus.isVisible()), {
          message: 'the preview shows the progress until the file arrives',
        })
        .toBe(true)
    checks += 1
    await page.waitForTimeout(250)
  }
  expect(checks, 'the export was slow enough to watch').toBeGreaterThanOrEqual(minChecks)
  return download
}

test.describe('downloads', () => {
  test.beforeEach(async ({ page }) => fallbackFileApis(page))

  test('Docs File menu exports each write a file of their own type', async ({ page }) => {
    test.setTimeout(300_000)
    const frame = await newDocument(page)

    let next = page.waitForEvent('download', { timeout: 150_000 })
    await fileMenu(frame, 'Export PDF')
    let download = await next
    expect(download.suggestedFilename()).toBe('Untitled.pdf')
    expect((await bytesOf(download)).subarray(0, 5).toString('latin1')).toBe('%PDF-')
    // the preview the export opened closes again: the File menu is reachable at once
    await expect(frame.locator('.pagination-preview')).toHaveCount(0)

    next = page.waitForEvent('download', { timeout: 150_000 })
    await fileMenu(frame, 'Export Pages as Images…')
    download = await next
    // one page: the PNG itself
    expect(download.suggestedFilename()).toBe('Untitled-01.png')
    expect([...(await bytesOf(download)).subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
    await expect(frame.locator('.pagination-preview')).toHaveCount(0)

    next = page.waitForEvent('download', { timeout: 150_000 })
    await fileMenu(frame, 'Export', 'HTML (single file)')
    await confirmHtmlExport(frame)
    download = await next
    expect(download.suggestedFilename()).toBe('Untitled.html')
    const html = (await bytesOf(download)).toString('utf8')
    expect(html.toLowerCase()).toMatch(/^<!doctype html>/)
    expect(html).toContain(TEXT)

    next = page.waitForEvent('download', { timeout: 150_000 })
    await fileMenu(frame, 'Export', 'HTML (website folder .zip)')
    await confirmHtmlExport(frame)
    download = await next
    expect(download.suggestedFilename()).toMatch(/\.zip$/)
    const site = await JSZip.loadAsync(await bytesOf(download))
    expect(await site.file('index.html')!.async('string')).toContain(TEXT)

    next = page.waitForEvent('download', { timeout: 150_000 })
    await fileMenu(frame, 'Export', 'EPUB (.epub)')
    download = await next
    expect(download.suggestedFilename()).toBe('Untitled.epub')
    const book = await JSZip.loadAsync(await bytesOf(download))
    expect(await book.file('mimetype')!.async('string')).toBe('application/epub+zip')

    await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
    await expect(frame.locator('.status-msg')).toContainText('Untitled.epub')
  })

  test.describe('slowed', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'CPU throttling is Chromium’s')
    test.setTimeout(400_000)

    test('Docs Export PDF shows its progress above the preview at once and keeps it until the file arrives', async ({
      page,
    }) => {
      const frame = await newDocument(page)
      await throttle(page)
      const next = page.waitForEvent('download', { timeout: 300_000 })
      // at once: before the preview has even mounted, the status bar says so. What the page
      // shows is noted there, as a read from here can come after the preview on a slow machine
      const app = frame.locator('.app')
      await app.evaluate((root) => {
        new MutationObserver((_records, observer) => {
          const preview = !!root.ownerDocument.querySelector('.pagination-preview')
          const said = root.ownerDocument
            .querySelector('.status-msg')
            ?.textContent?.includes('Exporting PDF')
          if (!preview && !said) return
          root.setAttribute('data-first-shown', said ? 'progress' : 'preview')
          observer.disconnect()
        }).observe(root.ownerDocument.body, {
          childList: true,
          characterData: true,
          subtree: true,
        })
      })
      await fileMenu(frame, 'Export PDF')
      await expect(app).toHaveAttribute('data-first-shown', 'progress', { timeout: 120_000 })
      const download = await progressUntilDownload(page, frame, /Exporting PDF/, next)
      expect(download.suggestedFilename()).toBe('Untitled.pdf')
    })

    test("the preview's Export PDF joins the running export and shows its progress", async ({
      page,
    }) => {
      const frame = await newDocument(page)
      await throttle(page)
      let downloads = 0
      page.on('download', () => (downloads += 1))
      const next = page.waitForEvent('download', { timeout: 300_000 })
      await fileMenu(frame, 'Export PDF')
      const button = frame.locator('.pv-toolbar').getByRole('button', { name: 'Export PDF' })
      await expect(button).toHaveAttribute('aria-busy', 'true', { timeout: 120_000 })
      await button.click()
      // still the one running export, with its progress over the preview
      await expect(button).toHaveAttribute('aria-busy', 'true')
      // seen running above (busy before and after the click)
      await progressUntilDownload(page, frame, /Exporting PDF/, next, 0)
      // the export opened the preview, so it closes it again when it ends; the join keeps that
      await expect(frame.locator('.pagination-preview')).toHaveCount(0)
      await page.waitForTimeout(2000)
      expect(downloads).toBe(1)
    })

    test('Docs Export Pages as Images says it is exporting images, page by page', async ({
      page,
    }) => {
      const frame = await newDocument(page)
      await throttle(page)
      const seen = new Set<string>()
      const next = page.waitForEvent('download', { timeout: 300_000 })
      await fileMenu(frame, 'Export Pages as Images…')
      let done = false
      void next.then(() => (done = true))
      while (!done) {
        for (const text of await frame
          .locator('.status-msg, .pv-toolbar [role="status"]')
          .allTextContents())
          seen.add(text.replace(/^ — /, ''))
        await page.waitForTimeout(100)
      }
      const words = [...seen].filter(Boolean)
      expect(words.some((text) => /^Exporting images/.test(text))).toBe(true)
      expect(words.some((text) => /PDF/.test(text) && /Exporting/.test(text))).toBe(false)
      expect((await next).suggestedFilename()).toBe('Untitled-01.png')
    })

    test('closing the preview during an export keeps it going with visible progress', async ({
      page,
    }) => {
      const frame = await newDocument(page)
      await throttle(page)
      const next = page.waitForEvent('download', { timeout: 300_000 })
      await fileMenu(frame, 'Export PDF')
      const preview = frame.locator('.pagination-preview')
      await expect(
        preview.locator('.pv-toolbar').getByRole('button', { name: 'Export PDF' }),
      ).toHaveAttribute('aria-busy', 'true', { timeout: 120_000 })
      await frame.locator('.pv-dismiss').click()
      // hidden at once, still laid out for the export; the status bar shows the progress
      await expect(preview).toBeHidden()
      await expect(preview).toHaveCount(1)
      // seen running above (busy when Close was pressed)
      const download = await progressUntilDownload(page, frame, /Exporting PDF/, next, 0)
      expect(download.suggestedFilename()).toBe('Untitled.pdf')
      await expect(preview).toHaveCount(0)
      await expect(frame.locator('.status-msg')).toContainText('PDF exported')
    })
  })
})

/**
 * Records, in the editor frame's animation frames, when its status live region showed
 * `words`: what a painted frame showed, compared with when the file arrived.
 */
async function sampleStatus(page: Page, words: string): Promise<() => Promise<number[]>> {
  const frame = page.frames().find((f) => f.url().includes('editor'))!
  await frame.evaluate((words) => {
    const w = window as unknown as { __seen: number[]; __on: boolean }
    w.__seen = []
    w.__on = true
    const tick = () => {
      if (!w.__on) return
      const region = document.querySelector('.status-bar [role="status"]')
      if (region?.textContent?.includes(words)) w.__seen.push(Date.now())
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }, words)
  return () =>
    frame.evaluate(() => {
      const w = window as unknown as { __seen: number[]; __on: boolean }
      w.__on = false
      return w.__seen
    })
}

test.describe('slowed File › Export', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'CPU throttling is Chromium’s')
  test.setTimeout(400_000)
  test.beforeEach(async ({ page }) => fallbackFileApis(page))

  for (const [format, words, file] of [
    ['HTML (single file)', 'Exporting HTML', 'Untitled.html'],
    ['HTML (website folder .zip)', 'Exporting HTML', 'Untitled-html.zip'],
    ['EPUB (.epub)', 'Exporting EPUB', 'Untitled.epub'],
  ] as const)
    test(`Docs Export ${format} paints its progress in the status live region before the file arrives`, async ({
      page,
    }) => {
      const frame = await newDocument(page)
      await throttle(page)
      const seen = await sampleStatus(page, words)
      const next = page.waitForEvent('download', { timeout: 300_000 })
      const clicked = Date.now()
      await fileMenu(frame, 'Export', format)
      if (format.startsWith('HTML')) await confirmHtmlExport(frame)
      const download = await next
      const arrived = Date.now()
      expect(download.suggestedFilename()).toBe(file)
      const frames = (await seen()).filter((t) => t >= clicked && t <= arrived)
      expect(frames.length, `"${words}" painted before ${file} arrived`).toBeGreaterThan(0)
    })
})

test('an export that outlasts the click asks once with Save file and writes the file', async ({
  page,
}) => {
  // the browser's picker, recorded; the shell sees a user activation that has run out
  await page.addInitScript(() => {
    const target = window as Window & {
      __gladofficeDebugHooks?: boolean
      __written?: { name: string; size: number }[]
    }
    target.__gladofficeDebugHooks = true
    if (window !== window.top) return
    Object.defineProperty(navigator, 'userActivation', {
      configurable: true,
      get: () => ({ isActive: false, hasBeenActive: true }),
    })
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async (options: { suggestedName?: string }) => {
        const name = options?.suggestedName ?? 'file'
        const parts: BlobPart[] = []
        return {
          kind: 'file',
          name,
          createWritable: async () => ({
            write: async (data: BlobPart | { data: BlobPart }) => {
              parts.push(typeof data === 'object' && data && 'data' in data ? data.data : data)
            },
            close: async () => {
              target.__written = [...(target.__written ?? []), { name, size: new Blob(parts).size }]
            },
            abort: async () => {},
          }),
          getFile: async () => new File(parts, name),
          queryPermission: async () => 'granted',
          requestPermission: async () => 'granted',
          isSameEntry: async () => false,
        }
      },
    })
  })
  const frame = await newDocument(page)
  await fileMenu(frame, 'Export', 'HTML (single file)')
  await confirmHtmlExport(frame)
  const dialog = page.locator('#save-dialog')
  await expect(dialog).toBeVisible({ timeout: 150_000 })
  await expect(dialog).toContainText('Your file is ready')
  await expect(dialog).toContainText('one more click')
  const save = dialog.getByRole('button', { name: 'Save file', exact: true })
  await expect(save).toBeFocused()
  await page.keyboard.press('Enter')
  await expect
    .poll(() =>
      page.evaluate(() => (window as Window & { __written?: { name: string }[] }).__written ?? []),
    )
    .toEqual([expect.objectContaining({ name: 'Untitled.html' })])
  await expect(dialog).toBeHidden()
})
