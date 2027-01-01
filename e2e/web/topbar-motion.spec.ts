// SPDX-License-Identifier: Apache-2.0
// Shared header-menu motion (docs/spec/shell.md, Language menu).
import { expect, test, type Locator } from '@playwright/test'

const easing = 'cubic-bezier(0.24, 0.22, 0.015, 1.56)'

// A late first frame in headless WebKit can outlast the entire 200 ms transition.
function recordMotion(popup: Locator) {
  return popup.evaluateHandle((list) => {
    const menu = list.parentElement as HTMLDetailsElement
    const style = getComputedStyle(list)
    const sample = () => ({
      display: style.display,
      opacity: Number(style.opacity),
      scale: new DOMMatrixReadOnly(style.transform).a,
      pointerEvents: style.pointerEvents,
      origin: style.transformOrigin,
      width: parseFloat(style.width),
    })

    function record() {
      const css = {
        properties: style.transitionProperty,
        durations: style.transitionDuration,
        easings: style.transitionTimingFunction,
        behaviors: style.transitionBehavior,
      }
      const animations = list.getAnimations()
      const properties = animations.map((a) => (a as CSSTransition).transitionProperty)
      for (const animation of menu.getAnimations({ subtree: true })) {
        if ((animation.effect as KeyframeEffect).target !== menu) continue
        // an opening disclosure held at its start would hide its content
        if (menu.open) animation.finish()
        else animations.push(animation)
      }
      for (const animation of animations) {
        animation.pause()
        animation.currentTime = 0
      }
      const start = sample()
      for (const animation of animations) animation.currentTime = 100
      // read here: WebKit lists no transition of `::details-content`, so none is held
      const content = getComputedStyle(menu, '::details-content').contentVisibility
      return { frames: { css, properties, start, middle: sample(), content }, animations }
    }

    // macOS WebKit can create the entrance after the open mutation.
    async function recordEntrance() {
      // WebKit sometimes starts the transitions only with the next layout
      void menu.offsetWidth
      if (menu.open && !list.getAnimations().length)
        await new Promise((resolve) =>
          list.addEventListener('transitionrun', resolve, { once: true }),
        )
      return record()
    }

    // Firefox continues no promise in a page without JavaScript: its record is a plain value
    let motion: ReturnType<typeof record> | ReturnType<typeof recordEntrance>
    const recorded = <T>(use: (from: ReturnType<typeof record>) => T) =>
      motion instanceof Promise ? motion.then(use) : use(motion)
    new MutationObserver(() => (motion = recordEntrance())).observe(menu, {
      attributeFilter: ['open'],
    })
    return {
      read: () => recorded((from) => from.frames),
      finish: () =>
        recorded(({ animations }) => {
          for (const animation of animations) animation.finish()
          return sample()
        }),
      // Without JavaScript no observer runs.
      toggle() {
        menu.open = !menu.open
        motion = record()
      },
    }
  })
}

test('the site language menu opened with Arrow Down keeps the focus on the page’s language', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/about')
  const button = page.locator('.language-button')
  const popup = page.locator('.language-list')
  const links = popup.locator('a')
  await expect(links.first()).toHaveAttribute('aria-current', 'true')
  await button.press('ArrowDown')
  await expect(links.first()).toBeFocused()
  // WebKit took the focus away as the disclosure's own transition ended, and lists it nowhere:
  // one of the same length, begun after it, ends after it
  await page.evaluate(async () => {
    await document.body.animate([], { duration: 200 }).finished
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  await expect(links.first()).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(links.nth(1)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(popup).toBeHidden()
  await expect(button).toBeFocused()
})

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
      const button = page.locator('.language-button')
      const popup = page.locator('.language-list')
      const motion = await recordMotion(popup)
      if (javaScriptEnabled) await button.press('ArrowDown')
      // the reduced-motion test opens and closes it with Enter
      else await motion.evaluate((m) => m.toggle())
      await expect(popup).toBeVisible()
      const { css, properties, start, middle } = await motion.evaluate((m) => m.read())
      expect(css).toEqual({
        properties: 'opacity, transform, display',
        durations: '0.2s, 0.2s, 0.2s',
        easings: `${easing}, ${easing}, ease`,
        behaviors: 'normal, normal, allow-discrete',
      })
      expect(properties).toEqual(expect.arrayContaining(['opacity', 'transform']))
      expect(start.opacity).toBe(0)
      expect(start.scale).toBeCloseTo(0.8)
      // computed lengths are rounded (133.68px for a 267.359px wide menu)
      const [originX, originY] = start.origin.split(' ').map(parseFloat)
      expect(originX).toBeCloseTo(start.width / 2, 1)
      expect(originY).toBe(0)
      expect(middle.scale).toBeGreaterThan(1)
      const opened = await motion.evaluate((m) => m.finish())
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
        await motion.evaluate((m) => m.toggle())
      }
      const exit = await motion.evaluate((m) => m.read())
      // macOS WebKit can deny the probe's transition and still run the menu's, which is held here
      if (!exitMotion && !exit.properties.includes('display')) {
        await expect(popup).toBeHidden()
        await expect(popup).toHaveCSS('display', 'none')
        await expect(button).toBeFocused()
        return
      }
      expect(exit.properties).toEqual(expect.arrayContaining(['opacity', 'transform']))
      // The closing menu is still painted while it shrinks, but cannot be clicked.
      // held: on a slow runner the menu would finish closing before the checks below
      expect(exit.middle.display).toBe('grid')
      expect(exit.middle.scale).toBeLessThan(0.8)
      expect(exit.middle.pointerEvents).toBe('none')
      await expect(button).toBeFocused()
      const took = await popup
        .locator('button, a')
        .first()
        .evaluate((item: HTMLElement) => {
          item.focus()
          return document.activeElement === item
        })
      expect(took, 'a closing item takes no focus').toBe(false)
      await expect(button).toBeFocused()
      if (path !== '/') expect(exit.content).toBe('visible')
      await motion.evaluate((m) => m.finish())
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
