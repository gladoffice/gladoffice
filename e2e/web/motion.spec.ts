// SPDX-License-Identifier: Apache-2.0
// The motion engine in the browser (docs/spec/motion.md, 9.6): the exported player shows
// what the sampler computes, an exported website's parallax follows the scroll, and a
// busy page animates on the compositor without layout.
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
import { documentSeed } from '../../packages/artboard/src/animation/random'
import { samplePage } from '../../packages/artboard/src/animation/sample'
import type {
  ArtboardDocument,
  CanvasElement,
  ElementAnimation,
} from '../../packages/artboard/src/types'
import { expectBudget } from '../../tools/testing/perf-gate.mjs'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes, groupBox } from './glad-file'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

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

/** an element's motion as the browser computes it */
type Seen = {
  /** drawn at all: an entrance that has not started is hidden (visibility, motion.md 1.7) */
  shown: boolean
  opacity: number
  x: number
  y: number
  scale: number
  rotate: number
  inset: number[]
}
const seen = (page: Page, id: string) =>
  page.evaluate((id): Seen => {
    const el = [...document.querySelectorAll<HTMLElement>('.is-current [data-el-id]')].find(
      (n) => n.getAttribute('data-el-id') === id,
    )!
    const cs = getComputedStyle(el)
    const [x = 0, y = 0] = cs.translate === 'none' ? [] : cs.translate.split(' ').map(parseFloat)
    const clip = /inset\(([^)]*)\)/.exec(cs.clipPath)
    return {
      shown: cs.visibility !== 'hidden',
      opacity: Number(cs.opacity),
      x,
      y,
      scale: cs.scale === 'none' ? 1 : parseFloat(cs.scale),
      rotate: cs.rotate === 'none' ? 0 : parseFloat(cs.rotate),
      inset: clip
        ? clip[1]!.split(/\s+/).map(parseFloat).concat(0, 0, 0).slice(0, 4)
        : [0, 0, 0, 0],
    }
  }, id)

test('the browser shows what the sampler says', async ({ page, context }, testInfo) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Sampled', width: 1280, height: 720 })
  doc.kind = 'deck'
  const rise = createText({
    text: 'Rise',
    x: 80,
    y: 80,
    width: 300,
    height: 80,
    animation: fx('fly-up'),
  })
  const grow = createShape({
    x: 80,
    y: 260,
    width: 200,
    height: 120,
    animation: fx('zoom', { delay: 100 }),
  })
  const wipe = createShape({
    x: 320,
    y: 260,
    width: 200,
    height: 120,
    animation: fx('wipe', { delay: 200 }),
  })
  const turn = createShape({
    x: 80,
    y: 450,
    width: 120,
    height: 120,
    animation: fx('teeter', { duration: 1000 }),
  })
  const picture = createImage({ src: PNG, x: 600, y: 200, width: 600, height: 400 })
  doc.pages[0]!.elements = [rise, grow, wipe, turn, picture]
  doc.pages[0]!.camera = { move: 'drift', direction: 'right' }
  const url = await exportHtml(page, testInfo, doc)

  const shown = await context.newPage()
  await shown.goto(url)
  // the page has played; then the same timeline is played again and held at moments
  await shown.waitForTimeout(1500)
  for (const t of [0, 250, 600, 950, 3000]) {
    await shown.evaluate((t) => {
      for (const a of document.getAnimations()) a.cancel()
      const w = window as unknown as {
        artboardPlayer: (
          root: Element,
          timeline: unknown,
        ) => { reset(): void; playAuto(): void; seek(t: number): void }
        TIMELINES: unknown[]
      }
      const p = w.artboardPlayer(
        document.querySelector('.artboard-slide.is-current')!,
        w.TIMELINES[0],
      )
      p.reset()
      p.playAuto()
      p.seek(t)
    }, t)
    const states = samplePage(doc.pages[0]!, t, { width: 1280, height: 720 })
    for (const el of [rise, grow, wipe, turn, picture]) {
      const want = states.get(el.id)!
      const got = await seen(shown, el.id)
      const where = `${el.id} at ${t} ms`
      // before it starts, an entrance's element is hidden, not shown at its first frame
      // (docs/spec/motion/principles.md, Before it starts)
      if (!want.visible) {
        expect(got.shown, where).toBe(false)
        continue
      }
      expect(got.shown, where).toBe(true)
      expect(got.opacity, where).toBeCloseTo(want.base * (want.opacity ?? 1), 2)
      expect(got.x, where).toBeCloseTo(want.x ?? 0, 1)
      expect(got.y, where).toBeCloseTo(want.y ?? 0, 1)
      expect(got.scale, where).toBeCloseTo(want.scale ?? 1, 3)
      expect(got.rotate, where).toBeCloseTo(want.rotate ?? 0, 1)
      ;(want.inset ?? [0, 0, 0, 0]).forEach((v, i) => expect(got.inset[i], where).toBeCloseTo(v, 1))
    }
  }
})

