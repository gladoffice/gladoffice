// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { dropFile, editor, fallbackFileApis, feature3d, featureSvgAndVideo } from './helpers'
import { tabKey } from './helpers/keyboard'
import { listHomeCards } from '../../apps/web/src/home-layout'
import { balancedColumns } from '../../apps/web/src/home-rows'

// the cards and counts below have SVG and Video in them; feature-off.spec.ts checks a build
// without (architecture.md, Feature switches)
test.skip(!featureSvgAndVideo, 'SVG or Video is off')

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  // the cards are there and in their fonts before a test lists or measures them
  await expect(page.locator('.create-card').first()).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
})

const hiddenKey = 'gladoffice.home.layout'
/** the build's create cards: the 3D card only with 3D on (scene3d.md, Feature switch) */
const homeCards = listHomeCards(feature3d)
const without3d = (ids: string[]) => (feature3d ? ids : ids.filter((id) => id !== 'scene3d'))

test('hidden Home items open and restore from one persistent dropdown', async ({
  page,
  browserName,
}) => {
  // about thirty hovers and clicks; WebKit (WPE) takes 4-7 s for each hide, alone too, and
  // ran out of the 180 s three times on 2026-11-22 while still restoring
  test.slow(browserName === 'webkit', 'WebKit lays the Home grid out again slowly')
  const menu = page.locator('#home-hidden-items')
  const trigger = page.getByRole('button', { name: /^Hidden \(/ })
  await expect(trigger).toHaveCount(0)
  for (const id of homeCards) {
    const slot = page.locator(`.create-card.${id}`).locator('../..')
    // WebKit keeps the old :hover after the grid reflows until the pointer moves
    await page.mouse.move(1, 1)
    await slot.hover()
    await slot.getByRole('button', { name: /^Hide / }).click()
    await expect(slot).toHaveCount(0)
  }
  await page.locator('#install-hint-dismiss').click()
  await expect(page.locator('#install-hint')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.create-card')).toHaveCount(0)
  await trigger.hover()
  // every create card and the install hint
  await expect(menu.getByRole('group')).toHaveCount(homeCards.length + 1)
  const code = menu.getByRole('group', { name: 'Code & Text', exact: true })
  await code.getByRole('button', { name: 'Open', exact: true }).click()
  await editor(page, 'code')
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await trigger.hover()
  await menu
    .getByRole('group', { name: 'Install GladOffice', exact: true })
    .getByRole('button', { name: 'Open', exact: true })
    .click()
  const guide = page.getByRole('dialog', { name: 'Download & storage' })
  await expect(guide).toBeVisible()
  await guide.getByRole('button', { name: 'Close', exact: true }).click()
  await trigger.hover()
  let remaining = await menu.getByRole('group').count()
  const restoreAll = menu.getByRole('button', { name: 'Restore all', exact: true })
  while (remaining > 2) {
    await menu
      .getByRole('group')
      .first()
      .getByRole('button', { name: 'Restore', exact: true })
      .click()
    await expect(menu.getByRole('group')).toHaveCount(--remaining)
  }
  // two or more listed: Restore all returns them together
  await restoreAll.click()
  await expect(trigger).toHaveCount(0)
  await expect(page.locator('.create-card')).toHaveCount(homeCards.length)
  await expect(page.locator('#install-hint')).toBeVisible()
})

test('Home sections reorder by keyboard and retain their order after reload', async ({ page }) => {
  const sections = page.locator('[data-home-section]')
  await expect(page.locator('.templates-section [data-strip-row]')).toBeVisible()
  await expect(page.locator('[data-home-section] [draggable="true"]')).toHaveCount(0)
  const order = () =>
    sections.evaluateAll((all) => all.map((section) => section.getAttribute('data-home-section')))
  await expect.poll(order).toEqual(['templates', 'music', 'recent'])
  // Recent files moves one place per press, past Music, then Templates
  await page.getByRole('button', { name: 'Move Recent files up' }).focus()
  await page.keyboard.press('Enter')
  await expect.poll(order).toEqual(['templates', 'recent', 'music'])
  await page.keyboard.press('Enter')
  await expect.poll(order).toEqual(['recent', 'templates', 'music'])
  await page.reload()
  await expect.poll(order).toEqual(['recent', 'templates', 'music'])
  const down = page.getByRole('button', { name: 'Move Recent files down' })
  await down.focus()
  await page.keyboard.press('Enter')
  await expect.poll(order).toEqual(['templates', 'recent', 'music'])
  await page.getByRole('button', { name: 'Hide Templates', exact: true }).click()
  await page.getByRole('button', { name: 'Hide Recent files', exact: true }).click()
  // a hide is saved after its motion starts: reload only once both are in the Hidden menu
  await expect(page.getByRole('button', { name: /^Hidden \(2\)/ })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Recent files' })).toHaveCount(0)
  await page.getByRole('button', { name: /^Hidden \(/ }).hover()
  const menu = page.locator('#home-hidden-items')
  // Recent files has nothing to open; Templates opens the gallery, its section stays hidden
  await expect(
    menu
      .getByRole('group', { name: 'Recent files', exact: true })
      .getByText('Open', { exact: true }),
  ).toHaveCount(0)
  await menu
    .getByRole('group', { name: 'Templates', exact: true })
    .getByRole('link', { name: 'Open', exact: true })
    .click()
  await expect(page.locator('#template-gallery')).toBeVisible()
  await expect(page).toHaveURL(/#\/templates$/)
  await page.keyboard.press('Escape')
  await expect(page.locator('#template-gallery')).toBeHidden()
  await expect(page.locator('.templates-section')).toBeHidden()
  expect(
    await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).hidden, hiddenKey),
  ).toContain('templates')
  await page.getByRole('button', { name: /^Hidden \(/ }).hover()
  await menu
    .getByRole('group', { name: 'Recent files', exact: true })
    .getByRole('button', { name: 'Restore', exact: true })
    .click()
  await expect(page.getByRole('heading', { name: 'Recent files' })).toBeVisible()
})

test('Home hiding works by keyboard and touch', async ({ page, browser }) => {
  const hide = page.getByRole('button', { name: 'Hide Document', exact: true })
  await hide.focus()
  await expect(hide).toBeVisible()
  await page.keyboard.press('Enter')
  const trigger = page.getByRole('button', { name: /^Hidden \(/ })
  await trigger.focus()
  await expect(page.locator('#home-hidden-items')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('#home-hidden-items')).toBeVisible()
  await page.keyboard.press(tabKey(page))
  await page.keyboard.press(tabKey(page))
  await expect(page.getByRole('button', { name: 'Restore', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('#home-hidden-items')).toBeHidden()
  await expect(trigger).toBeFocused()
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  })
  const phone = await context.newPage()
  await phone.goto(page.url())
  await expect(phone.getByRole('button', { name: 'Hide Document', exact: true })).toHaveCSS(
    'opacity',
    '1',
  )
  await phone.getByRole('button', { name: 'Hide Document', exact: true }).tap()
  await phone.getByRole('button', { name: /^Hidden \(/ }).tap()
  await expect(phone.locator('#home-hidden-items')).toBeVisible()
  await phone.getByRole('button', { name: 'Restore', exact: true }).tap()
  await expect(phone.locator('.create-card.docs')).toBeVisible()
  await context.close()
})

test('Home keeps file picking and whole-page drops without the old drop box', async ({ page }) => {
  test.slow()
  await expect(page.locator('.drop-hint')).toHaveCount(0)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^Open or drop a file/ }).click()
  await (
    await chooser
  ).setFiles({
    name: 'picked.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('picked from Home'),
  })
  await expect((await editor(page, 'code')).locator('.cm-content')).toContainText(
    'picked from Home',
  )
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await dropFile(page, 'dropped.txt', Buffer.from('dropped anywhere on Home'), 'text/plain')
  await expect((await editor(page, 'code')).locator('.cm-content')).toContainText(
    'dropped anywhere on Home',
  )
})

test('Home card hover keeps a stable bottom edge and respects reduced motion', async ({ page }) => {
  const slot = page.locator('.create-slot').first()
  const card = slot.locator('.create-surface')
  const shadow = await slot
    .locator('.create-card')
    .evaluate((element) => getComputedStyle(element).boxShadow)
  const before = await slot.boundingBox()
  await page.mouse.move(before!.x + before!.width / 2, before!.y + before!.height - 1)
  await expect(card).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, -3)')
  expect(await slot.boundingBox()).toEqual(before)
  await page.waitForTimeout(450)
  await expect(card).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, -3)')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(card).toHaveCSS('transform', 'none')
  await expect(slot.locator('.create-card')).not.toHaveCSS('box-shadow', shadow)
})

test('Home card hover stays stable at format bubble bottom edges for two seconds', async ({
  page,
}) => {
  await page.evaluate(() => document.fonts.ready)
  const slot = page.locator('.create-slot').first()
  for (const bubble of await slot.locator('.card-formats').all()) {
    await page.mouse.move(1, 1)
    await expect(slot.locator('.create-surface')).toHaveCSS('transform', 'none')
    const bounds = (await bubble.boundingBox())!
    const before = (await slot.boundingBox())!
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height - 1)
    // lifted first: headless WebKit advances the lift's transition only when it paints
    await expect(slot.locator('.create-surface')).toHaveCSS(
      'transform',
      'matrix(1, 0, 0, 1, 0, -3)',
    )
    const samples = await slot.evaluate(async (element) => {
      const surface = element.querySelector('.create-surface')!
      const started = performance.now()
      const values: { at: number; hovered: boolean; lift: number }[] = []
      await new Promise<void>((resolve) => {
        const sample = () => {
          const elapsed = performance.now() - started
          values.push({
            at: Math.round(elapsed),
            hovered: element.matches(':hover'),
            lift: new DOMMatrixReadOnly(getComputedStyle(surface).transform).m42,
          })
          if (elapsed < 2000) setTimeout(sample, 16)
          else resolve()
        }
        setTimeout(sample, 16)
      })
      return values
    })
    // a timer, not requestAnimationFrame: headless WebKit runs frames rarely and may slow
    // timers to about ten a second when nothing repaints
    expect(samples.length).toBeGreaterThanOrEqual(10)
    expect(samples.filter(({ hovered, lift }) => !hovered || lift !== -3)).toEqual([])
    expect(before.y + before.height).toBeGreaterThanOrEqual(bounds.y + bounds.height)
    expect(await slot.boundingBox()).toEqual(before)
  }
})

test('Home format bubbles share their hovered card border colour', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    await page.evaluate(
      (value) => document.documentElement.setAttribute('data-theme', value),
      theme,
    )
    for (const slot of await page.locator('.create-slot').all()) {
      await page.mouse.move(1, 1)
      const card = slot.locator('.create-card')
      const normal = await card.evaluate((element) => getComputedStyle(element).borderTopColor)
      await card.hover()
      await card.evaluate((element) =>
        Promise.all(element.getAnimations().map((animation) => animation.finished)),
      )
      await expect(card).not.toHaveCSS('border-top-color', normal)
      const colour = await card.evaluate((element) => getComputedStyle(element).borderTopColor)
      for (const bubble of await slot.locator('.card-formats').all())
        await expect(bubble).toHaveCSS('border-top-color', colour)
    }
  }
})

