// SPDX-License-Identifier: Apache-2.0
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import { decodeInkPayload } from '@gladoffice/docs-core/editor/ink'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { openRibbonTab } from './docs-ribbon-helpers'
import { closeActive, dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.slow()

const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
async function openDraw(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml: '<w:p><w:r><w:t>Drawing anchor</w:t></w:r></w:p>',
    // no default font, so no missing-font strip arrives late and resizes the editor under the pen
    extraStylesXml: '<w:docDefaults><w:rPrDefault><w:rPr/></w:rPrDefault></w:docDefaults>',
  })
  await dropFile(page, 'Drawing.docx', Buffer.from(bytes), MIME)
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap')).toHaveText('Drawing anchor')
  await openRibbonTab(frame, 'draw')
  return frame
}
async function draw(page: Page, frame: FrameLocator, row = 0) {
  const overlay = frame.locator('.ink-overlay')
  await expect(overlay).toHaveClass(/ink-active/)
  const box = await overlay.boundingBox()
  expect(box).not.toBeNull()
  const start = { x: box!.x + 150, y: box!.y + 150 + row * 50 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 70, start.y + 20, { steps: 5 })
  await page.mouse.up()
  return start
}

test('Docs Draw saves pen and highlighter strokes and restores editable ink', async ({
  page,
}, info) => {
  let frame = await openDraw(page)
  await frame.getByRole('button', { name: 'Pen', exact: true }).click()
  await frame.getByRole('button', { name: 'Blue', exact: true }).click()
  await frame.getByRole('button', { name: '5 px', exact: true }).click()
  await draw(page, frame)
  await expect(frame.locator('.ink-svg path')).toHaveCount(1)
  await frame.getByRole('button', { name: 'Highlighter', exact: true }).click()
  await frame.getByRole('button', { name: 'Yellow', exact: true }).click()
  await frame.getByRole('button', { name: '16 px', exact: true }).click()
  await draw(page, frame, 1)
  await expect(frame.locator('.ink-svg path')).toHaveCount(2)
  const saved = await saveDownload(page, info, 'drawn.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.inks).toHaveLength(2)
  expect(parsed.inks.map((ink) => decodeInkPayload(ink.payload!))).toEqual([
    expect.objectContaining({ tool: 'pen', color: '0070C0', width: 5 }),
    expect.objectContaining({ tool: 'highlighter', color: 'FFFF00', width: 16 }),
  ])
  expect(parsed.blocks[0].runs?.map((run) => run.text).join('')).toBe('Drawing anchor')
  await closeActive(page)
  await dropFile(page, 'drawn.docx', saved.bytes, MIME)
  frame = await editor(page, 'docs')
  await expect(frame.locator('.ink-svg path')).toHaveCount(2)
  await expect(frame.locator('.ink-svg image')).toHaveCount(0)
  await expect(frame.locator('.ink-svg path').nth(0)).toHaveAttribute('stroke', '#0070C0')
  await expect(frame.locator('.ink-svg path').nth(1)).toHaveAttribute('stroke-width', '16')
})

test('Docs Draw returns to text selection, erases and clears saved ink', async ({ page }, info) => {
  const frame = await openDraw(page)
  await frame.getByRole('button', { name: 'Pen', exact: true }).click()
  const first = await draw(page, frame)
  await draw(page, frame, 1)
  await expect(frame.locator('.ink-svg path')).toHaveCount(2)
  await frame.getByRole('button', { name: 'Eraser', exact: true }).click()
  await page.mouse.click(first.x, first.y)
  await expect(frame.locator('.ink-svg path')).toHaveCount(1)
  await frame.getByRole('button', { name: 'Select', exact: true }).click()
  await expect(frame.locator('.ink-overlay')).not.toHaveClass(/ink-active/)
  const content = frame.locator('.editor-scroll .tiptap')
  await content.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' edited')
  await expect(content).toHaveText('Drawing anchor edited')
  await frame.getByRole('button', { name: 'Clear All', exact: true }).click()
  await expect(frame.locator('.ink-svg path')).toHaveCount(0)
  await expect(frame.getByRole('button', { name: 'Clear All', exact: true })).toBeDisabled()
  const saved = await saveDownload(page, info, 'cleared.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.inks).toHaveLength(0)
  expect(parsed.blocks[0].runs?.map((run) => run.text).join('')).toBe('Drawing anchor edited')
})
