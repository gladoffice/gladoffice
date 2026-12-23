// SPDX-License-Identifier: Apache-2.0
// Present for websites and apps (docs/spec/editors.md, Website & App design › Present):
// the HTML export full screen, in a sandboxed frame that loads nothing.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import {
  chooseEditorTemplate,
  fallbackFileApis,
  isReportOnlyNotice,
  openEditorTemplateLibrary,
  previewEditorTemplate,
  repoRoot,
} from './helpers'

async function designReady(page: Page) {
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  return page.frameLocator('iframe[data-editor-kind="design"]').last()
}

/**
 * a new website, made from the first template the editor's template library finds (in
 * `category`, named as the library lists it); `ready`: what shows once it is the template
 * (default: its second page)
 */
async function fromTemplate(page: Page, query: string, category?: string, ready?: string) {
  await page.locator('.create-card.web').click()
  const frame = await designReady(page)
  const library = await openEditorTemplateLibrary(frame)
  if (category)
    await library
      .locator('.category-link:visible, .category-chip:visible')
      .filter({ hasText: new RegExp(`^${category}`) })
      .first()
      .click()
  await library.locator('[data-gallery-search]').fill(query)
  await expect(library.getByTestId('template-count')).not.toHaveText('Searching…')
  await previewEditorTemplate(library)
  // an empty website takes the template whole
  await chooseEditorTemplate(library, 'use')
  await expect(frame.locator(ready ?? '[data-page-thumb][data-page-index="1"]')).toBeVisible()
  return frame
}

/** what the present frame requests, apart from its own page */
function frameRequests(page: Page) {
  const seen: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    let from = ''
    try {
      from = request.frame().url()
    } catch {
      // a service worker's request has no frame
    }
    // the content host redirects present.<hash>.html to the address without .html
    if (!/\/present\.[\w-]+(\.html)?$/.test(from) || request.isNavigationRequest()) return
    if (!url.startsWith('data:') && !url.startsWith('blob:')) seen.push(url)
  })
  return seen
}

/**
 * a link to another page that is on top where it is drawn (a click reaches it); polled, as a
 * screen's entrance animation may still cover its links when it shows
 */
async function linkTo(frame: FrameLocator, prefix: string, current: string) {
  let id: string | null = null
  await expect
    .poll(async () => {
      id = await frame.locator('body').evaluate(
        (_, [prefix, current]) => {
          for (const a of Array.from(document.querySelectorAll<HTMLElement>('a[href]'))) {
            const href = a.getAttribute('href')!
            if (!href.startsWith(prefix) || !href.endsWith('.html') || href === current) continue
            a.scrollIntoView({ block: 'center' })
            const r = a.getBoundingClientRect()
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
            if (hit?.closest('a') === a) return a.getAttribute('data-el-id')
          }
          return null
        },
        [prefix, current],
      )
      return id
    })
    .not.toBeNull()
  return frame.locator(`[data-el-id="${id}"]`)
}

// tall enough for the editor to show its page strip
test.use({ viewport: { width: 1440, height: 900 } })

/**
 * The window Present fills: the page's viewport where the browser grants full screen as
 * the window's size (Chromium); Firefox's headless full screen is its screen's size (1366
 * × 768) and WebKit's grants none, so there it is the Present layer, which fills what it
 * is given.
 */
