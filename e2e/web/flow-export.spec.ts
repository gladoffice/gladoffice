// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ArtboardDocument, CanvasElement, Template } from '../../packages/artboard/src/types'
import { createDocument, createImage } from '../../packages/artboard/src/utils/factory'
import { pageSlugs } from '../../packages/artboard/src/export/html/assets'
import { arrangeHoneycomb, HEX_RATIO } from '../../packages/artboard/src/utils/honeycomb'

declare global {
  interface Window {
    __exportHtml: (
      template: Template,
      options?: { responsive?: boolean },
    ) => Promise<{ kind: string; pages: string[] }>
  }
}

// An exported site carries its runtime inline and is hosted on its own; served here from the
// app's preview, the app's own Content-Security-Policy (public/_headers) would block it.
test.use({ bypassCSP: true })

const exportFolder = () => `flow-export/${test.info().testId.replace(/[^a-z0-9-]/gi, '-')}`
test.afterEach(() =>
  rmSync(join(process.cwd(), 'dist', exportFolder()), { recursive: true, force: true }),
)

async function documentFrom(id: string): Promise<ArtboardDocument> {
  const { inlineAssetsForRender } = await import(
    pathToFileURL(join(process.cwd(), 'packages/templates/tools/lib/browser.mjs')).href
  )
  const t = inlineAssetsForRender(
    JSON.parse(
      readFileSync(join(process.cwd(), 'packages/templates/templates', `${id}.json`), 'utf8'),
    ),
  ) as Template
  return { ...createDocument(t), pages: t.pages, kind: 'site' }
}

/** The real exporter writes standalone pages, served by the production preview. */
async function openExport(page: Page, doc: ArtboardDocument) {
  await page.goto(
    new URL('render.html', process.env.GLADOFFICE_RENDER_URL ?? 'http://127.0.0.1:4400/').href,
  )
  await page.waitForFunction(() => typeof window.__exportHtml === 'function')
  const { pages } = await page.evaluate(
    async (doc) => window.__exportHtml(doc as unknown as Template),
    doc,
  )
  const folder = exportFolder()
  const out = join(process.cwd(), 'dist', folder)
  mkdirSync(out, { recursive: true })
  const names = pageSlugs(doc)
  for (const [i, html] of pages.entries()) writeFileSync(join(out, `${names[i]}.html`), html)
  await page.goto(`/${folder}/index.html`)
  await expect(page.locator('.al-page')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  return page
}

test('reduced motion removes desktop pin gaps and sticking while readers scroll Four Weathers', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const shown = await openExport(page, await documentFrom('website-four-weathers-tea-room-g30406'))
  const pins = shown.locator('.al-pin')
  expect(await pins.count()).toBeGreaterThan(0)
  for (const pin of await pins.all()) {
    await expect(pin).toHaveCSS('display', 'block')
    await expect(pin.locator(':scope > .al-pinned')).toHaveCSS('position', 'relative')
    const layout = await pin.evaluate((node) => {
      const child = node.firstElementChild!
      return {
        spacer: getComputedStyle(node, '::after').display,
        gap:
          node.getBoundingClientRect().bottom -
          child.getBoundingClientRect().bottom -
          parseFloat(getComputedStyle(child).marginBottom),
      }
    })
    expect(layout.spacer).toBe('none')
    expect(Math.abs(layout.gap)).toBeLessThan(1)
    const delta = await pin.evaluate(async (node) => {
      const child = node.firstElementChild!
      const top = child.getBoundingClientRect().top + scrollY
      scrollTo(0, top + 100)
      await new Promise(requestAnimationFrame)
      return child.getBoundingClientRect().top - (top - scrollY)
    })
    expect(Math.abs(delta)).toBeLessThan(1)
  }
  const last = shown.locator('.al-page > [data-el-id]').last()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport()
})

test('always motion keeps Four Weathers pinned on desktop when reduced motion is preferred', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const doc = await documentFrom('website-four-weathers-tea-room-g30406')
  doc.motion = { policy: 'always' }
  const shown = await openExport(page, doc)
  await expect(shown.locator('.al-pinned').first()).toHaveCSS('position', 'sticky')
  expect(
    await shown
      .locator('.al-pin')
      .first()
      .evaluate((node) => parseFloat(getComputedStyle(node, '::after').height)),
  ).toBeGreaterThan(0)
})