async function crossMenuGap(page: Page, button: Locator, menu: Locator): Promise<void> {
  await button.hover()
  await expect(menu).toBeVisible()
  // Finish the card's lift before measuring the gap, then use real pointer movement.
  await button.evaluate((element) =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter(({ effect }) => (effect as KeyframeEffect).target?.contains(element))
        .map((animation) => animation.finished),
    ),
  )
  const start = (await button.boundingBox())!
  const end = (await menu.boundingBox())!
  expect(end.y - start.y - start.height).toBeGreaterThanOrEqual(0)
  expect(end.y - start.y - start.height).toBeLessThanOrEqual(8)
  expect(end.x).toBeGreaterThanOrEqual(0)
  expect(end.x + end.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  const from = { x: start.x + start.width / 2, y: start.y + start.height - 1 }
  const to = { x: end.x + 24, y: end.y + 24 }
  await page.mouse.move(from.x, from.y)
  for (let step = 1; step <= 8; step++) {
    await page.mouse.move(
      from.x + ((to.x - from.x) * step) / 8,
      from.y + ((to.y - from.y) * step) / 8,
    )
    await page.waitForTimeout(35)
    expect(await menu.isVisible()).toBe(true)
  }
  await page.waitForTimeout(300)
  await expect(menu).toBeVisible()
  await page.mouse.move(1, 1)
  await expect(menu).toBeHidden()
}

