// SPDX-License-Identifier: Apache-2.0
// Phones (TODO.md, narrow screens; user request 2026-10-10): every editor opens at
// 390 × 844 with nothing scrolling sideways, every control on screen or in a row that
// slides, and its File menu inside the window. Docs and PDF also walk every ribbon tab
// at 390 × 844 and 320 × 640, in English and Arabic, light and dark, with mouse and
// keyboard (docs/spec/docs-ribbon-ui.md, docs/spec/pdf-reading-ui.md).
import {
  expect,
  test,
  type Frame,
  type FrameLocator,
  type Locator,
  type Page,
} from '@playwright/test'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { appMounted, dropFile, editor, fallbackFileApis } from './helpers'
import { openLanguageList } from './bar-menu-helpers'
import { tabKey } from './helpers/keyboard'
import {
  clickReachable,
  expectChromeRegion,
  expectMobileShell,
  expectReachable,
  inspectControls,
  startMobile,
} from './mobile-reachability-helpers'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

const EDITORS = ['docs', 'sheets', 'slides', 'design', 'web', 'pdf', 'code'] as const

/** What does not fit: sideways scrolling, and controls off screen outside a sliding row. */
async function misfits(frame: Frame | Page): Promise<string[]> {
  return frame.evaluate(() => {
    const found: string[] = []
    const w = window.innerWidth
    const root = document.scrollingElement!
    if (root.scrollWidth > w + 1) found.push(`scrolls sideways: ${root.scrollWidth} > ${w}`)
    const slides = (e: Element) => {
      for (let a = e.parentElement; a; a = a.parentElement) {
        const o = getComputedStyle(a).overflowX
        if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true
      }
      return false
    }
    for (const e of document.querySelectorAll(
      'button, [role=button], a[href], input, select, [role=tab]',
    )) {
      const box = e.getBoundingClientRect()
      if (!box.width || getComputedStyle(e).visibility === 'hidden') continue
      if ((box.right > w + 1 || box.left < -1) && !slides(e))
        found.push(`off screen: ${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim()}`)
    }
    // the phone's panel tabs: no label runs into the next
    for (const tab of document.querySelectorAll<HTMLElement>('[data-panel-tabs] > button'))
      if (tab.scrollWidth > tab.clientWidth + 1) found.push(`tab cut: ${tab.textContent?.trim()}`)
    return found
  })
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function fitsAPhone(page: Page, kind: (typeof EDITORS)[number], width: number) {
  await page.locator(`.create-card.${kind}`).click()
  await editor(page, kind === 'web' ? 'design' : kind)
  const host =
    kind === 'code'
      ? page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="code"]')
      : page.locator(`iframe[data-editor-kind="${kind === 'web' ? 'design' : kind}"]`).last()
  await expect(host).toBeVisible()
  const frame =
    kind === 'code' ? page.mainFrame() : (await (await host.elementHandle())!.contentFrame())!
  const trigger = frame.locator('.gladoffice-file-menu-trigger').first()
  await expect(trigger).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  // the ribbons fold to the width they measure, a moment after they show
  await expect.poll(() => misfits(page.mainFrame())).toEqual([])
  if (kind !== 'code') await expect.poll(() => misfits(frame)).toEqual([])

  await trigger.click()
  // the File menu's own panel: the shell page also holds the narrow bar's Menu (shell.md, Narrow bar)
  const menu = frame.locator('.gladoffice-file-menu-panel[role="menu"]').first()
  await expect(menu).toBeVisible()
  const box = (await menu.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(-1)
  expect(box.x + box.width).toBeLessThanOrEqual(width + 1)
}

for (const kind of EDITORS)
  test(`${kind} fits a phone and its File menu opens inside the window`, async ({ page }) => {
    await fitsAPhone(page, kind, 390)
  })

// docs/spec/quality.md, Narrow screens: 320 px is required everywhere
test.describe('320 px', () => {
  test.use({ viewport: { width: 320, height: 640 } })
  for (const kind of EDITORS)
    test(`${kind} fits a 320 px phone and its File menu opens inside the window`, async ({
      page,
    }) => {
      await fitsAPhone(page, kind, 320)
    })
})

// Docs and PDF ribbons: every tab and top-level command, in both directions and themes.
const profiles = (['en', 'ar'] as const).flatMap((lang) =>
  [
    { width: 390, height: 844 },
    { width: 320, height: 640 },
  ].map((viewport) => ({ name: `${lang}-${viewport.width}`, lang, viewport })),
)

interface Ribbon {
  tabList: Locator
  tabs: Locator
  panel: Locator
  /** The ribbon's tab count, overflowed tabs included. */
  count: () => Promise<number>
  /** Shows the i-th tab, from the strip's overflow menu if it is there, and returns it. */
  reach: (i: number) => Promise<Locator>
  /** Moves keyboard focus from the first tab to the last one, then back. */
  walkTabsByKeyboard: (page: Page, count: number) => Promise<void>
}

async function openDocs(page: Page) {
  await appMounted(page)
  await page.locator('a.create-card[data-kind="docs"]').click()
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap').first()).toBeVisible()
  return frame
}

async function openPdf(page: Page) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  pdf.addPage([400, 600]).drawText('Narrow ribbon target', { x: 45, y: 540, size: 14, font })
  await dropFile(page, 'Narrow.pdf', Buffer.from(await pdf.save()), 'application/pdf')
  const frame = await editor(page, 'pdf')
  await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
  return frame
}