async function windowOf(page: Page, present: Locator) {
  const layer = (await present.boundingBox())!
  if (test.info().project.name === 'chromium') return page.viewportSize()!
  return { width: layer.x + layer.width, height: layer.y + layer.height }
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('presenting a website shows its exported HTML full screen and Esc leaves', async ({
  page,
}, testInfo) => {
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' && !isReportOnlyNotice(m.text())) errors.push(m.text())
  })
  const frame = await fromTemplate(page, 'Kyoto Incense House')
  // the editor is on the second page
  await frame.locator('[data-page-thumb][data-page-index="1"]').click()
  await expect(frame.locator('[data-page-thumb][data-page-index="1"]')).toHaveAttribute(
    'data-chosen',
    'true',
  )
  const requests = frameRequests(page)
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const present = frame.locator('[data-web-present="site"]')
  await expect(present).toBeVisible()
  const shown = frame.locator('[data-web-present-frame]')
  const site: FrameLocator = frame.frameLocator('[data-web-present-frame]')
  await expect(site.locator('.artboard-frame')).toBeVisible()
  // it starts on the editor's page, as the export names it
  const startFile = await shown.getAttribute('data-web-present-frame')
  expect(startFile).toMatch(/^[a-z0-9-]+\.html$/)
  expect(startFile).not.toBe('index.html')
  // full screen: the frame fills the window, once the browser has granted it (asked for as
  // Present opens, not waited for)
  await expect
    .poll(async () => {
      const [frameBox, all] = [await shown.boundingBox(), await windowOf(page, present)]
      return !!frameBox && frameBox.width >= all.width - 1 && frameBox.height >= all.height - 1
    })
    .toBe(true)
  const viewport = await windowOf(page, present)
  // the page's own fonts are there
  await expect
    .poll(() => site.locator('body').evaluate(() => document.fonts.size))
    .toBeGreaterThan(0)
  await page.screenshot({ path: testInfo.outputPath('website-present.png') })

  // a scroll reveal below the fold waits, then plays when the page scrolls to it
  const below = await site.locator('body').evaluate(() => {
    const hidden = Array.from(document.querySelectorAll<HTMLElement>('.artboard-anim-hidden'))
    const el = hidden.find((h) => h.getBoundingClientRect().top > innerHeight * 1.2)
    return el?.getAttribute('data-el-id') ?? null
  })
  expect(below).not.toBeNull()
  const reveal = site.locator(`[data-el-id="${below}"]`)
  await expect(reveal).toHaveClass(/artboard-anim-hidden/)
  // the keyboard is in the page: Page Down scrolls it
  for (let i = 0; i < 30; i++) {
    const top = await reveal.evaluate((el) => el.getBoundingClientRect().top / innerHeight)
    if (top < 0.7) break
    await page.keyboard.press('PageDown')
    await page.waitForTimeout(150)
  }
  expect(await site.locator('body').evaluate(() => scrollY)).toBeGreaterThan(0)
  await expect(reveal).not.toHaveClass(/artboard-anim-hidden/)
  await page.screenshot({ path: testInfo.outputPath('website-present-scrolled.png') })

  // a nav link opens another page of the site, from its top
  const link = await linkTo(site, '', startFile!)
  const href = (await link.getAttribute('href'))!
  await link.click()
  await expect(shown).toHaveAttribute('data-web-present-frame', href)
  await expect(site.locator('.artboard-frame')).toBeVisible()
  expect(await site.locator('body').evaluate(() => scrollY)).toBe(0)

  // the controls, bottom right: theme, full screen or window, exit
  const row = frame.locator('[data-web-present-controls] button')
  await expect(row).toHaveCount(3)
  const order = await row.evaluateAll((buttons) =>
    buttons.map((b) =>
      ['theme', 'mode', 'exit'].find((n) => b.hasAttribute(`data-web-present-${n}`)),
    ),
  )
  expect(order).toEqual(['theme', 'mode', 'exit'])
  const exitBox = (await frame.locator('[data-web-present-exit]').boundingBox())!
  expect(exitBox.x + exitBox.width).toBeGreaterThan(viewport.width - 64)
  expect(exitBox.y + exitBox.height).toBeGreaterThan(viewport.height - 64)

  // light and dark: the page's look changes, without reloading it
  const theme = frame.locator('[data-web-present-theme]')
  const ground = () =>
    site.locator('body').evaluate(() => getComputedStyle(document.body).backgroundColor)
  const before = await theme.getAttribute('data-web-present-theme')
  const colour = await ground()
  await site.locator('body').evaluate(() => ((window as { marker?: number }).marker = 1))
  await theme.click()
  const after = before === 'dark' ? 'light' : 'dark'
  await expect(theme).toHaveAttribute('data-web-present-theme', after)
  await expect(site.locator('html')).toHaveAttribute('data-theme', after)
  await expect.poll(ground).not.toBe(colour)
  expect(await site.locator('body').evaluate(() => (window as { marker?: number }).marker)).toBe(1)
  await page.screenshot({ path: testInfo.outputPath('website-present-theme.png') })

  // a window: smaller than the screen, with its size shown, and still presenting
  const mode = frame.locator('[data-web-present-mode]')
  await mode.click()
  await expect(mode).toHaveAttribute('data-web-present-mode', 'window')
  await expect(present).toBeVisible()
  const sizeLabel = frame.locator('[data-web-present-size]')
  const box = async () => (await shown.boundingBox())!
  // leaving full screen gives the shell's top bar back after the click, and the window then
  // shrinks to what fits (1280 × 800 at most): measure it once it sits above the controls
  await expect.poll(() => page.evaluate(() => !document.fullscreenElement)).toBe(true)
  const controls = frame.locator('[data-web-present-controls]')
  await expect
    .poll(async () => {
      const [b, c] = [await shown.boundingBox(), await controls.boundingBox()]
      return !!b && !!c && b.y + b.height <= c.y
    })
    .toBe(true)
  const first = await box()
  expect(first.width).toBeLessThan(viewport.width)
  await expect(sizeLabel).toHaveText(`${Math.round(first.width)} × ${Math.round(first.height)}`)
  // the page keeps its look in the window
  await expect(site.locator('html')).toHaveAttribute('data-theme', after)

  // the right edge drags the width (the window stays centred: twice the travel)
  const edge = frame.locator('[data-web-present-width]')
  await expect(edge).toHaveCSS('cursor', 'ew-resize')
  const e = (await edge.boundingBox())!
  await page.mouse.move(e.x + e.width / 2, e.y + e.height / 2)
  await page.mouse.down()
  await page.mouse.move(e.x + e.width / 2 - 100, e.y + e.height / 2, { steps: 5 })
  await page.mouse.up()
  expect(Math.round((await box()).width)).toBe(Math.round(first.width) - 200)
  // the bottom edge drags the height
  const bottom = frame.locator('[data-web-present-height]')
  await expect(bottom).toHaveCSS('cursor', 'ns-resize')
  const b = (await bottom.boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 - 50, { steps: 5 })
  await page.mouse.up()
  expect(Math.round((await box()).height)).toBe(Math.round(first.height) - 100)
  // the keyboard steps it
  await edge.focus()
  await page.keyboard.press('ArrowLeft')
  expect(Math.round((await box()).width)).toBe(Math.round(first.width) - 210)
  await page.keyboard.press('Home')
  expect(Math.round((await box()).width)).toBe(320)
  const now = await box()
  await expect(sizeLabel).toHaveText(`320 × ${Math.round(now.height)}`)
  await page.screenshot({ path: testInfo.outputPath('website-present-window.png') })

  // back to full screen, then Esc leaves
  await mode.click()
  await expect(mode).toHaveAttribute('data-web-present-mode', 'full')
  await expect(sizeLabel).toHaveCount(0)
  const full = await box()
  expect(full.width).toBeGreaterThanOrEqual(viewport.width - 1)

  // the frame loaded nothing: its page, fonts and pictures came with it
  expect(requests).toEqual([])
  expect(errors.filter((e) => /Content Security Policy|Refused/i.test(e))).toEqual([])

  await page.keyboard.press('Escape')
  await expect(present).toHaveCount(0)
  // back in the editor, on the page last shown (the link's page), as PowerPoint does
  const chosen = frame.locator('[data-page-thumb][data-chosen="true"]')
  await expect(chosen).toHaveCount(1)
  expect(await chosen.getAttribute('data-page-index')).not.toBe('1')
})

