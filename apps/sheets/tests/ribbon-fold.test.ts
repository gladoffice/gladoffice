// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// When the window is narrower than the ribbon, groups fold from the right into a
// "group ▾" button that opens the whole group, as in Excel; nothing scrolls away.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Chrome from '../src/chrome/Chrome.svelte'
import { click, mountChromePart, type Mounted } from './chrome-harness'

let mounted: Mounted | undefined
let resize: (() => void) | undefined
let available = 1000

beforeEach(() => {
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) {
      resize = callback
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
})
afterEach(() => {
  mounted?.destroy()
  mounted = undefined
})

// jsdom has no layout: an open group is 200px wide (160px with icon-only buttons),
// a folded one 80px.
function layOut(ribbon: HTMLElement): void {
  Object.defineProperty(ribbon, 'clientWidth', { configurable: true, get: () => available })
  Object.defineProperty(ribbon, 'scrollWidth', {
    configurable: true,
    get: () =>
      [...ribbon.querySelectorAll(':scope > .ribbon-group')].reduce(
        (sum, group) =>
          sum +
          (group.classList.contains('folded')
            ? 80
            : ribbon.classList.contains('compact')
              ? 160
              : 200),
        0,
      ),
  })
}

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await tick()
  flushSync()
}

const groups = (target: HTMLElement) => [
  ...target.querySelectorAll<HTMLElement>('.ribbon > .ribbon-group'),
]

describe('ribbon folding', () => {
  it('folds groups from the right until the band fits, and unfolds when it widens', async () => {
    mounted = mountChromePart(Chrome, {})
    const ribbon = mounted.target.querySelector<HTMLElement>('.ribbon')!
    layOut(ribbon)
    const count = groups(mounted.target).length
    expect(count).toBeGreaterThan(4)

    available = 200 * count
    resize!()
    await settle()
    expect(groups(mounted.target).filter((g) => g.classList.contains('folded'))).toHaveLength(0)

    available = 160 * count - 200
    resize!()
    await settle()
    const folded = groups(mounted.target).map((g) => g.classList.contains('folded'))
    // compact, still 200px over; each fold saves 80px, so three groups fold, all at the end
    expect(folded.filter(Boolean)).toHaveLength(3)
    expect(folded.slice(-3)).toEqual([true, true, true])
    expect(ribbon.scrollWidth).toBeLessThanOrEqual(ribbon.clientWidth)

    available = 200 * count
    resize!()
    await settle()
    expect(groups(mounted.target).some((g) => g.classList.contains('folded'))).toBe(false)
  })

  it('a folded group opens its full contents and closes after a command', async () => {
    mounted = mountChromePart(Chrome, {})
    const ribbon = mounted.target.querySelector<HTMLElement>('.ribbon')!
    layOut(ribbon)
    available = 160 * groups(mounted.target).length - 100
    resize!()
    await settle()
    const last = groups(mounted.target).at(-1)!
    const toggle = last.querySelector<HTMLButtonElement>('.ribbon-group-fold')!
    expect(toggle.textContent?.trim()).toBe(last.getAttribute('aria-label'))
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const pop = mounted.target.querySelector<HTMLElement>('.ribbon-group-pop')!
    const command = [...pop.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => !b.hasAttribute('aria-haspopup') && !b.disabled,
    )!
    expect(command).toBeDefined()
    click(command)
    expect(mounted.target.querySelector('.ribbon-group-pop')).toBeNull()
  })
})

describe('shrinking in stages', () => {
  it('drops the labels under large buttons before folding any group', async () => {
    mounted = mountChromePart(Chrome, {})
    const ribbon = mounted.target.querySelector<HTMLElement>('.ribbon')!
    layOut(ribbon)
    const count = groups(mounted.target).length
    available = 200 * count - 20
    resize!()
    await settle()
    expect(ribbon.classList.contains('compact')).toBe(true)
    expect(groups(mounted.target).some((g) => g.classList.contains('folded'))).toBe(false)
    available = 200 * count
    resize!()
    await settle()
    expect(ribbon.classList.contains('compact')).toBe(false)
  })

  it('folds every group when even one is too wide for the window', async () => {
    mounted = mountChromePart(Chrome, {})
    const ribbon = mounted.target.querySelector<HTMLElement>('.ribbon')!
    layOut(ribbon)
    available = 80 * groups(mounted.target).length
    resize!()
    await settle()
    expect(groups(mounted.target).every((g) => g.classList.contains('folded'))).toBe(true)
  })
})

