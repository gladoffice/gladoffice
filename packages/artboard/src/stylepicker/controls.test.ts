// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The style picker's category chevrons, All styles, Clear filters, Close and both Backs, and
// the first image of a Not sure? round (docs/spec/editors.md, Style picker).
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

const button = (name: string, root: ParentNode = document.body) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
  )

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
  const row = [...picker.querySelectorAll('.category-row')].find(
    (r) => r.querySelector('.category')?.textContent?.trim() === 'Printmaking',
  )!
  const chevron = row.querySelector<HTMLButtonElement>('.expand')!
  const subs = () => row.parentElement!.querySelector('[data-style-subcategories]')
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
  expect([...subs()!.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual([
    'Relief',
    'Screen',
  ])
  // opening the tree chooses nothing
  expect(names()).toEqual(ALL)
  chevron.click()
  await settle()
  expect(chevron.getAttribute('aria-label')).toBe('Expand')
  expect(subs()).toBeNull()
})

it('All styles clears the chosen category', async () => {
  const { picker, names } = await openPicker()
  const all = button('All styles', picker)!
  expect(all.getAttribute('aria-pressed')).toBe('true')
  button('Printmaking', picker)!.click()
  await settle()
  expect(names()).toEqual(['woodcut', 'risograph'])
  expect(all.getAttribute('aria-pressed')).toBe('false')
  all.click()
  await settle()
  expect(all.getAttribute('aria-pressed')).toBe('true')
  expect(button('Printmaking', picker)!.getAttribute('aria-pressed')).toBe('false')
  expect(names()).toEqual(ALL)
})

it('Clear filters clears every facet and the category', async () => {
  const { picker, names } = await openPicker()
  expect(button('Clear filters', picker)).toBeUndefined()
  button('Design movements', picker)!.click()
  await settle()
  const era = [...picker.querySelectorAll('label.facet')]
    .find((l) => l.textContent?.trim().startsWith('Era'))!
    .querySelector('select')!
  era.value = [...era.options].find((o) => o.value.includes('1980'))!.value
  era.dispatchEvent(new Event('change', { bubbles: true }))
  await settle()
  expect(names()).toEqual(['memphis'])
  button('Clear filters', picker)!.click()
  await settle()
  expect(names()).toEqual(ALL)
  expect(era.value).toBe('')
  expect(button('All styles', picker)!.getAttribute('aria-pressed')).toBe('true')
  expect(button('Clear filters', picker)).toBeUndefined()
})

it('the header Close closes the picker', async () => {
  const { picker, onClose } = await openPicker()
  picker.querySelector<HTMLButtonElement>('.close[aria-label="Close"]')!.click()
  expect(onClose).toHaveBeenCalledOnce()
})

it('Back from More styles like this returns to the full list', async () => {
  const { picker, names } = await openPicker()
  picker.querySelector<HTMLButtonElement>('[data-style-card="woodcut"] [data-similar]')!.click()
  await settle()
  expect(picker.querySelector('.list-title')!.textContent).toContain('More like Woodcut')
  expect(names()).not.toContain('woodcut')
  expect(picker.querySelector('[data-any-style]')).toBeNull()
  button('Back', picker)!.click()
  await settle()
  expect(picker.querySelector('.list-title')).toBeNull()
  expect(picker.querySelector('[data-any-style]')).not.toBeNull()
  expect(names()).toEqual(ALL)
})

it('Back leaves Not sure? from a round and from its result', async () => {
  const { picker, names } = await openPicker()
  button('Not sure?', picker)!.click()
  await settle()
  expect(picker.querySelector('[data-style-round]')).not.toBeNull()
  expect(picker.querySelector('.list-title')!.textContent).toContain('Which do you like more?')
  button('Back', picker)!.click()
  await settle()
  expect(picker.querySelector('[data-style-round]')).toBeNull()
  expect(picker.querySelector('[data-any-style]')).not.toBeNull()
  expect(names()).toEqual(ALL)
  // and from the styles it found
  button('Not sure?', picker)!.click()
  await settle()
  for (let i = 0; i < 3; i++) {
    picker.querySelector<HTMLButtonElement>('[data-round-side="b"]')!.click()
    await settle()
  }
  expect(picker.querySelector('.list-title')!.textContent).toContain('Styles for you')
  button('Back', picker)!.click()
  await settle()
  expect(picker.querySelector('.list-title')).toBeNull()
  expect(names()).toEqual(ALL)
})

it('choosing the first image in every round ranks other styles than the second', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.25)
  const run = async (side: 'a' | 'b') => {
    const { picker, names } = await openPicker()
    button('Not sure?', picker)!.click()
    await settle()
    const first = picker.querySelector<HTMLButtonElement>(`[data-round-side="${side}"]`)!
    expect(first.getAttribute('aria-label')).toBe(
      side === 'a' ? 'The first image' : 'The second image',
    )
    for (let i = 0; i < 3; i++) {
      picker.querySelector<HTMLButtonElement>(`[data-round-side="${side}"]`)!.click()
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