/**
 * What the present frame's page is like at the moment it shows (editors/website-app.md,
 * Reveal), taken as the frame announces it, and the layout shifts it has after
 */
async function watchReveal(page: Page) {
  await page.addInitScript(() => {
    if (!/\/present\./.test(location.pathname)) return
    const w = window as unknown as { reveal?: Record<string, unknown>; shifts: number[][] }
    w.shifts = []
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        w.shifts.push([e.startTime, (e as unknown as { value: number }).value])
    }).observe({ type: 'layout-shift', buffered: true })
    const dispatch = EventTarget.prototype.dispatchEvent
    EventTarget.prototype.dispatchEvent = function (event: Event) {
      if (event.type === 'gladoffice-present-shown') {
        const inView = (el: Element) => {
          const r = el.getBoundingClientRect()
          return r.width > 0 && r.bottom > 0 && r.top < innerHeight
        }
        w.reveal = {
          t: performance.now(),
          fonts: document.fonts.status,
          pictures: [...document.images].filter((i) => inView(i) && !(i.complete && i.naturalWidth))
            .length,
          entrances: [...document.querySelectorAll('.artboard-anim-hidden')].filter(inView).length,
        }
      }
      return dispatch.call(this, event)
    }
  })
}

test('a presented website shows its first view complete at once and nothing shifts after it shows', async ({
  page,
}) => {
  await watchReveal(page)
  const frame = await fromTemplate(page, 'Kyoto Incense House')
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const shown = frame.locator('[data-web-present-frame]')
  // the spinner, not a white frame, until the page is complete
  await expect(frame.locator('[data-web-present-wait]')).toBeVisible()
  await expect(shown).toHaveAttribute('data-web-present-shown', 'true', { timeout: 30_000 })
  await expect(frame.locator('[data-web-present-wait]')).toHaveCount(0)
  await expect(shown).toHaveCSS('opacity', '1')
  const site = frame.frameLocator('[data-web-present-frame]')
  const reveal = () =>
    site.locator('body').evaluate(() => {
      const w = window as unknown as {
        reveal?: Record<string, number | string>
        shifts: number[][]
      }
      return { reveal: w.reveal, shifts: w.shifts }
    })
  const at = (await reveal()).reveal!
  // its fonts loaded and its pictures in view decoded as it shows
  expect(at.fonts).toBe('loaded')
  expect(at.pictures).toBe(0)
  // the first view's entrances start as it shows, from their start (the owner, 2026-11-27)
  expect(at.entrances).toBeGreaterThan(0)
  await expect
    .poll(() =>
      site.locator('body').evaluate(
        () =>
          [...document.querySelectorAll('.artboard-anim-hidden')].filter((el) => {
            const r = el.getBoundingClientRect()
            return r.width > 0 && r.bottom > 0 && r.top < innerHeight
          }).length,
      ),
    )
    .toBe(0)
  await page.waitForTimeout(1500)
  // nothing laid out moves after it shows
  const { shifts } = await reveal()
  const after = shifts.filter(([t]) => t! >= (at.t as number))
  expect(after.reduce((sum, [, v]) => sum + v!, 0)).toBeLessThan(0.01)
})

