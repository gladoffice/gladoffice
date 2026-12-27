// SPDX-License-Identifier: Apache-2.0
// Keyboard regressions of the interface (docs/spec/accessibility.md, Keyboard regressions): the
// skip link, the tab strip without nested controls, Escape and focus return in the File menu,
// and the way out of every editor (Shift+Tab from File, F6 from anywhere). The test names are the acceptance list in the spec.
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { homeCardRegistry, type HomeCardEntry } from '../../apps/web/src/shell-registry'
import {
  editor,
  fallbackFileApis,
  feature3d,
  featureSvg,
  featureVideo,
  fileMenuItem,
  openFile,
  repoRoot,
} from './helpers'
import { caretKey, tabKey } from './helpers/keyboard'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** where the keyboard focus is: the shell, or inside the open editor (its frame or its element) */
function focusPlace(page: Page): Promise<'shell' | 'editor' | 'body'> {
  return page.evaluate(() => {
    const active = document.activeElement
    if (!active || active === document.body) return 'body'
    const panel = document.querySelector('.editor-panel:not([hidden])')
    return panel?.contains(active) ? 'editor' : 'shell'
  })
}

/** the class of the focused element, followed into the editor's frame */
function focusedClass(page: Page): Promise<string> {
  return page.evaluate(() => {
    let element = document.activeElement
    while (element instanceof HTMLIFrameElement && element.contentDocument)
      element = element.contentDocument.activeElement
    return element ? String(element.className) : ''
  })
}

test('the skip link is the first Tab stop and moves the focus into the open editor', async ({
  page,
}) => {
  await page.goto('./')
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  // the skip link comes before the top bar's first control (the open editor's frame keeps
  // the browser's Tab starting point, so the walk starts from the logo backwards)
  await page.locator('.shell-bar .brand').focus()
  await page.keyboard.press(tabKey(page, true))
  const skip = page.locator('.skip-link')
  await expect(skip).toBeFocused()
  await expect(skip).toHaveText('Skip to editor')
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  expect(await focusPlace(page)).toBe('editor')
  expect(await focusedClass(page)).toContain('gladoffice-file-menu-trigger')
})

test("the skip link on Home moves the focus to Home's content", async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.create-card').first()).toBeVisible()
  await page.keyboard.press(tabKey(page))
  const skip = page.locator('.skip-link')
  await expect(skip).toBeFocused()
  await expect(skip).toHaveText('Skip to content')
  await page.keyboard.press('Enter')
  await expect(page.locator('#panels')).toBeFocused()
  // the next Tab lands in Home, past the top bar
  await page.keyboard.press(tabKey(page))
  expect(await page.evaluate(() => !!document.activeElement?.closest('#panels'))).toBe(true)
})

test('the tab close icon is not a nested control and Delete closes the tab', async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-card.code').click()
  await editor(page, 'code')
  const tab = page.locator('.tab[aria-selected="true"]')
  await expect(tab.locator('.tab-close')).toHaveAttribute('aria-hidden', 'true')
  await expect(tab.locator('[role="button"], button, [tabindex]')).toHaveCount(0)
  await tab.focus()
  await page.keyboard.press('Delete')
  await expect(page.locator('.tab')).toHaveCount(0)
})

for (const kind of ['docs', 'sheets'] as const)
  test(`${kind}: Escape in Version history gives the focus back to the editor`, async ({
    page,
  }) => {
    await page.goto('./')
    await page.locator(`.create-card.${kind}`).click()
    const frame = await editor(page, kind)
    await frame.locator('.gladoffice-file-menu-trigger').press('Enter')
    await frame.getByRole('menuitem', { name: /Version history/ }).press('Enter')
    const dialog = page.locator('#version-history-dialog')
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    // on a control or the document of the editor, not on the body of its page
    await expect
      .poll(() =>
        page.evaluate(() => {
          const inner = (document.activeElement as HTMLIFrameElement | null)?.contentDocument
          return !!inner?.activeElement && inner.activeElement !== inner.body
        }),
      )
      .toBe(true)
  })

test('a ScreenTip shows above a modal dialog', async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-card.docs').click()
  const frame = await editor(page, 'docs')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Insert', exact: true }).click()
  await frame.locator('.ribbon-body').getByRole('button', { name: 'Bookmark', exact: true }).click()
  const dialog = frame.getByRole('dialog', { name: 'Bookmark', exact: true })
  await dialog.getByRole('textbox').fill('Here')
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await dialog.locator('.bookmark-del').hover()
  const tip = frame.locator('.ui-screentip')
  await expect(tip).toBeVisible()
  // in the top layer, which draws the last one opened on top; a hit test cannot tell, as the
  // tip, outside the modal dialog, is inert
  expect(await tip.evaluate((el) => el.matches(':popover-open'))).toBe(true)
})

