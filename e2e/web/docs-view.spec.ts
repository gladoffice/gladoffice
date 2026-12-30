// SPDX-License-Identifier: Apache-2.0
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { DOMParser } from '@xmldom/xmldom'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { openRibbonTab } from './docs-ribbon-helpers'
import { dropFile, editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'

async function openView(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml: Array.from(
      { length: 3 },
      (_, index) =>
        `<w:p><w:pPr>${index ? '<w:pageBreakBefore/>' : ''}<w:outlineLvl w:val="0"/></w:pPr><w:r><w:t>Heading ${index + 1}</w:t></w:r></w:p>` +
        `<w:p><w:r><w:t>Body on page ${index + 1}</w:t></w:r></w:p>`,
    ).join(''),
  })
  await dropFile(
    page,
    'Views.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap')).toContainText('Body on page 3')
  await openRibbonTab(frame, 'view')
  const button = (name: string) =>
    frame.locator('.ribbon-body').getByRole('button', { name, exact: true })
  return { frame, button, bytes }
}

test('Docs View switches layouts and exits reading mode without changing the document', async ({
  page,
}, info) => {
  const { frame, button, bytes } = await openView(page)
  await button('Web Layout').click()
  await expect(frame.locator('.doc-zoom')).toHaveClass(/view-web/)
  await expect(frame.locator('.editor-scroll .tiptap')).toContainText('Body on page 3')
  await button('Outline').click()
  await expect(frame.locator('.doc-zoom')).toHaveClass(/view-outline/)
  await button('Print Layout').click()
  await expect(frame.locator('.doc-zoom')).toHaveClass(/view-print/)
  await button('Read Mode').click()
  await expect(frame.locator('.ribbon')).toBeHidden()
  await expect(frame.locator('.editor-scroll .tiptap')).toHaveAttribute('contenteditable', 'false')
  await page.keyboard.press('Escape')
  await expect(frame.locator('.ribbon')).toBeVisible()
  await expect(frame.locator('.editor-scroll .tiptap')).toHaveAttribute('contenteditable', 'true')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  const saved = await saveDownload(page, info, 'views.docx')
  expect(saved.bytes.equals(Buffer.from(bytes))).toBe(true)
})

