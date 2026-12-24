// SPDX-License-Identifier: Apache-2.0
// Shared header-menu motion (docs/spec/shell.md, Language menu).
import { expect, test, type Locator, type Page } from '@playwright/test'

const easing = 'cubic-bezier(0.24, 0.22, 0.015, 1.56)'

type Held = Window & { __hold(end?: boolean): void; __content?: string }

/**
 * Holds the menu's transitions at their start in the microtask after the change that starts
 * them. No frame is drawn before that, so a late one (a busy machine; headless WebKit always)
 * cannot end the 0.2 s motion unseen. Without JavaScript no observer runs: `toggle` does it.
 */
async function holdMotion(page: Page): Promise<void> {
  await page.evaluate(() => {
    const held = window as unknown as Held
    held.__hold = (end) => {
      const list = document.querySelector<HTMLElement>('.language-list')!
      const menu = list.parentElement as HTMLDetailsElement
      for (const animation of menu.getAnimations({ subtree: true })) {
        const { target, pseudoElement } = animation.effect as KeyframeEffect
        if (target !== menu && target !== list) continue
        // an opening disclosure held at its start would hide its content
        if (end || (pseudoElement && menu.open)) animation.finish()
        else animation.pause()
      }
      // read here: WebKit lists no transition of `::details-content`, so none is held
      held.__content = getComputedStyle(menu, '::details-content').contentVisibility
    }
    new MutationObserver(() => held.__hold()).observe(document, {
      attributeFilter: ['open', 'hidden'],
      subtree: true,
    })
  })
}

async function toggle(popup: Locator): Promise<void> {
  await popup.evaluate((list) => {
    const menu = list.parentElement as HTMLDetailsElement
    menu.open = !menu.open
    ;(window as unknown as Held).__hold()
  })
}

const finish = (page: Page) => page.evaluate(() => (window as unknown as Held).__hold(true))

/** The popup's style at `time` ms into its motion; `hold` keeps it there until finish(). */
async function sample(popup: Locator, time: number, hold = false) {
  return popup.evaluate(
    (element, { time, hold }) => {
      for (const animation of [
        ...element.getAnimations(),
        ...element.parentElement!.getAnimations(),
      ]) {
        animation.currentTime = time
        if (hold) animation.pause()
      }
      const style = getComputedStyle(element)
      return {
        display: style.display,
        opacity: Number(style.opacity),
        scale: new DOMMatrixReadOnly(style.transform).a,
        pointerEvents: style.pointerEvents,
        origin: style.transformOrigin,
        width: parseFloat(style.width),
      }
    },
    { time, hold },
  )
}

for (const { subject, path, javaScriptEnabled } of [
  { subject: 'app language dropdown', path: '/', javaScriptEnabled: true },
  { subject: 'site language dropdown', path: '/about', javaScriptEnabled: true },
  {
    subject: 'site language dropdown without JavaScript',
    path: '/about',
    javaScriptEnabled: false,
  },
]) {
  test.describe(subject, () => {
    test.use({ javaScriptEnabled })

    test(`the ${subject} opens and closes with the shared pop transition`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await page.goto(path)
      // the app is up: it replaces the menu of the static first paint
      if (path === '/')
        await expect(page.locator('.templates-section [data-strip-row]').first()).toBeVisible()
      const button = page.locator('.language-button')
      const popup = page.locator('.language-list')
      await holdMotion(page)
      if (javaScriptEnabled) await button.press('ArrowDown')
      // the reduced-motion test opens and closes it with Enter
      else await toggle(popup)
      await expect(popup).toBeVisible()
      expect(
        await popup.evaluate((element) => {
          const style = getComputedStyle(element)
          return {
            properties: style.transitionProperty,
            durations: style.transitionDuration,
            easings: style.transitionTimingFunction,
            behaviors: style.transitionBehavior,
          }
        }),
      ).toEqual({
        properties: 'opacity, transform, display',
        durations: '0.2s, 0.2s, 0.2s',
        easings: `${easing}, ${easing}, ease`,
        behaviors: 'normal, normal, allow-discrete',
      })
      await expect
        .poll(() => popup.evaluate((element) => element.getAnimations().length))
        .toBeGreaterThanOrEqual(2)
      const start = await sample(popup, 0)
      expect(start.opacity).toBe(0)
      expect(start.scale).toBeCloseTo(0.8)
      // computed lengths are rounded (133.68px for a 267.359px wide menu)
      const [originX, originY] = start.origin.split(' ').map(parseFloat)
      expect(originX).toBeCloseTo(start.width / 2, 1)
      expect(originY).toBe(0)
      expect((await sample(popup, 100)).scale).toBeGreaterThan(1)
      await finish(page)
      const opened = await sample(popup, 200)
      expect(opened.opacity).toBe(1)
      expect(opened.scale).toBe(1)

      // A browser that cannot transition display (Firefox 153) closes the menu at once.
      const exitMotion = await page.evaluate(() => {
        const probe = document.createElement('div')
        probe.style.transition = 'display 1s allow-discrete'
        // not in the disclosure: WebKit plays the menu's entrance again when a child joins it
        document.body.append(probe)
        void getComputedStyle(probe).display
        probe.style.display = 'none'
        const running = probe.getAnimations().length > 0
        probe.remove()
        return running
      })
      if (javaScriptEnabled) await page.keyboard.press('Escape')
      else {
        await button.focus()
        await toggle(popup)
      }
      if (!exitMotion) {
        await expect(popup).toBeHidden()
        expect(await popup.evaluate((element) => getComputedStyle(element).display)).toBe('none')
        await expect(button).toBeFocused()
        return
      }
      await expect
        .poll(() => popup.evaluate((element) => element.getAnimations().length))
        .toBeGreaterThanOrEqual(2)
      // The closing menu is still painted while it shrinks, but cannot be clicked.
      // held: on a slow runner the menu would finish closing before the checks below
      const closing = await sample(popup, 100, true)
      expect(closing.display).toBe('grid')
      expect(closing.scale).toBeLessThan(0.8)
      expect(closing.pointerEvents).toBe('none')
      await popup
        .locator('button, a')
        .first()
        .evaluate((item: HTMLElement) => item.focus())
      await expect(button).toBeFocused()
      if (path !== '/') {
        expect(await page.evaluate(() => (window as unknown as Held).__content)).toBe('visible')
      }
      await finish(page)
      await expect(popup).toBeHidden()
      expect(await popup.evaluate((element) => getComputedStyle(element).display)).toBe('none')
      await expect(button).toBeFocused()
    })

    test(`the ${subject} opens and closes without motion when reduced motion is preferred`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto(path)
      const button = page.locator('.language-button')
      const popup = page.locator('.language-list')
      await button.press('ArrowDown')
      if (!javaScriptEnabled) await button.press('Enter')
      await expect(popup).toBeVisible()
      expect(
        await popup.evaluate((element) => {
          const style = getComputedStyle(element)
          return {
            transition: style.transitionProperty,
            transform: style.transform,
            opacity: style.opacity,
            animations: element.getAnimations().length,
          }
        }),
      ).toEqual({ transition: 'none', transform: 'none', opacity: '1', animations: 0 })
      if (javaScriptEnabled) await page.keyboard.press('Escape')
      else await button.press('Enter')
      await expect(popup).toBeHidden()
      expect(await popup.evaluate((element) => element.getAnimations().length)).toBe(0)
      await expect(button).toBeFocused()
    })
  })
}