/** The focused element lies inside the viewport and inside every clipping ancestor. */
async function expectFocusOnScreen(frame: FrameLocator, expected: Locator) {
  await expect(expected).toBeFocused()
  await expect
    .poll(() =>
      expected.evaluate((element) => {
        const view = element.ownerDocument.defaultView!
        const box = element.getBoundingClientRect()
        let left = 0
        let right = view.innerWidth
        for (let owner = element.parentElement; owner; owner = owner.parentElement) {
          if (view.getComputedStyle(owner).overflowX === 'visible') continue
          const bounds = owner.getBoundingClientRect()
          left = Math.max(left, bounds.left)
          right = Math.min(right, bounds.right)
        }
        return box.width > 0 && box.left >= left - 1 && box.right <= right + 1
          ? 'on screen'
          : `${element.textContent?.trim()} at ${box.left}..${box.right}, visible ${left}..${right}`
      }),
    )
    .toBe('on screen')
  expect(await frame.locator(':focus').count()).toBe(1)
}

/** docs/spec/editors.md, PDF ribbon and adding pages */
const PDF_TABS = ['home', 'pages', 'convert', 'edit', 'review', 'forms', 'protect']

const RIBBON_EDITORS = {
  Docs: {
    open: openDocs,
    ribbon: (frame: FrameLocator): Ribbon => {
      const tabs = frame.locator('[data-ribbon-tab]')
      return {
        tabList: frame.locator('.docs-ribbon-tab-list'),
        tabs,
        panel: frame.locator('.docs-ribbon .ribbon-body'),
        count: () => tabs.count(),
        reach: async (i) => {
          await expectReachable(tabs.nth(i))
          return tabs.nth(i)
        },
        // Roving tabindex: Home and End are direction-neutral in RTL.
        walkTabsByKeyboard: async (page, count) => {
          await tabs.and(frame.locator('[aria-selected="true"]')).focus()
          await page.keyboard.press('Home')
          await expectFocusOnScreen(frame, tabs.first())
          await page.keyboard.press('End')
          await expectFocusOnScreen(frame, tabs.nth(count - 1))
          await page.keyboard.press('Home')
          await expectFocusOnScreen(frame, tabs.first())
        },
      }
    },
  },
  PDF: {
    open: openPdf,
    ribbon: (frame: FrameLocator): Ribbon => {
      // the shown tabs and the "…" button that holds the tabs that do not fit
      const tabs = frame.locator('[role="tablist"] [data-testid^="tab-"]')
      return {
        tabList: frame.locator('[role="tablist"]:has([data-testid^="tab-"])'),
        tabs,
        panel: frame.locator('#pdf-ribbon-panel'),
        count: async () => PDF_TABS.length,
        reach: async (i) => {
          const tab = frame.getByTestId(`tab-${PDF_TABS[i]}`)
          if (!(await tab.isVisible())) {
            await clickReachable(frame.getByTestId('tab-more'))
            await clickReachable(frame.getByTestId(`tab-more-${PDF_TABS[i]}`))
          }
          await expectReachable(tab)
          return tab
        },
        // The arrows reach every shown tab; only the picked tab is in the Tab order, and Tab
        // goes on from it to "…" (accessibility.md, Composite widgets). How many tabs a
        // narrow strip shows depends on the system's fonts.
        walkTabsByKeyboard: async (page) => {
          const shown = frame.locator('[role="tablist"] [role="tab"]')
          const picked = shown.and(frame.locator('[aria-selected="true"]'))
          const rtl = (await frame.locator('html').getAttribute('dir')) === 'rtl'
          const count = await shown.count()
          await picked.focus()
          await page.keyboard.press('Home')
          await expectFocusOnScreen(frame, shown.first())
          for (let i = 1; i < count; i++) {
            await page.keyboard.press(rtl ? 'ArrowLeft' : 'ArrowRight')
            await expectFocusOnScreen(frame, shown.nth(i))
          }
          const more = frame.getByTestId('tab-more')
          if (await more.count()) {
            await picked.focus()
            await page.keyboard.press(tabKey(page))
            await expectFocusOnScreen(frame, more)
            await page.keyboard.press(tabKey(page, true))
            await expectFocusOnScreen(frame, picked)
          }
        },
      }
    },
  },
} as const