for (const flow of [false, true])
  for (const native of [true, false])
    test(`an exported website's parallax picture moves by the expected amount as it scrolls (${flow ? 'laid out by CSS' : 'scaled'}, ${native ? 'scroll-driven animations' : 'one scroll read a frame'})`, async ({
      page,
      context,
    }, testInfo) => {
      test.setTimeout(120_000)
      const doc = createDocument({ name: 'Parallax', width: 1440, height: 3000 })
      doc.kind = 'site'
      const top = createText({ text: 'Top', x: 80, y: 80, width: 600, height: 100 })
      const ground = {
        ...createImage({ src: PNG, x: 0, y: flow ? 0 : 1000, width: 1440, height: 800 }),
        depth: -1,
        animation: fx('scroll-parallax', { trigger: 'scroll', duration: 1000 }),
      }
      const section = flow
        ? ({
            ...groupBox(createShape({ x: 0, y: 1000, width: 1440, height: 800 })),
            type: 'group',
            role: 'section',
            children: [{ ...ground, layout: { absolute: true } }],
            autoLayout: {
              direction: 'column',
              gap: 0,
              padding: { t: 0, r: 0, b: 0, l: 0 },
              align: 'start',
              justify: 'start',
            },
          } as unknown as CanvasElement)
        : {
            ...createShape({ x: 0, y: 1000, width: 1440, height: 800, fill: '#223344' }),
            role: 'section' as const,
          }
      if (flow) {
        const spacer = {
          ...createShape({ x: 0, y: 0, width: 1440, height: 1000 }),
          layout: { width: 'fill' },
        } as CanvasElement
        doc.pages[0]!.elements = [
          spacer,
          section,
          { ...createShape({ x: 0, y: 1800, width: 1440, height: 1200 }) },
        ]
        doc.pages[0]!.autoLayout = {
          direction: 'column',
          gap: 0,
          padding: { t: 0, r: 0, b: 0, l: 0 },
          align: 'start',
          justify: 'start',
        }
      } else doc.pages[0]!.elements = [top, section, ground]
      const url = await exportHtml(page, testInfo, doc)

      const site = await context.newPage()
      if (!native)
        await site.addInitScript(() => delete (window as { ViewTimeline?: unknown }).ViewTimeline)
      await site.setViewportSize({ width: 1440, height: 900 })
      await site.goto(url)
      expect(await site.evaluate(() => !!document.querySelector('[data-responsive]'))).toBe(flow)
      for (const y of [0, 500, 1100, 1700, 2400]) {
        await site.evaluate((y) => window.scrollTo(0, y), y)
        await site.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
        )
        const got = await site.evaluate(
          ([g, s]) => {
            const box = (n: Element) => n.getBoundingClientRect()
            const el = document.querySelector(`[data-el-id="${g}"]`)!
            const pic = el.querySelector('[data-motion-part="picture"]')!
            const band = box(document.querySelector(`[data-el-id="${s}"]`)!)
            const k = box(el).height / 800
            const mid = (r: DOMRect) => r.top + r.height / 2
            return {
              p: Math.min(1, Math.max(0, (innerHeight - band.top) / (innerHeight + band.height))),
              k,
              // the picture's move inside its frame, in page px
              y: (mid(box(pic)) - mid(box(el))) / k,
              inside: box(pic).top <= box(el).top + 0.5 && box(pic).bottom >= box(el).bottom - 0.5,
            }
          },
          [ground.id, section.id],
        )
        // a ground picture (depth −1) at 0.3 of the scroll: 510 px over its 1,700 px passage,
        // held to the 240 px its frame covers at 1.3 × (motion.md 6.3), lagging the page
        expect(got.y, `at ${y}`).toBeCloseTo((got.p - 0.5) * 240, 0)
        // the picture always covers its frame: no edge shows
        expect(got.inside, `at ${y}`).toBe(true)
      }
    })

