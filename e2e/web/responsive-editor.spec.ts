// SPDX-License-Identifier: Apache-2.0
// The website editor at the three widths (docs/spec/editors.md, Auto layout and
// breakpoints): the width switch previews a site laid out by auto layout, the Layout
// popover writes a breakpoint's override, and the design width keeps the stored design.
// With GLADOFFICE_SHOTS=<dir> it also saves a screenshot per width there.
import { join } from 'node:path'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { createDocument, createShape, createText } from '../../packages/artboard/src/utils/factory'
import { relayoutPage } from '../../packages/artboard/src/layout/resolve'
import { estimateTextHeight } from '../../packages/artboard/src/components/responsive/measure'
import type {
  AutoLayout,
  CanvasElement,
  GroupElement,
  Page as DocPage,
} from '../../packages/artboard/src/types'
import { dropFile, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

const SHOTS = process.env.GLADOFFICE_SHOTS

test.use({ viewport: { width: 1600, height: 1000 } })

const al = (more: Partial<AutoLayout>): AutoLayout => ({
  direction: 'column',
  gap: 0,
  padding: { t: 0, r: 0, b: 0, l: 0 },
  align: 'start',
  justify: 'start',
  ...more,
})
const group = (id: string, children: CanvasElement[], more: Partial<GroupElement>) =>
  ({
    id,
    type: 'group',
    x: 0,
    y: 0,
    width: 1440,
    height: 100,
    rotation: 0,
    opacity: 1,
    children,
    ...more,
  }) as GroupElement
const text = (id: string, s: string, fontSize: number, more: object = {}) =>
  ({
    ...createText({ text: s, fontSize, width: 400, height: fontSize * 1.3, color: '#1d2433' }),
    id,
    ...more,
  }) as CanvasElement
const rect = (id: string, fill: string, more: object = {}) =>
  ({
    ...createShape({ shapeId: 'rect', width: 300, height: 180, fill }),
    id,
    ...more,
  }) as CanvasElement

const fill = { width: 'fill' } as const
const card = (n: number) =>
  group(
    `card-${n}`,
    [
      rect(`card-${n}-bg`, '#ffffff', {
        layout: { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } },
      }),
      rect(`card-${n}-pic`, ['#f2b84b', '#4b8bf2', '#53c08a'][n - 1]!, {
        layout: { ...fill, height: 'fixed' },
      }),
      text(`card-${n}-title`, ['Fresh bread', 'Coffee bar', 'Cake orders'][n - 1]!, 28, {
        layout: fill,
      }),
      text(
        `card-${n}-body`,
        'Baked before dawn from flour milled down the road, sold until the shelves are empty.',
        17,
        { layout: fill },
      ),
    ],
    {
      width: 400,
      height: 400,
      autoLayout: al({ gap: 16, padding: { t: 24, r: 24, b: 24, l: 24 } }),
      layout: { width: 'fill', height: 'hug' },
    },
  )

