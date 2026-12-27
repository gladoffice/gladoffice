// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: the document canvas is always light. In a dark
// interface the Docs page, the Sheets grid and the PDF page look as they do in light mode,
// like Word: white paper, dark text. (Slides and Design: the artboard family's own spec.)
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, keepColorScheme } from './helpers'
import { openPdf } from './pdf-helpers'

test.use({ colorScheme: 'dark' })
test.beforeEach(async ({ page, colorScheme }) => {
  await fallbackFileApis(page)
  await page.addInitScript(() => localStorage.setItem('gladoffice.ui.theme', 'dark'))
  await keepColorScheme(page, colorScheme)
})

const luminance = ([r, g, b]: number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!

/** the interface really is dark: the first painted background behind the File button */
async function expectDarkChrome(frame: FrameLocator) {
  const background = await frame.locator('.gladoffice-file-menu-trigger').evaluate((trigger) => {
    for (let element = trigger.parentElement; element; element = element.parentElement) {
      const colour = getComputedStyle(element).backgroundColor
      if (colour !== 'rgba(0, 0, 0, 0)') return colour
    }
    return undefined
  })
  expect(background).toBeTruthy()
  expect(luminance(background!.match(/\d+/g)!.map(Number)), background).toBeLessThan(80)
}

/**
 * The darkest and the lightest pixel of a canvas within a box given in CSS pixels from the canvas's top-left
 * corner, and the share of near-white pixels, as seen on screen (a canvas may leave empty
 * cells transparent over its host's background). Read from a screenshot: WebKit taints the
 * Sheets grid's canvas, so its own pixels cannot be read there.
 */
async function canvasPixels(canvas: Locator, box: { x: number; y: number; w: number; h: number }) {
  const at = (await canvas.boundingBox())!
  const png = await canvas.page().screenshot({
    clip: { x: at.x + box.x, y: at.y + box.y, width: box.w, height: box.h },
  })
  return canvas.page().evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const decoded = document.createElement('canvas')
    decoded.width = image.width
    decoded.height = image.height
    const context = decoded.getContext('2d')!
    context.drawImage(image, 0, 0)
    const data = context.getImageData(0, 0, image.width, image.height).data
    let darkest = 255
    let lightest = 0
    let white = 0
    for (let i = 0; i < data.length; i += 4) {
      const value = 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!
      darkest = Math.min(darkest, value)
      lightest = Math.max(lightest, value)
      if (value > 245) white++
    }
    return { darkest, lightest, white: white / (data.length / 4) }
  }, png.toString('base64'))
}

async function newDocument(page: Page, link: string, kind: 'docs' | 'sheets') {
  await page.goto(link)
  return editor(page, kind)
}

test('the document canvas stays light in dark mode: docs', async ({ page }) => {
  const frame = await newDocument(page, '/new/doc', 'docs')
  await expectDarkChrome(frame)
  const paper = frame.locator('.editor-scroll .doc-page').first()
  await expect(paper).toBeVisible()
  await expect(frame.locator('.workspace')).not.toHaveClass(/\bpage-dark\b/)
  await paper.click()
  await page.keyboard.type('Dark text on white paper')
  await expect(paper).toContainText('Dark text on white paper')
  await expect(paper).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  const ink = await paper
    .locator('p')
    .first()
    .evaluate((p) => getComputedStyle(p).color.match(/\d+/g)!.map(Number))
  expect(luminance(ink)).toBeLessThan(80)
})

test('the document canvas stays light in dark mode: sheets', async ({ page }) => {
  const frame = await newDocument(page, '/new/sheet', 'sheets')
  await expectDarkChrome(frame)
  // the grid's canvas (the formula bar draws on a canvas of its own)
  const canvas = frame.locator("#univer-container section > canvas[data-u-comp='render-canvas']")
  await expect(canvas).toBeVisible()
  const { width, height } = (await canvas.boundingBox())!
  // A1, beside the row header and under the column header
  await canvas.click({ position: { x: 80, y: 30 } })
  await page.keyboard.type('MMMMMMMM')
  await page.keyboard.press('Enter')
  // empty cells far from the headers are white paper
  await expect
    .poll(
      async () =>
        (await canvasPixels(canvas, { x: width * 0.5, y: height * 0.5, w: 120, h: 60 })).white,
    )
    .toBeGreaterThan(0.9)
  // A1 (beside the row header, under the column header) shows dark text on white
  await expect
    .poll(async () => {
      const a1 = await canvasPixels(canvas, { x: 48, y: 22, w: 80, h: 16 })
      return a1.white > 0.4 && a1.darkest < 100
    })
    .toBe(true)
})

test('the Sheets formula bar is dark with readable text in dark mode', async ({ page }) => {
  const frame = await newDocument(page, '/new/sheet', 'sheets')
  const bar = frame.locator('[data-u-comp="formula-bar"]')
  const field = bar.locator('canvas')
  const surface = await bar.evaluate((e) => getComputedStyle(e).backgroundColor)
  expect(luminance(surface.match(/\d+/g)!.map(Number)), surface).toBeLessThan(80)
  await expect(field).toHaveCSS('background-color', surface)
  await expect(frame.locator('#univer-container input').first()).toHaveValue('A1')
  await field.click()
  await page.keyboard.type('=SUM(B1,C2)')
  // black and a dark hue on white paper before; now light on the dark field
  const box = { x: 0, y: 2, w: 100, h: 20 }
  await expect.poll(async () => (await canvasPixels(field, box)).lightest).toBeGreaterThan(150)
  expect((await canvasPixels(field, box)).white).toBeLessThan(0.05)
})

test('the document canvas stays light in dark mode: pdf', async ({ page }) => {
  const frame = await openPdf(page)
  await expectDarkChrome(frame)
  const paper = frame.getByTestId('page-0')
  await expect(paper).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  const canvas = paper.locator('canvas').first()
  const { width, height } = (await canvas.boundingBox())!
  await expect
    .poll(async () => {
      const page = await canvasPixels(canvas, { x: 0, y: 0, w: width, h: height })
      // white paper with dark text on it
      return page.white > 0.6 && page.darkest < 100
    })
    .toBe(true)
})
