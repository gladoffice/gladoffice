// SPDX-License-Identifier: Apache-2.0
// Long lists stay fast: live renders stay near the viewport (docs/spec/docs-font-group-ui.md,
// docs/spec/pdf-reading-ui.md).
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { expectBudget } from '../../tools/testing/perf-gate.mjs'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { openPdf } from './pdf-helpers'

const tempDirs: string[] = []
test.afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

test.use({ deviceScaleFactor: Number(process.env.GLADOFFICE_LONG_LIST_DPR ?? 1) })
test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium performance guard')

/**
 * Scroll `screens` screens with time to render between, then time single scroll steps and
 * count the elements each step adds (the step's render work, which the load of the machine
 * does not change; the times are only printed: docs/testing/e2e.md, Timing in tests).
 */
async function scrollAndTime(scroller: Locator, screens: number) {
  return scroller.evaluate(async (el, screens) => {
    let blocked = 0
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) blocked += entry.duration
    })
    observer.observe({ type: 'longtask' })
    let added = 0
    const count = (records: MutationRecord[]) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof Element) added += 1 + node.getElementsByTagName('*').length
    }
    const mutations = new MutationObserver(count)
    const frames = () =>
      new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    const rest = (ms: number) => new Promise((r) => setTimeout(r, ms))
    for (let i = 0; i < screens; i++) {
      el.scrollTop += el.clientHeight
      await frames()
      await rest(250)
    }
    const steps: number[] = []
    const stepAdded: number[] = []
    mutations.observe(el, { childList: true, subtree: true })
    for (let i = 0; i < 5; i++) {
      added = 0
      const start = performance.now()
      el.scrollTop += el.clientHeight
      await frames()
      steps.push(performance.now() - start)
      await rest(250)
      count(mutations.takeRecords())
      stepAdded.push(added)
    }
    mutations.disconnect()
    observer.disconnect()
    return {
      scrollBlocked: Math.round(blocked),
      steps: steps.map((s) => Math.round(s)),
      stepAdded,
      nodes: el.ownerDocument.getElementsByTagName('*').length,
      scrollTop: el.scrollTop,
    }
  }, screens)
}

async function longPdf(pages: number): Promise<string> {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < pages; i++) {
    const page = pdf.addPage([595, 842])
    for (let line = 0; line < 40; line++)
      page.drawText(`Page ${i + 1}, line ${line + 1}: the quick brown fox jumps over the dog.`, {
        x: 50,
        y: 790 - line * 18,
        size: 11,
        font,
      })
  }
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-long-pdf-'))
  tempDirs.push(dir)
  const path = join(dir, `long-${pages}.pdf`)
  writeFileSync(path, await pdf.save())
  return path
}

test('PDF page thumbnails keep live renders near the viewport on a 320-page document', async ({
  page,
}) => {
  test.setTimeout(240_000)
  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openPdf(page, await longPdf(320))
  const panel = frame.getByTestId('pages-panel')
  const first = frame.getByTestId('thumb-0').locator('canvas')
  // A painted thumbnail has its bitmap's size; an unpainted or released one has none.
  const painted = (canvas: Locator) =>
    canvas.evaluate((c: HTMLCanvasElement) => c.width > 0 && c.width !== 300)
  await expect.poll(() => painted(first)).toBe(true)
  const height = await panel.evaluate((el) => el.scrollHeight)
  const result = await scrollAndTime(panel, Number(process.env.GLADOFFICE_LONG_LIST_SCREENS ?? 20))
  // thumbnails out of range are released at once, and the ones now shown wait for their render
  await expect
    .poll(() =>
      panel.evaluate((el) =>
        [...el.querySelectorAll('canvas')].some((c) => c.width > 0 && c.width !== 300),
      ),
    )
    .toBe(true)
  const thumbs = await panel.evaluate((el) => {
    const live = [...el.querySelectorAll('canvas')].filter((c) => c.width > 0 && c.width !== 300)
    return {
      live: live.length,
      bytes: live.reduce((sum, c) => sum + c.width * c.height * 4, 0),
      height: el.scrollHeight,
    }
  })
  console.log('PDF thumbnails', JSON.stringify({ ...result, ...thumbs }))
  expect(result.scrollTop).toBeGreaterThan(height / 10)
  expect(thumbs.live).toBeGreaterThan(0)
  expect(thumbs.live).toBeLessThanOrEqual(24)
  // Released thumbnails keep their boxes, and a block not made has its height to a part of a
  // pixel: the list does not jump.
  expect(Math.abs(thumbs.height - height)).toBeLessThanOrEqual(2)
  await panel.evaluate((el) => (el.scrollTop = 0))
  await expect.poll(() => painted(first)).toBe(true)
})