function sampleSite() {
  const doc = createDocument({ name: 'Bright Bakery', width: 1440, height: 1600 })
  doc.kind = 'site'
  const nav = group(
    'nav',
    [
      text('logo', 'Bright Bakery', 26, { fontWeight: 700, width: 220, layout: { width: 'hug' } }),
      group(
        'links',
        ['Menu', 'Visit', 'Order'].map((s) => text(`link-${s}`, s, 18, { width: 70 })),
        {
          width: 300,
          autoLayout: al({ direction: 'row', gap: 32 }),
          layout: { width: 'hug', height: 'hug' },
          responsive: { tablet: { collapse: true } },
        },
      ),
    ],
    {
      autoLayout: al({
        direction: 'row',
        justify: 'space-between',
        align: 'center',
        padding: { t: 24, r: 80, b: 24, l: 80 },
      }),
      layout: { width: 'fill', height: 'hug' },
    },
  )
  const hero = group(
    'hero',
    [
      rect('hero-bg', '#fdf1dc', {
        layout: { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } },
      }),
      text('hero-title', 'Bread baked at dawn, every day', 72, {
        fontWeight: 700,
        width: 900,
        align: 'center',
        layout: { width: 'fill', maxWidth: 900 },
        responsive: { phone: { fontSize: 40 } },
      }),
      text(
        'hero-sub',
        'Sourdough, rye and pastries from our wood-fired oven in the old town.',
        22,
        {
          width: 640,
          align: 'center',
          layout: { width: 'fill', maxWidth: 640 },
        },
      ),
    ],
    {
      autoLayout: al({ align: 'center', gap: 24, padding: { t: 120, r: 80, b: 120, l: 80 } }),
      layout: { width: 'fill', height: 'hug' },
      responsive: { phone: { autoLayout: { padding: { t: 56, r: 20, b: 56, l: 20 } } } },
    },
  )
  const cards = group('cards', [card(1), card(2), card(3)], {
    autoLayout: al({ direction: 'row', gap: 32, padding: { t: 80, r: 80, b: 80, l: 80 } }),
    layout: { width: 'fill', height: 'hug' },
    responsive: {
      tablet: { autoLayout: { gap: 20, padding: { t: 48, r: 40, b: 48, l: 40 } } },
      phone: { autoLayout: { direction: 'column', padding: { t: 32, r: 20, b: 32, l: 20 } } },
    },
  })
  const footer = group(
    'footer',
    [
      text('footer-text', '12 Mill Lane · Open 7–15 · hello@brightbakery.example', 16, {
        width: 600,
      }),
    ],
    {
      autoLayout: al({ padding: { t: 40, r: 80, b: 40, l: 80 } }),
      layout: { width: 'fill', height: 'hug' },
    },
  )
  const page: DocPage = {
    ...doc.pages[0]!,
    background: '#f6f4ef',
    autoLayout: al({}),
    elements: [nav, hero, cards, footer],
  }
  // grounds cover their group: laid out once, sized to their group, laid out again
  const laid = relayoutPage(page, 1440, estimateTextHeight)
  const ground = (els: CanvasElement[]): CanvasElement[] =>
    els.map((el) => {
      if (el.type !== 'group') return el
      const children = ground(el.children).map((c) =>
        c.layout?.absolute ? { ...c, x: 0, y: 0, width: el.width, height: el.height } : c,
      )
      return { ...el, children }
    })
  doc.pages[0] = relayoutPage(
    { ...laid, elements: ground(laid.elements) },
    1440,
    estimateTextHeight,
  )
  return doc
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function openSite(page: Page): Promise<FrameLocator> {
  await dropFile(page, 'Bakery.glad', gladBytes(sampleSite()), GLAD_MIME)
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  return page.frameLocator('iframe[data-editor-kind="design"]').last()
}

const box = (frame: FrameLocator, id: string) =>
  frame.locator(`.artboard-page-shell [data-el-id="${id}"]`).first()

test('the width switch previews a website at tablet and phone', async ({ page }) => {
  test.setTimeout(120_000)
  const frame = await openSite(page)
  const switcher = frame.locator('[data-width-switch]')
  await expect(switcher).toBeVisible()
  const pageEl = frame.locator('.artboard-page-shell [data-artboard-page]').first()
  await expect(frame.locator('[data-preview-width]')).toHaveValue('1440')
  const shot = async (name: string) => {
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) })
  }
  await frame.locator('[data-el-id="hero-title"]').first().waitFor()
  // the website opens with no side panel beside it (the template library opens on demand)
  await expect(frame.locator('[data-side-panel]')).toHaveCount(0)
  await shot('desktop-1440')

  // tablet: the page is 768 wide; the cards still sit side by side
  await switcher.locator('[data-width="tablet"]').click()
  await expect(frame.locator('[data-preview-width]')).toHaveValue('768')
  await expect(pageEl).toHaveCSS('width', '768px')
  const t1 = await box(frame, 'card-1').boundingBox()
  const t2 = await box(frame, 'card-2').boundingBox()
  expect(Math.abs(t1!.y - t2!.y)).toBeLessThan(2)
  await shot('tablet-768')

  // phone: one column, and the hero title takes its phone size
  await switcher.locator('[data-width="phone"]').click()
  await expect(pageEl).toHaveCSS('width', '390px')
  const p1 = await box(frame, 'card-1').boundingBox()
  const p2 = await box(frame, 'card-2').boundingBox()
  expect(p2!.y).toBeGreaterThan(p1!.y + p1!.height - 2)
  await expect(frame.locator('[data-preview-height]')).toHaveValue('844')
  await expect(frame.locator('[data-viewport-frame]')).toBeVisible()
  await shot('phone-390')

  // the links collapse into a menu below 1024: a burger that previews the open menu
  await frame.locator('[data-menu-button="links"]').click()
  await expect(frame.locator('[data-menu-panel="links"]')).toContainText('Visit')
  await shot('phone-390-menu')
  await frame.locator('[data-menu-button="links"]').click()
  await expect(frame.locator('[data-menu-panel="links"]')).toHaveCount(0)

  // the Layout popover at phone: hide the cards there
  await box(frame, 'cards').click({ position: { x: 4, y: 4 } })
  await frame.locator('[data-toolbar-layout]').click()
  await expect(frame.locator('[data-layout-breakpoint]')).toBeVisible()
  await shot('phone-390-layout-panel')
  await frame.getByRole('switch', { name: 'Hide on phone' }).click()
  await expect(box(frame, 'card-1')).toBeHidden()
  await expect(frame.getByRole('switch', { name: 'Hide on phone' })).toHaveAttribute(
    'aria-checked',
    'true',
  )

  // back at the design width the stored design is drawn unchanged
  await page.keyboard.press('Escape')
  await switcher.locator('[data-width="desktop"]').click()
  await expect(pageEl).toHaveCSS('width', '1440px')
  await expect(frame.getByRole('alert').filter({ hasText: 'Could not load template' })).toHaveCount(
    0,
  )
})

