// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { parseDocx, readPageColor, readSections } from '@gladoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { openRibbonTab } from './docs-ribbon-helpers'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

async function openDocument(page: Page, sections = false) {
  await fallbackFileApis(page)
  await page.goto('/')
  const firstSection = sections
    ? '<w:pPr><w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:pPr>'
    : ''
  const bytes = await buildDocx({
    bodyXml: `<w:p>${firstSection}<w:r><w:t>First section</w:t></w:r></w:p><w:p><w:r><w:t>Second section</w:t></w:r></w:p>`,
  })
  await dropFile(
    page,
    'Design and Layout.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('First section')
  return { frame, content }
}

test('Docs Design saves themes and page backgrounds', async ({ page }, testInfo) => {
  const { frame, content } = await openDocument(page)
  await content.getByText('First section', { exact: true }).click()
  await openRibbonTab(frame, 'design')
  await frame.getByRole('button', { name: 'Themes', exact: true }).click()
  await frame.getByRole('button', { name: 'Facet', exact: true }).click()
  await frame.getByRole('button', { name: 'Page Color', exact: true }).click()
  await frame.locator('.gcp-standard-row [data-pos="6-0"]').click()
  await frame.getByRole('button', { name: 'Watermark', exact: true }).click()
  await frame.getByRole('button', { name: 'Custom Text Watermark…', exact: true }).click()
  const prompt = frame.getByRole('dialog', { name: 'Custom Text Watermark', exact: true })
  const field = prompt.getByRole('textbox', { name: 'Custom Text Watermark', exact: true })
  await expect(field).toBeFocused()
  await field.fill('  Review copy  ')
  await field.press('Enter')
  await expect(prompt).toHaveCount(0)
  await expect(frame.getByRole('button', { name: 'Watermark', exact: true })).toBeFocused()
  await frame.getByRole('button', { name: 'Page Borders', exact: true }).click()
  await frame.getByRole('button', { name: 'Box (single line)', exact: true }).click()
  const saved = await saveDownload(page, testInfo, 'design.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.themeFonts).toMatchObject({ major: 'Trebuchet MS', minor: 'Trebuchet MS' })
  expect(parsed.themeColors).toMatchObject({ accent1: '90C226', accent2: '54A021' })
  expect(readPageColor(parsed)).toBe('C00000')
  expect(parsed.watermarkText).toBe('Review copy')
  expect(readSections(parsed)[0].settings.pageBorder).toBe(true)
})

test('Docs Layout saves scoped setup and undoable paragraph formatting', async ({
  page,
}, testInfo) => {
  const { frame, content } = await openDocument(page, true)
  await content.getByText('Second section', { exact: true }).click()
  await openRibbonTab(frame, 'layout')
  await frame.getByRole('button', { name: 'Columns', exact: true }).click()
  await frame.getByRole('button', { name: 'Two', exact: true }).click()
  await frame.getByRole('button', { name: 'Orientation', exact: true }).click()
  await frame.getByRole('button', { name: 'Landscape', exact: true }).click()
  const indent = frame.getByRole('textbox', { name: 'Indent Left', exact: true })
  await indent.fill('-0.25 in')
  await indent.press('Enter')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  const undone = await saveDownload(page, testInfo, 'layout-undo.docx')
  const restored = await parseDocx(undone.bytes)
  const restoredTarget = restored.blocks.find((block) =>
    block.runs?.some((run) => run.text === 'Second section'),
  )
  expect(restoredTarget?.format?.indentLeft ?? 0).toBe(0)
  await frame.getByRole('button', { name: 'Redo', exact: true }).click()
  const saved = await saveDownload(page, testInfo, 'layout.docx')
  const parsed = await parseDocx(saved.bytes)
  const sections = readSections(parsed)
  expect(sections).toHaveLength(2)
  expect(sections[0].settings).toMatchObject({ columns: 1, orientation: 'portrait' })
  expect(sections[1].settings).toMatchObject({ columns: 2, orientation: 'landscape' })
  const target = parsed.blocks.find((block) =>
    block.runs?.some((run) => run.text === 'Second section'),
  )
  expect(target?.format?.indentLeft).toBe(-360)
})

test('a page orientation change is undone and redone in order with typing', async ({
  page,
}, testInfo) => {
  const { frame, content } = await openDocument(page)
  const undo = frame.getByRole('button', { name: 'Undo', exact: true })
  const redo = frame.getByRole('button', { name: 'Redo', exact: true })
  const orientation = async (file: string) =>
    readSections(await parseDocx((await saveDownload(page, testInfo, file)).bytes)).at(-1)!.settings
      .orientation
  const text = async (file: string) =>
    (await parseDocx((await saveDownload(page, testInfo, file)).bytes)).blocks
      .flatMap((b) => b.runs?.map((r) => r.text) ?? [])
      .join('')

  // the layout change alone
  await openRibbonTab(frame, 'layout')
  await frame.getByRole('button', { name: 'Orientation', exact: true }).click()
  await frame.getByRole('button', { name: 'Landscape', exact: true }).click()
  await expect(undo).toBeEnabled()
  await undo.click()
  expect(await orientation('portrait.docx')).toBe('portrait')
  await redo.click()
  expect(await orientation('landscape.docx')).toBe('landscape')
  await undo.click()

  // typing, then the layout change: Undo takes them back newest first
  await content.getByText('Second section', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' typed')
  await frame.getByRole('button', { name: 'Orientation', exact: true }).click()
  await frame.getByRole('button', { name: 'Landscape', exact: true }).click()
  await undo.click()
  expect(await orientation('step1.docx')).toBe('portrait')
  expect(await text('step1-text.docx')).toContain('Second section typed')
  await undo.click()
  expect(await text('step2-text.docx')).not.toContain('typed')
  expect(await orientation('step2.docx')).toBe('portrait')
})

test('a flowchart takes a new theme at once and goes back with its undo', async ({ page }) => {
  const { frame, content } = await openDocument(page)
  await content.getByText('First section', { exact: true }).click()
  await openRibbonTab(frame, 'insert')
  await frame.locator('[data-command="insert.smartart"]').click()
  await frame.locator('[data-smartart="flowchart-down"]').click()
  const facet = content.locator('.doc-diagram-shape[style*="rgb(144, 194, 38)"]')
  await expect(content.locator('.doc-diagram-shape').first()).toBeVisible()
  await expect(facet).toHaveCount(0)

  await openRibbonTab(frame, 'design')
  await frame.getByRole('button', { name: 'Themes', exact: true }).click()
  await frame.getByRole('button', { name: 'Facet', exact: true }).click()
  await expect(facet).not.toHaveCount(0)
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(facet).toHaveCount(0)
  await expect(content.locator('.doc-diagram-shape').first()).toBeVisible()
})

test('theme, watermark and page border changes are each one undo step', async ({
  page,
}, testInfo) => {
  const { frame, content } = await openDocument(page)
  const undo = frame.getByRole('button', { name: 'Undo', exact: true })
  const redo = frame.getByRole('button', { name: 'Redo', exact: true })
  const saved = async (file: string) => parseDocx((await saveDownload(page, testInfo, file)).bytes)
  await content.getByText('First section', { exact: true }).click()
  await openRibbonTab(frame, 'design')

  // a theme sets fonts and colors together: one step
  await frame.getByRole('button', { name: 'Themes', exact: true }).click()
  await frame.getByRole('button', { name: 'Facet', exact: true }).click()
  await expect(undo).toBeEnabled()
  await undo.click()
  let parsed = await saved('theme-undone.docx')
  expect(parsed.themeColors?.accent1).not.toBe('90C226')
  expect(parsed.themeFonts?.major).not.toBe('Trebuchet MS')
  await redo.click()
  parsed = await saved('theme-redone.docx')
  expect(parsed.themeColors).toMatchObject({ accent1: '90C226' })
  expect(parsed.themeFonts).toMatchObject({ major: 'Trebuchet MS' })

  await frame.getByRole('button', { name: 'Watermark', exact: true }).click()
  await frame.getByRole('button', { name: 'Custom Text Watermark…', exact: true }).click()
  const prompt = frame.getByRole('dialog', { name: 'Custom Text Watermark', exact: true })
  await prompt.getByRole('textbox', { name: 'Custom Text Watermark', exact: true }).fill('Draft')
  await prompt.getByRole('textbox', { name: 'Custom Text Watermark', exact: true }).press('Enter')
  await undo.click()
  parsed = await saved('watermark-undone.docx')
  expect(parsed.watermarkText ?? null).toBeNull()
  expect(parsed.themeColors).toMatchObject({ accent1: '90C226' })
  await redo.click()
  expect((await saved('watermark-redone.docx')).watermarkText).toBe('Draft')

  await frame.getByRole('button', { name: 'Page Borders', exact: true }).click()
  await frame.getByRole('button', { name: 'Box (single line)', exact: true }).click()
  await undo.click()
  parsed = await saved('border-undone.docx')
  expect(readSections(parsed).at(-1)!.settings.pageBorder ?? false).toBe(false)
  expect(parsed.watermarkText).toBe('Draft')
  await redo.click()
  expect(readSections(await saved('border-redone.docx')).at(-1)!.settings.pageBorder).toBe(true)
})