/** a website with a fly-through (docs/spec/fly-through.md, 2.5) by its template name */
for (const [name, kind] of [
  ['Pocket Post Parade', 'strip'],
  ['Spindle Skate Hall', 'road'],
  ['A Chair in the Round', 'model'],
] as const)
  test(`a presented website's fly-through is drawn and moves with the scroll (${kind})`, async ({
    page,
  }, testInfo) => {
    const errors: string[] = []
    page.on('console', (m) => {
      if (m.type() === 'error' && !isReportOnlyNotice(m.text())) errors.push(m.text())
    })
    // a one-page site: its fly-through's switch in the status bar says the template is in
    const frame = await fromTemplate(page, name, undefined, '[data-fly-through-toggle]')
    await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
    const shown = frame.locator('[data-web-present-frame]')
    await expect(shown).toHaveAttribute('data-web-present-shown', 'true', { timeout: 30_000 })
    const site = frame.frameLocator('[data-web-present-frame]')
    // the fly-through's runtime and data came with the page: its live layer is up
    const layer = site.locator('.gladoffice-fly-through-layer')
    await expect(layer).toHaveCount(1)
    await expect(site.locator('.gladoffice-fly-through-backdrop > img')).toHaveCSS(
      'visibility',
      'hidden',
    )
    // the fly-through alone, at the top and a screen further down: the camera has moved
    await site
      .locator('body')
      .evaluate(() =>
        document.head.insertAdjacentHTML(
          'beforeend',
          '<style>[data-el-id]{visibility:hidden!important}</style>',
        ),
      )
    const picture = async (y: number) => {
      await site.locator('body').evaluate((_, top) => scrollTo(0, top), y)
      await page.waitForTimeout(600)
      return shown.screenshot()
    }
    const top = await picture(0)
    // the fly-through draws something: without its backdrop the frame looks different
    await site
      .locator('body')
      .evaluate(() =>
        document.head.insertAdjacentHTML(
          'beforeend',
          '<style id="no-fly-through">.gladoffice-fly-through-backdrop{visibility:hidden!important}</style>',
        ),
      )
    expect((await shown.screenshot()).equals(top)).toBe(false)
    await site.locator('body').evaluate(() => document.getElementById('no-fly-through')!.remove())
    // a model's object is drawn by WebGL in the layer
    if (kind === 'model') {
      // one object: the live canvas alone, its stop poster not drawn under it, in a window too
      await expect(layer.locator('canvas')).toHaveCount(1)
      const poster = layer.locator('img[data-fly-through-model-poster]')
      await expect(poster).toHaveCSS('display', 'none')
      await frame.locator('[data-web-present-mode]').click()
      await expect(frame.locator('[data-web-present-mode]')).toHaveAttribute(
        'data-web-present-mode',
        'window',
      )
      await expect(layer.locator('canvas')).toHaveCount(1)
      await expect(poster).toHaveCSS('display', 'none')
      await frame.locator('[data-web-present-mode]').click()
    }
    const down = await picture(900)
    await testInfo.attach(`fly-through-${kind}-top.png`, { body: top, contentType: 'image/png' })
    await testInfo.attach(`fly-through-${kind}-down.png`, { body: down, contentType: 'image/png' })
    expect(down.equals(top)).toBe(false)
    expect(errors.filter((e) => /Content Security Policy|Refused|fly-through/i.test(e))).toEqual([])
  })