test('Home hover menus stay beside their buttons during diagonal pointer travel', async ({
  page,
}) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.getByRole('button', { name: 'Hide Document', exact: true }).click()
    // Pointer opening must work independently of focus opening.
    await page.getByRole('button', { name: /^Open or drop a file/ }).focus()
    await crossMenuGap(
      page,
      page.getByRole('button', { name: /^Hidden \(/ }),
      page.locator('#home-hidden-items'),
    )
    await page.getByRole('button', { name: /^Hidden \(/ }).hover()
    await page.getByRole('button', { name: 'Restore', exact: true }).click()
  }
})

test('Home starts without a page error, its stylesheets still loading or not', async ({
  browser,
}, testInfo) => {
  // a fresh page: the first load's lazy stylesheets are still loading as Home's observers
  // first report (WebKit then lays out only when a callback reads the layout)
  const page = await browser.newPage({ baseURL: testInfo.project.use.baseURL })
  const errors: string[] = []
  try {
    page.on('pageerror', (e) => errors.push(e.message))
    await fallbackFileApis(page)
    await page.goto('/')
    await expect(page.locator('.create-card').first()).toBeVisible()
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))))
  } finally {
    await page.close()
  }
  expect(errors).toEqual([])
})

test('Home card text never uses automatic hyphenation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const text of await page.locator('.card-title, .card-description').all())
    await expect(text).toHaveCSS('hyphens', 'manual')
})