test('thirty elements animate at 60 fps without layout', async ({
  page,
  context,
  browserName,
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'layout counts come from the Chromium DevTools protocol')
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Busy', width: 1920, height: 1080 })
  doc.kind = 'deck'
  // the same fly up on every element, 20 ms apart, so the browser's own animation of them
  // is the same motion
  doc.pages[0]!.elements = Array.from({ length: 30 }, (_, i) =>
    createShape({
      x: 60 + (i % 6) * 300,
      y: 60 + Math.floor(i / 6) * 200,
      width: 240,
      height: 150,
      fill: '#3366aa',
      animation: fx('fly-up', { duration: 1500, delay: i ? 20 : 0 }),
    }),
  )
  const url = await exportHtml(page, testInfo, doc)
  const shown = await context.newPage()
  await shown.goto(url)
  await shown.waitForTimeout(2500)
  const cdp = await context.newCDPSession(shown)
  await cdp.send('Performance.enable')
  const metric = async () =>
    Object.fromEntries(
      (
        (await cdp.send('Performance.getMetrics')) as { metrics: { name: string; value: number }[] }
      ).metrics.map((m) => [m.name, m.value]),
    )
  // the window measured: while every element moves. Each element's end cancels its
  // animation, one layout each (the end cleanup, docs/spec/motion/build-foundation.md, 9.6),
  // so the window closes before the first end. An element starts no earlier than its own
  // delay, so no end comes before the least delay + duration (1,500 ms here); the margin
  // only puts the window's timer ahead of the engine's first end timer, and timers fire in
  // the order they are due however loaded the machine is
  const span =
    Math.min(...doc.pages[0]!.elements.map((el) => el.animation!.delay + el.animation!.duration)) -
    100
  /**
   * Frames a second over `span` ms while `mode` plays: nothing, the engine's player, or the
   * browser's own animation of the same elements (a fly up on each, the same stagger). When
   * the window closes, the engine's timers are cleared, so its end cleanup never runs and the
   * layout count read afterwards, however late, is the window's
   */
  const run = (mode: 'idle' | 'engine' | 'plain') =>
    shown.evaluate(
      ([mode, span]) =>
        new Promise<number>((resolve) => {
          for (const a of document.getAnimations()) a.cancel()
          const slide = document.querySelector('.artboard-slide.is-current')!
          const w = window as unknown as {
            artboardPlayer: (
              root: Element,
              timeline: unknown,
            ) => { reset(): void; playAuto(): void }
            TIMELINES: unknown[]
          }
          /** the timers the engine sets as it starts: its elements' ends */
          const timers: number[] = []
          if (mode === 'engine') {
            const set = window.setTimeout
            window.setTimeout = ((...args: Parameters<typeof set>) => {
              const id = set(...args)
              timers.push(id)
              return id
            }) as typeof set
            try {
              const p = w.artboardPlayer(slide, w.TIMELINES[0])
              p.reset()
              p.playAuto()
            } finally {
              window.setTimeout = set
            }
          }
          if (mode === 'plain')
            slide.querySelectorAll<HTMLElement>('[data-el-id]').forEach((n, i) =>
              n.animate(
                [
                  { opacity: 0, translate: '0px 120px' },
                  { opacity: 1, translate: '0px 0px' },
                ],
                { duration: 1500, delay: i * 20, fill: 'both', easing: 'cubic-bezier(.2,.7,.2,1)' },
              ),
            )
          const times: number[] = []
          let frame = 0
          const tick = (now: number) => {
            times.push(now)
            frame = requestAnimationFrame(tick)
          }
          frame = requestAnimationFrame(tick)
          setTimeout(() => {
            cancelAnimationFrame(frame)
            for (const t of timers) clearTimeout(t)
            resolve(((times.length - 1) * 1000) / (times.at(-1)! - times[0]!))
          }, span)
        }),
      [mode, span] as const,
    )
  const idle = await run('idle')
  // three rounds, each the browser's animation then the engine, compared by their medians:
  // on a shared machine one round's frame rates swing by 10–20 % with the load of the
  // moment, more than the margin below; every engine round is checked for layout and script
  const plains: number[] = []
  const engines: number[] = []
  let layouts = 0
  let script = 0
  for (let round = 0; round < 3; round++) {
    // a run that starts while the one before it is still drawing gets 10–15 % fewer frames
    // whichever animates: each starts on a settled page (docs/spec/motion.md, 9.6)
    await run('idle')
    plains.push(await run('plain'))
    await run('idle')
    const before = await metric()
    const played = await run('engine')
    const after = await metric()
    engines.push(played)
    const frames = ((played * span) / 1000) | 0
    layouts = Math.max(layouts, after.LayoutCount! - before.LayoutCount!)
    script = Math.max(script, ((after.ScriptDuration! - before.ScriptDuration!) * 1000) / frames)
  }
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[1]!
  const plain = median(plains)
  const fps = median(engines)
  testInfo.annotations.push({
    type: 'performance',
    description: `engine ${fps.toFixed(1)} fps, the browser's own animation ${plain.toFixed(1)} fps (medians of ${engines.map((f) => f.toFixed(1)).join(', ')} and ${plains.map((f) => f.toFixed(1)).join(', ')}), idle ${idle.toFixed(1)} fps, over ${span} ms; at most ${layouts} layouts, ${script.toFixed(2)} ms script a frame`,
  })
  console.log(testInfo.annotations.at(-1)!.description)
  // the engine costs no frames over the browser's own animation of the same elements (60
  // fps on an unloaded machine; headless rendering here is software)
  expect(fps).toBeGreaterThan(plain * 0.85)
  // the motion runs on the compositor: no layout while it plays (one as it starts), almost
  // no script
  expect(layouts).toBeLessThanOrEqual(3)
  expectBudget(expect, 'script a frame, ms', script, 2)
})

