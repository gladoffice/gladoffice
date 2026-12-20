// SPDX-License-Identifier: Apache-2.0
// Shared header-menu motion (docs/spec/shell.md, Language menu).
import { expect, test, type Locator } from '@playwright/test'

const easing = 'cubic-bezier(0.24, 0.22, 0.015, 1.56)'

async function finish(popup: Locator): Promise<void> {
  await popup.evaluate((element) => {
    for (const animation of [...element.getAnimations(), ...element.parentElement!.getAnimations()])
      animation.finish()
  })
}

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

    test(`the ${subject} opens and closes with the shared pop transition`, async ({
      page,
      browserName,
    }) => {
      // Checked by hand in Safari (TODO.md, owner checks).
      test.skip(
        browserName === 'webkit',
        'headless WebKit on Linux draws its first frame after the 0.2 s transition has ended',
      )
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      // Under load one long frame can still end the 0.2 s transition before transitionrun
      // pauses it (Chromium, cold start); slow the page's animation clock there so it cannot.
      // Every check below sets currentTime itself, so the rate changes nothing it measures.
      if (browserName === 'chromium') {
        const cdp = await page.context().newCDPSession(page)
        await cdp.send('Animation.enable')
        await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.05 })
      }
      await page.goto(path)
      // Home draws its template strip shortly after load; a long frame then could end the
      // 0.2 s transition before transitionrun is dispatched, so open the menu after it.
      if (path === '/')
        await expect(page.locator('.templates-section [data-strip-row]').first()).toBeVisible()
      const button = page.locator('.language-button')
      const popup = page.locator('.language-list')
      // Pause the real CSS transitions as they start so their frames can be inspected
      // independently of machine load, including the native disclosure's exit.
      await page.evaluate(() => {
        document.addEventListener('transitionrun', (event) => {
          if (
            !(event.target instanceof HTMLElement) ||
            !event.target.matches('.language-list, .language-menu')
          )
            return
          for (const animation of event.target.getAnimations()) animation.pause()
        })
      })
      if (javaScriptEnabled) await button.press('ArrowDown')
      // With JavaScript off the page runs no listener of the test, so the 0.2 s transition
      // could end before it is seen (Firefox): open the disclosure as Enter does and pause
      // its transition in one call. The reduced-motion test opens it with Enter.
      else
        await button.evaluate((summary) => {
          summary.closest('details')!.open = true
          const list = summary.parentElement!.querySelector<HTMLElement>('.language-list')!
          void getComputedStyle(list).opacity
          for (const animation of [...list.getAnimations(), ...list.parentElement!.getAnimations()])
            animation.pause()
        })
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
      await finish(popup)
      const opened = await sample(popup, 200)
      expect(opened.opacity).toBe(1)
      expect(opened.scale).toBe(1)

      // A browser that cannot transition display (Firefox 153) closes the menu at once.
      const exitMotion = await popup.evaluate((element) => {
        const probe = document.createElement('div')
        probe.style.transition = 'display 1s allow-discrete'
        element.parentElement!.append(probe)
        void getComputedStyle(probe).display
        probe.style.display = 'none'
        const running = probe.getAnimations().length > 0
        probe.remove()
        return running
      })
      if (javaScriptEnabled) await page.keyboard.press('Escape')
      else await button.press('Enter')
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
        expect(
          await popup.evaluate(
            (element) =>
              getComputedStyle(element.parentElement!, '::details-content').contentVisibility,
          ),
        ).toBe('visible')
      }
      await finish(popup)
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