test('SVG Export: Tab goes from the close button to Download, past the preview', async ({
  page,
}) => {
  test.skip(!featureSvg, 'this build has no SVG editor')
  await page.goto('./')
  await page.locator('.create-card.svg').click()
  const root = await editor(page, 'svg')
  await root.locator('.gladoffice-file-menu-trigger').press('Enter')
  await root
    .getByRole('menuitem', { name: /^Export/ })
    .first()
    .press('Enter')
  const dialog = page.locator('.export-dialog')
  const close = dialog.locator('[data-close]')
  await expect(close).toBeFocused()
  const download = dialog.locator('.gladoffice-dialog-primary')
  const at = (el: Element) => el === document.activeElement
  for (let i = 0; i < 40 && !(await download.evaluate(at)); i++) {
    await page.keyboard.press(tabKey(page))
    await expect(close).not.toBeFocused()
  }
  await expect(download).toBeFocused()
})

test("a toast's Undo works while a modal dialog is open", async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-card.slides').click()
  const frame = await editor(page, 'slides')
  const slides = frame.locator('[data-slide-rail] [data-page-thumb]')
  await expect(slides).toHaveCount(1)
  await slides.first().press('Enter')
  await expect(slides).toHaveCount(2)
  await slides.nth(1).press('Delete')
  await expect(slides).toHaveCount(1)
  const undo = frame.locator('.app-toast-action')
  // the toast waits while the pointer is on it
  await undo.hover()
  await frame.locator('.gladoffice-shortcuts-button').press('Enter')
  await expect(frame.locator('dialog.gladoffice-shortcuts')).toBeVisible()
  await undo.click()
  await expect(slides).toHaveCount(2)
})

