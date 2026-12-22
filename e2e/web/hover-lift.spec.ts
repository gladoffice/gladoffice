// SPDX-License-Identifier: Apache-2.0
// The stable hit area of a moving hover, in website Present (docs/spec/motion.md, 9.31):
// a large card lifts at most 6 px, the hover is caught on the card's unmoved box (a
// stand-in under it), so a pointer near its bottom edge never makes it drop and lift
// again, and a click on the stand-in of a linked card follows the link.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import type {
  ArtboardDocument,
  ElementAnimation,
  GroupElement,
} from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

const hover = (distance: number) =>
  ({
    effect: 'hover-lift',
    duration: 160,
    delay: 0,
    trigger: 'hover',
    order: 0,
    params: { distance },
  }) as ElementAnimation

const card = (id: string, x: number, extra: Partial<GroupElement> = {}) =>
  ({
    id,
    type: 'group',
    x,
    y: 200,
    width: 400,
    height: 300,
    rotation: 0,
    opacity: 1,
    children: [
      createShape({ id: `${id}-plate`, x: 0, y: 0, width: 400, height: 300, fill: '#336699' }),
    ],
    ...extra,
  }) as GroupElement

/**
 * A two-page site: on the first page a large linked card that asks for a 20 px lift (over
 * the cap) and a card whose hover is the shadow alone (`distance` 0).
 */
function siteDoc(): ArtboardDocument {
  const doc = createDocument({ name: 'Hover', width: 1440, height: 900 })
  doc.kind = 'site'
  const first = doc.pages[0]!
  first.height = 1600
  const second = createPage()
  second.height = 900
  second.elements = [
    createShape({ id: 'second-mark', x: 100, y: 100, width: 300, height: 200, fill: '#cc6633' }),
  ]
  doc.pages.push(second)
  first.elements = [
    card('lift', 200, { link: { page: second.id }, animation: hover(20) }),
    card('flat', 800, { animation: hover(0) }),
  ]
  return doc
}

/** the document opened in the design editor and presented; the frame showing its export */
async function present(page: Page): Promise<FrameLocator> {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Hover.glad', gladBytes(siteDoc()), GLAD_MIME)
  const frame = await editor(page, 'design')
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  await expect(frame.locator('[data-web-present="site"]')).toBeVisible()
  const site = frame.frameLocator('[data-web-present-frame]')
  await expect(site.locator('.artboard-frame')).toBeVisible()
  // until then the frame is transparent, and WebKit sends no pointer event into it: the one
  // move a test makes would be lost
  await expect(frame.locator('[data-web-present-frame]')).toHaveAttribute(
    'data-web-present-shown',
    'true',
    { timeout: 30_000 },
  )
  return site
}

/** the element's lift, page px (negative is up) */
const lift = (site: FrameLocator, id: string) =>
  site.locator(`[data-el-id="${id}"]`).evaluate((n) => {
    const t = getComputedStyle(n).translate
    return t === 'none' ? 0 : parseFloat(t.split(' ')[1] ?? '0')
  })

/**
 * A point of the card's box at rest, in the window's px: `fx`, `fy` are fractions of it,
 * `dy` px below that. A card that moves has its stand-in there; one that does not is there.
 */
async function pointAtRest(site: FrameLocator, id: string, fx: number, fy: number, dy = 0) {
  const el = site.locator(`[data-el-id="${id}"]`)
  const stand = el.locator('xpath=preceding-sibling::*[1][@data-hover-hit]')
  const box = (await ((await stand.count()) ? stand : el).boundingBox())!
  return { x: box.x + box.width * fx, y: box.y + box.height * fy + dy }
}

/** samples the lift every 50 ms for half a second */
async function liftsFor(site: FrameLocator, id: string, page: Page) {
  const seen: number[] = []
  for (let i = 0; i < 10; i++) {
    seen.push(await lift(site, id))
    await page.waitForTimeout(50)
  }
  return seen
}

// the design's own width: the present frame shows it at about 1:1
test.use({ viewport: { width: 1440, height: 900 } })

test('hover-lift rises at most 6 px', async ({ page }) => {
  const site = await present(page)
  expect(await lift(site, 'lift')).toBe(0)
  const centre = await pointAtRest(site, 'lift', 0.5, 0.5)
  await page.mouse.move(centre.x, centre.y)
  // 20 px asked, 6 px given (the page unit is 1440 / 1080 here, so 20 would be 26.7)
  await expect.poll(() => lift(site, 'lift')).toBeLessThan(-5.9)
  await page.waitForTimeout(300)
  expect(await lift(site, 'lift')).toBeGreaterThanOrEqual(-6.001)
})

