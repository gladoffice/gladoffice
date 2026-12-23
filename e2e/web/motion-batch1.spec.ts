// SPDX-License-Identifier: Apache-2.0
// Batch 1, part 1 of the motion engine in the browser (docs/spec/motion.md, 9.7): an
// exported website reveals on scroll, hovers (also on keyboard focus), draws its lines and
// pauses its loops; an exported deck draws, highlights, rides a route and wipes with a brush.
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  createDocument,
  createLine,
  createShape,
  createText,
} from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument, ElementAnimation } from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'
import { tabKey } from './helpers/keyboard'

const fx = (effect: ElementAnimation['effect'], extra: Partial<ElementAnimation> = {}) =>
  ({ effect, duration: 800, delay: 0, trigger: 'auto', order: 0, ...extra }) as ElementAnimation

/** export a document as HTML through the app and unzip it; the folder's index.html */
async function exportHtml(page: Page, testInfo: TestInfo, doc: ArtboardDocument) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Motion.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, doc.kind === 'deck' ? 'slides' : 'design')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as HTML').click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const zip = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(zip)
  // a deck or design exports one HTML file by default, a website or app a zip folder
  if (zip.endsWith('.html')) return pathToFileURL(zip).href
  const { unzipSync } = await import('fflate')
  const dir = testInfo.outputPath('site')
  for (const [name, bytes] of Object.entries(unzipSync(new Uint8Array(readFileSync(zip))))) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), bytes)
  }
  return pathToFileURL(join(dir, 'index.html')).href
}

/** an element's node in the export (a linked one is an anchor) */
const node = (id: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-el-id]')].find(
    (n) => n.getAttribute('data-el-id') === id,
  )!

/** is the element shown (not waiting for its entrance) */
const shown = (page: Page, id: string) =>
  page.evaluate(
    ([id, find]) => {
      const el = new Function(`return (${find})`)()(id) as HTMLElement
      return !el.classList.contains('artboard-anim-hidden')
    },
    [id, node.toString()] as const,
  )

const frames = (page: Page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))

function site() {
  const doc = createDocument({ name: 'Reveal', width: 1440, height: 4000 })
  doc.kind = 'site'
  const hero = createText({ text: 'Welcome', x: 80, y: 80, width: 800, height: 100 })
  hero.animation = fx('rise', { duration: 560 })
  const card = createShape({ x: 80, y: 260, width: 300, height: 200, fill: '#336699' })
  card.link = { url: 'https://example.com/' }
  card.animation = fx('hover-lift', { trigger: 'hover', duration: 160 })
  const bobbing = createShape({ x: 600, y: 260, width: 100, height: 100, fill: '#cc6633' })
  bobbing.animation = fx('float', { trigger: 'loop', duration: 5000 })
  const rule = createLine({ x: 80, y: 600, width: 1000, height: 20 })
  rule.animation = fx('draw-on', { duration: 1000, order: 1 })
  const band = {
    ...createShape({ x: 0, y: 1500, width: 1440, height: 800, fill: '#eeeeee' }),
    role: 'section' as const,
  }
  const first = createText({ text: 'One', x: 80, y: 1600, width: 400, height: 100 })
  first.animation = fx('rise', { duration: 560, order: 2 })
  const second = createText({ text: 'Two', x: 600, y: 1600, width: 400, height: 100 })
  second.animation = fx('rise', { duration: 560, order: 3, delay: 300 })
  const middle = createText({ text: 'Middle', x: 80, y: 2600, width: 400, height: 100 })
  middle.animation = fx('rise', { duration: 560, order: 4 })
  const last = createText({ text: 'End', x: 80, y: 3700, width: 400, height: 100 })
  last.animation = fx('rise', { duration: 560, order: 5 })
  doc.pages[0]!.elements = [hero, card, bobbing, rule, band, first, second, middle, last]
  return { doc, hero, card, bobbing, rule, first, second, middle, last }
}

