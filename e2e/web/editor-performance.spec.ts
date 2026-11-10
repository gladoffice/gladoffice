// SPDX-License-Identifier: Apache-2.0
// Editing a heavy, animated website template stays responsive (docs/spec/editors.md, Canvas
// performance). Chromium only; the budgets are generous (several times what a quiet machine
// takes) so they catch regressions, not noise.
import { expect, test, type Frame, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.use({ viewport: { width: 1600, height: 1000 } })
// performance runs without Playwright's trace recording (docs/spec/editors.md)
test.use({ trace: 'off' })

const TEMPLATE = 'website-tamarind-hill-cacao-g30832'

const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]!

/** waits until the frame answers within 50 ms three times in a row */
async function settled(inside: Frame) {
  let ok = 0
  const start = Date.now()
  while (ok < 3 && Date.now() - start < 60_000) {
    const t = Date.now()
    await inside.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0))),
    )
    ok = Date.now() - t < 50 ? ok + 1 : 0
    await new Promise((done) => setTimeout(done, 100))
  }
  expect(ok).toBe(3)
}

async function open(page: Page, template = TEMPLATE, beforeUse?: () => Promise<void>) {
  await fallbackFileApis(page)
  await page.goto(`/#/templates/${template}`)
  const use = page.locator('.template-preview').getByRole('button', { name: 'Use this template' })
  await expect(use).toBeEnabled({ timeout: 30_000 })
  await beforeUse?.()
  const start = Date.now()
  await use.click()
  const design = await editor(page, 'design')
  await expect(design.locator('.artboard-page-shell [data-el-id]').first()).toBeVisible()
  const host = page.locator('iframe[data-editor-kind="design"]').last()
  const inside = (await (await host.elementHandle())!.contentFrame())!
  await settled(inside)
  return { design, host, inside, opened: Date.now() - start }
}

/** the middle of a text in view that a click reaches, in page coordinates */
async function textInView(page: Page, inside: Frame) {
  const box = (await page.locator('iframe[data-editor-kind="design"]').last().boundingBox())!
  const at = await inside.evaluate(() => {
    const view = document.querySelector('.artboard-viewport')!.getBoundingClientRect()
    const hit = [
      ...document.querySelectorAll<HTMLElement>('.artboard-page-shell [data-el-type="text"]'),
    ]
      .map((n) => ({ n, b: n.getBoundingClientRect() }))
      .find(
        ({ n, b }) =>
          b.width > 60 &&
          b.height > 14 &&
          b.top > view.top + 40 &&
          b.bottom < view.bottom - 40 &&
          document
            .elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
            ?.closest('[data-el-id]') === n,
      )!
    return { x: hit.b.left + hit.b.width / 2, y: hit.b.top + hit.b.height / 2 }
  })
  return { x: box.x + at.x, y: box.y + at.y, local: at }
}

test('a heavy animated website opens, selects, drags, types and animates within budget', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'timings are measured in Chromium')
  test.setTimeout(180_000)
  const { design, inside, opened } = await open(page)
  expect(opened).toBeLessThan(30_000)

  // click to selection frame
  const text = await textInView(page, inside)
  // the listener is in place before the click: the editor frame's evaluate and the page's
  // mouse input are not ordered, so a click sent alongside could come first
  await inside.evaluate(() => {
    ;(window as Window & { selecting?: Promise<number> }).selecting = new Promise<number>((done) =>
      addEventListener(
        'pointerdown',
        () => {
          const t0 = performance.now()
          const tick = () =>
            document.querySelector('.artboard-selection-frame')
              ? setTimeout(() => done(performance.now() - t0), 0)
              : requestAnimationFrame(tick)
          requestAnimationFrame(tick)
        },
        { once: true, capture: true },
      ),
    )
  })
  await page.mouse.click(text.x, text.y)
  const selecting = await inside.evaluate(
    () => (window as Window & { selecting?: Promise<number> }).selecting!,
  )
  expect(selecting).toBeLessThan(300)
  await settled(inside)

  // each drag step, through a painted frame
  await page.mouse.move(text.x, text.y)
  await page.mouse.down()
  const steps = await inside.evaluate(async ({ x, y }) => {
    const out: number[] = []
    for (let i = 1; i <= 25; i++) {
      const t0 = performance.now()
      dispatchEvent(
        new PointerEvent('pointermove', {
          clientX: x + i * 3,
          clientY: y + i * 2,
          bubbles: true,
          buttons: 1,
        }),
      )
      await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)))
      out.push(performance.now() - t0)
    }
    return out.slice(3)
  }, text.local)
  await page.mouse.up()
  expect(median(steps)).toBeLessThan(50)
  await page.keyboard.press('ControlOrMeta+z')
  await settled(inside)

  // typing into the text: each key's change and restyle
  await page.mouse.dblclick(text.x, text.y)
  await expect
    .poll(() => inside.evaluate(() => !!(document.activeElement as HTMLElement)?.isContentEditable))
    .toBe(true)
  await page.keyboard.press('End')
  await inside.evaluate(() => {
    const w = window as Window & { keyTimes?: number[] }
    w.keyTimes = []
    document.addEventListener(
      'input',
      () => {
        const t0 = performance.now()
        setTimeout(() => {
          void document.body.offsetHeight
          w.keyTimes!.push(performance.now() - t0)
        }, 0)
      },
      { capture: true },
    )
  })
  for (const key of ' faster') {
    await page.keyboard.type(key)
    await page.waitForTimeout(50)
  }
  const keys = await inside.evaluate(() => (window as Window & { keyTimes?: number[] }).keyTimes!)
  expect(keys.length).toBeGreaterThan(3)
  expect(median(keys)).toBeLessThan(100)
  await page.keyboard.press('Escape')
  await settled(inside)

  // the Animate panel
  const animate = design.getByRole('button', { name: 'Animate', exact: true }).first()
  const start = Date.now()
  await animate.click()
  await expect(design.locator('[data-animate-selection], [data-pick-effect]').first()).toBeVisible()
  expect(Date.now() - start).toBeLessThan(2_000)
})