test('Korean phone headings wrap between words and very long words remain readable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const doc = await documentFrom('website-bang-ui-b-myeon-g30905')
  const texts: CanvasElement[] = []
  const walk = (els: CanvasElement[]) =>
    els.forEach((el) => {
      texts.push(el)
      if (el.type === 'group') walk(el.children)
    })
  walk(doc.pages[0]!.elements)
  const title = texts.find((el) => el.id === 'studio-title')!
  doc.pages[0]!.elements.push({
    ...title,
    id: 'long-word',
    text: '키우기보다'.repeat(20),
    layout: { width: 'fill', height: 'hug' },
  } as CanvasElement)
  const shown = await openExport(page, doc)
  const heading = shown.locator('[data-el-id="studio-title"]')
  await heading.scrollIntoViewIfNeeded()
  const split = await heading.evaluate((node) => {
    const out: string[] = []
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    let text: Node | null
    while ((text = walker.nextNode())) {
      for (const match of text.textContent!.matchAll(/\S+/g)) {
        const range = document.createRange()
        range.setStart(text, match.index!)
        range.setEnd(text, match.index! + match[0].length)
        if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1)
          out.push(match[0])
      }
    }
    return out
  })
  expect(split).toEqual([])
  const long = shown.locator('[data-el-id="long-word"]')
  await long.scrollIntoViewIfNeeded()
  await expect(long).toBeInViewport()
  const wrapped = await long.evaluate((node) => {
    const tops = new Set<number>()
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    let text: Node | null
    while ((text = walker.nextNode())) {
      const range = document.createRange()
      range.selectNodeContents(text)
      for (const rect of range.getClientRects()) tops.add(Math.round(rect.top))
    }
    return { fits: node.scrollWidth <= node.clientWidth + 1, lines: tops.size }
  })
  expect(wrapped.fits).toBe(true)
  expect(wrapped.lines).toBeGreaterThan(2)
})

test('Snowshoe Runners footer links share one desktop row and navigate to Join', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const shown = await openExport(
      page,
      await documentFrom('website-asahikawa-snowshoe-runners-g31258'),
    )
    for (const [current, next] of [
      ['home', 'programme'],
      ['programme', 'gear'],
      ['gear', 'join'],
      ['join', 'home'],
    ]) {
      const links = shown.locator(`[data-el-id^="footer-link-"][data-el-id$="-${current}"]`)
      await links.first().scrollIntoViewIfNeeded()
      const tops = await links.evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().top),
      )
      expect(tops).toHaveLength(4)
      expect(Math.max(...tops) - Math.min(...tops), `${current} at ${width}px`).toBeLessThan(1)
      await shown.locator(`[data-el-id="footer-link-${next}-${current}"]`).click()
      await expect(shown.locator(`[data-el-id="footer-link-home-${next}"]`)).toBeAttached()
      if (next === 'join') await expect(shown.locator('[data-el-id="join-title"]')).toBeInViewport()
    }
  }
})

test('a masked picture keeps its shape and border at 1280 and 390', async ({ page }) => {
  const blue = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect width="60" height="40" fill="#0000ff"/></svg>')}`
  const doc = createDocument({ name: 'Mask', width: 1440, height: 600 })
  doc.kind = 'site'
  doc.pages[0]!.background = '#ffffff'
  doc.pages[0]!.autoLayout = {
    direction: 'column',
    gap: 0,
    padding: { t: 20, r: 0, b: 20, l: 0 },
    align: 'start',
    justify: 'start',
  }
  doc.pages[0]!.elements = [
    {
      ...createImage({ id: 'pic', x: 0, y: 20, width: 1440, height: 400, src: blue }),
      mask: 'arch',
      borderWidth: 8,
      borderColor: '#ff0000',
      layout: { width: 'fill', height: 'fixed' },
    } as CanvasElement,
  ]
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    const shown = await openExport(page, doc)
    const pic = shown.locator('[data-el-id="pic"]')
    const box = (await pic.boundingBox())!
    const shot = (await page.screenshot({ clip: box })).toString('base64')
    const at = await page.evaluate(async (src) => {
      const img = new Image()
      img.src = `data:image/png;base64,${src}`
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const g = c.getContext('2d')!
      g.drawImage(img, 0, 0)
      const { width: w, height: h } = c
      const name = (x: number, y: number) => {
        const [r, gg, b] = g.getImageData(x, y, 1, 1).data as unknown as number[]
        if (r! > 200 && gg! > 200 && b! > 200) return 'white'
        if (r! > 200 && b! < 80) return 'red'
        return b! > 200 && r! < 80 ? 'blue' : `${r},${gg},${b}`
      }
      const px = (fx: number, fy: number) =>
        name(Math.round(fx * (w - 1)), Math.round(fy * (h - 1)))
      // the first colour down the middle: the border along the shape's top
      let top = 'none'
      for (let y = 0; y < h && top === 'none'; y++)
        if (name(Math.round(w / 2), y) !== 'white') top = name(Math.round(w / 2), y)
      return {
        corners: [px(0.01, 0.02), px(0.99, 0.02)],
        bottom: px(0.5, 0.99),
        inside: px(0.5, 0.8),
        top,
      }
    }, shot)
    expect(at.corners, `outside the arch at ${width}px`).toEqual(['white', 'white'])
    expect(at.bottom, `the border along the shape's foot at ${width}px`).toBe('red')
    expect(at.inside, `the picture inside at ${width}px`).toBe('blue')
    expect(at.top, `the border along the arch's top at ${width}px`).toBe('red')
  }
})

