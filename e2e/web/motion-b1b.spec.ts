// SPDX-License-Identifier: Apache-2.0
// Batch 1, items 4, 5 and 7 in the browser (docs/spec/motion.md, 9.9): text segments,
// character strips, overlays and material masks play in present mode and in exported decks
// and sites, put the page back as designed, and a busy page of them animates without layout.
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  createDocument,
  createImage,
  createShape,
  createText,
} from '../../packages/artboard/src/utils/factory'
import { samplePage } from '../../packages/artboard/src/animation/sample'
import type { ArtboardDocument, ElementAnimation } from '../../packages/artboard/src/types'
import { expectBudget } from '../../tools/testing/perf-gate.mjs'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

/** a one-pixel picture: masks, clips and filters act on its box */
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const fx = (effect: string, extra: Partial<ElementAnimation> = {}) =>
  ({ effect, duration: 1200, delay: 0, trigger: 'auto', order: 0, ...extra }) as ElementAnimation

async function openDoc(page: Page, doc: ArtboardDocument) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Motion.glad', gladBytes(doc), GLAD_MIME)
  return editor(page, doc.kind === 'deck' ? 'slides' : 'design')
}

/** export a document as HTML through the app and unzip it; the folder's index.html */
async function exportHtml(page: Page, testInfo: TestInfo, doc: ArtboardDocument) {
  const frame = await openDoc(page, doc)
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
  const dir = testInfo.outputPath(`site-${doc.kind}`)
  for (const [name, bytes] of Object.entries(unzipSync(new Uint8Array(readFileSync(zip))))) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), bytes)
  }
  return pathToFileURL(join(dir, 'index.html')).href
}

/** the exported deck's first page played again from its start and held at `t` ms */
const seekDeck = (page: Page, t: number) =>
  page.evaluate((t) => {
    const w = window as unknown as {
      artboardPlayer: (
        root: Element,
        timeline: unknown,
      ) => { reset(): void; playAuto(): void; seek(t: number): void }
      TIMELINES: unknown[]
      held?: { reset(): void }
    }
    for (const a of document.getAnimations()) a.cancel()
    w.held?.reset()
    const p = w.artboardPlayer(
      document.querySelector('.artboard-slide.is-current')!,
      w.TIMELINES[0],
    )
    p.reset()
    p.playAuto()
    p.seek(t)
    w.held = p
  }, t)

/** what one element shows: its text, its pieces, its mask and clip */
const look = (page: Page, id: string) =>
  page.evaluate((id) => {
    const el = [...document.querySelectorAll<HTMLElement>('[data-el-id]')].find(
      (n) => n.getAttribute('data-el-id') === id,
    )!
    const cs = getComputedStyle(el)
    return {
      text: (el.textContent ?? '').trim(),
      blocks: el.querySelectorAll('span[style*="inline-block"]').length,
      overlays: el.querySelectorAll(':scope > [aria-hidden]').length,
      strips: el.querySelectorAll('span[aria-hidden]').length,
      mask: cs.maskImage || (cs as unknown as Record<string, string>).webkitMaskImage || '',
      maskPosition: cs.maskPosition,
      clip: cs.clipPath,
      filter: cs.filter,
      opacity: Number(cs.opacity),
    }
  }, id)

/**
 * Every Web Animation the page starts waits, paused, for `holdSite`. The exported site plays
 * its own effects; a busy runner (macOS WebKit) spent 1.35 s in a 500 ms wait and saw the
 * spotlight end, and Linux WebKit drew no frame for 600 ms of a 780 ms text effect.
 */
const holdAnimations = (page: Page) =>
  page.addInitScript(() => {
    const held: Animation[] = ((window as unknown as { held: Animation[] }).held = [])
    const animate = Element.prototype.animate
    Element.prototype.animate = function (this: Element, ...args) {
      const a = animate.apply(this, args)
      a.pause()
      held.push(a)
      return a
    }
  })

