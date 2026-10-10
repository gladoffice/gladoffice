// SPDX-License-Identifier: Apache-2.0
// Phone-size acceptance for the Docs and PDF ribbons (docs/spec/docs-ribbon-ui.md,
// docs/spec/pdf-reading-ui.md): desktop mouse and keyboard input at phone geometry,
// not true touch evidence.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { dropFile, editor } from './helpers'
import {
  clickReachable,
  expectChromeRegion,
  expectMobileShell,
  expectReachable,
  inspectControls,
  startMobile,
} from './mobile-reachability-helpers'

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
  /** Moves keyboard focus from the first tab to the last one, then back. */
  walkTabsByKeyboard: (page: Page, count: number) => Promise<void>
}

async function openDocs(page: Page) {
  await page.locator('button.create-card[data-kind="docs"]').click()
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

const editors = {
  Docs: {
    open: openDocs,
    ribbon: (frame: FrameLocator): Ribbon => {
      const tabs = frame.locator('[data-ribbon-tab]')
      return {
        tabList: frame.locator('.docs-ribbon-tab-list'),
        tabs,
        panel: frame.locator('.docs-ribbon .ribbon-body'),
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
      const tabs = frame.locator('[role="tablist"] [data-testid^="tab-"]')
      return {
        tabList: frame.locator('[role="tablist"]:has([data-testid^="tab-"])'),
        tabs,
        panel: frame.locator('#pdf-ribbon-panel'),
        // Every tab is in the Tab order.
        walkTabsByKeyboard: async (page, count) => {
          await tabs.first().focus()
          await expectFocusOnScreen(frame, tabs.first())
          for (let i = 1; i < count; i++) {
            await page.keyboard.press('Tab')
            await expectFocusOnScreen(frame, tabs.nth(i))
          }
          for (let i = count - 2; i >= 0; i--) {
            await page.keyboard.press('Shift+Tab')
            await expectFocusOnScreen(frame, tabs.nth(i))
          }
        },
      }
    },
  },
} as const

async function walkRibbon(page: Page, frame: FrameLocator, ribbon: Ribbon) {
  const count = await ribbon.tabs.count()
  expect(count, 'the ribbon must expose its tabs').toBeGreaterThan(4)
  await expectMobileShell(page, frame)
  for (let i = 0; i < count; i++) {
    const tab = ribbon.tabs.nth(i)
    await expectReachable(tab)
    // Pressing the active tab toggles the band, so only press another tab.
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    if (await ribbon.panel.isHidden()) await clickReachable(frame.locator('.pdf-ribbon-toggle'))
    // A tab's band must not widen the page, even with helpers positioned off screen.
    await expectMobileShell(page, frame)
    await expectChromeRegion(ribbon.tabList, true)
    await expectChromeRegion(ribbon.panel, true)
    await inspectControls(ribbon.panel)
  }
  await ribbon.walkTabsByKeyboard(page, count)

  // Keyboard focus walks the first tab's top-level controls into view.
  await ribbon.tabs.first().click()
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
    await page.keyboard.press('Tab')
  }
  expect(visited, 'Tab must move through several band controls').toBeGreaterThan(1)
  await expectMobileShell(page, frame)
}

for (const [name, kind] of Object.entries(editors)) {
  for (const profile of profiles) {
    test.describe(`${name} narrow ribbon ${profile.name}`, () => {
      test.use({ viewport: profile.viewport, actionTimeout: 5_000 })

      test(`${name} phone ribbon keeps every tab and top-level control reachable without page scroll`, async ({
        page,
      }) => {
        test.slow()
        await startMobile(page, profile.lang, { 'gladoffice-theme': 'light' })
        const frame = await kind.open(page)
        await expect(frame.locator('html')).toHaveAttribute(
          'dir',
          profile.lang === 'ar' ? 'rtl' : 'ltr',
        )
        const ribbon = kind.ribbon(frame)
        await walkRibbon(page, frame, ribbon)

        await clickReachable(page.locator('#theme-button'))
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
        await walkRibbon(page, frame, ribbon)
      })
    })
  }
}