test.describe('an exported website', () => {
  test('scroll reveal plays each element once when it enters the viewport', async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(120_000)
    const s = site()
    const url = await exportHtml(page, testInfo, s.doc)
    const web = await context.newPage()
    await web.setViewportSize({ width: 1440, height: 900 })
    await web.goto(url)
    await frames(web)
    // in view at load: the hero plays; below the fold: waiting
    expect(await shown(web, s.hero.id)).toBe(true)
    expect(await shown(web, s.first.id)).toBe(false)
    expect(await shown(web, s.last.id)).toBe(false)
    // its section comes into view: both cards play, the second 300 ms after the first
    await web.evaluate(() => window.scrollTo(0, 1100))
    // (a timer shows each, after the frame that saw it in view)
    await expect.poll(() => shown(web, s.first.id)).toBe(true)
    await expect.poll(() => shown(web, s.second.id)).toBe(true)
    // back up and down again: nothing hides again
    await web.evaluate(() => window.scrollTo(0, 0))
    await frames(web)
    await web.evaluate(() => window.scrollTo(0, 1100))
    await frames(web)
    expect(await shown(web, s.first.id)).toBe(true)
    // draw-on drew the rule's stroke along its length and left it as it is
    const dash = () =>
      web.evaluate(
        ([id, find]) => {
          const el = new Function(`return (${find})`)()(id) as HTMLElement
          return getComputedStyle(el.querySelector('line')!).strokeDasharray
        },
        [s.rule.id, node.toString()] as const,
      )
    await expect.poll(dash).toBe('none')
  })

  test('elements scrolled past appear at once', async ({ page, context }, testInfo) => {
    test.setTimeout(120_000)
    const s = site()
    const url = await exportHtml(page, testInfo, s.doc)
    const web = await context.newPage()
    await web.setViewportSize({ width: 1440, height: 900 })
    await web.goto(url)
    // jump to the end: what was passed shows in its final state, without playing
    await web.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await frames(web)
    expect(await shown(web, s.middle.id)).toBe(true)
    const playing = await web.evaluate(
      ([id, find]) =>
        (new Function(`return (${find})`)()(id) as HTMLElement).getAnimations().length,
      [s.middle.id, node.toString()] as const,
    )
    expect(playing).toBe(0)
    // the last one plays: a timer shows it after the frame that saw it in view
    await expect.poll(() => shown(web, s.last.id)).toBe(true)
  })

  test('hover states also show on keyboard focus', async ({ page, context }, testInfo) => {
    test.setTimeout(120_000)
    const s = site()
    const url = await exportHtml(page, testInfo, s.doc)
    const web = await context.newPage()
    await web.setViewportSize({ width: 1440, height: 900 })
    await web.goto(url)
    const lifted = () =>
      web.evaluate(
        ([id, find]) => {
          const el = new Function(`return (${find})`)()(id) as HTMLElement
          const t = getComputedStyle(el).translate
          return t === 'none' ? 0 : parseFloat(t.split(' ')[1] ?? '0')
        },
        [s.card.id, node.toString()] as const,
      )
    expect(await lifted()).toBe(0)
    // the pointer: rises (6 px at a 1080 px short side, scaled with the page)
    await web.mouse.move(200, 120)
    // the page starts with its skip link (template-semantics.md, Export mapping); the card's
    // link is the first after it
    await web.locator('a:not(.gl-skip)').first().hover()
    await expect.poll(lifted).toBeLessThan(-5)
    await web.mouse.move(1300, 850)
    await expect.poll(lifted).toBeGreaterThan(-0.5)
    // the keyboard: past the skip link to the card's link
    await web.keyboard.press(tabKey(web))
    await web.keyboard.press(tabKey(web))
    await expect.poll(lifted).toBeLessThan(-5)
  })

  // bounded loops (docs/spec/motion.md, 1.5): a website's loop plays a few periods and rests,
  // so no pause toggle is needed; only motion that never ends carries one
  test('a loop on an exported website is bounded and needs no pause toggle', async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(120_000)
    const s = site()
    const url = await exportHtml(page, testInfo, s.doc)
    const web = await context.newPage()
    await web.goto(url)
    await frames(web)
    await expect(web.getByRole('button', { name: 'Pause' })).toHaveCount(0)
    const endless = () =>
      web.evaluate(
        () =>
          document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity)
            .length,
      )
    expect(await endless()).toBe(0)
  })
})

