// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The spotlight on a shown command (docs/spec/command-search.md, The spotlight).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { highlight } from '../src/command-search/open'
import { spotlight } from '../src/spotlight'

const ring = () => document.querySelector<HTMLElement>('.gladoffice-spotlight')

function target(box = { left: 100, top: 50, width: 80, height: 24 }) {
  const button = document.body.appendChild(document.createElement('button'))
  button.getBoundingClientRect = () =>
    ({ ...box, right: box.left + box.width, bottom: box.top + box.height }) as DOMRect
  return button
}

function reduced(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' && matches,
  }))
}

beforeEach(() => {
  vi.useFakeTimers()
  reduced(false)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe('spotlight', () => {
  it('the spotlight draws a scrim with a cut-out and an accent ring around the target, and lets clicks through', () => {
    const button = target()
    spotlight(button)
    const shown = ring()!
    expect(shown).not.toBeNull()
    expect(shown.getAttribute('aria-hidden')).toBe('true')
    // the cut-out: the target's box and 4 px around it
    expect([shown.style.left, shown.style.top, shown.style.width, shown.style.height]).toEqual([
      '96px',
      '46px',
      '88px',
      '32px',
    ])
    expect(button.hasAttribute('data-spotlight')).toBe(true)
    // its styles: tokens only, the scrim as its shadow, no pointer events, a ring that pulses twice
    const css = document.querySelector('style[data-gladoffice-spotlight]')!.textContent!
    expect(css).toMatch(/border: 2px solid var\(--spotlight-ring\)/)
    expect(css).toMatch(/box-shadow: 0 0 0 \d+vmax var\(--spotlight-scrim\)/)
    expect(css).toMatch(/pointer-events: none/)
    expect(css).toMatch(/animation: gladoffice-spotlight-pulse [^;]* 2;/)
    // the scrim is 45 % black in both themes; the ring is no error red
    const tokens = readFileSync(join(__dirname, '../src/tokens.css'), 'utf8')
    expect(tokens.match(/--spotlight-scrim: ([^;]+);/g)).toEqual([
      '--spotlight-scrim: rgb(0 0 0 / 45%);',
    ])
    expect(tokens).toMatch(/--spotlight-ring: #3276cd;/)
  })

  it('the spotlight lasts about 2 s, then fades out', () => {
    const button = target()
    spotlight(button)
    vi.advanceTimersByTime(1900)
    expect(ring()!.classList.contains('is-leaving')).toBe(false)
    vi.advanceTimersByTime(150)
    expect(ring()!.classList.contains('is-leaving')).toBe(true)
    vi.advanceTimersByTime(300)
    expect(ring()).toBeNull()
    expect(button.hasAttribute('data-spotlight')).toBe(false)
  })

  it.each([
    ['pointerdown', () => new PointerEvent('pointerdown', { bubbles: true })],
    ['keydown', () => new KeyboardEvent('keydown', { key: 'a', bubbles: true })],
    ['wheel', () => new WheelEvent('wheel', { bubbles: true })],
    ['resize', () => new Event('resize')],
  ])('the spotlight ends at once on %s', (type, event) => {
    const button = target()
    spotlight(button)
    const at = type === 'resize' ? window : button
    at.dispatchEvent(event())
    expect(ring()).toBeNull()
    expect(button.hasAttribute('data-spotlight')).toBe(false)
  })

  it('with reduced motion the spotlight is steady for the same time and ends without a fade', () => {
    reduced(true)
    spotlight(target())
    const css = document.querySelector('style[data-gladoffice-spotlight]')!.textContent!
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\)\s*\{\s*\.gladoffice-spotlight,\s*\.gladoffice-spotlight::after\s*\{\s*animation: none;\s*transition: none;/,
    )
    vi.advanceTimersByTime(1990)
    expect(ring()).not.toBeNull()
    vi.advanceTimersByTime(20)
    expect(ring()).toBeNull()
  })

  it('the spotlight follows the target when the layout moves it, and one spotlight shows at a time', () => {
    const box = { left: 10, top: 10, width: 20, height: 20 }
    const button = target(box)
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      frames.push(callback),
    )
    spotlight(button)
    box.top = 200
    frames.shift()!(0)
    expect(ring()!.style.top).toBe('196px')
    // a second one ends the first
    const other = target()
    spotlight(other)
    expect(document.querySelectorAll('.gladoffice-spotlight')).toHaveLength(1)
    expect(button.hasAttribute('data-spotlight')).toBe(false)
    // a target that leaves the document ends it
    other.remove()
    frames.at(-1)!(0)
    expect(ring()).toBeNull()
  })

  it('the spotlight of a control in an editor frame covers the page around the frame too, and a press there ends it', () => {
    const frame = document.body.appendChild(document.createElement('iframe'))
    frame.getBoundingClientRect = () => ({ left: 0, top: 40, width: 800, height: 600 }) as DOMRect
    const inner = frame.contentDocument!
    const button = inner.body.appendChild(inner.createElement('button'))
    button.getBoundingClientRect = () =>
      ({ left: 100, top: 50, width: 80, height: 24, right: 180, bottom: 74 }) as DOMRect
    spotlight(button)
    // drawn in the page, the frame's offset added; nothing in the frame
    expect(inner.querySelector('.gladoffice-spotlight')).toBeNull()
    expect([ring()!.style.left, ring()!.style.top]).toEqual(['96px', '86px'])
    expect(document.querySelector('style[data-gladoffice-spotlight]')).not.toBeNull()
    // a press on the page (the tab bar) ends it, as one in the frame does
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(ring()).toBeNull()
    spotlight(button)
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    expect(ring()).toBeNull()
  })
})

it('a shown control whose scroll was dropped is scrolled to again while it is spotlit', async () => {
  const button = target()
  const scrolls: ScrollIntoViewOptions[] = []
  button.scrollIntoView = (options) => void scrolls.push(options as ScrollIntoViewOptions)
  void highlight(button)
  await vi.advanceTimersByTimeAsync(1_000)
  // the first glides; one after it jumps, so nothing drops it
  expect(scrolls[0]).toEqual({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  expect(scrolls[1]).toEqual({ block: 'nearest', inline: 'nearest' })
  // the person scrolls: the control is left where they put it
  window.dispatchEvent(new WheelEvent('wheel'))
  const count = scrolls.length
  await vi.advanceTimersByTimeAsync(1_000)
  expect(scrolls).toHaveLength(count)
})