test('Sheets: the ribbon tabs take the arrow keys, and the Watch Window takes the focus and gives it back', async ({
  page,
}) => {
  await page.goto('./')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const tab = (name: string) => frame.getByRole('tab', { name, exact: true })
  await tab('Home').focus()
  await page.keyboard.press('ArrowRight')
  await expect(tab('Insert')).toBeFocused()
  await expect(tab('Home')).toHaveAttribute('aria-selected', 'true')
  await tab('Formulas').press('Enter')
  await expect(tab('Formulas')).toHaveAttribute('aria-selected', 'true')
  const watch = frame.locator('.ribbon').getByRole('button', { name: /^Watch Window/ })
  await watch.press('Enter')
  const panel = frame.locator('.watch-window')
  await expect(panel.locator('.watch-add')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(watch).toBeFocused()
})

test("Sheets: a dialog's tabs take the arrow keys, and Delete in Name Manager keeps the focus in the dialog", async ({
  page,
}) => {
  // wide enough that no ribbon group folds its buttons away
  await page.setViewportSize({ width: 1600, height: 800 })
  await page.goto('./')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const ribbonTab = frame.getByRole('tab', { name: 'Formulas', exact: true })
  await frame
    .locator('.ribbon')
    .getByRole('button', { name: /^Format Cells/ })
    .press('Enter')
  const cells = frame.getByRole('dialog', { name: 'Format Cells' })
  const tab = (name: string) => cells.getByRole('tab', { name, exact: true })
  await tab('Number').focus()
  await page.keyboard.press('ArrowRight')
  await expect(tab('Alignment')).toBeFocused()
  await expect(tab('Number')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(tab('Alignment')).toHaveAttribute('aria-selected', 'true')
  await expect(tab('Number')).toHaveAttribute('tabindex', '-1')
  await page.keyboard.press('Escape')
  await expect(cells).toHaveCount(0)

  await ribbonTab.press('Enter')
  await frame
    .locator('.ribbon')
    .getByRole('button', { name: /^Name Manager/ })
    .press('Enter')
  const names = frame.getByRole('dialog', { name: 'Name Manager' })
  await names.getByRole('textbox', { name: 'Name', exact: true }).fill('Discount_rate')
  await names.getByRole('textbox', { name: 'Refers to' }).fill('Sheet1!$A$1')
  await names.getByRole('button', { name: 'Add', exact: true }).press('Enter')
  const remove = names.getByRole('button', { name: 'Delete name' })
  await remove.press('Enter')
  await expect(remove).toHaveCount(0)
  expect(await names.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true)
})

test('Sheets: the Gridlines button of the sheet bar shows the focus ring', async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const button = frame.locator('button[data-u-command="sheet.command.toggle-gridlines"]')
  // a key press makes the browser show the ring of a focus set by script
  await frame.locator('.gladoffice-file-menu-trigger').press('Shift')
  await button.focus()
  await expect(button).toHaveCSS('outline-style', 'solid')
  await expect(button).toHaveCSS('outline-width', '2px')
})

test('e-book: Tab goes through the page to Next page and on, and Escape in the side panel gives the focus back to its button', async ({
  page,
}) => {
  await page.goto('./')
  await openFile(page, resolve(repoRoot, 'e2e/fixtures/conversion-matrix/matrix.epub'))
  const root = await editor(page, 'ebook')
  const named = (name: string) => root.getByRole('button', { name, exact: true })
  // the page has been laid out: its place is known
  await expect(root.locator('.eb-chapter')).not.toBeEmpty()
  await named('Previous page').focus()
  const next = named('Next page')
  const isFocused = () => next.evaluate((el) => el === document.activeElement)
  for (let i = 0; i < 10 && !(await isFocused()); i++) await page.keyboard.press(tabKey(page))
  await expect(next).toBeFocused()
  await page.keyboard.press(tabKey(page))
  await expect(root.getByRole('slider', { name: 'Reading progress' })).toBeFocused()

  const panel = named('Contents, bookmarks and notes')
  await panel.press('Enter')
  const tab = (name: string) => root.getByRole('tab', { name, exact: true })
  await tab('Contents').focus()
  await page.keyboard.press('ArrowRight')
  await expect(tab('Bookmarks')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(root.locator('.eb-panel')).toHaveCount(0)
  await expect(panel).toBeFocused()
})

test("a viewer's Next page hands the focus on at the last page", async ({ page }) => {
  await page.goto('./')
  await openFile(page, resolve(repoRoot, 'packages/djvu/tests/fixtures/bundle.djvu'))
  const root = await editor(page, 'paged')
  const next = root.locator('[data-pv-next]')
  await expect(next).toBeEnabled()
  await next.focus()
  for (let i = 0; i < 20 && (await next.isEnabled()); i++) await page.keyboard.press('Enter')
  await expect(next).toBeDisabled()
  await expect(root.locator('[data-pv-page]')).toBeFocused()
})

test('Email: Tab goes into an HTML message and out of it, the keys scroll it, and F6 leaves it', async ({
  page,
  browserName,
}, testInfo) => {
  const path = testInfo.outputPath('long.eml')
  const type = 'Content-Type: text/html; charset=utf-8'
  await writeFile(path, `Subject: Long\r\n${type}\r\n\r\n${'<p>A line</p>'.repeat(200)}`)
  await page.goto('./')
  await openFile(page, path)
  const root = await editor(page, 'email')
  const frame = root.locator('[data-email-body]')
  await expect(frame).toHaveAccessibleName('Message')
  // the message has no link: the page itself takes the focus
  const message = page.frameLocator('.editor-panel:not([hidden]) [data-email-body]').locator('html')
  await expect(message.locator('p').first()).toBeVisible()
  await root.locator('.gladoffice-file-menu-trigger').focus()
  const inMessage = () => frame.evaluate((el) => el === document.activeElement)
  for (let i = 0; i < 10 && !(await inMessage()); i++) await page.keyboard.press(tabKey(page))
  await expect(frame).toBeFocused()
  // Firefox gives the focus to the document, which no style can show
  if (browserName !== 'firefox')
    expect(await message.evaluate((el) => getComputedStyle(el, '::after').borderTopStyle)).toBe(
      'solid',
    )
  await page.keyboard.press('PageDown')
  await expect.poll(() => message.evaluate(() => scrollY)).toBeGreaterThan(0)
  await page.keyboard.press('F6')
  await expect(page.locator('.tab[aria-selected="true"]')).toBeFocused()
  await page.keyboard.press('F6')
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeFocused()
  // and Tab is no trap in it
  for (let i = 0; i < 10 && !(await inMessage()); i++) await page.keyboard.press(tabKey(page))
  await expect(frame).toBeFocused()
  // the message is the page's last stop: headless Firefox has no address bar to go on to, so there
  // the way out is back
  await page.keyboard.press(tabKey(page, browserName === 'firefox'))
  await expect(frame).not.toBeFocused()
})

test('Code & Text: the diff view opens the lines it folds from the keyboard, and Escape goes back to the text', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('lines.txt')
  await writeFile(path, Array.from({ length: 40 }, (_, i) => `line ${i + 1}\n`).join(''))
  await page.goto('./')
  await openFile(page, path)
  const code = await editor(page, 'code')
  const text = code.locator('.code-body .cm-content')
  await expect(text).toContainText('line 1')
  await text.click()
  await page.keyboard.press(caretKey('ControlOrMeta+End'))
  await page.keyboard.type('new')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press(caretKey('Home'))
  await page.keyboard.type('edited ')
  await expect(text).toContainText('edited line 39')
  const download = page.waitForEvent('download')
  await page.keyboard.press('ControlOrMeta+s')
  await download
  await fileMenuItem(page, /^Version history…/)
  const dialog = page.locator('#version-history-dialog')
  await dialog.locator('.version-row').last().click()
  await dialog.getByRole('button', { name: 'Compare with current' }).press('Enter')
  const diff = code.locator('.code-diff')
  await expect(diff.locator('[data-command="diff.close"]')).toBeFocused()
  const current = diff.locator('.cm-merge-b .cm-content')
  await expect(diff.locator('.cm-merge-a .cm-content')).toHaveAccessibleName(/^Version of /)
  await expect(current).toHaveAccessibleName('Current text')
  const folds = diff.locator('.cm-collapsedLines')
  await expect(folds).toHaveCount(2)
  await expect(folds.last()).toHaveAttribute('tabindex', '0')
  const onFold = () => folds.last().evaluate((el) => el === el.ownerDocument.activeElement)
  for (let i = 0; i < 6 && !(await onFold()); i++) await page.keyboard.press(tabKey(page))
  await expect(folds.last()).toBeFocused()
  await expect(folds.last()).toHaveCSS('outline-style', 'solid')
  await page.keyboard.press('Enter')
  await expect(folds).toHaveCount(0)
  await expect(current).toBeFocused()
  await expect(current).toContainText('line 10')
  const changes = current.locator('.cm-changedLine')
  await expect(changes.first()).toHaveText('edited line 39')
  await expect(changes.last()).toHaveText('new')
  const caretLine = () =>
    current.evaluate(
      (el) =>
        el.ownerDocument.getSelection()?.focusNode?.parentElement?.closest('.cm-line')?.textContent,
    )
  await page.keyboard.press(caretKey('ControlOrMeta+End'))
  await expect.poll(caretLine).toBe('new')
  await page.keyboard.press('ArrowUp')
  await expect.poll(caretLine).toBe('line 40')
  await page.keyboard.press('ArrowUp')
  await expect.poll(caretLine).toBe('edited line 39')
  await page.keyboard.press('Escape')
  await expect(diff).toHaveCount(0)
  await expect(text).toBeFocused()
})

test('Export video: every option shows its focus, and the focus stays in the dialog while the video is made', async ({
  page,
}) => {
  await page.goto('./')
  await page.locator('.create-card.design').click()
  const frame = await editor(page, 'design')
  const file = frame.locator('.gladoffice-file-menu-trigger')
  await file.press('Enter')
  const item = frame.getByRole('menuitem', { name: /^Export design/ })
  await expect(item).toBeVisible()
  const walk = async (target: Locator, key = tabKey(page)) => {
    await expect(target).toBeAttached()
    for (
      let i = 0;
      i < 40 && !(await target.evaluate((el) => el === el.ownerDocument.activeElement));
      i++
    )
      await page.keyboard.press(key)
    await expect(target).toBeFocused()
  }
  await walk(item, 'ArrowDown')
  await page.keyboard.press('Enter')
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  const video = dialog.locator('[data-export-format="video"]')
  await walk(video)
  await page.keyboard.press('Enter')
  await expect(video).toHaveAttribute('aria-pressed', 'true')
  const sound = dialog.getByTestId('export-sound')
  await walk(sound)
  // the check box itself is hidden: its drawn box has the ring
  await expect(dialog.locator('[data-testid="export-sound"] + .artboard-checkbox')).toHaveCSS(
    'outline-style',
    'solid',
  )
  const checked = await sound.isChecked()
  await page.keyboard.press('Space')
  await expect(sound).toBeChecked({ checked: !checked })

  const footer = dialog.locator('.modal-footer [role="group"]')
  const start = dialog.getByRole('button', { name: 'Export', exact: true })
  await expect(start).toBeEnabled()
  await walk(start)
  // Keep the encoder probe pending until Cancel, then let export observe the abort.
  const resume = await dialog.evaluateHandle(() => {
    let release!: () => void
    const ready = new Promise<void>((resolve) => {
      release = resolve
    })
    if (window.VideoEncoder) {
      const probe = VideoEncoder.isConfigSupported.bind(VideoEncoder)
      VideoEncoder.isConfigSupported = async (config) => {
        await ready
        return probe(config)
      }
    }
    return release
  })
  await page.keyboard.press('Enter')
  const cancel = dialog.locator('[data-command="dialog.export-footer.Cancel"]')
  await expect(cancel).toBeVisible()
  await expect(footer).toBeFocused()
  await page.keyboard.press(tabKey(page))
  await expect(cancel).toBeFocused()
  await page.keyboard.press('Enter')
  await resume.evaluate((release) => release())
  await expect(start).toBeEnabled()
  await expect(footer.getByRole('alert')).toHaveCount(0)
  await expect(footer).toBeFocused()
  await page.keyboard.press(tabKey(page))
  await expect(start).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(file).toBeFocused()
})

test('Resize design: the check box shows its focus', async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-card.design').click()
  const frame = await editor(page, 'design')
  await fileMenuItem(page, /^Resize design$/)
  const box = frame.getByRole('dialog', { name: 'Resize design' }).getByRole('checkbox')
  // by Tab, as a person gets there: Firefox shows no ring for a focus set by script
  await expect(box).toBeVisible()
  const isFocused = () => box.evaluate((el) => el === el.ownerDocument.activeElement)
  for (let i = 0; i < 40 && !(await isFocused()); i++) await page.keyboard.press(tabKey(page))
  await expect(box).toBeFocused()
  await expect(box.locator('+ .artboard-checkbox')).toHaveCSS('outline-style', 'solid')
})