test('Home Open quickly closes its folder then slowly opens once on hover and focus without motion when reduced', async ({
  page,
}) => {
  const button = page.getByRole('button', { name: /^Open or drop a file/ })
  const flap = button.locator('.folder-front')
  await flap.evaluate((element) => {
    // every play starts paused: on a slow machine 0.64 s are over before a handler could pause it
    ;(element as SVGElement).style.animationPlayState = 'paused'
    element.addEventListener('animationstart', () =>
      element.setAttribute('data-plays', String(Number(element.getAttribute('data-plays')) + 1)),
    )
  })
  const shape = (time?: number) =>
    flap.evaluate((element, time) => {
      if (time !== undefined) element.getAnimations()[0].currentTime = time
      const path = element as SVGGraphicsElement
      const { x, y, height } = path.getBBox()
      const transform = path
        .ownerSVGElement!.getScreenCTM()!
        .inverse()
        .multiply(path.getScreenCTM()!)
      const top = new DOMPoint(x, y).matrixTransform(transform)
      const bottom = new DOMPoint(x, y + height).matrixTransform(transform)
      return { tilt: (top.x - bottom.x) / height, height: bottom.y - top.y }
    }, time)
  const open = await shape()
  expect(open.tilt).toBeGreaterThan(0.25)
  const checkSequence = async () => {
    await expect(flap).toHaveCSS('animation-duration', '0.64s')
    await expect(flap).toHaveCSS('animation-iteration-count', '1')
    // Firefox lands within 1 % of the resting tilt at the keyframes' ends
    expect((await shape(0)).tilt).toBeCloseTo(open.tilt, 2)
    const closing = await shape(60)
    const closed = await shape(120)
    expect(Math.abs(closed.tilt)).toBeLessThan(0.01)
    expect(closed.height).toBeGreaterThan(open.height * 1.2)
    expect(closing.tilt).toBeGreaterThan(closed.tilt)
    expect(closing.tilt).toBeLessThan(open.tilt)
    const opening = await shape(240)
    const later = await shape(400)
    expect(opening.tilt).toBeGreaterThan(closed.tilt + 0.05)
    expect(opening.tilt).toBeLessThan(open.tilt - 0.05)
    expect(later.tilt).toBeGreaterThan(opening.tilt)
    expect(later.tilt).toBeLessThan(open.tilt)
    // Ease-out covers more distance in the first half of the slow opening.
    expect((await shape(380)).tilt).toBeGreaterThan(open.tilt * 0.6)
    expect((await shape(640)).tilt).toBeCloseTo(open.tilt, 2)
    await flap.evaluate((element) =>
      element.getAnimations().forEach((animation) => animation.finish()),
    )
  }
  const initial = await button.evaluate((element) => getComputedStyle(element).backgroundColor)
  await button.hover()
  await checkSequence()
  await expect(button).not.toHaveCSS('background-color', initial)
  expect(
    await button.evaluate((element) => {
      const style = getComputedStyle(element)
      return {
        property: style.transitionProperty,
        duration: style.transitionDuration.split(',').map((value) => parseFloat(value)),
      }
    }),
  ).toEqual({ property: 'background-color, border-color', duration: [0.18, 0.18] })
  await expect(flap).toHaveAttribute('data-plays', '1')
  expect(await flap.evaluate((element) => element.getAnimations().length)).toBe(0)
  await page.mouse.move(1, 1)
  // the hover is over before focus comes: WebKit may otherwise apply both in one style pass,
  // see the same animation name and keep the finished animation instead of starting one
  await expect(button).toHaveCSS('background-color', initial)
  // keyboard focus from the next control: WebKit restarts Tab at the top after blur()
  await page.locator('.create-card.docs').focus()
  await page.keyboard.press(tabKey(page, true))
  await expect(button).toBeFocused()
  await checkSequence()
  await expect(button).not.toHaveCSS('background-color', initial)
  await expect(flap).toHaveAttribute('data-plays', '2')
  await button.evaluate((element) => element.blur())
  await expect(button).toHaveCSS('background-color', initial)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await button.hover()
  await expect(flap).toHaveCSS('animation-name', 'none')
  expect(await shape()).toEqual(open)
  await expect(button).not.toHaveCSS('background-color', initial)
  await expect(flap).toHaveAttribute('data-plays', '2')
})

