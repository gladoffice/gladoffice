// SPDX-License-Identifier: Apache-2.0
// The shell's dialogs take the one dialog frame (docs/spec/shell.md, UI consistency):
// radius 10 px, a 1 px border, 20 px padding, the title 15 px/600, a 28 px close button
// at the inline end of the title bar, the actions at the end with the primary last and
// filled with the kind colour.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { closeActive, editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('./')
})

/** the frame's measurements, read in the page */
async function measureFrame(dialog: Locator) {
  return dialog.evaluate((element) => {
    const css = (el: Element | null) => (el ? getComputedStyle(el) : null)
    const frame = css(element)!
    const header = element.querySelector('.gladoffice-dialog-header')
    const title = header?.querySelector('.gladoffice-dialog-title') ?? null
    const close = header?.querySelector<HTMLElement>('.gladoffice-dialog-close') ?? null
    const actions = element.querySelector('.gladoffice-dialog-actions')
    const buttons = actions ? [...actions.querySelectorAll('button')] : []
    const last = buttons.at(-1)
    const headerBox = header?.getBoundingClientRect()
    const closeBox = close?.getBoundingClientRect()
    const titleBox = title?.getBoundingClientRect()
    const actionsBox = actions?.getBoundingClientRect()
    const lastBox = last?.getBoundingClientRect()
    const rtl = frame.direction === 'rtl'
    return {
      radius: frame.borderTopLeftRadius,
      border: `${frame.borderTopWidth} ${frame.borderTopStyle}`,
      padding: frame.paddingTop,
      titleSize: css(title)?.fontSize,
      titleWeight: css(title)?.fontWeight,
      closeSize: closeBox && `${closeBox.width}x${closeBox.height}`,
      closeLabel: close?.getAttribute('aria-label'),
      closeEmpty: close?.textContent?.trim() === '',
      // the close button sits at the header's inline end, after the title
      closeAtEnd:
        !!headerBox &&
        !!closeBox &&
        !!titleBox &&
        (rtl
          ? closeBox.left - headerBox.left < 8 && closeBox.right <= titleBox.left
          : headerBox.right - closeBox.right < 8 && closeBox.left >= titleBox.right),
      justify: css(actions)?.justifyContent,
      primaryLast: !!last?.classList.contains('gladoffice-dialog-primary'),
      primaries: actions?.querySelectorAll('.gladoffice-dialog-primary').length ?? 0,
      lastAtEnd:
        !!actionsBox &&
        !!lastBox &&
        (rtl ? lastBox.left - actionsBox.left < 1 : actionsBox.right - lastBox.right < 1),
      primaryFill: css(last ?? null)?.backgroundColor,
      accent: getComputedStyle(element).getPropertyValue('--accent').trim(),
    }
  })
}

/** the colour a CSS colour value computes to, in the dialog's own context */
const computed = (dialog: Locator, value: string) =>
  dialog.evaluate((element, colour) => {
    const probe = element.ownerDocument.createElement('span')
    probe.style.color = colour
    element.append(probe)
    const result = getComputedStyle(probe).color
    probe.remove()
    return result
  }, value)

async function expectFrame(dialog: Locator, { actions = true } = {}) {
  await expect(dialog).toBeVisible()
  const frame = await measureFrame(dialog)
  expect(frame.radius).toBe('10px')
  expect(frame.border).toBe('1px solid')
  expect(frame.padding).toBe('20px')
  expect(frame.titleSize).toBe('15px')
  expect(frame.titleWeight).toBe('600')
  expect(frame.closeSize).toBe('28x28')
  expect(frame.closeLabel).toBeTruthy()
  expect(frame.closeEmpty).toBe(true)
  expect(frame.closeAtEnd).toBe(true)
  if (!actions) return frame
  expect(frame.justify).toBe('flex-end')
  expect(frame.primaryLast).toBe(true)
  expect(frame.primaries).toBe(1)
  expect(frame.lastAtEnd).toBe(true)
  return frame
}

async function saveAs(page: Page, kind: 'docs' | 'image', colour: string) {
  await page.locator(`.create-card.${kind}`).click()
  const root = await editor(page, kind)
  await root.locator('.gladoffice-file-menu-trigger').click()
  await root.getByRole('menuitem', { name: /^Save As…/ }).click()
  const dialog = page.locator('#save-format-dialog')
  const frame = await expectFrame(dialog)
  // the primary is filled with the kind's colour (the File button's)
  expect(frame.primaryFill).toBe(await computed(dialog, colour))
  expect(frame.primaryFill).toBe(await computed(dialog, frame.accent))
  // the close button closes it as Cancel
  await dialog.locator('.gladoffice-dialog-close').click()
  await expect(dialog).toBeHidden()
}

test('shell: Save As type from a Docs tab uses the shared dialog frame', async ({ page }) => {
  await saveAs(page, 'docs', 'var(--gladoffice-docs-accent)')
})

test('shell: Save As type from an Image tab uses the shared dialog frame', async ({ page }) => {
  await saveAs(page, 'image', 'var(--kind-image-accent)')
})

test('shell: Install uses the shared dialog frame', async ({ page }) => {
  await page.locator('#download-button').click()
  const dialog = page.locator('#install-dialog')
  await expectFrame(dialog, { actions: false })
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toBeHidden()
})

test('shell: the confirm dialog uses the shared dialog frame', async ({ page }) => {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open or drop a file', exact: false }).click()
  await (
    await chooser
  ).setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') })
  await expect(page.locator('.tab')).toHaveCount(1)
  await closeActive(page)
  await page.getByRole('button', { name: 'Clear history', exact: true }).click()
  const dialog = page.locator('#confirm-dialog')
  const frame = await expectFrame(dialog)
  // a question that serves no tab: the shell's accent
  expect(frame.primaryFill).toBe(await computed(dialog, frame.accent))
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.locator('#recent-count')).toHaveText('1')
})