test("Home: a section's Move button keeps the focus", async ({ page }) => {
  await page.goto('./')
  const sections = page.locator('[data-home-section]')
  await expect(sections).toHaveCount(3)
  const first = (await sections.first().getAttribute('data-home-section'))!
  const tools = page.locator(`[data-home-section="${first}"] .home-section-tools button`)
  const down = tools.nth(1)
  await down.press('Enter')
  await expect(sections.nth(1)).toHaveAttribute('data-home-section', first)
  await expect(down).toBeFocused()
  // at the end the button is off: the other one, Move up, has the focus
  await page.keyboard.press('Enter')
  await expect(sections.nth(2)).toHaveAttribute('data-home-section', first)
  await expect(tools.nth(0)).toBeFocused()
})

const on = { svg: featureSvg, video: featureVideo, '3d': feature3d }
const cards = (homeCardRegistry as readonly HomeCardEntry[]).filter(
  (card) => !card.feature || on[card.feature],
)

for (const card of cards) {
  test(`${card.id}: Escape closes the File menu and the focus returns to File`, async ({
    page,
  }) => {
    await page.goto('./')
    await page.locator(`.create-card.${card.id}`).click()
    const root = await editor(page, card.kind)
    const file = root.locator('.gladoffice-file-menu-trigger')
    await file.focus()
    await page.keyboard.press('Enter')
    await expect(root.getByRole('menu').first()).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(root.getByRole('menu')).toHaveCount(0)
    await expect(file).toBeFocused()
  })

  test(`${card.id}: Shift+Tab leaves the editor, and F6 goes to the top bar and back`, async ({
    page,
  }) => {
    await page.goto('./')
    await page.locator(`.create-card.${card.id}`).click()
    const root = await editor(page, card.kind)
    const file = root.locator('.gladoffice-file-menu-trigger')
    // Shift+Tab from File goes back to the shell's top bar (Audio's editor, which takes the
    // keys as a whole, is one stop before its File button)
    await file.focus()
    for (let i = 0; i < 3 && (await focusPlace(page)) === 'editor'; i++)
      await page.keyboard.press('Shift+Tab')
    // Sheets' grid takes Shift+Tab (the previous cell) once it has the focus: F6 is its way out
    if (card.id === 'sheets' && (await focusPlace(page)) === 'editor')
      await page.keyboard.press('F6')
    // the editor's frame asks the shell to take the focus with a message
    await expect.poll(() => focusPlace(page)).not.toBe('editor')
    // deep in the editor (a surface that keeps Tab for itself included), F6 is the way out
    await file.focus()
    for (let i = 0; i < 25; i++) await page.keyboard.press('Tab')
    if ((await focusPlace(page)) === 'editor') {
      await page.keyboard.press('F6')
      await expect(page.locator('.tab[aria-selected="true"]')).toBeFocused()
    }
    await page.keyboard.press('F6')
    await expect(file).toBeFocused()
  })
}
