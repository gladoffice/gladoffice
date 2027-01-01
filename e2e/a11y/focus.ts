// SPDX-License-Identifier: Apache-2.0
// The Tab walks of the accessibility scans (docs/spec/accessibility.md, Automated scan).
import type { Page } from '@playwright/test'

export interface Stop {
  at: string
  name: string
  /** the focus can be seen: an outline, or a look the blurred element has not */
  shows: boolean
  frame: boolean
  /** its size in CSS pixels */
  width: number
  height: number
  /** the middle of it is in the window and nothing covers it */
  seen: boolean
  /** a link in a line of text, which may be lower than a control (WCAG 2.5.8, Inline) */
  inline: boolean
}

/**
 * The focused element, followed into editor frames: where it is, its name as a screen reader
 * would start to read it, and whether its focus shows. It leaves the element focused.
 */
export function focusStop(page: Page): Promise<Stop> {
  return page.evaluate(() => {
    let doc: Document = document
    let element = doc.activeElement
    let frame = false
    while (element instanceof HTMLIFrameElement && element.contentDocument) {
      doc = element.contentDocument
      element = doc.activeElement
      frame = true
    }
    const nowhere = { width: 0, height: 0, seen: false, inline: false }
    if (!element || element === doc.body)
      return { at: 'body', name: '', shows: false, frame, ...nowhere }
    const el = element as HTMLElement
    const at = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className).split(' ').filter(Boolean).slice(0, 2).join('.')}`
    const labelled = el
      .getAttribute('aria-labelledby')
      ?.split(/\s+/)
      .map((id) => doc.getElementById(id)?.textContent ?? '')
      .join(' ')
    const name = (
      el.getAttribute('aria-label') ||
      labelled ||
      (el as HTMLInputElement).labels?.[0]?.textContent ||
      el.textContent?.trim() ||
      el.querySelector('img')?.alt ||
      el.getAttribute('title') ||
      el.getAttribute('placeholder') ||
      ''
    )
      .trim()
      .slice(0, 60)
    const settle = () => {
      // a looping animation (a spinner) cannot finish; it is no focus ring
      for (const animation of el.getAnimations({ subtree: true }))
        if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish()
    }
    settle()
    // a checkbox's label is clicked with it
    const target = (el.matches('[type=checkbox]') && el.closest('label')) || el
    const box = target.getBoundingClientRect()
    // a link that wraps has its middle between its lines: its first line's middle instead; a
    // table taller than the window has the middle of what shows
    const line = el.getClientRects()[0] ?? box
    const top = Math.max(line.top, 0)
    const bottom = Math.max(top, Math.min(line.bottom, doc.documentElement.clientHeight))
    const over = doc.elementFromPoint(line.x + line.width / 2, (top + bottom) / 2)
    const place = {
      width: Math.round(box.width * 10) / 10,
      height: Math.round(box.height * 10) / 10,
      // a conversion chip's link lies clear over its button
      seen: !!over && ((el.closest('.cmap-node') ?? el).contains(over) || over.contains(el)),
      inline: getComputedStyle(el).display === 'inline',
    }
    // text on a page, the article's title too: the caret shows it
    if (el.isContentEditable || el.matches('textarea.title'))
      return { at, name, shows: true, frame, ...place }
    const look = () => {
      settle()
      const style = getComputedStyle(el)
      return [
        style.outlineStyle === 'none' ? 'none' : `${style.outlineWidth} ${style.outlineColor}`,
        style.boxShadow,
        style.backgroundColor,
        style.borderColor,
        style.color,
        style.textDecorationLine,
        // a field in a frame with its unit or its name: the frame's edge changes
        ...(el.matches('input') ? [el.parentElement!, el.closest('label') ?? el] : []).map(
          (edge) => getComputedStyle(edge).borderColor,
        ),
      ].join('|')
    }
    const focused = look()
    // an outline is enough, the element's own or its stretched ::after's: a blur would close a
    // menu that the focus opened
    const after = getComputedStyle(el, '::after')
    const stretched = after.content !== 'none' && after.outlineStyle !== 'none'
    // a visually hidden checkbox has its ring on the drawn box beside it
    const drawn = el.offsetWidth <= 1 && el.nextElementSibling
    const beside = !!drawn && getComputedStyle(drawn).outlineStyle !== 'none'
    if (stretched || beside || /^[1-9][\d.]*px /.test(focused))
      return { at, name, shows: true, frame, ...place }
    el.blur()
    const blurred = look()
    ;(el as HTMLElement & { focus(o?: object): void }).focus({
      focusVisible: true,
      preventScroll: true,
    })
    return { at, name, shows: focused !== blurred, frame, ...place }
  })
}

/** Tab from the top of the page, at most `limit` times: the stops in order */
export async function tabWalk(page: Page, limit: number, key = 'Tab'): Promise<Stop[]> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const stops: Stop[] = []
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press(key)
    stops.push(await focusStop(page))
  }
  return stops
}
