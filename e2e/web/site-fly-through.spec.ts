// SPDX-License-Identifier: Apache-2.0
// A website page's fly-through in its export (docs/spec/fly-through.md, 2.5, 2.6 and 8):
// the sticky backdrop follows the scroll at desktop, tablet and phone widths, the phone in the
// light mode (the far layer stands), and with reduced motion the sections' stills cut.
import { expect, test, type Page } from '@playwright/test'
import {
  exportHtml,
  openTemplate,
  probeRows,
  seen,
  serveFolder,
  startProbes,
} from './fly-through-helpers'

const SITE = 'website-pocket-post-parade-g35382'
const FLAT_ROAD = 'website-brakefield-push-house-g39404'

test.describe.configure({ timeout: 180_000 })

const LAYER =
  '.gladoffice-fly-through-backdrop .gladoffice-fly-through-layer [data-fly-through-strip]'
const layerOf = (name: string) => `${LAYER} [data-layer="${name}"]`

/** the fly-through's sections' tops on the page, from the export's own data */
const sectionTops = (page: Page) =>
  page.evaluate(() => {
    const data = JSON.parse(document.getElementById('gladoffice-fly-through')!.textContent!) as {
      stops: { id: string }[]
      stills?: string[]
    }
    const tops = data.stops.map((s) => {
      const el = document.querySelector(`[data-el-id="${CSS.escape(s.id)}"]`)
      return el ? el.getBoundingClientRect().top + scrollY : null
    })
    return { tops, stills: data.stills ?? [] }
  })

const scrollPage = (page: Page, y: number) => page.evaluate((y) => window.scrollTo(0, y), y)

const drawn = (page: Page, name: string) => page.locator(layerOf(name)).getAttribute('transform')

test("an exported website's fly-through follows the scroll at desktop, tablet and phone widths", async ({
  page,
  context,
}, testInfo) => {
  const { frame } = await openTemplate(page, SITE)
  const dir = await exportHtml(page, frame, testInfo, 'site')
  const base = await serveFolder(context, dir, 'fly-through-site.test')

  for (const [width, height, light] of [
    [1440, 900, false],
    [834, 1112, false],
    [390, 844, true],
  ] as const) {
    const site = await context.newPage()
    const errors: string[] = []
    site.on('pageerror', (e) => errors.push(e.message))
    await site.setViewportSize({ width, height })
    await site.goto(base)
    await expect(site.locator(LAYER), `${width} px`).toBeAttached({ timeout: 30_000 })
    await expect(site.locator(`${LAYER} [data-hero]`)).toHaveAttribute('href', /.+/)
    const near = await drawn(site, 'near')
    const far = await drawn(site, 'far')

    // a section further down: the camera has moved along the strip
    const { tops } = await sectionTops(site)
    const target = tops.filter((t): t is number => t !== null)
    expect(target.length, `${width} px: the sections are on the page`).toBeGreaterThan(2)
    await scrollPage(site, target[2]!)
    await expect.poll(() => drawn(site, 'near'), { message: `${width} px` }).not.toBe(near)
    if (light) {
      // the light mode: the far layer stands
      expect(await drawn(site, 'far')).toBe(far)
    } else {
      await expect.poll(() => drawn(site, 'far'), { message: `${width} px` }).not.toBe(far)
    }
    // and back up: the camera returns to the first stop
    await scrollPage(site, 0)
    await expect.poll(() => drawn(site, 'near'), { message: `${width} px` }).toBe(near)
    expect(errors, `${width} px`).toEqual([])
    await site.close()
  }

  // reduced motion: no live layer; the backdrop shows a section's still, cut at each section
  const still = await context.newPage()
  await still.emulateMedia({ reducedMotion: 'reduce' })
  await still.setViewportSize({ width: 1440, height: 900 })
  await still.goto(base)
  const img = still.locator('.gladoffice-fly-through-backdrop > img')
  const { tops, stills } = await sectionTops(still)
  expect(stills.length).toBeGreaterThan(2)
  await expect(img).toHaveAttribute('src', stills[0]!)
  await expect(still.locator('.gladoffice-fly-through-layer')).toHaveCount(0)
  await scrollPage(still, tops[1]!)
  await expect.poll(() => img.getAttribute('src')).not.toBe(stills[0])
  expect(stills).toContain(await img.getAttribute('src'))
  await scrollPage(still, 1e7)
  await expect(img).toHaveAttribute('src', stills.at(-1)!)
  await expect(still.locator('.gladoffice-fly-through-layer')).toHaveCount(0)
})

test('a flat website road follows the scroll with no boards', async ({
  page,
  context,
}, testInfo) => {
  const { frame } = await openTemplate(page, FLAT_ROAD)
  const dir = await exportHtml(page, frame, testInfo, 'flat-road')
  const base = await serveFolder(context, dir, 'fly-through-flat-road.test')
  const site = await context.newPage()
  const errors: string[] = []
  site.on('pageerror', (e) => errors.push(e.message))
  await site.setViewportSize({ width: 1440, height: 900 })
  await site.goto(base)

  const road = '.gladoffice-fly-through-backdrop .gladoffice-fly-through-layer canvas'
  const boards = site.locator('[data-fly-through-plane], [data-board]')
  await startProbes(site, { road: { selector: road, read: 'pixels' } })
  const roadFrames = async () => seen(await probeRows(site), 'road').size
  await expect.poll(roadFrames, { timeout: 30_000 }).toBeGreaterThan(0)
  await expect(boards).toHaveCount(0)
  const { tops } = await sectionTops(site)
  const next = tops[1]!
  expect(next).toBeGreaterThan(0)
  const before = await roadFrames()

  await scrollPage(site, next)
  await expect.poll(roadFrames).toBeGreaterThan(before)
  await expect(boards).toHaveCount(0)
  // The sections keep their positions in the document as the backdrop moves.
  const scrolled = await sectionTops(site)
  for (const [index, top] of tops.entries()) {
    expect(scrolled.tops[index]).toBeCloseTo(top!, 0)
  }
  expect(errors).toEqual([])
  await site.close()
})
