// SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { confirmHtmlExport, dropFile, editor, fallbackFileApis } from './helpers'

async function openDocument(page: Page, twoPages = false) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:t>Document command content</w:t></w:r></w:p>' +
      (twoPages
        ? '<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Second page content</w:t></w:r></w:p>'
        : ''),
  })
  await dropFile(
    page,
    'Commands.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  return editor(page, 'docs')
}

test('Docs File commands and browser shortcuts reach print, export and preferences', async ({
  page,
}) => {
  const frame = await openDocument(page)
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: 'Preferences', exact: true }).click()
  const preferences = frame.getByRole('dialog', { name: 'Preferences' })
  await preferences.getByRole('combobox').click()
  await preferences.locator('[role="option"][data-value="mm"]').click()
  await preferences.getByRole('button', { name: 'Close', exact: true }).last().click()
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: 'Preferences', exact: true }).click()
  await expect(preferences.getByRole('combobox')).toHaveAttribute('value', 'mm')
  await page.keyboard.press('Escape')
  await frame.locator('.tiptap').first().click()
  await page.keyboard.press('Control+/')
  const shortcuts = frame.getByRole('dialog', { name: 'Keyboard Shortcuts' })
  await shortcuts.getByPlaceholder('Search shortcuts').fill('Print')
  await expect(shortcuts.locator('.shortcuts-groups')).toContainText('Print')
  await expect(shortcuts.locator('.shortcuts-groups')).not.toContainText('Bold')
  await page.keyboard.press('Escape')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await expect(frame.getByRole('menuitem', { name: /^Print/ })).toBeEnabled()
  // Keyboard Shortcuts is the status bar's button, in no menu (editors.md, Keyboard shortcuts button)
  await expect(frame.getByRole('menuitem', { name: /^Keyboard Shortcuts/ })).toHaveCount(0)
  const next = page.waitForEvent('download')
  // File › Export holds the two HTML formats (docs/spec/shell.md, File menu)
  await frame.getByRole('menuitem', { name: 'Export', exact: true }).click()
  await frame.getByRole('menuitem', { name: 'HTML (single file)', exact: true }).click()
  // How much of each font: Used slices unless chosen (font-embedding.md, 7)
  await expect(
    frame.getByRole('dialog', { name: 'Export HTML' }).getByRole('radio', { name: 'Used slices' }),
  ).toBeChecked()
  await confirmHtmlExport(frame)
  const download = await next
  expect(download.suggestedFilename()).toBe('Commands.html')
  expect(await readFile((await download.path())!, 'utf8')).toContain('Document command content')
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('Docs zoom shortcuts preserve content and leave browser scale unchanged', async ({ page }) => {
  const frame = await openDocument(page)
  const content = frame.locator('.tiptap').first()
  await content.click()
  const html = await content.innerHTML()
  const width = await page.evaluate(() => window.innerWidth)
  await page.keyboard.press('Control+0')
  await expect(frame.locator('.status-bar [data-zoom-percent]')).toHaveText('100%')
  await page.keyboard.press('Control+=')
  await expect(frame.locator('.status-bar [data-zoom-percent]')).toHaveText('110%')
  await page.keyboard.press('Control+-')
  await expect(frame.locator('.status-bar [data-zoom-percent]')).toHaveText('100%')
  await page.keyboard.press('Control+-')
  await expect(frame.locator('.status-bar [data-zoom-percent]')).toHaveText('90%')
  await page.keyboard.press('Control+0')
  await expect(frame.locator('.status-bar [data-zoom-percent]')).toHaveText('100%')
  expect(await content.innerHTML()).toBe(html)
  expect(await page.evaluate(() => window.innerWidth)).toBe(width)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test.describe('during document hydration', () => {
  // An active service worker bypasses the parser request held by this test.
  test.use({ serviceWorkers: 'block' })

  test('Docs commands used while opening do not dirty the document', async ({ page }) => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let blocked = false
    await page.context().route('**/parse-worker-*.js', async (route) => {
      // Let the shell download the script; pause only the parser's Worker request.
      if (route.request().resourceType() === 'fetch') return route.continue()
      blocked = true
      await gate
      await route.continue()
    })
    try {
      const frame = await openDocument(page)
      await expect.poll(() => blocked).toBe(true)
      await frame.locator('.gladoffice-file-menu-trigger').click()
      await frame.getByRole('menuitem', { name: 'Preferences', exact: true }).click()
      const preferences = frame.getByRole('dialog', { name: 'Preferences' })
      await expect(preferences).toBeVisible()
      release()
      await expect(frame.locator('.editor-scroll .tiptap')).toContainText(
        'Document command content',
      )
      await preferences.getByRole('button', { name: 'Close', exact: true }).last().click()
      await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
      await frame.locator('.gladoffice-file-menu-trigger').click()
      await expect(frame.getByRole('menuitem', { name: /^Print/ })).toBeEnabled()
    } finally {
      release()
    }
  })

  test('a Word file whose body fails while opening shows Try again and never saves', async ({
    page,
  }) => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let blocked = false
    await page.context().route('**/parse-worker-*.js', async (route) => {
      // Let the shell download the script; pause only the parser's Worker request.
      if (route.request().resourceType() === 'fetch') return route.continue()
      blocked = true
      await gate
      await route.continue()
    })
    try {
      await fallbackFileApis(page)
      await page.goto('/')
      // valid content types pass the up-front check; the body fails in the parse worker
      const zip = await JSZip.loadAsync(
        await buildDocx({ bodyXml: '<w:p><w:r><w:t>Unreadable</w:t></w:r></w:p>' }),
      )
      zip.file('word/document.xml', '<not-closed')
      await dropFile(
        page,
        'Damaged.docx',
        Buffer.from(await zip.generateAsync({ type: 'uint8array' })),
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      )
      // the editor is shown while the body parses
      const frame = await editor(page, 'docs')
      await expect.poll(() => blocked).toBe(true)
      release()
      const panel = page.locator('.editor-panel:not([hidden]) .editor-error')
      await expect(panel).toContainText('This Word file is damaged or is not a Word file.')
      await expect(panel.getByRole('button', { name: 'Try again', exact: true })).toBeVisible()
      await expect(frame.locator('.tiptap')).toHaveCount(0)
      // the shell offers nothing to save: no download, no dirty tab
      let downloaded = false
      page.on('download', () => (downloaded = true))
      await page.keyboard.press('Control+s')
      await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
      expect(downloaded).toBe(false)
    } finally {
      release()
    }
  })
})