test('Tab goes on from the thumbnail with the focus after the Pages panel was scrolled away', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openPdf(page, await longPdf(320))
  // the last thumbnail of a block
  await frame.getByTestId('thumb-49').focus()
  await frame.getByTestId('pages-panel').evaluate((el) => (el.scrollTop = el.scrollHeight))
  await expect(frame.getByTestId('thumb-319')).toBeInViewport()
  await page.keyboard.press('Tab')
  await expect(frame.getByTestId('insert-gap-50')).toBeFocused()
})

/** A long document open in Docs, with the machine's families plus 300 more as local fonts. */
async function openLongDocument(page: Page, context: BrowserContext) {
  await context.grantPermissions(['local-fonts'])
  await page.addInitScript(() => {
    const local = (window as { queryLocalFonts?: () => Promise<{ family: string }[]> })
      .queryLocalFonts
    Object.defineProperty(window, 'queryLocalFonts', {
      configurable: true,
      value: async () => [
        ...(local ? await local.call(window).catch(() => []) : []),
        ...Array.from({ length: 300 }, (_, i) => ({ family: `GladOffice Test Family ${i + 1}` })),
      ],
    })
  })
  await fallbackFileApis(page)
  await page.goto('/')
  const body = Array.from(
    { length: 400 },
    (_, i) =>
      `<w:p><w:r><w:t>Paragraph ${i + 1}: a long document keeps pagination busy while fonts load.</w:t></w:r></w:p>`,
  ).join('')
  await dropFile(
    page,
    'Long.docx',
    Buffer.from(await buildDocx({ bodyXml: body })),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const docs = await editor(page, 'docs')
  const content = docs.locator('.editor-scroll .tiptap').first()
  // the whole document is in: a dialog opened while it streams in is fenced off
  await expect(content).toContainText('Paragraph 400:')
  await content.click()
  return { docs, content }
}

/** Click `opener` and report the first frame and the main-thread time blocked in 3 s. */
function timeOpen(opener: Locator) {
  return opener.evaluate(async (el: HTMLElement) => {
    let blocked = 0
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) blocked += entry.duration
    })
    observer.observe({ type: 'longtask' })
    const start = performance.now()
    el.click()
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    const firstFrame = performance.now() - start
    await new Promise((r) => setTimeout(r, 3000))
    observer.disconnect()
    return { firstFrame: Math.round(firstFrame), blocked: Math.round(blocked) }
  })
}

/**
 * List every device font in the shared font picker, scroll it 20 screens, and check it
 * renders only the rows near its viewport and previews only the rows on screen.
 */
async function expectPickerNearView(picker: Locator, label: string) {
  // the full list, from the picker's own row (Local Font Access is granted). The row ends the
  // device group, so where many common fonts are installed (Windows) it is below the rows
  // the list renders until the list scrolls to it.
  const scroller = picker.locator('.scroll')
  const listAll = picker.locator('[data-font-list-all]')
  await expect
    .poll(async () => {
      if (await listAll.count()) return true
      await scroller.evaluate((el) => (el.scrollTop += el.clientHeight / 2))
      return false
    })
    .toBe(true)
  await listAll.click()
  const listed = () =>
    picker.locator('[role="listbox"]').evaluate((el) => el.getBoundingClientRect().height / 34)
  await expect.poll(listed).toBeGreaterThanOrEqual(600)
  const rows = picker.locator('[role="option"]')
  const previewed = () =>
    picker.evaluate(
      (el) =>
        [...el.querySelectorAll<HTMLElement>('[role="option"] .name')].filter(
          (name) => name.style.fontFamily,
        ).length,
    )
  const result = await scrollAndTime(scroller, 20)
  const live = await rows.count()
  console.log(label, JSON.stringify({ rows: Math.round(await listed()), ...result, live }))
  expect(result.scrollTop).toBeGreaterThan(0)
  // only the rows near the viewport exist; the rows on screen show their faces once it rests
  expect(live).toBeLessThanOrEqual(60)
  await expect.poll(previewed).toBeGreaterThan(0)
  expect(await previewed()).toBeLessThanOrEqual(60)
}

