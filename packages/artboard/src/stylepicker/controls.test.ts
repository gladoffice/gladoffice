// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The style picker's category chevrons, All styles, Clear filters, Close, Filters, both Backs,
// Start again and the first image of a Not sure? round (docs/spec/editors.md, Style picker).
import { render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import StylePicker from './StylePicker.svelte'
import { testCards, testPickerService } from './test-picker'

beforeAll(() => {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  // the picker's grid measures itself: every box is 1000 × 800 here
  globalThis.ResizeObserver = class {
    constructor(private callback: ResizeObserverCallback) {}
    observe(target: Element) {
      queueMicrotask(() =>
        this.callback(
          [{ target, contentRect: target.getBoundingClientRect() } as ResizeObserverEntry],
          this as never,
        ),
      )
    }
    unobserve() {}
    disconnect() {}
  } as never
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 1000,
  })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 800,
  })
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.scrollTo = () => {}
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
  localStorage.clear()
})

const ALL = testCards().map((c) => c.id)

/** a control of the picker, by its command */
const control = (picker: ParentNode, command: string) =>
  picker.querySelector<HTMLElement>(`[data-command="${command}"]`)
/** the Not sure? round's two pictures, by the command each carries */
const ROUND = {
  a: 'stylepicker.round.The first image',
  b: 'stylepicker.round.The second image',
} as const

async function openPicker() {
  const onClose = vi.fn()
  render(StylePicker, {
    service: testPickerService(),
    locale: 'en',
    docKind: 'design',
    counts: new Map(testCards().map((c) => [c.id, 1])),
    onPick: () => {},
    onClose,
  })
  await vi.waitFor(() => expect(document.querySelector('[data-style-card]')).toBeTruthy())
  const picker = document.querySelector<HTMLElement>('[data-style-picker]')!
  const names = () =>
    [...picker.querySelectorAll<HTMLElement>('[data-style-card]')].map((c) => c.dataset.styleCard)
  return { picker, names, onClose }
}

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await tick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  flushSync()
}

it('the category chevron expands and collapses its sub-categories without filtering', async () => {
  const { picker, names } = await openPicker()
  const chevron = picker.querySelector<HTMLButtonElement>(
    '[data-command="stylepicker.filters.Expand"][data-expand="printmaking"]',
  )!
  // one category is open at a time, so its sub-categories are the only ones there
  const subs = () => picker.querySelector('[data-style-subcategories]')
  expect([chevron.getAttribute('aria-label'), chevron.getAttribute('aria-expanded')]).toEqual([
    'Expand',
    'false',
  ])
  expect(subs()).toBeNull()
  chevron.click()
  await settle()
  expect([chevron.getAttribute('aria-label'), chevron.getAttribute('aria-expanded')]).toEqual([
    'Collapse',
    'true',
  ])
  expect(
    [...subs()!.querySelectorAll('[data-category]')].map((b) => b.textContent?.trim()),
  ).toEqual(['Relief', 'Screen'])
  // opening the tree chooses nothing
  expect(names()).toEqual(ALL)
  chevron.click()
  await settle()
  expect(chevron.getAttribute('aria-label')).toBe('Expand')
  expect(subs()).toBeNull()
})

it('All styles clears the chosen category', async () => {
  const { picker, names } = await openPicker()
  const all = control(picker, 'stylepicker.filters.All styles')!
  expect(all.getAttribute('aria-pressed')).toBe('true')
  picker.querySelector<HTMLButtonElement>('[data-category="printmaking"]')!.click()
  await settle()
  expect(names()).toEqual(['woodcut', 'risograph'])
  expect(all.getAttribute('aria-pressed')).toBe('false')
  all.click()
  await settle()
  expect(all.getAttribute('aria-pressed')).toBe('true')
  expect(picker.querySelector('[data-category="printmaking"]')!.getAttribute('aria-pressed')).toBe(
    'false',
  )
  expect(names()).toEqual(ALL)
})

it('Clear filters clears every facet and the category', async () => {
  const { picker, names } = await openPicker()
  expect(control(picker, 'stylepicker.filters.Clear filters')).toBeNull()
  picker.querySelector<HTMLButtonElement>('[data-category="design-movements"]')!.click()
  await settle()
  const era = picker.querySelector<HTMLSelectElement>('[data-facet="era"]')!
  era.value = [...era.options].find((o) => o.value.includes('1980'))!.value
  era.dispatchEvent(new Event('change', { bubbles: true }))
  await settle()
  expect(names()).toEqual(['memphis'])
  control(picker, 'stylepicker.filters.Clear filters')!.click()
  await settle()
  expect(names()).toEqual(ALL)
  expect(era.value).toBe('')
  expect(control(picker, 'stylepicker.filters.All styles')!.getAttribute('aria-pressed')).toBe(
    'true',
  )
  expect(control(picker, 'stylepicker.filters.Clear filters')).toBeNull()
})