test('Docs print shortcut reaches browser printing from the editor and the page preview', async ({
  page,
}) => {
  const frame = await openDocument(page, true)
  await frame.locator('body').evaluate(() => {
    window.print = () => {
      const selected = [
        ...document.querySelectorAll('.pagination-preview .pv-page:not(.pv-print-skip)'),
      ]
      document.body.setAttribute('data-printed', String(selected.length))
      // Each page clips a complete content clone. Inspect text inside its
      // visible clip window, rather than off-page text still present in the DOM.
      document.body.setAttribute(
        'data-printed-text',
        selected
          .map((sheet) => {
            const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT)
            const text: string[] = []
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const clip = node.parentElement?.closest('.pv-clip')
              if (!clip) continue
              const bounds = clip.getBoundingClientRect()
              const range = document.createRange()
              range.selectNodeContents(node)
              // The middle of the line: a font's box can reach over the line's own edge, so the
              // next page's first line overlaps this window by a pixel (Firefox on Windows).
              if (
                [...range.getClientRects()].some((rect) => {
                  const middle = (rect.top + rect.bottom) / 2
                  return (
                    middle > bounds.top &&
                    middle < bounds.bottom &&
                    rect.right > bounds.left &&
                    rect.left < bounds.right
                  )
                })
              ) {
                text.push(node.textContent ?? '')
              }
            }
            return text.join('')
          })
          .join('\n'),
      )
    }
  })
  await frame.locator('.tiptap').first().click()
  await page.keyboard.press('Control+p')
  const dialog = frame.locator('.print-dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Custom range', { exact: true }).check()
  await dialog.getByPlaceholder('e.g. 1,3,5-8').fill('99')
  await expect(dialog.getByRole('button', { name: 'Print', exact: true })).toBeDisabled()
  await dialog.getByLabel('All pages', { exact: true }).check()
  // A newly installed preview service worker can show an update notification
  // over the lower-right dialog buttons. Close it through its visible control.
  const updateNotice = page
    .locator('#notices .notice')
    .filter({ hasText: 'A new version of GladOffice is available. Reload to use it.' })
  await page.addLocatorHandler(updateNotice, () =>
    updateNotice.getByRole('button', { name: 'Dismiss notification' }).click(),
  )
  await dialog.getByRole('button', { name: 'Print', exact: true }).click()
  await expect(frame.locator('body')).toHaveAttribute('data-printed', '2')
  await expect(dialog).toHaveCount(0)
  await frame.getByText('View', { exact: true }).first().click()
  await frame.getByRole('button', { name: 'Page Preview', exact: true }).click()
  await expect(frame.locator('.pagination-preview .pv-page')).toHaveCount(2)
  // the preview's Export PDF writes a PDF (docs-print.spec.ts); Print stays on the shortcut
  await page.keyboard.press('Control+p')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Next page', exact: true }).click()
  await dialog.getByLabel('Current page', { exact: true }).check()
  await dialog.getByRole('button', { name: 'Print', exact: true }).click()
  await expect(frame.locator('body')).toHaveAttribute('data-printed', '1')
  await expect(frame.locator('body')).toHaveAttribute('data-printed-text', /Second page content/)
  await expect(frame.locator('body')).not.toHaveAttribute(
    'data-printed-text',
    /Document command content/,
  )
  await page.keyboard.press('Control+p')
  await dialog.getByLabel('Custom range', { exact: true }).check()
  await dialog.getByPlaceholder('e.g. 1,3,5-8').fill('1')
  await dialog.getByRole('button', { name: 'Print', exact: true }).click()
  await expect(frame.locator('body')).toHaveAttribute('data-printed', '1')
  await expect(frame.locator('body')).toHaveAttribute(
    'data-printed-text',
    /Document command content/,
  )
  await expect(frame.locator('body')).not.toHaveAttribute(
    'data-printed-text',
    /Second page content/,
  )
  await page.keyboard.press('Control+p')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(frame.locator('.pagination-preview')).toBeVisible()
})

