// SPDX-License-Identifier: Apache-2.0
// Batch 3, the scroll half, in website Present (docs/spec/motion.md, 9.11): an element
// scrubbed by the scroll, a sticky stack of cards, a pinned stage and an in-page link,
// played by the HTML export in Present's frame; reduced motion shows the page as designed.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { createDocument, createShape, createText } from '../../packages/artboard/src/utils/factory'
import type {
  ArtboardDocument,
  CanvasElement,
  ElementAnimation,
  GroupElement,
} from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

const fx = (effect: ElementAnimation['effect'], extra: Partial<ElementAnimation> = {}) =>
  ({ effect, duration: 1000, delay: 0, trigger: 'scroll', order: 0, ...extra }) as ElementAnimation
const section = (id: string, y: number, height: number, children: CanvasElement[], extra = {}) =>
  ({
    id,
    type: 'group',
    x: 0,
    y,
    width: 1440,
    height,
    rotation: 0,
    opacity: 1,
    role: 'section',
    children,
    ...extra,
  }) as GroupElement

/** a one-page site: a nav link, a scrubbed band, a pinned stage and a sticky stack */
function siteDoc(): ArtboardDocument {
  const doc = createDocument({ name: 'Scroll', width: 1440, height: 900 })
  doc.kind = 'site'
  const page = doc.pages[0]!
  page.height = 6000
  const nav = createText({ id: 'nav', text: 'Cards', x: 80, y: 40, width: 200, height: 40 })
  nav.link = { page: page.id, element: 'stack' }
  const scrubbed = {
    ...createShape({ id: 'scrubbed', x: 200, y: 200, width: 400, height: 300, fill: '#336699' }),
    // linear, so the opacity is the progress
    animation: fx('scroll-scrub', { easing: 'linear', params: { of: 'fade', from: 0, to: 1 } }),
  }
  const part = {
    ...createShape({ id: 'part', x: 600, y: 300, width: 200, height: 200, fill: '#cc6633' }),
    animation: fx('scroll-scrub', { easing: 'linear', params: { of: 'fade', from: 0, to: 1 } }),
  }
  const card = (id: string, y: number, fill: string) => ({
    ...createShape({ id, x: 220, y, width: 1000, height: 500, fill }),
    animation: fx('sticky-stack'),
  })
  page.elements = [
    nav,
    section('band', 1000, 800, [scrubbed]),
    section('stage', 1800, 900, [part], { animation: fx('pin-scrub', { params: { length: 1 } }) }),
    section('stack', 2700, 2400, [
      card('c0', 100, '#223344'),
      card('c1', 800, '#445566'),
      card('c2', 1500, '#667788'),
    ]),
  ]
  return doc
}

/** the document in the design editor, presented; the frame showing its export */
async function present(page: Page, doc: ArtboardDocument): Promise<FrameLocator> {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Scroll.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  await expect(frame.locator('[data-web-present="site"]')).toBeVisible()
  const shown = frame.frameLocator('[data-web-present-frame]')
  await expect(shown.locator('.artboard-frame')).toBeVisible()
  return shown
}

/** scroll the presented page so the viewport's top is at page px `v`; two frames later */
const scrollTo = (site: FrameLocator, v: number) =>
  site.locator('body').evaluate(
    (_, v) =>
      new Promise<void>((done) => {
        const frame = document.querySelector<HTMLElement>('.artboard-frame')!
        const k = frame.getBoundingClientRect().width / 1440
        const top = frame.getBoundingClientRect().top + scrollY
        document.documentElement.style.scrollBehavior = 'auto'
        window.scrollTo(0, top + v * k)
        requestAnimationFrame(() => requestAnimationFrame(() => done()))
      }),
    v,
  )