test("a moving hover is caught on the element's unmoved box", async ({ page }) => {
  const site = await present(page)
  // one stand-in, for the card that moves; it holds the card's box at rest
  const stand = site.locator('[data-hover-hit]')
  await expect(stand).toHaveCount(1)
  const box = await site.locator('[data-el-id="lift"]').evaluate((n: HTMLElement) => {
    const h = n.previousElementSibling as HTMLElement
    return {
      hit: h.hasAttribute('data-hover-hit'),
      same:
        h.offsetLeft === n.offsetLeft &&
        h.offsetTop === n.offsetTop &&
        h.offsetWidth === n.offsetWidth &&
        h.offsetHeight === n.offsetHeight,
    }
  })
  expect(box).toEqual({ hit: true, same: true })
  // the pointer comes in from below and stops 3 px inside the bottom edge at rest: once
  // the card has risen 6 px that point is only on the stand-in, and the card stays up
  const below = await pointAtRest(site, 'lift', 0.5, 1, 40)
  await page.mouse.move(below.x, below.y)
  const edge = await pointAtRest(site, 'lift', 0.5, 1, -3)
  await page.mouse.move(edge.x, edge.y, { steps: 4 })
  await expect.poll(() => lift(site, 'lift')).toBeLessThan(-5.9)
  const seen = await liftsFor(site, 'lift', page)
  expect(Math.max(...seen)).toBeLessThan(-5.9)
  // leaving the box at rest ends the hover
  await page.mouse.move(below.x, below.y, { steps: 4 })
  await expect.poll(() => lift(site, 'lift')).toBeGreaterThan(-0.5)
})

test('the hover holds while the pointer moves from the element to its stand-in', async ({
  page,
}) => {
  const site = await present(page)
  const centre = await pointAtRest(site, 'lift', 0.5, 0.5)
  await page.mouse.move(centre.x, centre.y)
  await expect.poll(() => lift(site, 'lift')).toBeLessThan(-5.9)
  // down onto the strip the risen card uncovered: the stand-in is under the pointer there
  const edge = await pointAtRest(site, 'lift', 0.5, 1, -3)
  await page.mouse.move(edge.x, edge.y, { steps: 6 })
  const under = await site.locator('[data-hover-hit]').evaluate((h) => {
    const r = h.getBoundingClientRect()
    return document.elementFromPoint(r.left + r.width / 2, r.bottom - 3) === h
  })
  expect(under).toBe(true)
  const seen = await liftsFor(site, 'lift', page)
  expect(Math.max(...seen)).toBeLessThan(-5.9)
})

test("a click on a link's stand-in follows the link", async ({ page }) => {
  const site = await present(page)
  const shown = page
    .frameLocator('iframe[data-editor-kind="design"]')
    .last()
    .locator('[data-web-present-frame]')
  const start = await shown.getAttribute('data-web-present-frame')
  const centre = await pointAtRest(site, 'lift', 0.5, 0.5)
  await page.mouse.move(centre.x, centre.y)
  await expect.poll(() => lift(site, 'lift')).toBeLessThan(-5.9)
  const edge = await pointAtRest(site, 'lift', 0.5, 1, -3)
  await page.mouse.move(edge.x, edge.y, { steps: 4 })
  await page.mouse.click(edge.x, edge.y)
  await expect(shown).not.toHaveAttribute('data-web-present-frame', start!)
  await expect(site.locator('[data-el-id="second-mark"]')).toBeVisible()
})

test('a hover that does not move has no stand-in', async ({ page }) => {
  const site = await present(page)
  const flat = site.locator('[data-el-id="flat"]')
  expect(
    await flat.evaluate((n) => n.previousElementSibling?.hasAttribute('data-hover-hit') ?? false),
  ).toBe(false)
  const shadow = () =>
    flat.evaluate((n) => getComputedStyle(n).filter + getComputedStyle(n).boxShadow)
  const before = await shadow()
  const centre = await pointAtRest(site, 'flat', 0.5, 0.5)
  await page.mouse.move(centre.x, centre.y)
  // the shadow deepens; the card stays where it is
  await expect.poll(shadow).not.toBe(before)
  const seen = await liftsFor(site, 'flat', page)
  expect(seen.every((y) => y === 0)).toBe(true)
})