test('Home recent search filters as typed with a plain inset magnifier', async ({ page }) => {
  test.slow()
  for (const name of ['budget.txt', 'meeting.txt']) {
    await dropFile(page, name, Buffer.from(name), 'text/plain')
    await editor(page, 'code')
    await page.getByRole('button', { name: 'GladOffice home' }).click()
  }
  const input = page.locator('#recent-search')
  await input.fill('budget')
  await expect(page.locator('.recent-file-name')).toHaveText(['budget.txt'])
  const field = input.locator('..')
  const template = page.locator('.template-search .search-field')
  await expect(field).toHaveCSS('border-bottom-width', '1px')
  const border = await template.evaluate((element) => getComputedStyle(element).borderBottomColor)
  await input.blur()
  await expect(field).toHaveCSS('border-bottom-color', border)
  await expect(field.locator('button')).toHaveCount(0)
  const bounds = (await field.boundingBox())!
  const magnifier = (await field.locator('[data-icon="search"]').boundingBox())!
  expect(magnifier.x).toBeGreaterThan(bounds.x + bounds.width / 2)
  expect(magnifier.x + magnifier.width).toBeLessThanOrEqual(bounds.x + bounds.width)
  await input.fill('missing')
  await expect(page.locator('.recent-file-name')).toHaveCount(0)
  await input.clear()
  await expect(page.locator('.recent-file-name')).toHaveText(['meeting.txt', 'budget.txt'])
})