/** the zoom in whole percent, from the status bar's slider */
const zoomOf = async (frame: FrameLocator) =>
  Number(await frame.locator('[data-zoom-group] [role="slider"]').getAttribute('aria-valuenow'))

test('the width switch keeps the zoom and its size fields set the preview', async ({ page }) => {
  test.setTimeout(120_000)
  const frame = await openSite(page)
  const switcher = frame.locator('[data-width-switch]')
  const pageEl = frame.locator('.artboard-page-shell [data-artboard-page]').first()
  await frame.locator('[data-el-id="hero-title"]').first().waitFor()
  const zoom = await zoomOf(frame)
  for (const width of ['tablet', 'phone', 'laptop', 'desktop']) {
    await switcher.locator(`[data-width="${width}"]`).click()
    expect(await zoomOf(frame)).toBe(zoom)
  }
  // a typed width and height apply on Enter, clamped; Escape restores
  const w = switcher.getByRole('textbox', { name: 'Preview width' })
  const h = switcher.getByRole('textbox', { name: 'Preview height' })
  await w.fill('1000')
  await w.press('Enter')
  await expect(pageEl).toHaveCSS('width', '1000px')
  await h.fill('700')
  await h.press('Enter')
  await expect(frame.locator('[data-viewport-frame]')).toHaveCSS('height', '700px')
  await w.fill('100')
  await w.press('Enter')
  await expect(w).toHaveValue('320')
  await expect(pageEl).toHaveCSS('width', '320px')
  await w.fill('900')
  await w.press('Escape')
  await expect(w).toHaveValue('320')
  expect(await zoomOf(frame)).toBe(zoom)
})

test('the height handle sets and restores the viewport height', async ({ page }) => {
  test.setTimeout(120_000)
  const frame = await openSite(page)
  await frame.locator('[data-el-id="hero-title"]').first().waitFor()
  await frame.locator('[data-width-switch] [data-width="phone"]').click()
  // the whole screen in view, with room below it to drag: with no side panel open the
  // canvas is wide enough to show the phone near 100 %, its bottom edge under the pages bar
  await frame.locator('[data-zoom-group] button[aria-label="Fit viewport"]').click()
  const handle = frame.getByRole('slider', { name: 'Preview height' })
  const widthHandle = frame.getByRole('slider', { name: 'Preview width' })
  await expect(handle).toHaveAttribute('aria-valuenow', '844')
  // a short bar left of the frame, on the viewport's bottom edge, as thick as the width handle
  const fr = (await frame.locator('[data-viewport-frame]').boundingBox())!
  const hb = (await handle.boundingBox())!
  const wb = (await widthHandle.boundingBox())!
  expect(hb.x + hb.width).toBeLessThan(fr.x)
  expect(Math.abs(hb.y + hb.height / 2 - (fr.y + fr.height))).toBeLessThanOrEqual(3)
  expect(hb.width).toBeGreaterThan(hb.height)
  expect(Math.abs(hb.height - wb.width)).toBeLessThanOrEqual(1)
  await expect(handle).toHaveCSS(
    'background-color',
    await widthHandle.evaluate((el) => getComputedStyle(el).backgroundColor),
  )
  // a drag down makes the viewport taller
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2)
  await page.mouse.down()
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 + 40, { steps: 4 })
  await page.mouse.up()
  await expect
    .poll(async () => Number(await handle.getAttribute('aria-valuenow')))
    .toBeGreaterThan(844)
  // the keys step it; a double-click goes back to the design height
  await handle.focus()
  await page.keyboard.press('Home')
  await expect(handle).toHaveAttribute('aria-valuenow', '320')
  await page.keyboard.press('ArrowUp')
  await expect(handle).toHaveAttribute('aria-valuenow', '330')
  await handle.dblclick()
  await expect(handle).toHaveAttribute('aria-valuenow', '900')
  await expect(frame.locator('[data-preview-height]')).toHaveValue('900')
})