/**
 * the box of what differs from a picture's corner colour, px, and the picture's size: the
 * object on a plain ground; read in `where` (a page or a frame, for its own blob: URLs)
 */
async function boxIn(where: Locator, url: string) {
  return where.evaluate(async (_, src) => {
    const img = new Image()
    img.src = src
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, c.width, c.height).data
    const [r0, g0, b0] = [d[0]!, d[1]!, d[2]!]
    let [x0, y0, x1, y1] = [c.width, c.height, -1, -1]
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4
        if (Math.abs(d[i]! - r0) + Math.abs(d[i + 1]! - g0) + Math.abs(d[i + 2]! - b0) < 40)
          continue
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      }
    return { left: x0, top: y0, width: x1 - x0, height: y1 - y0, size: [c.width, c.height] }
  }, url)
}

/** the object's centre and size in a picture, as shares of its width and height */
const shares = (b: Awaited<ReturnType<typeof boxIn>>) => ({
  cx: (b.left + b.width / 2) / b.size[0]!,
  cy: (b.top + b.height / 2) / b.size[1]!,
  w: b.width / b.size[0]!,
  h: b.height / b.size[1]!,
})

/** the drawn object's box in an element's picture, as shares of the element's width and height */
const objectIn = async (page: Page, element: Locator) =>
  shares(
    await boxIn(
      page.locator('body'),
      `data:image/png;base64,${(await element.screenshot()).toString('base64')}`,
    ),
  )

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1100, height: 800 },
])
  test(`a presented model fly-through draws each stop as the editor's fly-through view does (${viewport.width}×${viewport.height})`, async ({
    page,
  }) => {
    // fly-through.md, 2.5, Breakpoints and The last sections (owner reports, 2026-11-27)
    test.setTimeout(300_000)
    await page.setViewportSize(viewport)
    const frame = await fromTemplate(
      page,
      'A Chair in the Round',
      undefined,
      '[data-fly-through-toggle]',
    )
    // Present: the same stops, each at the scroll that reaches it, the last at the very end
    await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
    const shown = frame.locator('[data-web-present-frame]')
    await expect(shown).toHaveAttribute('data-web-present-shown', 'true', { timeout: 60_000 })
    const site = frame.frameLocator('[data-web-present-frame]')
    await site
      .locator('body')
      .evaluate(() =>
        document.head.insertAdjacentHTML(
          'beforeend',
          '<style>[data-el-id]{visibility:hidden!important}</style>',
        ),
      )
    const stopsAt = await site.locator('body').evaluate(() => {
      const data = JSON.parse(document.getElementById('gladoffice-fly-through')!.textContent!) as {
        stops: { id: string }[]
      }
      const max = document.documentElement.scrollHeight - innerHeight
      const tops = data.stops.map(
        (s) =>
          document.querySelector(`[data-el-id="${s.id}"]`)!.getBoundingClientRect().top + scrollY,
      )
      // the runtime's spreadTops: the sections below the end of the scroll over the last screen
      const reach = tops.findIndex((top) => top > max)
      if (reach < 0) return tops
      const from = reach > 0 ? tops[reach - 1]! : 0
      return tops.map((top, i) =>
        i < reach ? top : from + ((max - from) * (i - reach + 1)) / (tops.length - reach),
      )
    })
    // Present's own controls lie over the page's corner: out of the pictures
    await frame
      .locator('[data-web-present-controls]')
      .evaluate((row: HTMLElement) => (row.style.visibility = 'hidden'))
    const designBox = site.locator('.gladoffice-fly-through-layer > div').first()
    // the editor's picture of each stop, in the design frame: the stills the page carries,
    // drawn by the editor's own code (flyThroughStill, its Fly-through view and thumbnails)
    const stills = await site.locator('body').evaluate(
      () =>
        (
          JSON.parse(document.getElementById('gladoffice-fly-through')!.textContent!) as {
            stills: string[]
          }
        ).stills,
    )
    const inEditor = []
    for (const still of stills) inEditor.push(shares(await boxIn(site.locator('body'), still)))
    expect(inEditor).toHaveLength(6)
    for (let i = 0; i < 6; i++) {
      await site.locator('body').evaluate((_, y) => scrollTo(0, y), stopsAt[i]!)
      await page.waitForTimeout(1500)
      const live = await objectIn(page, designBox)
      const want = inEditor[i]!
      for (const k of ['cx', 'cy', 'w', 'h'] as const)
        expect(Math.abs(live[k] - want[k]), `stop ${i + 1} ${k}`).toBeLessThan(0.02)
    }
    // from the fourth stop to the very end the object changes a little at each step of the
    // scroll, never all at once (a whole move between two steps)
    const max = await site
      .locator('body')
      .evaluate(() => document.documentElement.scrollHeight - innerHeight)
    let before: Awaited<ReturnType<typeof objectIn>> | null = null
    for (let y = stopsAt[3]!; ; y = Math.min(max, y + 15)) {
      await site.locator('body').evaluate((_, top) => scrollTo(0, top), y)
      await page.waitForTimeout(250)
      const now = await objectIn(page, designBox)
      if (before) expect(Math.abs(now.h - before.h), `at ${y}`).toBeLessThan(0.12)
      before = now
      if (y >= max) break
    }
  })

