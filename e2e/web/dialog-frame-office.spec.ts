// SPDX-License-Identifier: Apache-2.0
// The one dialog frame in the Office family (docs/spec/shell.md, UI consistency › One dialog
// frame): Docs Paragraph, Sheets Insert Function and PDF Page size are the shared card (10 px
// radius, 1 px border, 20 px padding), the title at the start (15 px, 600) and a 28 px close
// button at the end, the actions at the bottom end with the primary last, filled with the
// kind colour (the editor's own --accent) and readable (4.5:1), in both themes; the close
// button and Escape both close the dialog.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'

test.setTimeout(300_000)

interface Frame {
  radius: string
  borderWidth: string
  borderStyle: string
  padding: string[]
  titleSize: string
  titleWeight: string
  titleRight: number
  closeWidth: number
  closeHeight: number
  closeRight: number
  closeText: string
  closeLabel: string
  closeLast: boolean
  cardRight: number
  cardLeft: number
  actionsJustify: string
  actionsRight: number
  buttonRights: number[]
  buttonHeights: number[]
  primaryIsLast: boolean
  primaryCount: number
  primaryBackground: string
  accent: string
  primaryColour: string
}

/** The card's measurements, in the editor's own document (plain data). */
function measure(card: Locator): Promise<Frame> {
  return card.evaluate((element): Frame => {
    const css = (el: Element) => getComputedStyle(el)
    const box = (el: Element) => el.getBoundingClientRect()
    const one = (selector: string) => element.querySelector(selector)!
    const buttons = [...one('.gladoffice-dialog-actions').querySelectorAll('button')]
    const primary = one('.gladoffice-dialog-actions .gladoffice-dialog-primary')
    const header = one('.gladoffice-dialog-header')
    // the kind colour as the page paints it: a probe filled with the editor's --accent
    const probe = element.ownerDocument.createElement('i')
    probe.style.cssText = 'position:absolute;background:var(--accent)'
    element.append(probe)
    const accent = css(probe).backgroundColor
    probe.remove()
    return {
      radius: css(element).borderTopLeftRadius,
      borderWidth: css(element).borderTopWidth,
      borderStyle: css(element).borderTopStyle,
      padding: ['Top', 'Right', 'Bottom', 'Left'].map((side) =>
        css(element).getPropertyValue(`padding-${side.toLowerCase()}`),
      ),
      titleSize: css(one('.gladoffice-dialog-title')).fontSize,
      titleWeight: css(one('.gladoffice-dialog-title')).fontWeight,
      titleRight: box(one('.gladoffice-dialog-title')).right,
      closeWidth: box(one('.gladoffice-dialog-close')).width,
      closeHeight: box(one('.gladoffice-dialog-close')).height,
      closeRight: box(one('.gladoffice-dialog-close')).right,
      closeText: (one('.gladoffice-dialog-close').textContent ?? '').trim(),
      closeLabel: one('.gladoffice-dialog-close').getAttribute('aria-label') ?? '',
      closeLast: header.lastElementChild === one('.gladoffice-dialog-close'),
      cardRight: box(element).right,
      cardLeft: box(element).left,
      actionsJustify: css(one('.gladoffice-dialog-actions')).justifyContent,
      actionsRight: box(one('.gladoffice-dialog-actions')).right,
      buttonRights: buttons.map((button) => box(button).right),
      buttonHeights: buttons.map((button) => box(button).height),
      primaryIsLast: buttons.at(-1) === primary,
      primaryCount: element.querySelectorAll(
        '.gladoffice-dialog-actions .gladoffice-dialog-primary',
      ).length,
      primaryBackground: css(primary).backgroundColor,
      accent,
      primaryColour: css(primary).color,
    }
  })
}