test('batch 2 plays in the browser as the sampler says', async ({
  page,
  context,
  browserName,
}, testInfo) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Batch 2', width: 1280, height: 720 })
  doc.kind = 'deck'
  // PowerPoint's sample column chart (chart/data.ts sampleChart)
  const chart = {
    id: 'chart',
    type: 'chart' as const,
    x: 40,
    y: 40,
    width: 640,
    height: 360,
    rotation: 0,
    opacity: 1,
    chart: {
      type: 'column' as const,
      grouping: 'clustered' as const,
      categories: ['Category 1', 'Category 2', 'Category 3', 'Category 4'],
      series: [
        { name: 'Series 1', values: [4.3, 2.5, 3.5, 4.5] },
        { name: 'Series 2', values: [2.4, 4.4, 1.8, 2.8] },
      ],
      legend: 'bottom' as const,
    },
    animation: fx('chart-grow', { duration: 1200 }),
  }
  const bar = createShape({
    x: 720,
    y: 60,
    width: 480,
    height: 40,
    animation: fx('progress-fill', { duration: 1000 }),
  })
  const morph = {
    ...createShape({
      x: 760,
      y: 200,
      width: 200,
      height: 200,
      animation: fx('shape-morph', { duration: 900, params: { from: 'triangle' } }),
    }),
    id: 'm',
  }
  const burst = createShape({
    x: 1000,
    y: 450,
    width: 200,
    height: 120,
    animation: fx('confetti', { duration: 2400 }),
  })
  doc.pages[0]!.elements = [chart, bar, morph, burst]
  doc.pages.push({
    ...doc.pages[0]!,
    id: 'p2',
    elements: [],
    transition: { effect: 'cube', duration: 1000 },
  })
  const url = await exportHtml(page, testInfo, doc)

  const shown = await context.newPage()
  await shown.goto(url)
  await shown.waitForTimeout(500)
  // the cube transition's keyframes travel with the deck that uses it
  expect(await shown.content()).toMatch(/@keyframes artboard-tr-cube\{/)
  // confetti starts after the chart's categories (180 ms)
  for (const t of [100, 400, 700]) {
    await shown.evaluate((t) => {
      for (const a of document.getAnimations()) a.cancel()
      const w = window as unknown as {
        artboardPlayer: (
          root: Element,
          timeline: unknown,
          pieces?: unknown,
        ) => { reset(): void; playAuto(): void; seek(t: number): void }
        TIMELINES: unknown[]
        motionPieces?: unknown
      }
      const p = w.artboardPlayer(
        document.querySelector('.artboard-slide.is-current')!,
        w.TIMELINES[0],
      )
      p.reset()
      p.playAuto()
      p.seek(t)
    }, t)
    const states = samplePage(doc.pages[0]!, t, { width: 1280, height: 720 })
    const got = await shown.evaluate((barId) => {
      const slide = document.querySelector('.artboard-slide.is-current')!
      const node = (id: string) =>
        [...slide.querySelectorAll<HTMLElement>('[data-el-id]')].find(
          (n) => n.getAttribute('data-el-id') === id,
        )!
      const inset = (el: Element) => {
        const m = /inset\(([^)]*)\)/.exec(getComputedStyle(el).clipPath)
        return m ? m[1]!.split(/\s+/).map(parseFloat).concat(0, 0, 0).slice(0, 4) : [0, 0, 0, 0]
      }
      const cats = [0, 1, 2, 3].map((i) =>
        inset(node('chart').querySelector(`[data-para-index="${i}"]`)!),
      )
      const path = node('m').querySelector('[data-shape-d]')!
      return {
        cats,
        bar: inset(node(barId)),
        d: getComputedStyle(path).getPropertyValue('d'),
        // the pieces shown (those of the page's own first play stay, unseen)
        pieces: [...slide.querySelectorAll('i[aria-hidden="true"]')].filter(
          (n) => Number(getComputedStyle(n).opacity) > 0,
        ).length,
      }
    }, bar.id)
    const where = `at ${t} ms`
    for (const i of [0, 1, 2, 3])
      expect(got.cats[i]![0], `category ${i} ${where}`).toBeCloseTo(
        states.get(`chart#${i}`)?.inset?.[0] ?? 0,
        0,
      )
    expect(got.bar[1], where).toBeCloseTo(states.get(bar.id)?.inset?.[1] ?? 0, 0)
    // WebKit has no CSS `d`: a morphing outline shows its end (docs/spec/motion/effects.md, shape-morph)
    if (browserName !== 'webkit') expect(got.d, where).toMatch(/^path\("M/)
    expect(got.pieces, where).toBe(states.get(burst.id)?.pieces?.length ?? 0)
  }
})

test('the gallery effects play in the browser as the sampler says', async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Gallery', width: 1280, height: 720 })
  doc.kind = 'deck'
  const cards = [0, 1, 2].map((i) => ({
    ...createShape({ x: i * 140, y: 0, width: 120, height: 160 }),
    id: `card${i}`,
  }))
  const hand = {
    ...groupBox(createShape({ x: 60, y: 60, width: 400, height: 160 })),
    id: 'hand',
    type: 'group' as const,
    children: cards,
    animation: fx('deal', { duration: 1200, params: { stagger: 200 } }),
  }
  const poster = {
    ...createShape({ x: 600, y: 60, width: 500, height: 160 }),
    id: 'poster',
    animation: fx('skew-settle', { duration: 950 }),
  }
  const needle = {
    ...createShape({ x: 300, y: 300, width: 16, height: 200 }),
    id: 'needle',
    animation: fx('needle-sweep', { duration: 1600 }),
  }
  const ping = {
    ...createShape({ x: 800, y: 400, width: 60, height: 60 }),
    id: 'ping',
    animation: fx('ripple-ring', { duration: 1800 }),
  }
  doc.pages[0]!.elements = [hand, poster, needle, ping] as never
  const url = await exportHtml(page, testInfo, doc)

  const shown = await context.newPage()
  await shown.goto(url)
  await shown.waitForTimeout(500)
  for (const t of [0, 300, 700, 1300]) {
    await shown.evaluate((t) => {
      for (const a of document.getAnimations()) a.cancel()
      const w = window as unknown as {
        artboardPlayer: (
          root: Element,
          timeline: unknown,
        ) => { reset(): void; playAuto(): void; seek(t: number): void }
        TIMELINES: unknown[]
      }
      const p = w.artboardPlayer(
        document.querySelector('.artboard-slide.is-current')!,
        w.TIMELINES[0],
      )
      p.reset()
      p.playAuto()
      p.seek(t)
    }, t)
    // seeded effects: the export plays with the document's motion seed
    const states = samplePage(doc.pages[0]!, t, {
      width: 1280,
      height: 720,
      seed: documentSeed(doc),
    })
    const where = `at ${t} ms`
    for (const id of ['card0', 'card1', 'card2', 'needle']) {
      const want = states.get(id)!
      const got = await seen(shown, id)
      expect(got.x, `${id} ${where}`).toBeCloseTo(want.x ?? 0, 0)
      expect(got.y, `${id} ${where}`).toBeCloseTo(want.y ?? 0, 0)
      expect(got.rotate, `${id} ${where}`).toBeCloseTo(want.rotate ?? 0, 0)
    }
    // the poster's shear (skewY) and rise
    const skew = await shown.evaluate(() => {
      const el = [...document.querySelectorAll<HTMLElement>('.is-current [data-el-id]')].find(
        (n) => n.getAttribute('data-el-id') === 'poster',
      )!
      const m = /matrix\(([^)]*)\)/.exec(getComputedStyle(el).transform)
      return m ? (Math.atan(parseFloat(m[1]!.split(',')[1]!)) * 180) / Math.PI : 0
    })
    expect(skew, `poster ${where}`).toBeCloseTo(states.get('poster')!.skew?.[1] ?? 0, 1)
    // the rings beside the ping
    const rings = await shown.evaluate(
      () =>
        [...document.querySelectorAll('.is-current i[aria-hidden="true"]')].filter(
          (n) => Number(getComputedStyle(n).opacity) > 0.01,
        ).length,
    )
    const want = (states.get('ping')!.pieces ?? []).filter((p) => (p.frame.opacity ?? 1) > 0.01)
    expect(rings, `rings ${where}`).toBe(want.length)
  }
})