test('a presented model fly-through shows its stills on a phone, never stretched', async ({
  page,
}) => {
  // fly-through.md, 2.5, Phones (owner decision, 2026-11-27)
  const frame = await fromTemplate(
    page,
    'A Chair in the Round',
    undefined,
    '[data-fly-through-toggle]',
  )
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const shown = frame.locator('[data-web-present-frame]')
  await expect(shown).toHaveAttribute('data-web-present-shown', 'true', { timeout: 60_000 })
  const site = frame.frameLocator('[data-web-present-frame]')
  await expect(site.locator('.gladoffice-fly-through-layer canvas')).toHaveCount(1)
  // a window 390 px wide: below the phone breakpoint
  await frame.locator('[data-web-present-mode]').click()
  const slider = frame.locator('[data-web-present-width]')
  await slider.focus()
  await page.keyboard.press('Home')
  for (let w = 320; w < 390; w += 10) await page.keyboard.press('ArrowRight')
  await expect(site.locator('.gladoffice-fly-through-layer')).toHaveCount(0)
  await expect(site.locator('canvas')).toHaveCount(0)
  const still = site.locator('.gladoffice-fly-through-backdrop > img')
  await expect(still).toHaveCSS('visibility', 'visible')
  await expect(still).toHaveCSS('object-fit', 'cover')
  await expect
    .poll(() => still.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0)
})

