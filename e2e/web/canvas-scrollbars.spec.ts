// SPDX-License-Identifier: Apache-2.0
// The canvas scrollbars in the six editors whose canvas pans by moving its page
// (docs/spec/editors.md, Canvas scrollbars): none at a fit, both when zoomed in, a thumb
// drag pans, and Fit width & height hides them again.
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis, homeCardName, stillBox, type EditorRoot } from './helpers'

test.use({ viewport: { width: 1400, height: 900 } })

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

interface Case {
  name: string
  open: (page: Page) => Promise<EditorRoot>
  /** the canvas, where the wheel zooms */
  canvas: string
  /** an element drawn where the page is, when the page is a DOM element */
  page?: string
}

const artboard = { canvas: '.artboard-viewport', page: '.artboard-world' }
const cases: Case[] = [
  {
    name: 'Design',
    ...artboard,
    open: async (page) => {
      await page.goto('/new/design')
      return editor(page, 'design')
    },
  },
  {
    name: 'Website & App',
    ...artboard,
    open: async (page) => {
      await page.goto('/new/website')
      return editor(page, 'design')
    },
  },
  {
    name: 'Slides',
    ...artboard,
    open: async (page) => {
      await page.goto('/')
      await page.getByRole('link', { name: homeCardName('New Slides') }).click()
      return editor(page, 'slides')
    },
  },
  {
    name: 'Video',
    ...artboard,
    open: async (page) => {
      await page.goto('/new/video')
      return editor(page, 'design')
    },
  },
  {
    name: 'Image',
    canvas: '.pe-viewport',
    open: async (page) => {
      await page.goto('/#/new/image')
      return editor(page, 'image')
    },
  },
  {
    name: 'SVG Vector',
    canvas: '.canvas-viewport',
    page: 'svg.artboard',
    open: async (page) => {
      await page.goto('/#/new/svg')
      return editor(page, 'svg')
    },
  },
]

for (const c of cases) {
  test(`${c.name}: scrollbars show when zoomed in, a thumb drag pans, and they hide at fit`, async ({
    page,
  }) => {
    await fallbackFileApis(page)
    const root = await c.open(page)
    const canvas = root.locator(c.canvas).first()
    await expect(canvas).toBeVisible()
    const bar = (axis: 'x' | 'y') => root.locator(`[data-canvas-scrollbar="${axis}"]`)
    const fit = root.locator('[data-command="zoom.fit-page"]').first()

    // fitted whole: no bar
    await expect(fit).toBeVisible()
    await fit.click()
    await expect(root.locator('[data-canvas-scrollbar]')).toHaveCount(0)

    // zoomed in about the canvas's middle: both bars, inside the canvas's edges
    const box = (await canvas.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.keyboard.down(MOD)
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -100)
    await page.keyboard.up(MOD)
    await expect(bar('x')).toBeVisible()
    await expect(bar('y')).toBeVisible()
    // the thumb stays put once all eight zoom steps are applied
    const thumb = bar('x').locator('[data-canvas-scroll-thumb]')
    const before = await stillBox(thumb)
    const x = (await bar('x').boundingBox())!
    const y = (await bar('y').boundingBox())!
    expect(x.y + x.height).toBeLessThanOrEqual(box.y + box.height + 1)
    expect(x.x + x.width).toBeLessThanOrEqual(y.x + 1)
    expect(y.x + y.width).toBeLessThanOrEqual(box.x + box.width + 1)

    // a drag on the horizontal thumb moves it and pans the page the other way
    const pageBefore = c.page ? (await root.locator(c.page).first().boundingBox())! : null
    const from = { x: before.x + before.width / 2, y: before.y + before.height / 2 }
    const by = before.x > box.x + box.width / 2 ? -60 : 60
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + by / 2, from.y, { steps: 3 })
    await page.mouse.move(from.x + by, from.y, { steps: 3 })
    await page.mouse.up()
    await expect
      .poll(async () => ((await thumb.boundingBox())?.x ?? NaN) - before.x)
      .toBeCloseTo(by, -1)
    if (pageBefore) {
      const moved = (await root.locator(c.page!).first().boundingBox())!.x - pageBefore.x
      expect(Math.sign(moved)).toBe(-Math.sign(by))
      expect(Math.abs(moved)).toBeGreaterThan(Math.abs(by))
    }

    // Fit width & height: the bars go
    await fit.click()
    await expect(root.locator('[data-canvas-scrollbar]')).toHaveCount(0)
  })
}