test('a picture section with no content keeps its proportions at 672 and 390', async ({ page }) => {
  // the converter's section: its design height a floor that tablet drops, a ground picture
  const doc = createDocument({ name: 'Ground', width: 1440, height: 1200 })
  doc.kind = 'site'
  doc.pages[0]!.autoLayout = {
    direction: 'column',
    gap: 0,
    padding: { t: 0, r: 0, b: 0, l: 0 },
    align: 'start',
    justify: 'start',
  }
  const pic = {
    ...createImage({ id: 'pic', width: 1440, height: 960, src: '' }),
    layout: { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } },
  }
  doc.pages[0]!.elements = [
    {
      id: 'section',
      type: 'group',
      x: 0,
      y: 0,
      width: 1440,
      height: 960,
      rotation: 0,
      opacity: 1,
      children: [pic],
      autoLayout: doc.pages[0]!.autoLayout,
      layout: { width: 'fill', height: 'hug', minHeight: 960 },
      responsive: { tablet: { layout: { minHeight: 0 } } },
    } as CanvasElement,
  ]
  for (const width of [1440, 672, 390]) {
    await page.setViewportSize({ width, height: 900 })
    const shown = await openExport(page, doc)
    const box = (await shown.locator('[data-el-id="pic"]').boundingBox())!
    expect(box.width, `the picture's width at ${width}px`).toBeCloseTo(width, 0)
    expect(box.height, `the picture's height at ${width}px`).toBeCloseTo((width * 960) / 1440, 0)
  }
})

/** the computed look of an element, its ::before and everything inside it */
const lookOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((n) => {
      const keys = [
        'opacity',
        'filter',
        'translate',
        'transform',
        'backgroundColor',
        'boxShadow',
        'textDecorationLine',
        'color',
      ] as const
      const one = (e: Element, pseudo: string | null) => {
        const s = getComputedStyle(e, pseudo)
        return keys.map((k) => s[k]).join('|')
      }
      return [one(n, '::before'), ...[n, ...n.querySelectorAll('*')].map((e) => one(e, null))].join(
        '\n',
      )
    })

for (const [policy, reduce] of [
  ['never', false],
  ['system', true],
] as const)
  test(`with ${policy === 'never' ? 'no animation' : 'reduced motion'} the shop shows at once and its links still answer hover`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ reducedMotion: reduce ? 'reduce' : 'no-preference' })
    const doc = await documentFrom('website-local1000-ecommerce-shop-hero-g20340')
    if (policy === 'never') doc.motion = { policy }
    const shown = await openExport(page, doc)
    // nothing waits for an entrance or a reveal (a hover's own parts aside)
    const waiting = await shown.evaluate(() =>
      [...document.querySelectorAll('[data-el-id]')]
        .filter((n) => !n.closest('[data-motion-part]'))
        .filter((n) => {
          const s = getComputedStyle(n)
          return s.display !== 'none' && (parseFloat(s.opacity) < 0.05 || s.visibility === 'hidden')
        })
        .map((n) => n.getAttribute('data-el-id')),
    )
    expect(waiting).toEqual([])
    for (const [name, selector, over] of [
      ['a button link', '[data-el-id="home-al-8"]', null],
      ['a button', '[data-el-id="home-al-49"]', null],
      ['a text link', 'a[data-el-id="story-link"]', null],
      [
        'a card, over its picture',
        '[data-gl-card]:has([data-el-id="feat0-name"])',
        '[data-el-id="feat0-art"]',
      ],
    ] as const) {
      await shown
        .locator(over ?? selector)
        .first()
        .scrollIntoViewIfNeeded()
      const rest = await lookOf(shown, selector)
      await shown
        .locator(over ?? selector)
        .first()
        .hover({ force: true })
      await expect
        .poll(() => lookOf(shown, selector), { message: `hovering ${name} changes its look` })
        .not.toBe(rest)
      await shown.mouse.move(1, 1)
    }
    // the card's own hover is its picture's zoom, which does not play: it brightens through
    // its stretched link, without moving
    const card = shown.locator('[data-gl-card]:has([data-el-id="feat0-name"])')
    await expect(card).toHaveClass(/gl-ohc/)
    await card.hover()
    await expect(card).toHaveCSS('filter', 'brightness(1.08)')
    await expect(card).toHaveCSS('translate', 'none')
  })