test('a 3D model that turns on the web turns in Present too', async ({ page }) => {
  // a model of the library (fetched with the assets), uncompressed
  const banana = resolve(repoRoot, 'packages/model-library/files/models/kenney-food-banana.glb')
  await page.locator('.create-card.web').click()
  const frame = await designReady(page)
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-model3d-input]').setInputFiles(banana)
  const model = frame.locator('.artboard-viewport [data-model3d]').first()
  await expect(model).toBeVisible({ timeout: 30_000 })
  await model.click()
  await frame.locator('[data-model3d-web]').click()
  await frame.locator('[data-model3d-interactive]').check()
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const shown = frame.locator('[data-web-present-frame]')
  await expect(shown).toHaveAttribute('data-web-present-shown', 'true', { timeout: 30_000 })
  const site = frame.frameLocator('[data-web-present-frame]')
  // the viewer reads the GLB in the page and draws it (scene3d-embed.md, Interactive on the web)
  const box = site.locator('.artboard-model3d[data-model3d-src^="data:model/gltf-binary"]')
  await expect(box.locator('canvas')).toHaveCount(1, { timeout: 30_000 })
  await page.waitForTimeout(1000)
  const before = await box.screenshot()
  // the poster under it hidden: the canvas alone draws the model
  await box.locator('img').evaluate((img) => (img.style.visibility = 'hidden'))
  const drawn = await box.screenshot()
  await box.locator('canvas').evaluate((c) => (c.style.visibility = 'hidden'))
  expect((await box.screenshot()).equals(drawn)).toBe(false)
  await box.locator('canvas').evaluate((c) => (c.style.visibility = ''))
  await box.locator('img').evaluate((img) => (img.style.visibility = ''))
  // a drag turns it
  const at = (await box.boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.down()
  await page.mouse.move(at.x + at.width / 2 + 120, at.y + at.height / 2, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(1500)
  expect((await box.screenshot()).equals(before)).toBe(false)
})

test('presenting an app shows its clickable prototype phone-sized', async ({ page }, testInfo) => {
  const frame = await fromTemplate(page, 'Han River Night Runners', 'Mobile App')
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const present = frame.locator('[data-web-present="app"]')
  await expect(present).toBeVisible()
  const shown = frame.locator('[data-web-present-frame]')
  const screen = frame.frameLocator('[data-web-present-frame]')
  await expect(screen.locator('.artboard-frame[data-mode="app"]')).toBeVisible()
  expect(await shown.getAttribute('data-web-present-frame')).toMatch(/^screen-1-/)
  const requests = frameRequests(page)

  // a phone the document's shape, centred in the window
  const phone = (await frame.locator('[data-web-present-phone]').boundingBox())!
  const viewport = await windowOf(page, present)
  expect(Math.abs(phone.x + phone.width / 2 - viewport.width / 2)).toBeLessThan(2)
  expect(Math.abs(phone.y + phone.height / 2 - viewport.height / 2)).toBeLessThan(2)
  expect(phone.height).toBeLessThanOrEqual(viewport.height)
  expect(phone.width / phone.height).toBeLessThan(0.7)
  await page.screenshot({ path: testInfo.outputPath('app-present.png') })

  // a link hotspot opens its screen
  const first = await shown.getAttribute('data-web-present-frame')
  const hotspot = await linkTo(screen, 'screen-', first!)
  const href = (await hotspot.getAttribute('href'))!
  await hotspot.click()
  await expect(shown).toHaveAttribute('data-web-present-frame', href)
  await expect(screen.locator('.artboard-frame[data-mode="app"]')).toBeVisible()

  expect(requests).toEqual([])

  // the exit button leaves too
  await frame.locator('[data-web-present-exit]').click()
  await expect(present).toHaveCount(0)
})
