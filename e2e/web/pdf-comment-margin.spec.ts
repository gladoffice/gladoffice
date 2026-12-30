// SPDX-License-Identifier: Apache-2.0
import { readFile, writeFile } from 'node:fs/promises'
import { expect, test, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import { fallbackFileApis, saveDownload } from './helpers'
import { openPdf, samplePdf } from './pdf-helpers'
import { PdfDocument } from '../../apps/pdf/src/engine/pdfium/document'
import { ANNOT, createAnnotation, readAnnotations } from '../../apps/pdf/src/engine/pdfium/annots'

test.use({ viewport: { width: 1920, height: 1000 } })
test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function openCommentFixture(page: Page, info: TestInfo) {
  const document = await PdfDocument.open(new Uint8Array(await readFile(samplePdf)))
  const path = info.outputPath('margin-fixture.pdf')
  try {
    for (let index = 0; index < 3; index++) {
      createAnnotation(document, 0, {
        subtype: ANNOT.TEXT,
        name: `margin-${index}`,
        contents: `Comment ${index + 1}`,
        author: 'Reviewer',
        rect: { left: 420, right: 440, top: 730 - index * 14, bottom: 710 - index * 14 },
      })
    }
    createAnnotation(document, 1, {
      subtype: ANNOT.TEXT,
      name: 'facing-comment',
      contents: 'Facing page comment',
      rect: { left: 300, right: 320, top: 450, bottom: 430 },
    })
    await writeFile(path, document.save())
  } finally {
    document.dispose()
  }
  const frame = await openPdf(page, path)
  await frame.getByTestId('home-zoom').click()
  await frame.getByTestId('zoom-fit-page').click()
  await expect(frame.locator('[data-thread-id="0:margin-0"]')).toBeVisible()
  return frame
}

async function assertSeparated(frame: FrameLocator) {
  const cards = frame.getByTestId('page-0').getByTestId('margin-thread')
  await expect(cards).toHaveCount(3)
  // Locale text changes resize cards before ResizeObserver updates their packed positions.
  await expect
    .poll(async () => {
      const rects = await cards.evaluateAll((elements) =>
        elements
          .map((element) => {
            const rect = element.getBoundingClientRect()
            return { top: rect.top, bottom: rect.bottom }
          })
          .sort((a, b) => a.top - b.top),
      )
      if (rects.length !== 3) return Number.NEGATIVE_INFINITY
      return Math.min(...rects.slice(1).map((rect, index) => rect.top - rects[index]!.bottom))
    })
    .toBeGreaterThanOrEqual(11)
}

async function assertPinEndpoint(frame: FrameLocator, side: 'left' | 'right') {
  const result = await frame.getByTestId('page-0').evaluate((element, side) => {
    const page = element.getBoundingClientRect()
    const pin = element.querySelector('[data-testid="annot-0-0"]')!.getBoundingClientRect()
    const line = element.querySelector('[data-leader-id="0:margin-0"]')!
    const first = line.getAttribute('points')!.split(' ')[0]!.split(',').map(Number)
    return {
      x: first[0]!,
      y: first[1]!,
      expectedX: (side === 'left' ? pin.left : pin.right) - page.left,
      expectedY: (pin.top + pin.bottom) / 2 - page.top,
    }
  }, side)
  expect(Math.abs(result.x - result.expectedX)).toBeLessThan(1.5)
  expect(Math.abs(result.y - result.expectedY)).toBeLessThan(1.5)
}

test('PDF comment cards align with page pins and avoid overlap while the active draft stays anchored', async ({
  page,
}, info) => {
  const frame = await openCommentFixture(page, info)
  await assertSeparated(frame)
  await assertPinEndpoint(frame, 'right')
  const card = frame.locator('[data-thread-id="0:margin-1"]')
  await card.getByRole('button', { name: 'Reply', exact: true }).click()
  const editor = card.getByTestId('margin-editor')
  await editor.fill('A draft with several lines\nMore context\nKeep this editor anchored')
  const top = (await card.boundingBox())!.y
  await editor.evaluate((element) => {
    element.style.height = '220px'
  })
  // Firefox can report fractional CSS-pixel rounding just below the requested height.
  await expect.poll(async () => (await editor.boundingBox())?.height ?? NaN).toBeCloseTo(220, 2)
  await assertSeparated(frame)
  expect(Math.abs((await card.boundingBox())!.y - top)).toBeLessThan(1.5)
  await expect(editor).toBeFocused()
})

test('PDF Comments panel shows whole dates at its default width, of comments and replies', async ({
  page,
}, info) => {
  const frame = await openCommentFixture(page, info)
  await frame.getByTestId('tab-review').click()
  await frame.getByTestId('panel-comments-btn').click()
  const comment = frame.getByTestId('comment-0-0')
  await comment.click()
  await comment.getByRole('button', { name: 'Reply' }).click()
  await frame.getByTestId('reply-input').fill('Done')
  await frame.getByTestId('reply-submit').click()
  await expect(comment.locator('.reply .date')).toHaveText(/\d/)
  const rows = await comment.locator('.meta').evaluateAll((all) =>
    all.map((row) => {
      const date = row.querySelector('.date')!
      const range = document.createRange()
      range.selectNodeContents(date)
      return {
        cut: row.scrollWidth - row.clientWidth,
        lines: new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size,
      }
    }),
  )
  expect(rows).toEqual([
    { cut: 0, lines: 1 },
    { cut: 0, lines: 1 },
  ])
})

test('PDF margin and sidebar edit the same saved thread with reply and delete undo', async ({
  page,
}, info) => {
  const frame = await openCommentFixture(page, info)
  await frame.getByTestId('tab-review').click()
  await frame.getByTestId('panel-comments-btn').click()
  const card = frame.locator('[data-thread-id="0:margin-0"]')
  await card.getByRole('button', { name: 'Edit comment', exact: true }).click()
  await card.getByTestId('margin-editor').fill('Edited in the margin')
  await card.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(frame.getByTestId('comments-panel')).toContainText('Edited in the margin')
  await card.getByRole('button', { name: 'Reply', exact: true }).click()
  await card.getByTestId('margin-editor').fill('Reply from the page')
  await card.getByRole('button', { name: 'Reply', exact: true }).click()
  await expect(frame.getByTestId('comments-panel')).toContainText('Reply from the page')
  const sidebar = frame
    .getByTestId('comments-panel')
    .locator('[data-testid^="comment-0-"]', { hasText: 'Edited in the margin' })
  await sidebar.click()
  await expect(card).toHaveAttribute('data-selected', 'true')
  await card
    .locator('[data-reply-name]')
    .getByRole('button', { name: 'Delete', exact: true })
    .click()
  await expect(frame.getByTestId('comments-panel')).not.toContainText('Reply from the page')
  await card.getByTestId('margin-select').focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(card).toContainText('Reply from the page')
  const { bytes } = await saveDownload(page, info, 'margin-saved.pdf')
  const document = await PdfDocument.open(bytes)
  try {
    const annotations = readAnnotations(document, 0)
    expect(annotations.find((annotation) => annotation.name === 'margin-0')!.contents).toBe(
      'Edited in the margin',
    )
    expect(annotations.find((annotation) => annotation.inReplyTo === 'margin-0')!.contents).toBe(
      'Reply from the page',
    )
  } finally {
    document.dispose()
  }
})

test('PDF comment drafts and leader lines survive zoom, facing view and live language changes', async ({
  page,
}, info) => {
  const frame = await openCommentFixture(page, info)
  const card = frame.locator('[data-thread-id="0:margin-0"]')
  await card.getByRole('button', { name: 'Reply', exact: true }).click()
  const editor = card.getByTestId('margin-editor')
  await editor.fill('Draft kept across display changes')
  await editor.evaluate((element: HTMLTextAreaElement) => {
    element.dataset.retained = 'yes'
    element.setSelectionRange(2, 7)
  })
  // Home is already active; clicking it again intentionally collapses the ribbon.
  await expect(frame.getByTestId('tab-home')).toHaveAttribute('aria-selected', 'true')
  await expect(frame.getByTestId('view-facing-pages')).toBeVisible()
  await frame.getByTestId('view-facing-pages').click()
  await expect(frame.getByTestId('page-0').getByTestId('comment-margin')).toHaveAttribute(
    'data-side',
    'left',
  )
  await expect(editor).toHaveValue('Draft kept across display changes')
  await assertPinEndpoint(frame, 'left')
  await editor.focus()
  await page.keyboard.press('ControlOrMeta+=')
  await expect(editor).toBeFocused()
  await assertPinEndpoint(frame, 'left')
  await frame.getByTestId('tab-pages').click()
  await frame.getByTestId('layout-rotate').click()
  await frame.getByTestId('rotate-right').click()
  await expect(frame.getByTestId('busy')).toHaveCount(0)
  await assertPinEndpoint(frame, 'left')
  await page.locator('#language-button').click()
  await page.getByRole('menuitemradio', { name: 'Français', exact: true }).click()
  await expect(frame.locator('html')).toHaveAttribute('lang', 'fr-FR')
  await expect(editor).toHaveValue('Draft kept across display changes')
  await expect(editor).toHaveAttribute('data-retained', 'yes')
  expect(
    await editor.evaluate((element: HTMLTextAreaElement) => [
      element.selectionStart,
      element.selectionEnd,
    ]),
  ).toEqual([2, 7])
  await assertSeparated(frame)
  await assertPinEndpoint(frame, 'left')
})