describe('a folded group of AI controls', () => {
  it('a folded group of AI controls is hidden until a provider is configured', async () => {
    mounted = mountChromePart(Chrome, {})
    const ribbon = mounted.target.querySelector<HTMLElement>('.ribbon')!
    layOut(ribbon)
    // a phone: every group folds, on every tab
    available = 0
    resize!()
    await settle()
    const aiFolds = () =>
      groups(mounted!.target)
        .filter(
          (g) =>
            g.querySelector('.ribbon-group-fold')?.classList.contains('gladoffice-ai') === true,
        )
        .map((g) => g.getAttribute('aria-label'))
    // Home has no AI group (the shell's AI button opens the panel)
    expect(aiFolds()).toEqual([])
    // Review's Language group holds only Translate, an AI menu: it folds into an AI button
    // the AI gate hides (apps/web/src/ai-gate.css, the group left without another control)
    const review = [
      ...mounted.target.querySelectorAll<HTMLButtonElement>('.gladoffice-ribbon-tab'),
    ].find((tab) => tab.textContent?.trim() === 'Review')!
    click(review)
    await settle()
    expect(aiFolds()).toEqual(['Language'])
  })
})

describe('an open folded group', () => {
  it('stays open while the workbook publishes new state', async () => {
    mounted = mountChromePart(Chrome, {})
    const ribbon = mounted.target.querySelector<HTMLElement>('.ribbon')!
    layOut(ribbon)
    available = 160 * groups(mounted.target).length - 100
    resize!()
    await settle()
    click(groups(mounted.target).at(-1)!.querySelector<HTMLButtonElement>('.ribbon-group-fold')!)
    expect(mounted.target.querySelector('.ribbon-group-pop')).not.toBeNull()
    // Selecting a cell, focusing the grid… every change republishes the snapshot.
    mounted.chrome.publish({ ...mounted.chrome.snapshot })
    await settle()
    expect(mounted.target.querySelector('.ribbon-group-pop')).not.toBeNull()
  })

  it.each(['a font arrives', 'the window is resized'])(
    'keeps the list open in it when %s, and is measured again once it closes',
    async (what) => {
      const fonts = Object.assign(new EventTarget(), {
        status: 'loaded',
        [Symbol.iterator]: () => [][Symbol.iterator](),
      })
      Object.defineProperty(document, 'fonts', { configurable: true, value: fonts })
      try {
        mounted = mountChromePart(Chrome, {})
        const ribbon = mounted.target.querySelector<HTMLElement>('.ribbon')!
        layOut(ribbon)
        available = 80 * groups(mounted.target).length
        resize!()
        await settle()
        // the open group's own observer comes after it
        const ribbonResized = resize!
        const number = mounted.target.querySelector<HTMLElement>(
          '.ribbon-group[aria-label="Number"] .ribbon-group-fold',
        )!
        click(number)
        click(
          mounted.target.querySelector<HTMLElement>('.ribbon-group-pop [aria-haspopup="listbox"]')!,
        )
        const list = mounted.target.querySelector('[role="listbox"]')
        expect(list).not.toBeNull()
        // every group fits now
        available = 200 * groups(mounted.target).length
        if (what === 'a font arrives') fonts.dispatchEvent(new Event('loadingdone'))
        else ribbonResized()
        await settle()
        expect(mounted.target.querySelector('[role="listbox"]')).toBe(list)
        click(number)
        await settle()
        expect(mounted.target.querySelector('.ribbon-group.folded')).toBeNull()
      } finally {
        Reflect.deleteProperty(document, 'fonts')
      }
    },
  )
})

