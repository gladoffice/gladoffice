// SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises'
import { expect, type FrameLocator, type Locator, type Page, type TestInfo } from '@playwright/test'
import { htmlDir, htmlLang, type Lang } from '../../packages/i18n/src/index'
import { nativeLanguageNames } from '../../apps/web/src/language'
import type { FileMenuStrings } from '../../packages/ui/src/file-menu-locales/en'
import { chooserOrDownload, fallbackFileApis } from './helpers'
import { openLanguageList } from './bar-menu-helpers'
import { tabKey } from './helpers/keyboard'

// Geometry/keyboard/mouse profiles only. These are not mobile OS or true-touch contexts.
export const mobileProfiles = (['en', 'de', 'ar'] as const).flatMap((lang) =>
  [320, 390].map((width) => ({
    name: `${lang}-${width}`,
    lang,
    viewport: { width, height: width === 320 ? 568 : 844 },
  })),
)

export async function startMobile(
  page: Page,
  lang: Lang,
  preferences: Record<string, string> = {},
) {
  await fallbackFileApis(page)
  await page.addInitScript(
    ({ lang, preferences }) => {
      localStorage.setItem('gladoffice.ui.language', lang)
      for (const [key, value] of Object.entries(preferences)) localStorage.setItem(key, value)
    },
    { lang, preferences },
  )
  await page.goto('/')
}

export async function switchMobileLanguage(page: Page, frame: FrameLocator, lang: Lang) {
  const list = await openLanguageList(page)
  await list.getByRole('menuitemradio', { name: nativeLanguageNames[lang], exact: true }).click()
  await expect(frame.locator('html')).toHaveAttribute('lang', htmlLang(lang))
  await expect(frame.locator('html')).toHaveAttribute('dir', htmlDir(lang))
  await frame
    .locator('html')
    .evaluate((element) => element.ownerDocument.fonts.ready.then(() => undefined))
}

export async function expectMobileShell(page: Page, frame: FrameLocator) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
    .toBeLessThanOrEqual(1)
  await expect
    .poll(() =>
      frame
        .locator('html')
        .evaluate((element) => element.scrollWidth - element.ownerDocument.defaultView!.innerWidth),
    )
    .toBeLessThanOrEqual(1)
}

/** Apply only to application chrome, never to zoomed paper, images or the canvas scroller. */
export async function expectChromeRegion(region: Locator, horizontalScroller = false) {
  await expect(region).toBeVisible()
  await expect
    .poll(() =>
      region.evaluate((element, horizontalScroller) => {
        const box = element.getBoundingClientRect()
        const view = element.ownerDocument.defaultView!
        const issues: string[] = []
        if (box.width <= 0 || box.height <= 0) issues.push('empty chrome')
        if (box.left < -1 || box.right > view.innerWidth + 1)
          issues.push(`chrome x=${box.left}..${box.right}, viewport=${view.innerWidth}`)
        if (box.top < -1 || box.bottom > view.innerHeight + 1)
          issues.push(`chrome y=${box.top}..${box.bottom}, viewport=${view.innerHeight}`)
        if (!horizontalScroller && element.scrollWidth > element.clientWidth + 1) {
          const left = box.left + element.clientLeft
          const right = left + element.clientWidth
          const overflowing = [...element.querySelectorAll('label, input, select, button, .fld')]
            .map((child) => {
              const bounds = child.getBoundingClientRect()
              return {
                name: child.getAttribute('aria-label') ?? child.textContent?.trim().slice(0, 80),
                class: child.className,
                left: bounds.left,
                right: bounds.right,
              }
            })
            .filter((child) => child.left < left - 1 || child.right > right + 1)
            .slice(0, 8)
          issues.push(
            `inner chrome horizontally overflows: ${JSON.stringify({ clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, left, right, overflowing })}`,
          )
        }
        return issues
      }, horizontalScroller),
    )
    .toEqual([])
}

/**
 * A PDF ribbon command in a group collapsed for lack of room is reached through that
 * group's menu button (docs/spec/editors.md, PDF ribbon and adding pages): open it first.
 */
async function openCollapsedGroup(control: Locator) {
  if ((await control.count()) !== 1 || (await control.isVisible())) return
  const menu = await control.evaluate((element) => {
    const popover = element.closest('[popover]')
    const group = element.closest('[data-ribbon-group]')
    return !!popover && !!group && !popover.matches(':popover-open')
  })
  if (!menu) return
  await control.evaluate((element) =>
    element
      .closest('[data-ribbon-group]')!
      .querySelector<HTMLElement>('[data-testid^="group-menu-"]')!
      .click(),
  )
}

/**
 * What keeps a control from being reached, run in the page (self-contained: Playwright
 * sends its source). `clip`: an overflow-hidden ancestor cuts it (scrollIntoView is
 * permitted inside real scroll containers; it must not manufacture reachability by
 * programmatically scrolling a clipped ancestor). `hit`: off the window, zero-sized, or
 * its centre clipped or covered. `fast`: both, or null when the control is not yet in the
 * window and hit (or is not the one match), so the caller takes the slow path (wait,
 * open a collapsed group, scroll, poll).
 */