test('Home cards reorder by keyboard and retain hidden positions after reload', async ({
  page,
}) => {
  const cards = page.locator('.create-card')
  const order = () =>
    cards.evaluateAll((elements) => elements.map((element) => element.getAttribute('data-kind')))
  await expect(page.getByRole('button', { name: 'Move Document left' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Move Batch convert right' })).toHaveCount(0)
  const move = page.getByRole('button', { name: 'Move Code & Text left' })
  await expect(move).toHaveCSS('opacity', '0')
  await page.locator('.create-card.code').hover()
  await expect(move).toHaveCSS('opacity', '1')
  await expect(move).toHaveCSS('cursor', 'pointer')
  await expect(move).toHaveAttribute('title', 'Move Code & Text left')
  await page.mouse.move(1, 1)
  await expect(move).toHaveCSS('opacity', '0')
  await move.focus()
  await expect(move).toHaveCSS('opacity', '1')
  await page.keyboard.press('Enter')
  await expect(move).toBeFocused()
  await page.getByRole('button', { name: 'Hide Code & Text' }).click()
  await page.locator('.create-card.music').hover()
  await page.getByRole('button', { name: 'Move Music & Scores left' }).click()
  await page.reload()
  await expect
    .poll(order)
    .toEqual(
      without3d([
        'docs',
        'sheets',
        'slides',
        'design',
        'web',
        'movie',
        'pdf',
        'image',
        'music',
        'svg',
        'audio',
        'subtitles',
        'scene3d',
        'viewers',
        'convert',
      ]),
    )
  await page.getByRole('button', { name: 'Hidden (1)' }).hover()
  await page.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect
    .poll(order)
    .toEqual(
      without3d([
        'docs',
        'sheets',
        'slides',
        'design',
        'web',
        'movie',
        'pdf',
        'image',
        'code',
        'music',
        'svg',
        'audio',
        'subtitles',
        'scene3d',
        'viewers',
        'convert',
      ]),
    )
  const left = page.getByRole('button', { name: 'Move Spreadsheet left' })
  await left.focus()
  await page.keyboard.press('Enter')
  await expect(left).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Move Spreadsheet right' })).toBeFocused()
  expect((await order())[0]).toBe('sheets')
})

test('Home card move controls work on touch and mirror in RTL', async ({ page, browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  })
  const phone = await context.newPage()
  await phone.goto(page.url())
  const move = phone.getByRole('button', { name: 'Move Document right' })
  await expect(move).toHaveCSS('opacity', '1')
  await move.tap()
  await expect(phone.locator('.create-card').first()).toHaveAttribute('data-kind', 'sheets')
  await phone.reload()
  await expect(phone.locator('.create-card').first()).toHaveAttribute('data-kind', 'sheets')
  await context.close()
  await page.evaluate(() => localStorage.setItem('gladoffice.ui.language', 'ar'))
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  const arrow = page.locator('.create-slot').first().locator('.card-move-right svg')
  await expect(arrow).toHaveCSS('transform', 'matrix(-1, 0, 0, 1, 0, 0)')
  await expect(arrow).toHaveAttribute('aria-hidden', 'true')
  await page.locator('.create-slot').first().hover()
  await page.locator('.create-slot').first().locator('.card-move-right').click()
  await expect(page.locator('.create-card').first()).toHaveAttribute('data-kind', 'sheets')
})

test('Home hidden items use a visible labelled pill in both themes', async ({ page }) => {
  await page.getByRole('button', { name: 'Hide Document' }).focus()
  await page.keyboard.press('Enter')
  const trigger = page.getByRole('button', { name: 'Hidden (1)', exact: true })
  await expect(trigger).toHaveText('Hidden (1)')
  await expect(trigger).toHaveCSS('cursor', 'pointer')
  for (const theme of ['light', 'dark']) {
    await page.evaluate(
      (value) => document.documentElement.setAttribute('data-theme', value),
      theme,
    )
    await expect(trigger).toHaveCSS('border-top-width', '1px')
    const colours = await trigger.evaluate((element) => {
      const style = getComputedStyle(element)
      const surface = document.createElement('span')
      surface.style.backgroundColor = 'var(--surface)'
      element.append(surface)
      const background = getComputedStyle(surface).backgroundColor
      surface.remove()
      return { fill: style.backgroundColor, background }
    })
    await expect(trigger).toHaveCSS('background-color', colours.background)
    expect((await trigger.boundingBox())!.width).toBeGreaterThan(90)
    await trigger.hover()
    await expect(page.getByRole('group', { name: 'Document', exact: true })).toBeVisible()
    await page.mouse.move(1, 1)
    await trigger.blur()
  }
})

test('Home descriptions use the full card content width below the title row', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const slot of await page.locator('.create-slot').all()) {
      const card = slot.locator('.create-card')
      const description = (await slot.locator('.card-description').boundingBox())!
      const heading = (await card.locator('.card-heading').boundingBox())!
      const bounds = (await card.boundingBox())!
      const padding = await card.evaluate((element) =>
        parseFloat(getComputedStyle(element).paddingLeft),
      )
      expect(description.x).toBeCloseTo(bounds.x + padding + 1, 0)
      expect(description.width).toBeCloseTo(bounds.width - padding * 2 - 2, 0)
      expect(description.y).toBeGreaterThanOrEqual(heading.y + heading.height)
      // drawn over its room, also in a card a taller one in its row stretches
      const room = (await card.locator('.card-description-room').boundingBox())!
      expect(description.y).toBeCloseTo(room.y, 0)
      expect(description.height).toBeCloseTo(room.height, 0)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
  }
})

test('Home See all uses a decorative SVG arrow that mirrors in RTL', async ({ page }) => {
  const link = page.locator('.templates-section').getByRole('link', { name: /^See all / })
  await expect(link).toBeVisible()
  await expect(link).not.toContainText('→')
  const arrow = link.locator('svg')
  await expect(arrow).toHaveAttribute('aria-hidden', 'true')
  await expect(arrow).toHaveAttribute('stroke-width', '1.6')
  await expect(arrow).toHaveCSS('transform', 'none')
  await link.click()
  await expect(page.locator('#template-gallery')).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.evaluate(() => localStorage.setItem('gladoffice.ui.language', 'ar'))
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('.templates-section [data-see-all] svg')).toHaveCSS('scale', '-1 1')
})

