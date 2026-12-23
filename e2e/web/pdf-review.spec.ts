// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported PDF editor browser suite (cb677b18).
import { fallbackFileApis, saveDownload } from './helpers'
import { openPdf } from './pdf-helpers'

import { expect, test } from '@playwright/test'
import { PdfDocument } from '../../apps/pdf/src/engine/pdfium/document'
import { ANNOT, readAnnotations } from '../../apps/pdf/src/engine/pdfium/annots'

// The ribbon shows every group at this width; narrower, groups fold into menus.
test.use({ viewport: { width: 1920, height: 1080 } })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('pdf highlights, comments, draws and places visual signatures', async ({ page }, info) => {
  const frame = await openPdf(page)
  await expect(frame.getByTestId('page-0')).toBeVisible()
  await frame.getByTestId('home-zoom').click()
  await frame.getByTestId('zoom-fit-page').click()
  await frame.getByTestId('tab-review').click()
  let box = (await frame.getByTestId('page-0').boundingBox())!
  let s = box.width / 595
  // Comment margins and selection panels can move the page after each new annotation.
  async function refreshCoordinates() {
    box = (await frame.getByTestId('page-0').boundingBox())!
    s = box.width / 595
  }
  const tx = (x: number) => box.x + x * s
  const ty = (y: number) => box.y + (842 - y) * s

  // Highlight the heading by dragging across it.
  await frame.getByTestId('tool-highlight').click()
  await page.mouse.move(tx(70), ty(748))
  await page.mouse.down()
  await page.mouse.move(tx(280), ty(748), { steps: 10 })
  await page.mouse.up()
  await expect(frame.locator('[data-testid^="annot-0-"][data-subtype="9"]')).toHaveCount(1)

  // A sticky note with a comment typed in the properties panel.
  await frame.getByTestId('tool-note').click()
  await refreshCoordinates()
  await page.mouse.click(tx(400), ty(720))
  await expect(frame.getByTestId('prop-contents')).toBeVisible()
  await frame.getByTestId('prop-contents').fill('Please check this')
  await frame.getByTestId('prop-contents').blur()
  await expect(frame.getByTestId('comments-panel')).toContainText('Please check this')

  // A rectangle and a pencil stroke.
  await frame.getByTestId('tool-rect').click()
  await refreshCoordinates()
  await page.mouse.move(tx(320), ty(600))
  await page.mouse.down()
  await page.mouse.move(tx(500), ty(450), { steps: 10 })
  await page.mouse.up()
  await expect(frame.locator('[data-testid^="annot-0-"][data-subtype="5"]')).toHaveCount(1)
  await frame.getByTestId('tool-ink').click()
  await refreshCoordinates()
  await page.mouse.move(tx(100), ty(300))
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) await page.mouse.move(tx(100 + i * 15), ty(300 + (i % 2) * 20))
  await page.mouse.up()
  await expect(frame.locator('[data-testid^="annot-0-"][data-subtype="15"]')).toHaveCount(1)

  // Reply to the note from the comments panel.
  const noteComment = frame.locator('[data-testid^="comment-0-"]', { hasText: 'Please check this' })
  await noteComment.click()
  await noteComment.getByRole('button', { name: 'Reply' }).click()
  await frame.getByTestId('reply-input').fill('Done')
  await frame.getByTestId('reply-submit').click()
  await expect(frame.getByTestId('comments-panel')).toContainText('Done')

  // QuickSign: typed signature placed as a stamp.
  await frame.getByTestId('tab-home').click()
  await frame.getByTestId('home-quicksign').click()
  await frame.getByTestId('quicksign-tab-type').click()
  await frame.getByTestId('quicksign-typed').fill('Tom Chen')
  await frame.getByTestId('quicksign-place').click()
  // the dialog closes once the signature is drawn; a click before that cancels it
  await expect(frame.getByTestId('quicksign-dialog')).toHaveCount(0)
  await refreshCoordinates()
  await page.mouse.click(tx(400), ty(200))
  await expect(frame.locator('[data-testid^="annot-0-"][data-subtype="13"]')).toHaveCount(1)

  await frame.getByTestId('home-find').click()
  await frame.getByTestId('find-input').fill('Sample')
  await expect(frame.getByTestId('find-count')).toContainText('1 of 2')
  await frame.getByTestId('find-next').click()
  await expect(frame.getByTestId('find-count')).toContainText('2 of 2')

  const { bytes: saved } = await saveDownload(page, info, 'saved.pdf')
  const doc = await PdfDocument.open(saved)
  const list = readAnnotations(doc, 0)
  const subtypes = list.map((a) => a.subtype).sort((a, b) => a - b)
  expect(subtypes).toEqual(
    [ANNOT.TEXT, ANNOT.TEXT, ANNOT.SQUARE, ANNOT.HIGHLIGHT, ANNOT.STAMP, ANNOT.INK].sort(
      (a, b) => a - b,
    ),
  )
  const note = list.find((a) => a.subtype === ANNOT.TEXT && !a.inReplyTo)!
  expect(note.contents).toBe('Please check this')
  const reply = list.find((a) => a.inReplyTo === note.name)!
  expect(reply.contents).toBe('Done')
  for (const a of list) if (a.subtype !== ANNOT.TEXT) expect(a.hasAppearance).toBe(true)
  doc.dispose()
})