test('an exported compare can be dragged', async ({ page, context }, testInfo) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Compare', width: 1440, height: 900 })
  doc.kind = 'site'
  const before = createImage({ src: PNG, x: 220, y: 100, width: 1000, height: 600 })
  const after = {
    ...createImage({ src: PNG, x: 220, y: 100, width: 1000, height: 600 }),
    id: 'after',
    name: 'Then and now',
    animation: fx('slider-reveal', { duration: 600 }),
  }
  doc.pages[0]!.elements = [before, after]
  const url = await exportHtml(page, testInfo, doc)
  const site = await context.newPage()
  await site.setViewportSize({ width: 1440, height: 900 })
  await site.goto(url)
  // the reveal has started (it shows the picture) and played: the picture is whole
  const node = site.locator('[data-el-id="after"]')
  await expect(node).toBeVisible()
  await expect(node).toHaveCSS('clip-path', 'none')
  expect(await node.getAttribute('role')).toBe('slider')
  const box = (await node.boundingBox())!
  await site.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2)
  await site.mouse.down()
  await site.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2, { steps: 4 })
  await site.mouse.up()
  expect(await node.getAttribute('aria-valuenow')).toBe('30')
  expect(await node.evaluate((n) => getComputedStyle(n).clipPath)).toMatch(/^inset\(0px 70%/)
  const handle = node.locator('[data-motion-part="handle"]')
  expect(Number(await handle.evaluate((n) => getComputedStyle(n).opacity))).toBe(1)
  await node.focus()
  await site.keyboard.press('ArrowRight')
  expect(await node.getAttribute('aria-valuenow')).toBe('35')
})