function reachIssues(target: Element | Element[], check: 'clip' | 'hit' | 'fast'): string[] | null {
  // the fast check takes every match and answers only for exactly one
  if (Array.isArray(target) && target.length !== 1) return null
  const element = Array.isArray(target) ? target[0]! : target
  const view = element.ownerDocument.defaultView!
  const box = element.getBoundingClientRect()
  const name = element.getAttribute('aria-label') ?? element.textContent?.trim()
  const hitIssues: string[] = []
  if (check !== 'clip') {
    const root = element.getRootNode() as Document | ShadowRoot
    const hit = root.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    if (
      box.width <= 0 ||
      box.height <= 0 ||
      box.left < -1 ||
      box.right > view.innerWidth + 1 ||
      box.top < -1 ||
      box.bottom > view.innerHeight + 1
    )
      hitIssues.push(`unreachable ${name}: ${JSON.stringify(box.toJSON())}`)
    if (!hit || !element.contains(hit)) hitIssues.push('control center is clipped or covered')
    if (check === 'hit') return hitIssues
    if (hitIssues.length) return null
  }
  const issues: string[] = []
  let scrollsX = false
  let scrollsY = false
  let fixedToViewport = view.getComputedStyle(element).position === 'fixed'
  for (let owner = element.parentElement; owner; owner = owner.parentElement) {
    const css = view.getComputedStyle(owner)
    const bounds = owner.getBoundingClientRect()
    // Fixed ribbon/menu popups escape ordinary ancestor overflow. A transformed
    // or containing ancestor establishes their containing block again.
    if (
      css.transform !== 'none' ||
      css.perspective !== 'none' ||
      css.filter !== 'none' ||
      /paint|layout|strict|content/.test(css.contain)
    )
      fixedToViewport = false
    if (
      !fixedToViewport &&
      !scrollsX &&
      ['hidden', 'clip'].includes(css.overflowX) &&
      (box.left < bounds.left - 1 || box.right > bounds.right + 1)
    )
      issues.push(`horizontal clipping of ${name} by ${owner.className}: ${box.left}..${box.right}`)
    if (
      !fixedToViewport &&
      !scrollsY &&
      ['hidden', 'clip'].includes(css.overflowY) &&
      (box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1)
    )
      issues.push(`vertical clipping of ${name} by ${owner.className}: ${box.top}..${box.bottom}`)
    scrollsX ||=
      !fixedToViewport &&
      ['auto', 'scroll'].includes(css.overflowX) &&
      owner.scrollWidth > owner.clientWidth + 1
    scrollsY ||=
      !fixedToViewport &&
      ['auto', 'scroll'].includes(css.overflowY) &&
      owner.scrollHeight > owner.clientHeight + 1
    if (css.position === 'fixed') fixedToViewport = true
  }
  return issues
}

export async function expectReachable(control: Locator) {
  // A control already in the window with its centre hit is visible and needs no scroll:
  // one round trip checks it (a slow browser pays for each, hundreds of times a test).
  const fast = await control.evaluateAll(reachIssues, 'fast' as const)
  if (fast) return expect(fast).toEqual([])
  await openCollapsedGroup(control)
  await expect(control).toBeVisible()
  expect(await control.evaluate(reachIssues, 'clip' as const)).toEqual([])
  await control.scrollIntoViewIfNeeded()
  await expect.poll(() => control.evaluate(reachIssues, 'hit' as const)).toEqual([])
}

export async function clickReachable(control: Locator) {
  await expectReachable(control)
  await control.click()
}

export async function inspectControls(region: Locator) {
  const controls = region.locator(
    'button:enabled:visible, input:enabled:visible:not([type="hidden"]):not(.sr-only), select:enabled:visible, textarea:enabled:visible, [role="separator"][tabindex="0"]:visible',
  )
  expect(await controls.count(), 'the intended surface must expose controls').toBeGreaterThan(0)
  for (const control of await controls.all()) await expectReachable(control)
}

export async function inspectDialog(page: Page, dialog: Locator) {
  await expectChromeRegion(dialog)
  await inspectControls(dialog)
  const tabs = dialog.getByRole('tab')
  for (let i = 0; i < (await tabs.count()); i++) {
    await clickReachable(tabs.nth(i))
    await expectChromeRegion(dialog)
    await inspectControls(dialog)
  }
  const first = dialog
    .locator(
      'button:enabled:visible, input:enabled:visible, select:enabled:visible, textarea:enabled:visible',
    )
    .first()
  await first.focus()
  const count = await dialog
    .locator(
      'button:enabled:visible, input:enabled:visible, select:enabled:visible, textarea:enabled:visible',
    )
    .count()
  for (let i = 0; i <= count; i++) {
    await expect
      .poll(() =>
        dialog.evaluate((element) => element.contains(element.ownerDocument.activeElement)),
      )
      .toBe(true)
    const focused = dialog.locator(':focus')
    await expectReachable(focused)
    await page.keyboard.press(tabKey(page))
  }
}

export async function saveMobileBytes(
  page: Page,
  frame: FrameLocator,
  info: TestInfo,
  lang: Lang,
  filename: string,
) {
  await clickReachable(frame.locator('.gladoffice-file-menu-trigger'))
  const { default: words } = (await import(
    `../../packages/ui/src/file-menu-locales/${lang}.ts`
  )) as {
    default: FileMenuStrings
  }
  const item = frame.getByRole('menuitem', { name: words.saveAs, exact: false })
  await expectReachable(item)
  let next = page.waitForEvent('download')
  await item.click()
  // Editors that write several formats first ask for the type (docs/spec/shell.md,
  // Save as type); keep the current one and require the chooser to be reachable too.
  const chooser = page.locator('#save-format-dialog')
  if ((await chooserOrDownload(chooser, next)) === 'chooser') {
    // The download starts at the chooser's Save, so wait for it from there: walking
    // the chooser's controls can outlast the action timeout of the first wait.
    next.catch(() => {})
    await expectChromeRegion(chooser)
    await inspectControls(chooser)
    next = page.waitForEvent('download')
    await clickReachable(chooser.locator('button[value="save"]'))
  }
  const download = await next
  const path = info.outputPath(filename)
  await download.saveAs(path)
  expect(await download.failure()).toBeNull()
  return readFile(path)
}