test('fit viewport fits the screen and fit width & height the whole page', async ({ page }) => {
  test.setTimeout(120_000)
  const frame = await openSite(page)
  await frame.locator('[data-el-id="hero-title"]').first().waitFor()
  await frame.locator('[data-width-switch] [data-width="tablet"]').click()
  const zoomGroup = frame.locator('[data-zoom-group]')
  const names = await zoomGroup
    .locator('button')
    .evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')))
  expect(names.slice(-3)).toEqual(['Fit width', 'Fit viewport', 'Fit width & height'])
  const view = async () => (await frame.locator('.artboard-viewport').boundingBox())!
  const viewport = async () => (await frame.locator('[data-viewport-frame]').boundingBox())!
  const sheet = async () =>
    (await frame.locator('.artboard-page-shell [data-artboard-page]').first().boundingBox())!
  /** the 768 × 1024 screen fits whole: the tight margin (19) on the limiting axis */
  const fitsScreen = async () => {
    const v = await view()
    const fit = (across: number, down: number) =>
      Math.min((v.width - across * 2) / 768, (v.height - down * 2) / 1024)
    const z = Math.max(fit(56, 19), fit(19, 56))
    // the frame's 2 px border lies outside its 768 px
    return Math.abs((await viewport()).width - 768 * z - 4) <= 3
  }
  await zoomGroup.getByRole('button', { name: 'Fit viewport', exact: true }).click()
  await expect.poll(fitsScreen).toBe(true)
  // Fit width & height: the whole long page, not the screen
  await zoomGroup.getByRole('button', { name: 'Fit width & height', exact: true }).click()
  await expect
    .poll(async () => {
      const [v, p] = [await view(), await sheet()]
      return p.y >= v.y + 17 && p.y + p.height <= v.y + v.height - 17
    })
    .toBe(true)
  // the same at the design width
  await frame.locator('[data-width-switch] [data-width="desktop"]').click()
  await zoomGroup.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await zoomGroup.getByRole('button', { name: 'Fit width & height', exact: true }).click()
  await expect
    .poll(async () => {
      const [v, p] = [await view(), await sheet()]
      return p.y >= v.y + 17 && p.y + p.height <= v.y + v.height - 17
    })
    .toBe(true)
  // Ctrl/⌘+Alt+2 fits the screen again
  await frame.locator('[data-width-switch] [data-width="tablet"]').click()
  await frame.locator('.artboard-viewport').click({ position: { x: 10, y: 10 } })
  await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+Alt+Digit2`)
  await expect.poll(fitsScreen).toBe(true)
})

test('an app offers its phone sizes and a tablet', async ({ page }) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Bakery app', width: 390, height: 844 })
  doc.kind = 'app'
  const bar = (
    id: string,
    label: string,
    pin: 'top' | 'bottom',
    more: Partial<GroupElement> = {},
  ) =>
    group(
      id,
      [
        rect(`${id}-bg`, pin === 'top' ? '#fdf1dc' : '#ffffff', {
          x: 0,
          y: 0,
          width: 390,
          height: 64,
          layout: { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } },
        }),
        text(`${id}-label`, label, pin === 'top' ? 22 : 15, { fontWeight: 600, width: 340 }),
      ],
      {
        width: 390,
        height: 64,
        autoLayout: al({ padding: { t: 20, r: 24, b: 20, l: 24 }, justify: 'center' }),
        layout: { width: 'fill', height: 'hug', pin },
        ...more,
      },
    )
  const list = group(
    'list',
    [1, 2, 3].map((n) =>
      text(`item-${n}`, ['Sourdough loaf', 'Rye bread', 'Almond croissant'][n - 1]!, 18, {
        layout: { width: 'fill' },
      }),
    ),
    {
      width: 390,
      autoLayout: al({ gap: 20, padding: { t: 24, r: 24, b: 24, l: 24 } }),
      layout: { width: 'fill', height: 'hug' },
    },
  )
  const screen: DocPage = {
    ...doc.pages[0]!,
    background: '#f6f4ef',
    autoLayout: al({}),
    elements: [
      bar('top', 'Today’s bread', 'top'),
      list,
      bar('tabs', 'Home · Order · Account', 'bottom'),
    ],
  }
  doc.pages[0] = relayoutPage(screen, 390, estimateTextHeight, { kind: 'app', viewportHeight: 844 })
  await dropFile(page, 'App.glad', gladBytes(doc), GLAD_MIME)
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  const buttons = frame.locator('[data-width-switch] button')
  await expect(buttons).toHaveCount(4)
  await frame.locator('[data-width-switch] [data-width="large"]').click()
  const pageEl = frame.locator('.artboard-page-shell [data-artboard-page]').first()
  await expect(pageEl).toHaveCSS('width', '430px')
  // the bottom bar sits at the bottom of the 932 px screen
  const tabs = await frame.locator('.artboard-page-shell [data-el-id="tabs"]').first().boundingBox()
  const shell = await pageEl.boundingBox()
  expect(tabs!.y + tabs!.height).toBeGreaterThan(shell!.y + shell!.height - 4)
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'app-430.png') })
  await frame.locator('[data-width-switch] [data-width="tablet"]').click()
  await expect(pageEl).toHaveCSS('width', '768px')
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'app-768.png') })
})