test('Docs Home Editing is available on Mac', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel', configurable: true }),
  )
  const frame = await openDocument(page)
  const editing = frame.locator('.rb-editing')
  await expect(editing).toBeVisible()
  await editing.getByRole('button', { name: 'Find', exact: true }).click()
  await expect(frame.locator('.find-panel')).toBeVisible()
  await frame.getByText('References', { exact: true }).first().click()
  await expect(frame.getByRole('button', { name: 'Insert Footnote', exact: true })).toBeVisible()
})

test('Docs hanging indent uses browser-safe keys and remains undoable', async ({ page }) => {
  const frame = await openDocument(page)
  const content = frame.locator('.tiptap').first()
  const paragraph = content.locator('p').first()
  await content.click()
  const original = await paragraph.evaluate((element) => getComputedStyle(element).textIndent)
  await page.keyboard.press('ControlOrMeta+Alt+Shift+BracketRight')
  await expect(paragraph).toHaveCSS('text-indent', '-48px')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(paragraph).toHaveCSS('text-indent', original)
  await page.keyboard.press('ControlOrMeta+Alt+Shift+BracketRight')
  await expect(paragraph).toHaveCSS('text-indent', '-48px')
  await page.keyboard.press('ControlOrMeta+Alt+Shift+BracketLeft')
  await expect(paragraph).toHaveCSS('text-indent', original)
  await expect(page.locator('.tab')).toHaveCount(1)
  expect(page.context().pages()).toHaveLength(1)
})

test('Docs Ctrl+Shift+Z redoes and does nothing with nothing to redo', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.docs').click()
  const frame = await editor(page, 'docs')
  const body = frame.locator('.tiptap').first()
  await expect(body).toBeFocused()
  await page.keyboard.type('Kept text')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(body).not.toContainText('Kept text')
  await page.keyboard.press('ControlOrMeta+y')
  await expect(body).toContainText('Kept text')
  // nothing left to redo: the key must not undo instead
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(body).toContainText('Kept text')
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(body).toContainText('Kept text')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(body).toContainText('Kept text')
})

test('Docs editor keys work right after a document opens, before any click', async ({ page }) => {
  test.slow()
  // a new document from Home
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.docs').click()
  let frame = await editor(page, 'docs')
  await expect(frame.locator('.tiptap')).toBeFocused()
  await page.keyboard.type('Typed at once')
  await expect(frame.locator('.tiptap')).toContainText('Typed at once')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(frame.locator('.tiptap')).not.toContainText('Typed at once')
  await page.keyboard.press('ControlOrMeta+/')
  await expect(frame.getByRole('dialog', { name: 'Keyboard Shortcuts' })).toBeVisible()

  // an opened document
  frame = await openDocument(page)
  await expect(frame.locator('.tiptap')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+f')
  await expect(frame.locator('.find-panel')).toBeVisible()
})