test('an exported deck draws, highlights, rides a route and wipes with a brush', async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Drawn', width: 1280, height: 720 })
  doc.kind = 'deck'
  const outline = createShape({ x: 80, y: 80, width: 300, height: 200, stroke: '#222222' })
  outline.strokeWidth = 4
  // 6 s: still playing when a loaded machine comes to pause them
  outline.animation = fx('draw-on', { duration: 6000 })
  const words = createText({ text: 'Key words', x: 500, y: 80, width: 500, height: 80 })
  words.animation = fx('highlighter', { duration: 6000 })
  const route = createLine({ x: 80, y: 500, width: 1000, height: 20 })
  route.animation = fx('route-draw', { duration: 6000 })
  doc.pages[0]!.elements = [outline, words, route]
  doc.pages.push({ ...doc.pages[0]!, id: 'second', elements: [] })
  doc.pages[1]!.transition = { effect: 'brush-wipe', duration: 900 }
  const url = await exportHtml(page, testInfo, doc)

  const deck = await context.newPage()
  await deck.goto(url)
  // half of each 6 s animation on its own clock: how far a wait gets depends on the machine
  await expect
    .poll(() =>
      deck.evaluate(
        ([ids, find]) => {
          const at = new Function(`return (${find})`)() as (id: string) => HTMLElement
          return ids.every((id) => at(id).getAnimations({ subtree: true }).length > 0)
        },
        [[outline.id, words.id, route.id], node.toString()] as const,
      ),
    )
    .toBe(true)
  const midway = await deck.evaluate(
    ([ids, find]) => {
      const at = new Function(`return (${find})`)() as (id: string) => HTMLElement
      for (const animation of ids.flatMap((id) => at(id).getAnimations({ subtree: true }))) {
        animation.pause()
        animation.currentTime = 3000
      }
      const path = at(ids[0]!).querySelector('svg path')!
      const mark = at(ids[1]!).querySelector<HTMLElement>('[data-motion-part="mark"]')!
      const follower = at(ids[2]!).querySelector<HTMLElement>('[data-motion-part="follower"]')!
      return {
        dash: getComputedStyle(path).strokeDashoffset,
        mark: getComputedStyle(mark).backgroundSize,
        follower: getComputedStyle(follower).translate,
        seen: getComputedStyle(follower).opacity,
      }
    },
    [[outline.id, words.id, route.id], node.toString()] as const,
  )
  // part way: the outline partly drawn, the marker partly across, the follower on its way
  expect(parseFloat(midway.dash)).toBeGreaterThan(0)
  expect(parseFloat(midway.mark)).toBeGreaterThan(0)
  expect(parseFloat(midway.mark)).toBeLessThan(100)
  expect(parseFloat(midway.follower)).toBeGreaterThan(10)
  expect(Number(midway.seen)).toBe(1)
  await deck.evaluate(() => {
    for (const animation of document.getAnimations())
      if (animation.playState === 'paused') animation.play()
  })
  // the highlight stays; the follower is gone
  await expect
    .poll(() =>
      deck.evaluate(
        ([ids, find]) => {
          const at = new Function(`return (${find})`)() as (id: string) => HTMLElement
          return {
            mark: getComputedStyle(at(ids[0]!).querySelector('[data-motion-part="mark"]')!)
              .backgroundSize,
            follower: getComputedStyle(at(ids[1]!).querySelector('[data-motion-part="follower"]')!)
              .opacity,
          }
        },
        [[words.id, route.id], node.toString()] as const,
      ),
    )
    .toEqual({ mark: '100% 100%', follower: '0' })
  await deck.keyboard.press('ArrowRight')
  expect(
    await deck.evaluate(() => document.querySelector<HTMLElement>('.is-current')!.style.animation),
  ).toContain('artboard-tr-brush-wipe')
})