/** an element's computed opacity and its top on the screen, in page px */
const look = (site: FrameLocator, id: string) =>
  site.locator('body').evaluate((_, id) => {
    const frame = document.querySelector<HTMLElement>('.artboard-frame')!
    const k = frame.getBoundingClientRect().width / 1440
    const n = [...document.querySelectorAll<HTMLElement>('[data-el-id]')].find(
      (x) => x.getAttribute('data-el-id') === id,
    )!
    const s = getComputedStyle(n)
    const r = n.getBoundingClientRect()
    return {
      opacity: Number(s.opacity),
      top: r.top / k,
      // the middle, which a scale about the centre leaves in place
      mid: (r.top + r.height / 2) / k,
      scale: s.scale,
    }
  }, id)

// narrower than the 1440 px design, so the page is scaled and every position is in screen px, not page px
test.use({ viewport: { width: 1280, height: 800 } })

test('website Present scrubs, pins, stacks and follows in-page links', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  const site = await present(page, siteDoc())
  // the band's passage: 0 at 1000 − vh, 1 at 1800 (vh: the viewport in page px)
  const vh = await site
    .locator('body')
    .evaluate(
      () =>
        innerHeight /
        (document.querySelector('.artboard-frame')!.getBoundingClientRect().width / 1440),
    )
  await scrollTo(site, 0)
  expect((await look(site, 'scrubbed')).opacity).toBeLessThan(0.15)
  const half = (1000 - vh + 1800) / 2
  await scrollTo(site, half)
  expect((await look(site, 'scrubbed')).opacity).toBeGreaterThan(0.35)
  expect((await look(site, 'scrubbed')).opacity).toBeLessThan(0.65)
  await scrollTo(site, 1800)
  expect((await look(site, 'scrubbed')).opacity).toBeGreaterThan(0.95)
  // scrolling back plays it back
  await scrollTo(site, half)
  expect((await look(site, 'scrubbed')).opacity).toBeLessThan(0.65)
  await page.screenshot({ path: testInfo.outputPath('scrubbed.png') })

  // the pinned stage holds still at the viewport's top for a viewport while its part fades
  // in; a slice from the pin's start plays from the section's arrival, one viewport before
  // the pin (docs/spec/motion/build-flagships.md, A pinned section never arrives empty): halfway through
  // the pin it is 3/4 in
  await scrollTo(site, 1800 + vh / 2)
  expect(Math.abs((await look(site, 'stage')).top)).toBeLessThan(2)
  const mid = (await look(site, 'part')).opacity
  expect(mid).toBeGreaterThan(0.6)
  expect(mid).toBeLessThan(0.9)
  // the stack below starts a viewport later
  await scrollTo(site, 2700 + vh + 100 + 300)
  // card 0 (500 px tall) sticks at the viewport's top, while card 1 coming in shrinks it
  expect(Math.abs((await look(site, 'c0')).mid - 250)).toBeLessThan(2)
  // card 1 at its place, 40 px lower: card 0 has shrunk
  await scrollTo(site, 2700 + vh + 800 - 40)
  expect(Math.abs((await look(site, 'c1')).mid - 290)).toBeLessThan(2)
  expect(Math.abs((await look(site, 'c0')).mid - 250)).toBeLessThan(2)
  expect((await look(site, 'c0')).scale).toMatch(/^0\.96/)
  await page.screenshot({ path: testInfo.outputPath('stacked.png') })

  // the nav link scrolls to the stack (smoothly)
  await scrollTo(site, 0)
  await site.locator('a[data-el-id="nav"]').click()
  await expect
    .poll(async () => Math.abs((await look(site, 'stack')).top), { timeout: 5000 })
    .toBeLessThan(2)
})

test('reduced motion: website Present shows the page as designed', async ({ page }) => {
  test.setTimeout(120_000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const site = await present(page, siteDoc())
  await scrollTo(site, 0)
  expect((await look(site, 'scrubbed')).opacity).toBe(1)
  expect(
    await site.locator('body').evaluate(() => typeof (window as never)['artboardScroll']),
  ).toBe('function')
  // nothing sticks: card 0 scrolls away with the page
  await scrollTo(site, 2700 + 600)
  expect((await look(site, 'c0')).top).toBeLessThan(-100)
})