async function walkRibbon(page: Page, frame: FrameLocator, ribbon: Ribbon) {
  const count = await ribbon.count()
  expect(count, 'the ribbon must expose its tabs').toBeGreaterThan(4)
  await expectMobileShell(page, frame)
  for (let i = 0; i < count; i++) {
    const tab = await ribbon.reach(i)
    // Pressing the active tab toggles the band, so only press another tab.
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    if (await ribbon.panel.isHidden()) await clickReachable(frame.locator('.pdf-ribbon-toggle'))
    // Docs loads a tab's band on its first use, and says so meanwhile
    await expect(ribbon.panel).not.toHaveAttribute('aria-busy', 'true')
    // A tab's band must not widen the page, even with helpers positioned off screen.
    await expectMobileShell(page, frame)
    await expectChromeRegion(ribbon.tabList, true)
    await expectChromeRegion(ribbon.panel, true)
    await inspectControls(ribbon.panel)
  }
  await ribbon.walkTabsByKeyboard(page, count)

  // Keyboard focus walks the first tab's top-level controls into view.
  // At 320 px the first shown tab can be the active one (the rest sit under "…"), and
  // pressing the active tab toggles the band: press it only when another is active.
  const first = ribbon.tabs.first()
  if ((await first.getAttribute('aria-selected')) !== 'true') await first.click()
  if (await ribbon.panel.isHidden()) await clickReachable(frame.locator('.pdf-ribbon-toggle'))
  const controls = ribbon.panel.locator(
    'button:enabled:visible, input:enabled:visible:not([type="hidden"]):not(.sr-only), select:enabled:visible',
  )
  await controls.first().focus()
  let visited = 0
  for (let i = 0; i < Math.min(await controls.count(), 40); i++) {
    const focused = frame.locator(':focus')
    if (!(await focused.count())) break
    const inPanel = await focused.evaluate((element) =>
      Boolean(element.closest('.ribbon-body, #pdf-ribbon-panel')),
    )
    if (!inPanel) break
    await expectFocusOnScreen(frame, focused)
    visited++
    await page.keyboard.press(tabKey(page))
  }
  expect(visited, 'Tab must move through several band controls').toBeGreaterThan(1)
  await expectMobileShell(page, frame)
}

for (const [name, kind] of Object.entries(RIBBON_EDITORS)) {
  for (const profile of profiles) {
    test.describe(`${name} narrow ribbon ${profile.name}`, () => {
      // reachability is checked by state (expectReachable); a click on a slow CPU may take longer
      test.use({ viewport: profile.viewport, actionTimeout: 30_000 })

      test(`${name} phone ribbon keeps every tab and top-level control reachable without page scroll`, async ({
        page,
      }) => {
        test.slow()
        await startMobile(page, profile.lang, { 'gladoffice.ui.theme': 'light' })
        const frame = await kind.open(page)
        await expect(frame.locator('html')).toHaveAttribute(
          'dir',
          profile.lang === 'ar' ? 'rtl' : 'ltr',
        )
        const ribbon = kind.ribbon(frame)
        await walkRibbon(page, frame, ribbon)

        // the theme switch is a row of the bar's Menu on a phone (shell.md, Header › Narrow bar)
        await clickReachable(page.locator('#bar-menu-button'))
        await clickReachable(page.locator('#bar-menu-list [data-theme-item]'))
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
        await walkRibbon(page, frame, ribbon)
      })
    })
  }
}

test('Sheets dialogs fit a phone', async ({ page }) => {
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  // a cell in the grid takes the keyboard (the grid draws on canvases under overlays)
  await page.waitForTimeout(1500)
  await page.mouse.click(200, 520)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f')
  const find = frame.locator('.find-replace-panel')
  await expect(find).toBeVisible()
  const box = (await find.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
})

for (const kind of ['slides', 'design'] as const)
  test(`${kind} dialogs fit a phone: Export and Print`, async ({ page }) => {
    await page.locator(`.create-card.${kind}`).click()
    const frame = await editor(page, kind)
    /** the open dialog lies inside the window and nothing in it scrolls sideways */
    const fits = async (name: string) => {
      const dialog = frame.getByRole('dialog', { name })
      await expect(dialog).toBeVisible()
      const box = (await dialog.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(390)
      expect(box.y + box.height).toBeLessThanOrEqual(844)
      expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
    }
    await frame.getByRole('button', { name: 'Export', exact: true }).first().click()
    await fits('Export')
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: /^Print/ }).click()
    await fits('Print')
  })