const channels = (colour: string) =>
  colour
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map(Number)
function luminance(colour: string) {
  const [r, g, b] = channels(colour).map((value) => {
    const c = value / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

/** The frame's values (shell.md): one card for every editor. */
function expectFrame(found: Frame) {
  expect(found.radius).toBe('10px')
  expect(found.borderWidth).toBe('1px')
  expect(found.borderStyle).toBe('solid')
  expect(found.padding).toEqual(['20px', '20px', '20px', '20px'])
  expect(found.titleSize).toBe('15px')
  expect(found.titleWeight).toBe('600')
  // the close button: 28 px, drawn in CSS (no content), the last of the title bar, at the end
  expect([found.closeWidth, found.closeHeight]).toEqual([28, 28])
  expect(found.closeText).toBe('')
  expect(found.closeLabel).not.toBe('')
  expect(found.closeLast).toBe(true)
  expect(found.closeRight).toBeGreaterThan(found.titleRight)
  // 1 px border + 20 px padding, less the button's 6 px pull into the padding
  expect(found.cardRight - found.closeRight).toBeCloseTo(15, 0)
  // the actions at the end: the last button at the content edge, every button 32 px tall
  expect(found.actionsJustify).toBe('flex-end')
  expect(found.actionsRight - Math.max(...found.buttonRights)).toBeLessThan(1.5)
  expect(found.cardRight - found.actionsRight).toBeCloseTo(21, 0)
  expect(found.buttonHeights.every((height) => height === 32)).toBe(true)
  // one primary, the last button, in the kind colour, readable on it
  expect(found.primaryCount).toBe(1)
  expect(found.primaryIsLast).toBe(true)
  expect(found.primaryBackground).toBe(found.accent)
  expect(contrast(found.primaryColour, found.primaryBackground)).toBeGreaterThanOrEqual(4.5)
}

/** The close button and Escape both close it; `reopen` opens the same dialog again. */
async function closes(page: Page, card: Locator, reopen: () => Promise<void>) {
  await card.locator('.gladoffice-dialog-close').click()
  await expect(card).toHaveCount(0)
  await reopen()
  await expect(card).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
}

async function start(page: Page, theme: string) {
  await fallbackFileApis(page)
  await page.addInitScript((value) => {
    localStorage.setItem('gladoffice.ui.theme', value)
    localStorage.setItem('gladoffice.ui.language', 'en')
  }, theme)
  await page.goto('/')
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(theme, () => {
    test.use({ colorScheme: theme })

    test(`Docs Paragraph is the shared dialog frame in ${theme}`, async ({ page }) => {
      await start(page, theme)
      await dropFile(
        page,
        'Frame.docx',
        Buffer.from(await buildDocx({ bodyXml: '<w:p><w:r><w:t>Frame target</w:t></w:r></w:p>' })),
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      )
      const frame = await editor(page, 'docs')
      const content = frame.locator('.editor-scroll .tiptap').first()
      await expect(content).toHaveText('Frame target')
      await content.click()
      const open = async () => {
        await content.click()
        await content.press('ControlOrMeta+Alt+m')
      }
      await open()
      const card = frame.locator('dialog.gladoffice-dialog')
      await expect(card).toBeVisible()
      await expect(card.getByRole('heading', { name: 'Paragraph', exact: true })).toBeVisible()
      expectFrame(await measure(card))
      // the first field takes the focus, not the close button
      await expect(card.locator('.gladoffice-dialog-close')).not.toBeFocused()
      await closes(page, card, open)
    })

    test(`Sheets Insert Function is the shared dialog frame in ${theme}`, async ({ page }) => {
      await start(page, theme)
      await dropFile(page, 'Frame.csv', Buffer.from('Fruit,Count\napple,3\npear,5\n'), 'text/csv')
      const frame = await editor(page, 'sheets')
      await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
      const open = async () => {
        const tab = frame.locator('.ribbon-tabs').getByRole('button', {
          name: 'Formulas',
          exact: true,
        })
        if ((await tab.getAttribute('aria-current')) !== 'true') await tab.click()
        // the ribbon folds its groups again when a web font arrives
        await frame.locator('body').evaluate(() => document.fonts.ready.then(() => undefined))
        const group = frame.locator('.ribbon-group[aria-label="Function Library"]')
        const folded = group.locator('.ribbon-group-fold')
        if (await folded.count()) await folded.click()
        await group
          .getByRole('button', { name: /^Insert Function/ })
          .and(frame.locator('button:not(.ribbon-group-fold)'))
          .click()
      }
      await open()
      const card = frame.locator('dialog.gladoffice-dialog')
      await expect(card).toBeVisible()
      await expect(card.getByRole('heading', { name: /^Insert Function/ })).toBeVisible()
      expectFrame(await measure(card))
      await expect(card.locator('.gladoffice-dialog-close')).not.toBeFocused()
      await closes(page, card, open)
    })

    test(`PDF Page size is the shared dialog frame in ${theme}`, async ({ page }) => {
      await start(page, theme)
      const pdf = await PDFDocument.create()
      pdf.addPage([400, 600]).drawText('Frame page', { x: 30, y: 500, size: 16 })
      await dropFile(page, 'Frame.pdf', Buffer.from(await pdf.save()), 'application/pdf')
      const frame = await editor(page, 'pdf')
      await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
      const open = async () => {
        const tab = frame.getByTestId('tab-pages')
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
        await frame
          .locator('#pdf-ribbon-panel')
          .getByRole('button', { name: 'Page size', exact: true })
          .click()
      }
      await open()
      const card = frame.getByTestId('page-tools-dialog')
      await expect(card).toBeVisible()
      await expect(card).toHaveClass(/gladoffice-dialog/)
      await expect(card.getByRole('heading', { name: 'Page size', exact: true })).toBeVisible()
      expectFrame(await measure(card))
      await closes(page, card, open)
    })

    test(`PDF Document properties, a Modal dialog, is the shared frame in ${theme}`, async ({
      page,
    }) => {
      await start(page, theme)
      const pdf = await PDFDocument.create()
      pdf.addPage([400, 600]).drawText('Frame page', { x: 30, y: 500, size: 16 })
      await dropFile(page, 'Frame.pdf', Buffer.from(await pdf.save()), 'application/pdf')
      const frame = await editor(page, 'pdf')
      await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
      const open = async (): Promise<void> => {
        await frame.locator('.gladoffice-file-menu-trigger').click()
        await frame.getByRole('menuitem', { name: /Properties/ }).click()
      }
      await open()
      const card = frame.locator('dialog.gladoffice-dialog')
      await expect(card).toBeVisible()
      expectFrame(await measure(card))
      await closes(page, card, open)
    })
  })
}
