// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: the document canvas is always light. In a dark
// interface the Docs page, the Sheets grid and the PDF page look as they do in light mode,
// like Word: white paper, dark text. (Slides and Design: the artboard family's own spec.)
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, keepColorScheme } from './helpers'
import { openPdf } from './pdf-helpers'

test.use({ colorScheme: 'dark' })
test.beforeEach(async ({ page, colorScheme }) => {
  await page.addInitScript(() => localStorage.setItem('gladoffice-theme', 'dark'))
  await keepColorScheme(page, colorScheme)
})

const luminance = ([r, g, b]: number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!

/** the interface really is dark: the editor frame's own background (its body's or root's) */
async function expectDarkChrome(root: Locator) {
  const background = await root.evaluate((body) =>
    [body, document.documentElement]
      .map((element) => getComputedStyle(element).backgroundColor)
      .find((colour) => colour !== 'rgba(0, 0, 0, 0)'),
  )
  expect(background).toBeTruthy()
  expect(luminance(background!.match(/\d+/g)!.map(Number)), background).toBeLessThan(80)
}

/**
 * The lightest and darkest pixels of a canvas within a box given in CSS pixels from the
 * canvas's top-left corner, and the share of near-white pixels.
 */
function canvasPixels(canvas: Locator, box: { x: number; y: number; w: number; h: number }) {
  return canvas.evaluate((element: HTMLCanvasElement, at) => {
    const scale = element.width / element.getBoundingClientRect().width
    const data = element
      .getContext('2d')!
      .getImageData(at.x * scale, at.y * scale, at.w * scale, at.h * scale).data
    let darkest = 255
    let white = 0
    for (let i = 0; i < data.length; i += 4) {
      const value = 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!
      darkest = Math.min(darkest, value)
      if (value > 245) white++
    }
    return { darkest, white: white / (data.length / 4) }
  }, box)
}

async function newDocument(page: Page, link: string, kind: 'docs' | 'sheets') {
  await page.goto(link)
  return editor(page, kind)
}

test('the document canvas stays light in dark mode: docs', async ({ page }) => {
  const frame = await newDocument(page, '/#/new/doc', 'docs')
  await expectDarkChrome(frame.locator('body'))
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
  const frame = await newDocument(page, '/#/new/sheet', 'sheets')
  await expectDarkChrome(frame.locator('body'))
  await frame.locator('body').evaluate(() => {
    const debug = (
      window as Window & {
        __gladofficeDebug?: {
          univerAPI?: {
            getActiveWorkbook(): {
              getActiveSheet(): {
                getRange(range: string): {
                  setValue(value: string): unknown
                  setFontWeight(weight: string): unknown
                }
              }
            }
          }
        }
      }
    ).__gladofficeDebug
    const range = debug!.univerAPI!.getActiveWorkbook().getActiveSheet().getRange('A1')
    range.setValue('MMMMMMMM')
    range.setFontWeight('bold')
  })
  // the grid canvas: the largest one in the workbook
  const grid = frame.locator('#univer-container canvas').filter({ visible: true })
  await expect(grid.first()).toBeVisible()
  const sizes = await grid.evaluateAll((canvases) =>
    canvases.map((canvas) => canvas.clientWidth * canvas.clientHeight),
  )
  const canvas = grid.nth(sizes.indexOf(Math.max(...sizes)))
  const { width, height } = (await canvas.boundingBox())!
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

test('the document canvas stays light in dark mode: pdf', async ({ page }) => {
  const frame = await openPdf(page)
  await expectDarkChrome(frame.locator('body'))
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
