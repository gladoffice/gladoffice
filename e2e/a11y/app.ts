// SPDX-License-Identifier: Apache-2.0
// The scans of the app's interface (docs/spec/accessibility.md, Automated scan): axe-core over
// the shell and the open editor, and of one panel or dialog its Tab stops and its fit at 200 %.
import type { Frame, Page } from '@playwright/test'
import { pictographs } from '../web/label-in-name-helpers'
import { report, scanFrame, type Finding } from './axe'
import { focusStop, type Stop } from './focus'

/**
 * What the scan judges: WCAG 2.1 A and AA. Contrast is left to ui-consistency.spec.ts, which
 * measures chrome text against its composed background in both themes on every push and leaves
 * document content out (docs/testing/ui-consistency.md); it does not open every dialog, so
 * `checkPart` measures it in those.
 */
const runOptions = {
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
  rules: { 'color-contrast': { enabled: false } },
  iframes: false,
  resultTypes: ['violations'],
}
const contrastOnly = {
  runOnly: { type: 'rule', values: ['color-contrast'] },
  iframes: false,
  resultTypes: ['violations'],
}

/**
 * Document content is the user's, not the interface (docs/spec/accessibility.md, Scope): a
 * page's text, a slide, a canvas, a viewer's content. Each selector says what it holds.
 */
const content = [
  // Docs' pages and any other editable text surface
  '[contenteditable="true"]',
  // the drawing surfaces: artboard, PDF pages, image, SVG, 3D, video frames
  'canvas',
  // a sandboxed frame that shows the user's own content (e-book, mail, a site's preview)
  'iframe[sandbox]',
]

/** the shell page and every same-origin frame of the active editor */
async function appFrames(page: Page): Promise<[Frame, string][]> {
  const frames: [Frame, string][] = [[page.mainFrame(), 'shell']]
  for (const frame of page.mainFrame().childFrames()) {
    const element = await frame.frameElement()
    const editorFrame = await element.evaluate(
      (el: Element) =>
        !!el.closest('.editor-panel:not([hidden])') &&
        el.hasAttribute('data-editor-kind') &&
        !el.hasAttribute('sandbox'),
    )
    if (editorFrame) frames.push([frame, 'editor frame'])
  }
  return frames
}

/** axe over the shell and the open editor; `only` limits it */
export async function scan(
  page: Page,
  where: string,
  only?: string,
  options: object = runOptions,
): Promise<Finding[]> {
  await page.evaluate(() => document.fonts.ready)
  const scope = { options, exclude: content, only, pictographs }
  const found: Finding[] = []
  let scanned = false
  for (const [frame, name] of await appFrames(page)) {
    const inFrame = await scanFrame(frame, `${where} (${name})`, scope)
    if (inFrame) scanned = true
    found.push(...(inFrame ?? []))
  }
  // a selector that matches nothing would pass without scanning anything
  if (!scanned) throw new Error(`${where}: ${only} matched nothing`)
  for (const finding of found) report('', finding)
  return found
}

/**
 * One open panel or dialog, `only`: axe, contrast in both themes, a name and a visible focus at
 * every Tab stop, and every stop within reach at 200 % zoom. The problems, one line each.
 */
export async function checkPart(page: Page, where: string, only: string): Promise<string[]> {
  const problems: string[] = []
  const say = (found: Finding[], theme = '') =>
    problems.push(
      ...found.map((f) => `${where}${theme}: ${f.rule}: ${f.targets.join(', ')} | ${f.html[0]}`),
    )
  say(await scan(page, where, only))
  const frames = await appFrames(page)
  for (const theme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    for (const [frame, name] of frames) {
      if (name !== 'shell')
        await frame.waitForFunction((to) => document.documentElement.dataset.theme === to, theme)
      await frame.evaluate(async () => {
        await new Promise((done) => requestAnimationFrame(() => setTimeout(done)))
        // a colour that fades over is measured at its end
        for (const fade of document.getAnimations())
          if (fade instanceof CSSTransition) fade.finish()
      })
    }
    say(await scan(page, where, only, contrastOnly), `, ${theme}`)
  }

  let frame = frames[0]![0]
  for (const [each] of frames) if (await each.locator(only).count()) frame = each
  const part = frame.locator(only).first()
  report('-aria', { where, tree: await part.ariaSnapshot() })

  await part.evaluate((root) => {
    // an element that stays from the part before would end the walk at once
    for (const el of document.querySelectorAll('[data-seen]')) el.removeAttribute('data-seen')
    ;[root as HTMLElement, ...root.querySelectorAll<HTMLElement>('*')]
      .find((el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.checkVisibility())
      ?.focus()
  })
  // the click that opened the part hides the ring; a key shows it
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  const standing = () =>
    part.evaluate((root) => {
      const { activeElement: active } = document
      if (!active || !root.contains(active) || active.hasAttribute('data-seen')) return false
      active.setAttribute('data-seen', '')
      return true
    })
  const stops: Stop[] = []
  while (stops.length < 120 && (await standing())) {
    const stop = await focusStop(page)
    stops.push(stop)
    if (!stop.name) problems.push(`${where}: a Tab stop without a name: ${stop.at}`)
    if (!stop.shows) problems.push(`${where}: no visible focus: ${stop.at} "${stop.name}"`)
    await page.keyboard.press('Tab')
  }
  report('-tab', { where, stops })

  const size = page.viewportSize()!
  await page.setViewportSize({ width: size.width / 2, height: size.height / 2 })
  const lost = await part.evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>('[data-seen]')]
      .filter((el) => {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        const box = el.getBoundingClientRect()
        if (!box.width) return false
        return (
          box.left < -1 ||
          box.top < -1 ||
          box.right > innerWidth + 1 ||
          // a scroll ends on a whole pixel, a box need not
          box.top > innerHeight - Math.min(box.height, 24) + 1
        )
      })
      .map((el) => {
        const { left, top, right } = el.getBoundingClientRect()
        const at = [left, top, right].map(Math.round).join(' ')
        return `${el.tagName}.${el.className} "${el.textContent?.trim().slice(0, 40)}" at ${at}`
      }),
  )
  problems.push(...lost.map((each) => `${where}: out of reach at 200 %: ${each}`))
  await page.setViewportSize(size)
  for (const problem of problems) report('-problems', problem)
  return problems
}