test('Home scrolls only in its panel and ends with the footer', async ({ page }) => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await expect(page.locator('#home-panel .site-footer')).toBeVisible()
    const m = await page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>('#home-panel')!
      panel.scrollTo({ top: panel.scrollHeight })
      const footer = panel.querySelector<HTMLElement>('.site-footer')!
      const visible = [...panel.children].filter((el) => el.getClientRects().length > 0)
      return {
        doc: document.documentElement.scrollHeight,
        inner: window.innerHeight,
        last: visible.at(-1) === footer,
        gap:
          panel.getBoundingClientRect().bottom -
          footer.getBoundingClientRect().bottom -
          parseFloat(getComputedStyle(panel).paddingBottom),
      }
    })
    expect(m.doc).toBeLessThanOrEqual(m.inner)
    expect(m.last).toBe(true)
    expect(Math.abs(m.gap)).toBeLessThanOrEqual(1)
  }
})

/** cards per visual row, top to bottom */
const createRows = (page: Page) =>
  page.locator('.create-slot').evaluateAll((slots) => {
    const rows = new Map<number, number>()
    for (const slot of slots) {
      const top = Math.round(slot.getBoundingClientRect().top)
      rows.set(top, (rows.get(top) ?? 0) + 1)
    }
    return [...rows.entries()].sort(([a], [b]) => a - b).map(([, count]) => count)
  })

test('Home create cards wrap into two balanced rows of up to seven (6 + 5 for eleven), never a lonely card', async ({
  page,
}) => {
  // rows for 14, 11, 9 and 7 shown cards at desktop (room 7), laptop (6), 1100 px and
  // tablet (4) and phone (1) widths: at most seven a row (docs/spec/shell.md, Balanced
  // create rows)
  const widths = [1920, 1366, 1100, 900, 390]
  // with 3D off there is no 3D card to hide, and the case of fourteen goes
  const hide = (ids: string[]) => (feature3d ? ids : ids.filter((id) => id !== 'scene3d'))
  const expected: [string[], number[][]][] = [
    ...(feature3d
      ? [
          [
            ['subtitles', 'convert'],
            [[7, 7], [5, 5, 4], [4, 4, 3, 3], [4, 4, 3, 3], Array(14).fill(1)],
          ] as [string[], number[][]],
        ]
      : []),
    [
      ['subtitles', 'scene3d', 'movie', 'viewers', 'convert'],
      [[6, 5], [6, 5], [4, 4, 3], [4, 4, 3], Array(11).fill(1)],
    ],
    [
      ['svg', 'audio', 'subtitles', 'scene3d', 'movie', 'viewers', 'convert'],
      [[5, 4], [5, 4], [3, 3, 3], [3, 3, 3], Array(9).fill(1)],
    ],
    [
      ['music', 'image', 'svg', 'audio', 'subtitles', 'scene3d', 'movie', 'viewers', 'convert'],
      [[7], [4, 3], [4, 3], [4, 3], Array(7).fill(1)],
    ],
  ]
  for (const [cards, rowsByWidth] of expected) {
    const hidden = hide(cards)
    await page.evaluate(
      ([key, hidden, cards]) =>
        localStorage.setItem(
          key,
          JSON.stringify({
            version: 1,
            hidden,
            sections: ['templates', 'music', 'recent'],
            cards,
          }),
        ),
      [hiddenKey, hidden, homeCards] as const,
    )
    await page.reload()
    const shown = homeCards.length - hidden.length
    await expect(page.locator('.create-slot')).toHaveCount(shown)
    for (const [index, width] of widths.entries()) {
      await page.setViewportSize({ width, height: 900 })
      const label = `${shown} cards at ${width} px`
      await expect.poll(() => createRows(page), { message: label }).toEqual(rowsByWidth[index])
      // the rule itself, for the room m at this width
      const { room, columns } = await page.locator('.create-grid').evaluate((grid) => {
        const gap = parseFloat(getComputedStyle(grid).columnGap)
        const slots = [...grid.querySelectorAll('.create-slot')]
        const first = Math.round(slots[0]!.getBoundingClientRect().top)
        return {
          room: Math.max(1, Math.floor((grid.clientWidth + gap) / (199 + gap))),
          columns: slots.filter((slot) => Math.round(slot.getBoundingClientRect().top) === first)
            .length,
        }
      })
      expect(columns, label).toBe(balancedColumns(shown, room))
    }
  }
  // room 2: rows of two for fifteen with 3D off, the last row one (sixteen with 3D on)
  await page.evaluate((key) => localStorage.removeItem(key), hiddenKey)
  await page.reload()
  await page.setViewportSize({ width: 600, height: 900 })
  await expect
    .poll(() => createRows(page))
    .toEqual(feature3d ? Array(8).fill(2) : [...Array(7).fill(2), 1])
})