test('the Templates tiles load their fonts together, after the canvas: few full relayouts', async ({
  page,
  browser,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'layouts are counted in a Chromium trace')
  test.setTimeout(180_000)
  // a website whose Templates tiles draw about twenty other fonts
  const { design, inside } = await open(page, 'website-olive-roots-recife-g33732', () =>
    browser.startTracing(page, { categories: ['devtools.timeline'] }),
  )
  // the tiles near the screen have drawn, in their own fonts
  await expect(design.locator('.tile-render [aria-hidden="true"]').first()).toBeAttached({
    timeout: 30_000,
  })
  await settled(inside)
  const trace = JSON.parse((await browser.stopTracing()).toString()) as {
    traceEvents: {
      name: string
      ph: string
      args?: { beginData?: { dirtyObjects: number; totalObjects: number } }
    }[]
  }
  // layouts of most of a large document: the editor laid out again as a whole. Each
  // font a tile declared or received used to cost one (about twenty here); together
  // they cost one or two
  const full = trace.traceEvents.filter(
    (e) =>
      e.name === 'Layout' &&
      e.ph === 'X' &&
      e.args?.beginData &&
      e.args.beginData.totalObjects > 1000 &&
      e.args.beginData.dirtyObjects > e.args.beginData.totalObjects / 2,
  )
  expect(full.length).toBeLessThanOrEqual(10)
})

test('a heavy website opens to a quiet editor: one canvas layout in its own fonts, no long thumbnail task', async ({
  page,
  browser,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'tasks are timed in a Chromium trace')
  test.setTimeout(180_000)
  // the faces loaded when the canvas first draws (every frame runs this; the editor's counts)
  await page.addInitScript(() => {
    const seen = new MutationObserver(() => {
      if (!document.querySelector('.artboard-page-shell [data-el-id]')) return
      seen.disconnect()
      ;(window as Window & { facesAtFirstDraw?: string[] }).facesAtFirstDraw = [...document.fonts]
        .filter((face) => face.status === 'loaded')
        .map((face) => face.family.replace(/"/g, ''))
    })
    addEventListener('DOMContentLoaded', () =>
      seen.observe(document.body, { childList: true, subtree: true }),
    )
  })
  const { design, inside } = await open(page, 'website-olive-roots-recife-g33732', () =>
    browser.startTracing(page, { categories: ['devtools.timeline'] }),
  )
  // the canvas drew in the website's own fonts, not in fallbacks swapped out later
  const faces = await inside.evaluate(
    () => (window as Window & { facesAtFirstDraw?: string[] }).facesAtFirstDraw ?? [],
  )
  expect(faces).toEqual(expect.arrayContaining(['Alegreya Sans', 'Alegreya', 'Caveat']))
  // every page's thumbnail has drawn, whole
  await expect(design.locator('[data-page-thumb] [data-artboard-page]')).toHaveCount(3)
  for (const thumb of await design.locator('[data-page-thumb] [data-artboard-page]').all())
    await expect(thumb).toBeVisible({ timeout: 30_000 })
  await settled(inside)
  const trace = JSON.parse((await browser.stopTracing()).toString()) as {
    traceEvents: { name: string; ph: string; dur?: number }[]
  }
  // the thumbnails draw in idle slices of a few milliseconds, one element after another
  // (only a drawn outline drawn for the first time takes a few tens): one page in one go
  // took 60–130 ms, five such tasks here
  const idle = trace.traceEvents
    .filter((e) => e.name === 'FireIdleCallback' && e.ph === 'X')
    .map((e) => (e.dur ?? 0) / 1000)
  expect(idle.length).toBeGreaterThan(0)
  expect(idle.filter((ms) => ms >= 50).length).toBeLessThanOrEqual(2)
})