/**
 * A control inside an editor frame is not covered by anything of the shell page: the
 * point the user taps lands on the editor's frame, inside the window.
 */
async function expectUncoveredByShell(page: Page, control: Locator) {
  await expectReachable(control)
  const box = (await control.boundingBox())!
  const hit = await page.evaluate(
    ({ x, y }) => {
      const element = document.elementFromPoint(x, y)
      if (!element) return 'nothing'
      if (element.tagName === 'IFRAME') return 'editor'
      return element.closest('#notices') ? 'a notice' : element.outerHTML.slice(0, 120)
    },
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  )
  expect(hit, await control.evaluate((e) => e.getAttribute('aria-label') ?? e.textContent)).toBe(
    'editor',
  )
}

/**
 * Opens the header's language list (on a phone the Menu's Language submenu) and checks
 * every language lies wholly inside the window and inside the list's visible area, takes a
 * tap at its centre, and that the page itself never scrolled to show it.
 */
async function expectLanguageMenuInside(page: Page): Promise<Locator> {
  const list = await openLanguageList(page)
  const items = list.getByRole('menuitemradio')
  await expect(items).toHaveCount(21)
  // Measure the settled popup before scrolling each item into its visible area.
  await list.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  )
  const view = page.viewportSize()!
  const inside = (box: { x: number; y: number; width: number; height: number }, label: string) => {
    expect(box.x, label).toBeGreaterThanOrEqual(0)
    expect(box.y, label).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width, label).toBeLessThanOrEqual(view.width)
    expect(box.y + box.height, label).toBeLessThanOrEqual(view.height)
  }
  const menu = (await list.boundingBox())!
  inside(menu, 'menu')
  for (const item of await items.all()) {
    await item.scrollIntoViewIfNeeded()
    const label = (await item.textContent()) ?? ''
    const box = (await item.boundingBox())!
    inside(box, label)
    expect(box.y, label).toBeGreaterThanOrEqual(menu.y)
    expect(box.y + box.height, label).toBeLessThanOrEqual(menu.y + menu.height)
    const hit = await item.evaluate((element) => {
      const r = element.getBoundingClientRect()
      return element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    })
    expect(hit, label).toBe(true)
    // a trial click runs the same hit test as a click without switching the language
    await item.click({ trial: true, timeout: 30_000 })
  }
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0])
  return list
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 640 },
])
  test.describe(`phone ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport })

    test(`header menus open over the notice strip at ${viewport.width} × ${viewport.height}`, async ({
      page,
    }) => {
      const notices = page.locator('#notices .notice')
      // an empty file of no known kind is refused (other unknown bytes open as hex)
      await dropFile(page, 'refused.bin', Buffer.alloc(0), 'application/octet-stream')
      await expect(notices).toHaveCount(1)
      await expectLanguageMenuInside(page)
      await expect(notices).toHaveCount(1)
    })

    for (const lang of ['en', 'ar', 'he'] as const)
      test(`the ${lang} language menu stays inside the window and scrolls when taller at ${viewport.width} × ${viewport.height}`, async ({
        page,
      }) => {
        await page.addInitScript(
          (code) => localStorage.setItem('gladoffice.ui.language', code),
          lang,
        )
        await page.reload()
        await expect(page.locator('html')).toHaveAttribute('dir', lang === 'en' ? 'ltr' : 'rtl')
        await expectLanguageMenuInside(page)
        // a window shorter than the menu: the menu scrolls, the page does not. Escape closes
        // the submenu only; the pointer then rests on the Menu button, so the Menu stays open
        // under a hover that the closed submenu or the resize would otherwise leave
        await page.keyboard.press('Escape')
        await page.locator('#bar-menu-button').hover()
        await page.setViewportSize({ width: viewport.width, height: 360 })
        const list = await expectLanguageMenuInside(page)
        expect(await list.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true)
      })

    test(`shell notices never cover an editor dialog at ${viewport.width} × ${viewport.height}`, async ({
      page,
    }) => {
      test.slow()
      // a stack of notices takes at most a quarter of the phone's height and scrolls
      const notices = page.locator('#notices .notice')
      // an empty file of no known kind is refused (other unknown bytes open as hex)
      const refuse = (name: string) =>
        dropFile(page, name, Buffer.alloc(0), 'application/octet-stream')
      for (const name of ['first.bin', 'second.bin', 'third.bin']) await refuse(name)
      await expect(notices).toHaveCount(3)
      const strip = (await page.locator('#notices').boundingBox())!
      expect(strip.height).toBeLessThanOrEqual(viewport.height / 4 + 1)
      await expect(page.locator('#panels')).toBeInViewport({ ratio: 1 })
      while ((await notices.count()) > 1) {
        await clickReachable(notices.first().getByRole('button', { name: 'Dismiss notification' }))
      }
      // one notice that stays until dismissed: a refused file
      await expect(notices).toHaveCount(1)
      await expect(notices.first()).toHaveAttribute('role', 'alert')

      // Docs: Format › Font (Ctrl+D), a tall dialog with its actions at the bottom
      await page.locator('.create-card.docs').click()
      const docs = await editor(page, 'docs')
      await docs.locator('.tiptap').first().click()
      await page.keyboard.press('ControlOrMeta+d')
      const font = docs.getByRole('dialog')
      await expect(font).toBeVisible()
      await expect(notices).toHaveCount(1)
      for (const button of await font.locator('button:enabled:visible').all())
        await expectUncoveredByShell(page, button)
      await font.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(font).toHaveCount(0)

      // Sheets: Format Cells (Ctrl+1)
      await page.locator('.brand').click()
      await page.locator('.create-card.sheets').click()
      const sheets = await editor(page, 'sheets')
      await expect(sheets.locator('#univer-container canvas').first()).toBeVisible()
      await page.waitForTimeout(1500)
      await sheets
        .locator('canvas[id^="univer-sheet-main-canvas"]')
        .click({ position: { x: 80, y: 40 } })
      await page.keyboard.press('ControlOrMeta+1')
      const cells = sheets.getByRole('dialog')
      await expect(cells).toBeVisible()
      await expect(notices).toHaveCount(1)
      for (const button of await cells.locator('button:enabled:visible').all())
        await expectUncoveredByShell(page, button)
      await cells.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(cells).toHaveCount(0)

      // the notice stays readable and dismissable
      await expect(notices.first()).toBeInViewport({ ratio: 1 })
      await clickReachable(notices.first().getByRole('button', { name: 'Dismiss notification' }))
      await expect(notices).toHaveCount(0)
    })
  })

test.describe('landscape phone 640 × 320', () => {
  // the dialog opens upright and the phone then turns: at 320px the grid is too short
  // to click a cell
  test.use({ viewport: { width: 640, height: 844 } })

  test('a Sheets dialog taller than the window scrolls and keeps its dropdowns whole', async ({
    page,
  }) => {
    await page.locator('.create-card.sheets').click()
    const sheets = await editor(page, 'sheets')
    await expect(sheets.locator('#univer-container canvas').first()).toBeVisible()
    await page.waitForTimeout(1500)
    await sheets
      .locator('canvas[id^="univer-sheet-main-canvas"]')
      .click({ position: { x: 80, y: 40 } })
    await page.keyboard.press('ControlOrMeta+1')
    const cells = sheets.getByRole('dialog')
    await expect(cells).toBeVisible()
    await page.setViewportSize({ width: 640, height: 320 })
    // the card stays inside the editor's window and scrolls instead
    await expect
      .poll(() =>
        cells.evaluate((card) => {
          const box = card.getBoundingClientRect()
          return (
            box.top >= 0 &&
            box.bottom <= window.innerHeight &&
            card.scrollHeight > card.clientHeight
          )
        }),
      )
      .toBe(true)
    for (const name of ['OK', 'Cancel'])
      await expectReachable(cells.getByRole('button', { name, exact: true }))
    // a dropdown near the card's bottom opens whole, over the scrolled card
    await cells.getByRole('tab', { name: 'Alignment', exact: true }).click()
    const trigger = cells.locator('.gs-dd-btn').last()
    await trigger.scrollIntoViewIfNeeded()
    await trigger.click()
    const pop = sheets.locator('.gs-dd-pop')
    await expect(pop).toBeVisible()
    const whole = await pop.evaluate((element) => {
      const box = element.getBoundingClientRect()
      const corners = [
        [box.left + 4, box.top + 4],
        [box.right - 4, box.bottom - 4],
      ]
      return (
        box.top >= 0 &&
        box.bottom <= window.innerHeight &&
        corners.every(([x, y]) => element.contains(document.elementFromPoint(x!, y!)))
      )
    })
    expect(whole).toBe(true)
  })
})