test('with no animation but hover effects the shop shows at once and a card plays its own hover', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  /** the shop under `policy`, its first product card hovered over its picture */
  const hoverCard = async (policy: 'never' | 'hover-only') => {
    const doc = await documentFrom('website-local1000-ecommerce-shop-hero-g20340')
    doc.motion = { policy }
    const shown = await openExport(page, doc)
    // nothing waits for an entrance or a reveal (a hover's own parts aside)
    const waiting = await shown.evaluate(() =>
      [...document.querySelectorAll('[data-el-id]')]
        .filter((n) => !n.closest('[data-motion-part]'))
        .filter((n) => {
          const s = getComputedStyle(n)
          return s.display !== 'none' && (parseFloat(s.opacity) < 0.05 || s.visibility === 'hidden')
        })
        .map((n) => n.getAttribute('data-el-id')),
    )
    expect(waiting, policy).toEqual([])
    const card = shown.locator('[data-gl-card]:has([data-el-id="feat0-name"])').first()
    /** what moves in the card: its own and its children's transforms */
    const moves = () =>
      card.evaluate((n) =>
        [n, ...n.querySelectorAll('*')]
          .map((e) => {
            const s = getComputedStyle(e)
            return `${s.transform}|${s.translate}|${s.scale}`
          })
          .join('\n'),
      )
    const art = shown.locator('[data-el-id="feat0-art"]').first()
    await art.scrollIntoViewIfNeeded()
    const rest = await moves()
    await art.hover({ force: true })
    return { card, rest, moves }
  }
  // hover only: the card's own hover (its picture's zoom) plays, and it does not brighten
  const hover = await hoverCard('hover-only')
  await expect.poll(hover.moves).not.toBe(hover.rest)
  await expect(hover.card).toHaveCSS('filter', 'none')
  // no animation: it only brightens
  const still = await hoverCard('never')
  await expect(still.card).toHaveCSS('filter', 'brightness(1.08)')
  expect(await still.moves()).toBe(still.rest)
})

test('a hive interlocks in the real layout and collapses to one column on a phone', async ({
  page,
}) => {
  // docs/spec/auto-layout.md, Honeycomb: jsdom has no layout, so the row step is measured here
  const doc = createDocument({ name: 'Hive', width: 1440, height: 1400 })
  doc.kind = 'site'
  const p = doc.pages[0]!
  const PNG =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  p.elements = Array.from({ length: 7 }, (_, i) =>
    Object.assign(createImage({ src: PNG, x: i * 10, y: 0, width: 100, height: 100 }), {
      id: `cell${i}`,
    }),
  )
  const gap = 14
  const hive = arrangeHoneycomb(
    p,
    p.elements.map((e) => e.id),
    { columns: 3, gap, box: { x: 120, y: 120, width: 1000, height: 2000 } },
    'hive',
  )!
  hive.layout = { width: 'fixed', height: 'ratio' }
  p.autoLayout = {
    direction: 'column',
    gap: 24,
    padding: { t: 40, r: 120, b: 40, l: 120 },
    align: 'start',
    justify: 'start',
  }
  p.responsive = { phone: { autoLayout: { padding: { t: 20, r: 20, b: 20, l: 20 } } } } as never
  const design = hive.children[0]!.width
  await page.setViewportSize({ width: 1440, height: 900 })
  const shown = await openExport(page, doc)
  const boxes = () =>
    shown
      .locator('.gl-hive > [data-el-id]')
      .evaluateAll((ns) => ns.map((n) => n.getBoundingClientRect().toJSON() as DOMRect))
  const wide = await boxes()
  const k = wide[0]!.width / design
  const step = (HEX_RATIO * design + gap) * k
  // the next row starts one row pitch lower; the second cell of a row half a row lower
  expect(Math.abs(wide[3]!.top - wide[0]!.top - step)).toBeLessThan(2)
  expect(Math.abs(wide[1]!.top - wide[0]!.top - step / 2)).toBeLessThan(2)
  expect(Math.abs(wide[2]!.top - wide[0]!.top)).toBeLessThan(2)
  await page.setViewportSize({ width: 390, height: 844 })
  const narrow = await boxes()
  expect(new Set(narrow.map((b) => Math.round(b.left))).size).toBe(1)
  expect(narrow[1]!.top).toBeGreaterThan(narrow[0]!.bottom - narrow[0]!.height * 0.2)
})