describe('a folded group wider than the window', () => {
  const offsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')!
  afterEach(() => Object.defineProperty(HTMLElement.prototype, 'offsetWidth', offsetWidth))

  it('a folded group wider than the window clamps to the left edge without an effect loop', async () => {
    mounted = mountChromePart(Chrome, {})
    const ribbon = mounted.target.querySelector<HTMLElement>('.ribbon')!
    layOut(ribbon)
    available = 80 * groups(mounted.target).length
    resize!()
    await settle()
    // A phone: the Font group's popup is as wide as the window itself.
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get() {
        return (this as HTMLElement).classList.contains('ribbon-group-pop') ? window.innerWidth : 0
      },
    })
    const fold = groups(mounted.target).at(-1)!.querySelector<HTMLElement>('.ribbon-group-fold')!
    fold.getBoundingClientRect = () => ({ left: 300, bottom: 40 }) as DOMRect
    click(fold)
    await settle()
    const pop = mounted.target.querySelector<HTMLElement>('.ribbon-group-pop')!
    expect(pop).not.toBeNull()
    expect(pop.style.left).toBe('8px')
    expect(pop.style.top).toBe('44px')
  })

  it('a folded group that fits opens under its button', async () => {
    mounted = mountChromePart(Chrome, {})
    const ribbon = mounted.target.querySelector<HTMLElement>('.ribbon')!
    layOut(ribbon)
    available = 80 * groups(mounted.target).length
    resize!()
    await settle()
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get() {
        return (this as HTMLElement).classList.contains('ribbon-group-pop') ? 200 : 0
      },
    })
    const fold = groups(mounted.target).at(-1)!.querySelector<HTMLElement>('.ribbon-group-fold')!
    fold.getBoundingClientRect = () => ({ left: 100, bottom: 40 }) as DOMRect
    click(fold)
    await settle()
    expect(mounted.target.querySelector<HTMLElement>('.ribbon-group-pop')!.style.left).toBe('100px')
    // near the right edge it moves left just enough to stay 8px inside the window
    click(fold)
    fold.getBoundingClientRect = () => ({ left: window.innerWidth - 50, bottom: 40 }) as DOMRect
    click(fold)
    await settle()
    expect(mounted.target.querySelector<HTMLElement>('.ribbon-group-pop')!.style.left).toBe(
      `${window.innerWidth - 208}px`,
    )
  })
})

describe('the AI gate', () => {
  it('keeps folded groups while AI is off (it hides only groups left without a control)', async () => {
    // jsdom applies no stylesheet; run the gate's real selector against the real DOM.
    const css = readFileSync(resolve(process.cwd(), '../web/src/ai-gate.css'), 'utf8')
    const selector = /(:root\[data-gladoffice-ai='off'\][\s\S]*?\))\s*\{/
      .exec(css)![1]!
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(":root[data-gladoffice-ai='off']", '')
      .trim()
    mounted = mountChromePart(Chrome, {})
    const ribbon = mounted.target.querySelector<HTMLElement>('.ribbon')!
    layOut(ribbon)
    available = 160 * groups(mounted.target).length - 300
    resize!()
    await settle()
    const folded = groups(mounted.target).filter((g) => g.classList.contains('folded'))
    expect(folded.length).toBeGreaterThan(0)
    for (const group of folded)
      expect(group.matches(selector), group.getAttribute('aria-label')!).toBe(false)
  })
})

describe('the focus when the ribbon is measured again', () => {
  it('stays on a folded group, and goes into the group once it unfolds', async () => {
    mounted = mountChromePart(Chrome, {})
    const ribbon = mounted.target.querySelector<HTMLElement>('.ribbon')!
    layOut(ribbon)
    const count = groups(mounted.target).length
    available = 160 * count - 200
    resize!()
    await settle()
    const last = () => groups(mounted!.target).at(-1)!
    const fold = last().querySelector<HTMLButtonElement>('.ribbon-group-fold')!
    fold.focus()
    // a second fit starts before the first has ended
    resize!()
    await tick()
    resize!()
    await settle()
    expect(fold.isConnected).toBe(false)
    expect(document.activeElement).toBe(last().querySelector('.ribbon-group-fold'))

    available = 200 * count
    resize!()
    await settle()
    expect(last().classList.contains('folded')).toBe(false)
    expect(last().contains(document.activeElement)).toBe(true)

    // the focus is never taken from where the user has put it since
    available = 160 * count - 200
    const elsewhere = document.body.appendChild(document.createElement('input'))
    resize!()
    await tick()
    elsewhere.focus()
    await settle()
    expect(document.activeElement).toBe(elsewhere)
    elsewhere.remove()
  })
})