test('Docs font list previews only the rows near the viewport', async ({ page, context }) => {
  test.setTimeout(240_000)
  const { docs } = await openLongDocument(page, context)
  const open = await timeOpen(docs.locator('[data-font-group] .rb-combo-caret').first())
  console.log('Docs font menu open', JSON.stringify(open))
  await expectPickerNearView(docs.locator('.rb-font-family-menu'), 'Docs font menu')
})

test('Docs Font dialog font list previews only the rows near the viewport', async ({
  page,
  context,
}) => {
  test.setTimeout(240_000)
  const { docs, content } = await openLongDocument(page, context)
  await content.press('ControlOrMeta+d')
  const dialog = docs.getByRole('dialog', { name: 'Font', exact: true })
  const latin = dialog.getByRole('combobox', { name: 'Latin font', exact: true })
  const open = await timeOpen(latin)
  console.log('Docs Font dialog open', JSON.stringify(open))
  await expectPickerNearView(dialog.locator('.font-field-pop'), 'Docs Font dialog list')
})

test('the template gallery keeps live renders near the viewport', async ({ page }) => {
  await page.goto('/')
  await page
    .locator('.templates-section')
    .getByRole('link', { name: /See all/ })
    .click()
  const gallery = page.locator('#template-gallery')
  await gallery.getByTestId('template-card').first().waitFor()
  const result = await scrollAndTime(gallery.locator('.template-gallery-body'), 20)
  const live = gallery.locator('[data-card-frame] [dir="ltr"]')
  const cards = await gallery.getByTestId('template-card').count()
  console.log('Template gallery', JSON.stringify({ cards, ...result }))
  // the grid grew while scrolling, but only the cards near the screen render their page
  expect(cards).toBeGreaterThan(150)
  await expect.poll(() => live.count()).toBeLessThan(30)
  // the day's occasions choose the cards, and one page can hold 2,700 elements: 5,667 to 10,567
  // on 2026-12-22 and 23
  expect(result.nodes).toBeLessThan(15_000)
  // a scroll step renders a screen of cards, not the grid (at most 1,218 elements with 192
  // cards, 2026-12-14)
  expect(Math.max(...result.stepAdded)).toBeLessThan(3_000)
  expectBudget(expect, 'template gallery scroll step, ms', Math.max(...result.steps), 400)
})

test('scrolling templates keeps earlier fonts loaded', async ({ page }) => {
  await page.goto('/')
  await page
    .locator('.templates-section')
    .getByRole('link', { name: /See all/ })
    .click()
  const gallery = page.locator('#template-gallery')
  // the first live render: a video card shows its poster and a picture card its thumb, and the
  // occasion boost can put either first (template-semantics.md, Importance and the library's
  // order)
  const first = gallery.getByTestId('template-card').locator('[data-artboard-page]').first()
  await expect(first).toBeVisible()
  const earlier = await page.evaluateHandle(async () => {
    await document.fonts.ready
    return new Set([...document.fonts].filter((face) => face.status === 'loaded'))
  })
  expect(await earlier.evaluate((faces) => faces.size)).toBeGreaterThan(0)
  const count = await page.evaluate(() => document.fonts.size)
  const scroller = gallery.locator('.template-gallery-body')
  await scrollAndTime(scroller, 3)
  await expect.poll(() => page.evaluate(() => document.fonts.size)).toBeGreaterThan(count)
  expect(
    await earlier.evaluate((faces) =>
      [...faces].every((face) => document.fonts.has(face) && face.status === 'loaded'),
    ),
  ).toBe(true)
  await scroller.evaluate((element) => (element.scrollTop = 0))
  await expect(first).toBeVisible()
  await earlier.dispose()
})
