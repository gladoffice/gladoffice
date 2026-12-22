// SPDX-License-Identifier: Apache-2.0
// Layout frames and drag to reorder (docs/spec/editors.md, Auto layout and breakpoints ›
// Drag to reorder, Layout frames): a card dragged within its row, a frame's background
// edited through the frame, Remove auto layout, and text typed into a frame.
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
const ground = (id: string, fill: string) =>
  rect(id, fill, { layout: { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } } })

const card = (n: number) =>
  group(
    `card-${n}`,
    [
      ground(`card-${n}-bg`, '#ffffff'),
      rect(`card-${n}-pic`, ['#f2b84b', '#4b8bf2', '#53c08a'][n - 1]!, {
        layout: { width: 'fill', height: 'fixed' },
      }),
      text(`card-${n}-title`, ['Fresh bread', 'Coffee bar', 'Cake orders'][n - 1]!, 28, {
        layout: { width: 'fill' },
      }),
    ],
    {
      width: 400,
      height: 300,
      autoLayout: al({ gap: 16, padding: { t: 24, r: 24, b: 24, l: 24 } }),
      layout: { width: 'fill', height: 'hug' },
    },
  )

function site() {
  const doc = createDocument({ name: 'Frames', width: 1440, height: 1200 })
  doc.kind = 'site'
  const hero = group(
    'hero',
    [
      ground('hero-bg', '#fdf1dc'),
      text('hero-title', 'Bread baked at dawn', 64, {
        fontWeight: 700,
        width: 900,
        layout: { width: 'fill' },
      }),
      text('hero-sub', 'Sourdough and rye from our oven.', 22, {
        width: 640,
        layout: { width: 'fill' },
      }),
    ],
    {
      autoLayout: al({ gap: 24, padding: { t: 100, r: 80, b: 100, l: 80 } }),
      layout: { width: 'fill', height: 'hug' },
    },
  )
  const cards = group('cards', [card(1), card(2), card(3)], {
    autoLayout: al({ direction: 'row', gap: 32, padding: { t: 80, r: 80, b: 80, l: 80 } }),
    layout: { width: 'fill', height: 'hug' },
    responsive: {
      phone: { autoLayout: { direction: 'column', padding: { t: 32, r: 20, b: 32, l: 20 } } },
    },
  })
  const footer = group('footer', [text('footer-text', '12 Mill Lane', 16, { width: 600 })], {
    autoLayout: al({ padding: { t: 40, r: 80, b: 40, l: 80 } }),
    layout: { width: 'fill', height: 'hug' },
  })
  const page: DocPage = {
    ...doc.pages[0]!,
    background: '#f6f4ef',
    autoLayout: al({}),
    elements: [hero, cards, footer],
  }
  // grounds cover their group: laid out once, sized to their group, laid out again
  const laid = relayoutPage(page, 1440, estimateTextHeight)
  const fit = (els: CanvasElement[]): CanvasElement[] =>
    els.map((el) => {
      if (el.type !== 'group') return el
      const children = fit(el.children).map((c) =>
        c.layout?.absolute ? { ...c, x: 0, y: 0, width: el.width, height: el.height } : c,
      )
      return { ...el, children }
    })
  doc.pages[0] = relayoutPage({ ...laid, elements: fit(laid.elements) }, 1440, estimateTextHeight)
  return doc
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function openSite(page: Page): Promise<FrameLocator> {
  await dropFile(page, 'Frames.glad', gladBytes(site()), GLAD_MIME)
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  await frame.locator('[data-el-id="hero-title"]').first().waitFor()
  return frame
}

const el = (frame: FrameLocator, id: string) =>
  frame.locator(`.artboard-page-shell [data-el-id="${id}"]`).first()
const rectOf = async (frame: FrameLocator, id: string) => (await el(frame, id).boundingBox())!

test('dragging a card to the first place in a row shows the insertion line and reorders', async ({
  page,
}) => {
  test.setTimeout(120_000)
  const frame = await openSite(page)
  const c1 = await rectOf(frame, 'card-1')
  const c3 = await rectOf(frame, 'card-3')
  // into the row: a double-click enters it, a click selects the third card
  await page.mouse.dblclick(c1.x + 40, c1.y + c1.height - 20)
  await page.mouse.click(c3.x + 40, c3.y + c3.height - 20)
  await expect(frame.locator('[data-selection-kind]')).toHaveText('Layout frame')

  await page.mouse.move(c3.x + 40, c3.y + c3.height - 20)
  await page.mouse.down()
  await page.mouse.move(c3.x - 100, c3.y + 40, { steps: 6 })
  await page.mouse.move(c1.x + 20, c1.y + c1.height / 2, { steps: 12 })
  const line = frame.locator('[data-flow-insert]')
  await expect(line).toBeVisible()
  // a vertical line just left of the first card, as tall as the row's line
  const l = (await line.boundingBox())!
  expect(l.width).toBeLessThan(4)
  expect(l.height).toBeGreaterThan(c1.height - 4)
  expect(l.x).toBeLessThan(c1.x)
  await page.mouse.up()
  await expect(line).toHaveCount(0)

  // the third card is first now, and one undo puts it back
  await expect.poll(async () => (await rectOf(frame, 'card-3')).x).toBeLessThan(c1.x + 2)
  const n1 = await rectOf(frame, 'card-1')
  expect(n1.x).toBeGreaterThan(c1.x + 100)
  await page.keyboard.press('Control+z')
  await expect
    .poll(async () => Math.round((await rectOf(frame, 'card-3')).x))
    .toBe(Math.round(c3.x))
})

test("a layout frame's background is edited through the frame", async ({ page }) => {
  test.setTimeout(120_000)
  const frame = await openSite(page)
  const hero = await rectOf(frame, 'hero')
  await page.mouse.click(hero.x + 20, hero.y + 20)
  await expect(frame.locator('[data-selection-kind]')).toHaveText('Layout frame')
  const background = frame.locator('[data-frame-background]')
  await expect(background).toBeVisible()
  const bg = el(frame, 'hero-bg')
  const before = await bg.innerHTML()
  const radius = background.locator('input').first()
  await radius.fill('32')
  await radius.press('Enter')
  // the ground is drawn with round corners now; the frame is still selected
  await expect.poll(async () => (await bg.innerHTML()) !== before).toBe(true)
  await expect(frame.locator('[data-selection-kind]')).toHaveText('Layout frame')
  await expect(radius).toHaveValue('32')
  // one undo step; the focus is still in the field, where macOS undoes with ⌘Z only
  await page.keyboard.press('ControlOrMeta+z')
  await expect(radius).toHaveValue('0')
})

test('remove auto layout keeps every child in place', async ({ page }) => {
  test.setTimeout(120_000)
  const frame = await openSite(page)
  const ids = ['card-1', 'card-2', 'card-3', 'card-2-title']
  const before = await Promise.all(ids.map((id) => rectOf(frame, id)))
  const cards = await rectOf(frame, 'cards')
  await page.mouse.click(cards.x + 10, cards.y + 10)
  await expect(frame.locator('[data-selection-kind]')).toHaveText('Layout frame')
  await expect(frame.locator('[data-ungroup]')).toContainText('keeps positions')
  await frame.locator('[data-remove-auto-layout]').click()
  await expect(frame.locator('[data-selection-kind]')).toHaveText('Group')
  const after = await Promise.all(ids.map((id) => rectOf(frame, id)))
  after.forEach((b, i) => {
    expect(Math.abs(b.x - before[i]!.x)).toBeLessThan(1)
    expect(Math.abs(b.y - before[i]!.y)).toBeLessThan(1)
    expect(Math.abs(b.width - before[i]!.width)).toBeLessThan(1)
  })
  await expect(frame.locator('[data-add-auto-layout]')).toBeVisible()
})

test('editing text in a layout frame grows the frame as you type', async ({ page }) => {
  test.setTimeout(120_000)
  const frame = await openSite(page)
  // page px, whatever the zoom (the canvas fits a taller page again): the hero's height and
  // where the cards start below it
  const pagePx = async () => {
    const hero = await rectOf(frame, 'hero')
    const cards = await rectOf(frame, 'cards')
    const k = 1440 / hero.width
    return { height: hero.height * k, gap: (cards.y - hero.y) * k }
  }
  const before = await pagePx()
  const sub = await rectOf(frame, 'hero-sub')
  // enter the hero, then edit its subtitle in place
  await page.mouse.dblclick(sub.x + 20, sub.y + sub.height / 2)
  await page.mouse.dblclick(sub.x + 20, sub.y + sub.height / 2)
  await expect(frame.locator('[contenteditable="true"]').first()).toBeVisible()
  await page.keyboard.press('Control+End')
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Enter')
    await page.keyboard.type('Another line')
  }
  // while still typing: the frame hugs its three new lines and the next section moves down
  await expect.poll(async () => (await pagePx()).height).toBeGreaterThan(before.height + 70)
  await expect.poll(async () => (await pagePx()).gap).toBeGreaterThan(before.gap + 70)
  await expect(frame.locator('[contenteditable="true"]').first()).toContainText('Another line')
  await expect(frame.locator('[contenteditable="true"]').first()).toBeVisible()
})