it('the header Close closes the picker', async () => {
  const { picker, onClose } = await openPicker()
  control(picker, 'stylepicker.header.Close')!.click()
  expect(onClose).toHaveBeenCalledOnce()
})

it('Back from More styles like this returns to the full list', async () => {
  const { picker, names } = await openPicker()
  picker
    .querySelector<HTMLButtonElement>(
      '[data-style-card="woodcut"] [data-command="stylepicker.card.More styles like this"]',
    )!
    .click()
  await settle()
  expect(picker.querySelector('[data-list-title]')!.textContent).toContain('More like Woodcut')
  expect(names()).not.toContain('woodcut')
  expect(control(picker, 'stylepicker.list.Any style')).toBeNull()
  control(picker, 'stylepicker.list.Back')!.click()
  await settle()
  expect(picker.querySelector('[data-list-title]')).toBeNull()
  expect(control(picker, 'stylepicker.list.Any style')).not.toBeNull()
  expect(names()).toEqual(ALL)
})

it('Back leaves Not sure? from a round and from its result', async () => {
  const { picker, names } = await openPicker()
  control(picker, 'stylepicker.header.Not sure?')!.click()
  await settle()
  expect(picker.querySelector('[data-style-round]')).not.toBeNull()
  expect(picker.querySelector('[data-list-title]')!.textContent).toContain(
    'Which do you like more?',
  )
  control(picker, 'stylepicker.list.Back')!.click()
  await settle()
  expect(picker.querySelector('[data-style-round]')).toBeNull()
  expect(control(picker, 'stylepicker.list.Any style')).not.toBeNull()
  expect(names()).toEqual(ALL)
  // and from the styles it found
  control(picker, 'stylepicker.header.Not sure?')!.click()
  await settle()
  for (let i = 0; i < 3; i++) {
    control(picker, 'stylepicker.round.The second image')!.click()
    await settle()
  }
  expect(picker.querySelector('[data-list-title]')!.textContent).toContain('Styles for you')
  control(picker, 'stylepicker.list.Back')!.click()
  await settle()
  expect(picker.querySelector('[data-list-title]')).toBeNull()
  expect(names()).toEqual(ALL)
})

it('Start again after the styles it found begins a new round', async () => {
  const { picker } = await openPicker()
  control(picker, 'stylepicker.header.Not sure?')!.click()
  await settle()
  for (let i = 0; i < 3; i++) {
    control(picker, ROUND.b)!.click()
    await settle()
  }
  expect(picker.querySelector('[data-list-title]')!.textContent).toContain('Styles for you')
  const again = picker.querySelector<HTMLButtonElement>('.start-again')!
  expect(again.textContent!.trim()).toBe('Start again')
  again.click()
  await settle()
  expect(picker.querySelector('[data-style-round]')).not.toBeNull()
  expect(picker.querySelector('[data-list-title]')!.textContent).toContain(
    'Which do you like more?',
  )
  expect(picker.querySelector('.start-again')).toBeNull()
})

it('the header Filters button opens and closes the filters drawer', async () => {
  const { picker } = await openPicker()
  const toggle = picker.querySelector<HTMLButtonElement>('.filters-toggle')!
  const drawer = () => picker.querySelector<HTMLElement>('aside.filters')!
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(drawer().classList.contains('open')).toBe(false)
  toggle.click()
  await settle()
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(drawer().classList.contains('open')).toBe(true)
  toggle.click()
  await settle()
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(drawer().classList.contains('open')).toBe(false)
})

it('choosing the first image in every round ranks other styles than the second', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.25)
  const run = async (side: 'a' | 'b') => {
    const { picker, names } = await openPicker()
    control(picker, 'stylepicker.header.Not sure?')!.click()
    await settle()
    const first = control(picker, ROUND[side])!
    expect(first.getAttribute('aria-label')).toBe(
      side === 'a' ? 'The first image' : 'The second image',
    )
    for (let i = 0; i < 3; i++) {
      control(picker, ROUND[side])!.click()
      await settle()
    }
    expect(picker.querySelector('[data-style-round]')).toBeNull()
    const out = names()
    document.body.replaceChildren()
    return out
  }
  const a = await run('a')
  const b = await run('b')
  expect(a.length).toBeGreaterThan(0)
  expect(a.slice(0, 3)).not.toEqual(b.slice(0, 3))
})