test('thirteen cards make 5 + 4 + 4 where six columns fit', async ({ page }) => {
  // the owner's ceil(n / 2) columns, generalised where they do not fit (shell.md, Home)
  await expect(page.locator('.create-slot').first()).toBeVisible()
  const cards = await page
    .locator('.create-card')
    .evaluateAll((all) => all.map((card) => card.getAttribute('data-kind')!))
  const show = async (count: number) => {
    await page.evaluate(
      ([key, cards, count]) =>
        localStorage.setItem(
          key,
          JSON.stringify({
            version: 1,
            hidden: cards.slice(count),
            sections: ['templates', 'music', 'recent'],
            cards,
          }),
        ),
      [hiddenKey, cards, count] as const,
    )
    await page.reload()
    await expect(page.locator('.create-slot')).toHaveCount(count)
  }
  // ten cards with room for four: 4 + 3 + 3, not five rows of two
  await show(10)
  await page.setViewportSize({ width: 1100, height: 900 })
  await expect.poll(() => createRows(page)).toEqual([4, 3, 3])
  // the shorter rows start at the first column
  const left = () =>
    page
      .locator('.create-slot')
      .evaluateAll((slots) => slots.map((slot) => Math.round(slot.getBoundingClientRect().left)))
  const lefts = await left()
  expect([lefts[4], lefts[7]]).toEqual([lefts[0], lefts[0]])
  test.skip(cards.length < 13, 'this build has fewer than thirteen Home cards')
  await show(13)
  await page.setViewportSize({ width: 1366, height: 900 })
  await expect.poll(() => createRows(page)).toEqual([5, 4, 4])
  const thirteen = await left()
  expect([thirteen[5], thirteen[9]]).toEqual([thirteen[0], thirteen[0]])
})

const axeSource = readFileSync(createRequire(__filename).resolve('axe-core/axe.min.js'), 'utf8')

type Axe = {
  run: (options: object) => Promise<{
    violations: { id: string; nodes: { target: string[]; failureSummary: string }[] }[]
  }>
}

// Lighthouse's desktop and mobile viewports and its two axe rules that Home once failed
// (accessibility.md, Automated scan; the release scan leaves both out)
for (const [preset, viewport] of [
  ['desktop', { width: 1350, height: 940 }],
  ['mobile', { width: 412, height: 823 }],
] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`Home targets are at least 24 px and its text keeps its contrast, ${preset}, ${colorScheme}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport)
      await page.emulateMedia({ colorScheme })
      await page.goto('/')
      await expect(page.locator('.create-card').first()).toBeVisible()
      // the strips render their live template previews only near the view
      const panel = page.locator('#home-panel')
      const height = await panel.evaluate((el) => el.scrollHeight)
      for (let top = 0; top < height; top += 400) {
        await panel.evaluate((el, top) => el.scrollTo({ top }), top)
        await page.waitForTimeout(100)
      }
      await expect(page.locator('.template-card .live').first()).toBeAttached()
      await panel.evaluate((el) => el.scrollTo({ top: 0 }))
      await page.evaluate(() => document.fonts.ready)
      await page.evaluate(axeSource)
      const violations = await page.evaluate(() =>
        (window as unknown as { axe: Axe }).axe
          .run({ runOnly: { type: 'rule', values: ['target-size', 'color-contrast'] } })
          .then((r) =>
            r.violations.flatMap((v) =>
              v.nodes.map((n) => `${v.id}: ${n.target.join(' ')} ${n.failureSummary}`),
            ),
          ),
      )
      expect(violations).toEqual([])
    })
  }
}