/** One element's held effect shown at `t` ms once it has started; `play` lets it run on. */
const holdSite = async (page: Page, id: string, t: number) => {
  // `t` null plays them on
  const each = (t: number | null) =>
    page.evaluate(
      ([id, t]) => {
        const el = [...document.querySelectorAll<HTMLElement>('[data-el-id]')].find(
          (n) => n.getAttribute('data-el-id') === id,
        )!
        const all = (window as unknown as { held: Animation[] }).held.filter((a) => {
          const target = (a.effect as KeyframeEffect | null)?.target
          return !!target && el.contains(target)
        })
        for (const a of all) {
          if (t === null) a.play()
          else a.currentTime = t
        }
        return all.length
      },
      [id, t] as const,
    )
  await expect.poll(() => each(t)).toBeGreaterThan(0)
  return { play: () => each(null) }
}

test('effects play in a deck and in an exported site', async ({ page, context }, testInfo) => {
  test.slow()
  const doc = createDocument({ name: 'Batch one', width: 1280, height: 720 })
  doc.kind = 'deck'
  const rise = createText({
    text: 'Grand opening night',
    x: 60,
    y: 40,
    width: 700,
    height: 80,
    animation: fx('text-rise', { split: 'word' }),
  })
  const odo = createText({
    text: '1,250',
    x: 60,
    y: 140,
    width: 300,
    height: 80,
    animation: fx('odometer', { duration: 1400 }),
  })
  const code = createText({
    text: 'SYSTEM',
    x: 400,
    y: 140,
    width: 300,
    height: 80,
    animation: fx('decode', { duration: 900 }),
  })
  const typed = createText({
    text: 'Hello',
    x: 60,
    y: 240,
    width: 300,
    height: 60,
    animation: fx('typewriter', { params: { caret: true } }),
  })
  const iris = createImage({
    src: PNG,
    x: 800,
    y: 40,
    width: 400,
    height: 220,
    animation: fx('iris', { duration: 1000 }),
  })
  const ink = createImage({
    src: PNG,
    x: 800,
    y: 300,
    width: 400,
    height: 220,
    animation: fx('ink-roll', { duration: 1800 }),
  })
  const plates = createImage({
    src: PNG,
    x: 60,
    y: 340,
    width: 300,
    height: 200,
    animation: fx('plate-register', { duration: 1100 }),
  })
  const sweep = createImage({
    src: PNG,
    x: 400,
    y: 340,
    width: 300,
    height: 200,
    animation: fx('light-sweep', { duration: 1100 }),
  })
  const els = [rise, odo, code, typed, iris, ink, plates, sweep]
  doc.pages[0]!.elements = els
  const url = await exportHtml(page, testInfo, doc)

  const shown = await context.newPage()
  await shown.goto(url)
  // the export carries the pieces and the mask engine, because its page uses them
  expect(
    await shown.evaluate(() => typeof (window as { motionPieces?: unknown }).motionPieces),
  ).toBe('function')
  // played through, the page is as designed
  for (const el of els)
    await expect
      .poll(
        async () => {
          const { text, blocks, overlays, strips, mask } = await look(shown, el.id)
          return { text, blocks, overlays, strips, mask }
        },
        { message: el.id },
      )
      .toEqual({
        text: 'text' in el ? el.text : '',
        blocks: 0,
        overlays: 0,
        strips: 0,
        mask: 'none',
      })

  await seekDeck(shown, 400)
  // text rise: three words in their clips; odometer: four digit strips; decode: six strips
  expect((await look(shown, rise.id)).blocks).toBe(6)
  expect((await look(shown, odo.id)).strips).toBe(4)
  expect((await look(shown, code.id)).strips).toBe(6)
  // the typewriter's caret, the colour plates out of register, the light band
  expect((await look(shown, typed.id)).overlays).toBe(1)
  expect((await look(shown, plates.id)).filter).toMatch(/drop-shadow.*drop-shadow/)
  expect((await look(shown, sweep.id)).overlays).toBe(1)
  // the ink roll steps through its mask sprite
  const inked = await look(shown, ink.id)
  expect(inked.mask).toMatch(/^url\("data:image\/png/)
  const want = samplePage(doc.pages[0]!, 400, { width: 1280, height: 720 })
  // one whole sprite frame at a time, the one the sampler says
  const frames = 24
  const k = Math.round(want.get(ink.id)!.mk! * (frames - 1))
  expect(parseFloat(inked.maskPosition)).toBeCloseTo((k / (frames - 1)) * 100, 1)
  // the iris shows the circle the sampler says
  const circle = /circle\(([\d.]+)%/.exec((await look(shown, iris.id)).clip)
  expect(Number(circle![1])).toBeCloseTo(want.get(iris.id)!.circle![0], 0)
  // seeking past the end puts every piece away again
  await seekDeck(shown, 5000)
  for (const el of els) {
    const seen = await look(shown, el.id)
    expect([seen.blocks, seen.overlays, seen.strips, seen.mask], el.id).toEqual([0, 0, 0, 'none'])
  }

  // a website: the effects play as their sections scroll into view
  const site = createDocument({ name: 'Site', width: 1440, height: 1600 })
  site.kind = 'site'
  const blur = createText({
    text: 'Words come into focus',
    x: 80,
    y: 1200,
    width: 900,
    height: 100,
    animation: fx('text-blur', { duration: 600 }),
  })
  const spot = createImage({
    src: PNG,
    x: 80,
    y: 80,
    width: 900,
    height: 500,
    animation: fx('spotlight', { duration: 1400 }),
  })
  site.pages[0]!.elements = [spot, blur]
  const siteUrl = await exportHtml(page, testInfo, site)
  const web = await context.newPage()
  await web.setViewportSize({ width: 1440, height: 900 })
  await holdAnimations(web)
  await web.goto(siteUrl)
  const spotlight = await holdSite(web, spot.id, 500)
  expect((await look(web, spot.id)).mask).toMatch(/radial-gradient/)
  await spotlight.play()
  await expect.poll(async () => (await look(web, spot.id)).mask).toBe('none')
  await web.evaluate(() => window.scrollTo(0, 2000))
  const focus = await holdSite(web, blur.id, 250)
  expect((await look(web, blur.id)).blocks).toBe(4)
  await focus.play()
  await expect
    .poll(async () => {
      const done = await look(web, blur.id)
      return [done.text, done.blocks]
    })
    .toEqual(['Words come into focus', 0])
})

test('text segments play in present mode and leave the text as it was', async ({ page }) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Show', width: 1280, height: 720 })
  doc.kind = 'deck'
  const title = createText({
    text: 'Tell the story',
    x: 80,
    y: 80,
    width: 900,
    height: 120,
    // 8 s: the pieces and the mask are still there when a loaded machine looks for them
    animation: fx('text-pop', { duration: 8000 }),
  })
  const pic = createImage({
    src: PNG,
    x: 80,
    y: 300,
    width: 500,
    height: 300,
    animation: fx('brush-reveal', { duration: 8000 }),
  })
  doc.pages[0]!.elements = [title, pic]
  const frame = await openDoc(page, doc)
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const shown = frame.locator(`.artboard-tr [data-el-id="${title.id}"]`)
  await expect(shown.locator('span[style*="inline-block"]')).toHaveCount(3)
  const picture = frame.locator(`.artboard-tr [data-el-id="${pic.id}"]`)
  await expect(picture).toHaveCSS('mask-image', /^url\("data:image\/png/)
  await expect(shown.locator('span[style*="inline-block"]')).toHaveCount(0)
  await expect(shown).toHaveText('Tell the story')
  await expect(picture).toHaveCSS('mask-image', 'none')
})

test('a shader background plays live in present mode', async ({ page }) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Sky', width: 1280, height: 720 })
  doc.kind = 'deck'
  const sky = createShape({
    x: 0,
    y: 0,
    width: 1280,
    height: 720,
    // a 20 s period: a shown page bounds its loops to the periods that fit in 5 s (at least
    // one), so a 4 s loop rested before a loaded machine took the two pictures
    animation: fx('shader-bg', { trigger: 'loop', duration: 20000 }),
  })
  doc.pages[0]!.elements = [sky]
  const frame = await openDoc(page, doc)
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const shape = frame.locator(`.artboard-tr [data-el-id="${sky.id}"]`)
  await expect(shape.locator('canvas[data-motion-shader]')).toHaveCount(1)
  // its frames move with the loop's clock (the player may mount a fresh canvas meanwhile)
  const first = await shape.screenshot()
  await expect.poll(async () => (await shape.screenshot()).equals(first)).toBe(false)
})

test('thirty elements with the new effects animate without layout', async ({
  page,
  context,
  browserName,
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'layout counts come from the Chromium DevTools protocol')
  test.setTimeout(180_000)
  const doc = createDocument({ name: 'Busy', width: 1920, height: 1080 })
  doc.kind = 'deck'
  const kinds = [
    'text-rise',
    'text-blur',
    'iris',
    'diagonal-wipe',
    'blinds',
    'focus-in',
    'ink-roll',
    'brush-reveal',
  ]
  doc.pages[0]!.elements = Array.from({ length: 30 }, (_, i) => {
    const effect = kinds[i % kinds.length]!
    const box = { x: 60 + (i % 6) * 300, y: 60 + Math.floor(i / 6) * 200, width: 240, height: 150 }
    // 6 s: every effect still plays when the 1.5 s measurement is read, late on a loaded
    // machine; an effect that ends puts its element back (clips and filters dropped), a
    // layout that is not playing
    const a = fx(effect, {
      duration: 6000,
      delay: i ? 20 : 0,
      ...(effect === 'text-rise' ? { split: 'word' as const } : {}),
    })
    return effect.startsWith('text')
      ? createText({ ...box, text: 'Thirty words rise', animation: a })
      : createImage({ ...box, src: PNG, animation: a })
  })
  const url = await exportHtml(page, testInfo, doc)
  const shown = await context.newPage()
  await shown.goto(url)
  // the page's own play has ended: its clean-up must not land in the measurement
  await expect
    .poll(() =>
      shown.evaluate(
        () => document.getAnimations().filter((a) => a.playState === 'running').length,
      ),
    )
    .toBe(0)
  const cdp = await context.newCDPSession(shown)
  await cdp.send('Performance.enable')
  const metric = async () =>
    Object.fromEntries(
      (
        (await cdp.send('Performance.getMetrics')) as { metrics: { name: string; value: number }[] }
      ).metrics.map((m) => [m.name, m.value]),
    )
  /** frames a second over 1.5 s, with the engine playing the page or not; layouts after the start */
  const run = (engine: boolean) =>
    shown.evaluate(
      (engine) =>
        new Promise<{ fps: number; started: number }>((resolve) => {
          for (const a of document.getAnimations()) a.cancel()
          const t0 = performance.now()
          if (engine) {
            const w = window as unknown as {
              artboardPlayer: (
                root: Element,
                timeline: unknown,
              ) => { reset(): void; playAuto(): void }
              TIMELINES: unknown[]
            }
            const p = w.artboardPlayer(
              document.querySelector('.artboard-slide.is-current')!,
              w.TIMELINES[0],
            )
            p.reset()
            p.playAuto()
          }
          const started = performance.now() - t0
          const times: number[] = []
          const tick = (now: number) => {
            times.push(now)
            if (now - times[0]! < 1500) requestAnimationFrame(tick)
            else resolve({ fps: ((times.length - 1) * 1000) / (now - times[0]!), started })
          }
          requestAnimationFrame(() => requestAnimationFrame(tick))
        }),
      engine,
    )
  const idle = await run(false)
  const before = await metric()
  const played = await run(true)
  const after = await metric()
  const frames = (played.fps * 1.5) | 0
  const layouts = after.LayoutCount! - before.LayoutCount!
  // the script a frame, the pieces' start included
  const script = ((after.ScriptDuration! - before.ScriptDuration!) * 1000) / frames
  testInfo.annotations.push({
    type: 'performance',
    description: `batch 1 effects: ${played.fps.toFixed(1)} fps (idle ${idle.fps.toFixed(1)}), start ${played.started.toFixed(1)} ms, ${layouts} layouts, ${script.toFixed(2)} ms script a frame`,
  })
  console.log(testInfo.annotations.at(-1)!.description)
  // segments, clips, filters and two mask sprites: a few layouts when they mount, none after
  expect(layouts).toBeLessThanOrEqual(6)
  expectBudget(expect, 'script a frame, ms', script, 4)
  // clips, filters and masks are painted: the frame rate follows the machine's paint speed
  // (60 fps idle here, 40–60 on a loaded machine with software rendering, 10 of 43 at load
  // 19), so only a floor, as a budget: the idle page's frames cost nothing to paint
  expectBudget(expect, 'frames lost to the effects, share', 1 - played.fps / idle.fps, 0.65)
})