test('Docs View toggles ruler, gridlines, navigation and independent split scrolling', async ({
  page,
}, info) => {
  const { frame, button, bytes } = await openView(page)
  await button('Ruler').click()
  await expect(frame.locator('.ruler')).toBeVisible()
  await button('Gridlines').click()
  await expect(frame.locator('.doc-zoom')).toHaveClass(/show-grid/)
  await button('Navigation Pane').click()
  await expect(frame.locator('.nav-pane')).toBeVisible()
  await button('Split').click()
  const secondary = frame.locator('.split-pane-scroll')
  const primary = frame.locator('.editor-scroll')
  await expect(secondary).toBeVisible()
  await expect(secondary).toContainText('Body on page 3')
  const original = await primary.evaluate((element) => element.scrollTop)
  await secondary.evaluate((element) => {
    element.scrollTop = 250
  })
  await expect.poll(() => secondary.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  expect(await primary.evaluate((element) => element.scrollTop)).toBe(original)
  const second = await secondary.evaluate((element) => element.scrollTop)
  await primary.evaluate((element) => {
    element.scrollTop = 150
  })
  await expect.poll(() => primary.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  expect(await secondary.evaluate((element) => element.scrollTop)).toBe(second)
  await button('Split').click()
  await expect(secondary).toHaveCount(0)
  await button('Ruler').click()
  await expect(frame.locator('.ruler')).toHaveCount(0)
  await button('Gridlines').click()
  await expect(frame.locator('.doc-zoom')).not.toHaveClass(/show-grid/)
  await button('Navigation Pane').click()
  await expect(frame.locator('.nav-pane')).toHaveCount(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  const saved = await saveDownload(page, info, 'display.docx')
  expect(saved.bytes.equals(Buffer.from(bytes))).toBe(true)
})

test('Docs View and status bar share zoom presets, custom percent and fit modes', async ({
  page,
}) => {
  const { frame, button } = await openView(page)
  const percent = frame.locator('.status-bar [data-zoom-percent]')
  const statusButton = (name: string) =>
    frame.locator('.status-bar').getByRole('button', { name, exact: true })
  await button('Zoom').click()
  const dialog = frame.locator('.zoom-dialog')
  await dialog.getByRole('radio', { name: '200%', exact: true }).check()
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(percent).toHaveText('200%')
  await button('Zoom').click()
  await dialog.getByRole('textbox').fill('135')
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(percent).toHaveText('135%')
  await statusButton('Zoom Out').click()
  await expect(percent).toHaveText('125%')
  await statusButton('Zoom In').click()
  await expect(percent).toHaveText('135%')
  await button('Zoom').click()
  await dialog.getByRole('textbox').fill('400')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(percent).toHaveText('135%')
  // the status bar's percentage is edited in place
  await percent.click()
  await frame.locator('.status-bar [data-zoom-percent-field]').fill('150')
  await page.keyboard.press('Enter')
  await expect(percent).toHaveText('150%')
  await button('Page Width').click()
  const width = Number((await percent.innerText()).replace('%', ''))
  await button('One Page').click()
  const whole = Number((await percent.innerText()).replace('%', ''))
  expect(whole).toBeLessThan(width)
  // the status bar's fits match View's Page Width and One Page
  await statusButton('Fit width').click()
  await expect(percent).toHaveText(`${width}%`)
  await statusButton('Fit width & height').click()
  await expect(percent).toHaveText(`${whole}%`)
  await button('Zoom').click()
  await dialog.getByRole('radio', { name: 'Text width', exact: true }).check()
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  const text = Number((await percent.innerText()).replace('%', ''))
  expect(text).toBeGreaterThan(width)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

for (const { name, viewport } of [
  { name: 'desktop', viewport: { width: 1280, height: 800 } },
  { name: 'phone', viewport: { width: 390, height: 844 } },
])
  test(`Docs keeps its zoom, pages and reading place while another tab or Home is in front (${name})`, async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize(viewport)
    await fallbackFileApis(page)
    await page.goto('/')
    await openFile(page, resolve(repoRoot, 'fixtures/docs/27-long-document.docx'))
    const frame = await editor(page, 'docs')
    const scroller = frame.locator('.editor-scroll')
    const percent = frame.locator('.status-bar [data-zoom-percent]')
    /** the pages, and the first text in view with its distance from the top */
    const place = () =>
      scroller.evaluate((el) => {
        const { top } = el.getBoundingClientRect()
        const texts = [...el.querySelectorAll('.tiptap > :not([class*="page-gap"])')]
        const at = texts.findIndex((text) => text.getBoundingClientRect().bottom > top)
        return {
          pages: el.querySelectorAll('.page-gap').length,
          at,
          offset: at < 0 ? 0 : texts[at]!.getBoundingClientRect().top - top,
        }
      })
    const settled = () =>
      expect
        .poll(() =>
          scroller.evaluate(
            (el) =>
              el.hasAttribute('data-layout-pending') ||
              [...el.ownerDocument.fonts].some((face) => face.status === 'loading'),
          ),
        )
        .toBe(false)
    const expectSamePlace = async () => {
      // WebKit puts every scroller of a frame that was hidden back to its top
      if (browserName === 'webkit') return
      await expect
        .poll(async () => {
          const now = await place()
          const same = now.pages === reading.pages && now.at === reading.at
          return same ? Math.abs(now.offset - reading.offset) : 'elsewhere'
        })
        .toBeLessThan(4)
    }
    const leaveAndReturn = async (whileAway?: () => Promise<unknown>) => {
      await page.locator('.brand').click()
      await expect(page.locator('.editor-panel:not([hidden])')).toHaveCount(0)
      await whileAway?.()
      await page.locator('.tab', { hasText: '27-long' }).click()
      await expect(scroller).toBeVisible()
      await settled()
    }

    await expect(scroller.locator('.tiptap')).toContainText('End of report')
    await expect.poll(async () => (await place()).pages).toBeGreaterThan(30)
    await settled()
    if (name === 'desktop') await expect(percent).toHaveText('100%')
    const zoom = await percent.innerText()
    await scroller.evaluate((el) => (el.scrollTop = 6000))
    const reading = await place()
    expect(reading.at).toBeGreaterThan(0)
    await leaveAndReturn()
    await expect(percent).toHaveText(zoom)
    await expectSamePlace()

    // a font that arrives meanwhile has the pages laid out again, once they can be measured
    await leaveAndReturn(() =>
      scroller.evaluate((el) => {
        new MutationObserver(() => {
          if (el.clientWidth && !el.hasAttribute('data-layout-pending'))
            el.setAttribute('data-test-laid-out', '')
        }).observe(el, { attributeFilter: ['data-layout-pending'] })
        el.ownerDocument.fonts.dispatchEvent(new Event('loadingdone'))
      }),
    )
    await expect(scroller).toHaveAttribute('data-test-laid-out')
    await expect(percent).toHaveText(zoom)
    await expectSamePlace()

    // Fit width follows a window made narrower meanwhile
    const fit = frame.locator('.status-bar').getByRole('button', { name: 'Fit width', exact: true })
    await fit.click()
    const wide = await percent.innerText()
    await leaveAndReturn(() =>
      page.setViewportSize({ width: viewport.width - 60, height: viewport.height }),
    )
    await expect(percent).not.toHaveText(wide)
    const narrow = await percent.innerText()
    await fit.click()
    await expect(percent).toHaveText(narrow)

    // a zoom wider than the window is a choice too
    await percent.click()
    await frame.locator('.status-bar [data-zoom-percent-field]').fill('200')
    await page.keyboard.press('Enter')
    await expect(percent).toHaveText('200%')
    await leaveAndReturn()
    await expect(percent).toHaveText('200%')
  })

test('Docs status bar opens statistics and Go To and records tracked edits', async ({
  page,
}, info) => {
  const { frame } = await openView(page)
  // the open's one status line: a package without run defaults is in Word's Aptos and
  // DengXian (docs-layout-fields.md), so a machine without them hears about those instead
  await expect(frame.locator('.status-msg')).toContainText(
    /Opened Views\.docx|Missing document fonts: Aptos, DengXian/,
  )
  // from the keyboard: Safari focuses no button on a click, so a clicked opener has no focus
  // to get back (docs/testing/e2e.md, WebKit on macOS)
  await frame.locator('.status-wordcount').focus()
  await page.keyboard.press('Enter')
  const stats = frame.getByRole('dialog', { name: 'Word Count', exact: true })
  await expect(stats.locator('tr')).toHaveCount(8)
  await expect(
    stats
      .getByRole('row')
      .filter({ hasText: /^Pages/ })
      .getByRole('cell')
      .last(),
  ).toHaveText('3')
  await expect(
    stats
      .getByRole('row')
      .filter({ hasText: /^Words/ })
      .getByRole('cell')
      .last(),
  ).toHaveText('18')
  await stats.getByRole('button', { name: 'Close', exact: true }).last().click()
  await expect(frame.locator('.status-wordcount')).toBeFocused()
  await frame.locator('.status-page').click()
  await expect(
    frame.locator('.find-panel').getByRole('tab', { name: 'Go To', exact: true }),
  ).toHaveAttribute('aria-selected', 'true')
  await frame.locator('.find-close').click()
  await frame.locator('.status-track').click()
  await expect(frame.locator('.status-track')).toHaveAttribute('aria-pressed', 'true')
  const content = frame.locator('.editor-scroll .tiptap')
  await content.locator('p').last().click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' tracked addition')
  await frame.locator('.status-track').click()
  await expect(frame.locator('.status-track')).toHaveAttribute('aria-pressed', 'false')
  const saved = await saveDownload(page, info, 'tracked.docx')
  const xml = strFromU8(unzipSync(saved.bytes)['word/document.xml'])
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  const inserted = Array.from(
    document.getElementsByTagNameNS(
      'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
      'ins',
    ),
  )
    .map((node) => node.textContent)
    .join('')
  expect(inserted).toBe(' tracked addition')
})
