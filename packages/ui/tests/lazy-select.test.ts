// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
// LazySelect (docs/spec/shell.md, UI consistency: Selects are our own): a field of an editor's
// opening draws the closed Select at once and loads Select later; once it is in, the Select
// takes its place (its parity with a native select: select-parity.test.ts). These tests run
// in order: the first ones before Select is in.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Harness, { type Handle, type Logged } from './fixtures/SelectParity.svelte'

const FRUIT = [
  { value: 'apple', label: 'Apple', disabled: true },
  { value: 'pear', label: 'Pear' },
  { value: 'plum', label: 'Plum' },
]

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  document.body.replaceChildren()
})

function setup(initial?: string) {
  const target = document.body.appendChild(document.createElement('div'))
  const log: Logged[] = []
  let handle!: Handle
  const app = mount(Harness, {
    target,
    props: {
      kind: 'lazy',
      options: FRUIT,
      initial,
      name: 'fruit',
      log,
      expose: (h: Handle) => (handle = h),
    },
  })
  flushSync()
  cleanups.push(() => void unmount(app))
  const trigger = () => target.querySelector<HTMLButtonElement>('[role="combobox"]')!
  const form = () => [...new FormData(handle.form)].map(([k, v]) => [k, String(v)])
  return { target, log, handle: () => handle, trigger, form }
}

/** the drawn field, not yet the Select (which brings a host of its own inside) */
const drawn = (target: HTMLElement) =>
  target.querySelectorAll('.gladoffice-select-host').length === 1

describe('LazySelect', () => {
  it('draws the closed Select at once, before Select is in', () => {
    const s = setup('plum')
    expect(drawn(s.target)).toBe(true)
    const trigger = s.trigger()
    expect(trigger.getAttribute('aria-label')).toBe('Fruit')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(trigger.getAttribute('value')).toBe('plum')
    expect(trigger.closest('.menu-select.gladoffice-select')).not.toBeNull()
    expect(trigger.querySelector('.menu-select-value')?.textContent).toBe('Plum')
    expect(s.form()).toEqual([['fruit', 'plum']])
  })

  it('takes the first enabled option for an undefined binding, with no event, before Select is in', () => {
    const s = setup()
    expect(s.handle().value).toBe('pear')
    expect(s.trigger().querySelector('.menu-select-value')?.textContent).toBe('Pear')
    expect(s.log).toEqual([])
  })

  it('opens the list of a click given before Select was in, with focus on the field', async () => {
    const s = setup('pear')
    expect(drawn(s.target)).toBe(true)
    s.trigger().focus()
    s.trigger().click()
    await vi.waitFor(() => expect(s.target.querySelector('[role="listbox"]')).not.toBeNull())
    expect(document.activeElement).toBe(s.trigger())
    s.target
      .querySelectorAll<HTMLElement>('[role="option"]')[2]!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    flushSync()
    expect(s.handle().value).toBe('plum')
    expect(s.log.map((e) => e.type)).toEqual(['input', 'change'])
    expect(s.form()).toEqual([['fruit', 'plum']])
  })

  it('is the Select at once when Select is in', () => {
    const s = setup('plum')
    expect(drawn(s.target)).toBe(false)
    expect(s.trigger().querySelector('.menu-select-value')?.textContent).toBe('Plum')
    s.trigger().click()
    flushSync()
    expect(s.target.querySelector('[role="listbox"]')).not.toBeNull()
  })
})

/** a LazySelect whose Select is not in yet: a fresh module graph each time */
async function cold(props: Record<string, unknown>) {
  vi.resetModules()
  const svelte = await import('svelte')
  const { default: LazySelect } = await import('../src/svelte/LazySelect.svelte')
  const target = document.body.appendChild(document.createElement('div'))
  const app = svelte.mount(LazySelect, {
    target,
    props: { options: FRUIT, label: 'Fruit', ...props } as never,
  })
  svelte.flushSync()
  cleanups.push(() => void svelte.unmount(app))
  const trigger = () => target.querySelector<HTMLButtonElement>('[role="combobox"]')!
  /** waits until the Select is in (its host inside the drawn one) */
  const swapped = () => vi.waitFor(() => expect(drawn(target)).toBe(false))
  return { target, trigger, swapped, flushSync: svelte.flushSync }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** a pointer event with its id and place (jsdom's PointerEvent takes neither from its init) */
function pointer(
  type: string,
  { pointerId, clientX, clientY }: { pointerId: number; clientX: number; clientY: number },
) {
  const event = new PointerEvent(type, { bubbles: true, button: 0 })
  for (const [key, value] of Object.entries({ pointerId, clientX, clientY }))
    Object.defineProperty(event, key, { value })
  return event
}

const focusedOption = () =>
  (document.activeElement as HTMLElement | null)?.getAttribute('data-value') ?? null

describe('LazySelect before Select is in', () => {
  it('carries every attribute of the field, data-command among them', async () => {
    const c = await cold({ value: 'pear', 'data-command': 'fruit.pick', title: 'Fruit' })
    expect(drawn(c.target)).toBe(true)
    expect(c.trigger().dataset.command).toBe('fruit.pick')
    expect(c.trigger().title).toBe('Fruit')
    await c.swapped()
    expect(c.trigger().dataset.command).toBe('fruit.pick')
  })

  it('gives an opening key to the Select as a loaded field takes it', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().focus()
    c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await c.swapped()
    await vi.waitFor(() => expect(focusedOption()).toBe('pear'))
    expect(c.target.querySelector('[role="listbox"]')).not.toBeNull()
  })

  it('gives a typed letter to the Select: the list opens at the match', async () => {
    const type = async (trigger: HTMLButtonElement) => {
      trigger.focus()
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', bubbles: true }))
    }
    const c = await cold({ value: 'plum' })
    await type(c.trigger())
    await c.swapped()
    await vi.waitFor(() => expect(focusedOption()).not.toBeNull())
    const early = focusedOption()
    // the same key on a field whose Select was in already
    cleanups.splice(0).forEach((cleanup) => cleanup())
    const loaded = await cold({ value: 'plum' })
    await loaded.swapped()
    await type(loaded.trigger())
    await vi.waitFor(() => expect(focusedOption()).toBe(early))
  })

  it('opens the list of a press held until Select is in, also while another field kept the focus', async () => {
    const c = await cold({ value: 'pear' })
    // a press on a button leaves the focus where it was in WebKit
    const search = document.body.appendChild(document.createElement('input'))
    search.focus()
    const at = { pointerId: 7, clientX: 20, clientY: 20 }
    c.trigger().dispatchEvent(pointer('pointerdown', at))
    await c.swapped()
    c.trigger().getBoundingClientRect = () => new DOMRect(10, 10, 40, 20)
    // the pressed button is gone: the release over the field opens the list; another finger's
    // release does not
    await settle()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
    document.dispatchEvent(pointer('pointerup', { ...at, pointerId: 8 }))
    await settle()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
    document.dispatchEvent(pointer('pointerup', at))
    await vi.waitFor(() => expect(c.target.querySelector('[role="listbox"]')).not.toBeNull())
  })

  it('opens nothing for a press held until Select is in and released off the field', async () => {
    const c = await cold({ value: 'pear' })
    const at = { pointerId: 7, clientX: 20, clientY: 20 }
    c.trigger().dispatchEvent(pointer('pointerdown', at))
    await c.swapped()
    c.trigger().getBoundingClientRect = () => new DOMRect(10, 10, 40, 20)
    document.dispatchEvent(pointer('pointerup', { ...at, clientX: 200 }))
    await settle()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
    // and nothing is left waiting: a later release over it opens nothing either
    document.dispatchEvent(pointer('pointerup', at))
    await settle()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('opens nothing for a press held until Select is in that then became a scroll', async () => {
    const c = await cold({ value: 'pear' })
    const at = { pointerId: 7, clientX: 20, clientY: 20 }
    c.trigger().dispatchEvent(pointer('pointerdown', at))
    await c.swapped()
    c.trigger().getBoundingClientRect = () => new DOMRect(10, 10, 40, 20)
    await settle()
    document.dispatchEvent(pointer('pointercancel', at))
    await settle()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
    // the wait ended: a later release over the field opens nothing
    document.dispatchEvent(pointer('pointerup', at))
    await settle()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('opens nothing for a held press once the focus went to another field after the swap', async () => {
    const c = await cold({ value: 'pear' })
    const at = { pointerId: 7, clientX: 20, clientY: 20 }
    c.trigger().dispatchEvent(pointer('pointerdown', at))
    await c.swapped()
    c.trigger().getBoundingClientRect = () => new DOMRect(10, 10, 40, 20)
    const other = document.body.appendChild(document.createElement('input'))
    other.focus()
    document.dispatchEvent(pointer('pointerup', at))
    await settle()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
    expect(document.activeElement).toBe(other)
  })

  it('keeps a held press when another finger is lifted before Select is in', async () => {
    const c = await cold({ value: 'pear' })
    const at = { pointerId: 7, clientX: 20, clientY: 20 }
    c.trigger().dispatchEvent(pointer('pointerdown', at))
    document.body.dispatchEvent(pointer('pointerup', { ...at, pointerId: 8, clientX: 300 }))
    await c.swapped()
    c.trigger().getBoundingClientRect = () => new DOMRect(10, 10, 40, 20)
    document.dispatchEvent(pointer('pointerup', at))
    await vi.waitFor(() => expect(c.target.querySelector('[role="listbox"]')).not.toBeNull())
  })

  it('opens nothing for a press released off the field before Select was in', async () => {
    const c = await cold({ value: 'pear' })
    const at = { pointerId: 7, clientX: 20, clientY: 20 }
    c.trigger().dispatchEvent(pointer('pointerdown', at))
    document.body.dispatchEvent(pointer('pointerup', { ...at, clientX: 300 }))
    await c.swapped()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('starts a new search after a pause, as the loaded list does', async () => {
    // a second's pause, without waiting for it (the cold field would load meanwhile)
    const real = Date.now.bind(Date)
    let skipped = 0
    const now = vi.spyOn(Date, 'now').mockImplementation(() => real() + skipped)
    const typeWithPause = async (trigger: () => HTMLButtonElement) => {
      trigger().focus()
      trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'p', bubbles: true }))
      await settle()
      skipped += 1000
      for (const key of ['e', 'Enter']) {
        // Enter goes to the focused row once the list is open, as a user's key would
        const at = document.activeElement as HTMLElement
        const into = at?.getAttribute('role') === 'option' ? at : trigger()
        if (key === 'Enter' && into !== trigger()) into.click()
        else into.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
        await settle()
      }
    }
    // from Apple, `p` reaches Pear; after the pause `e` searches on from Pear and reaches Elm
    // (dropping `p` would reach Elder, `pe` nothing)
    const options = [
      { value: 'apple', label: 'Apple' },
      { value: 'elder', label: 'Elder' },
      { value: 'pear', label: 'Pear' },
      { value: 'elm', label: 'Elm' },
    ]
    const c = await cold({ value: 'apple', options })
    await typeWithPause(c.trigger)
    await c.swapped()
    await vi.waitFor(() => expect(c.target.querySelector('[role="listbox"]')).toBeNull())
    const early = c.trigger().getAttribute('value')
    cleanups.splice(0).forEach((cleanup) => cleanup())
    const loaded = await cold({ value: 'apple', options })
    await loaded.swapped()
    await typeWithPause(loaded.trigger)
    await vi.waitFor(() => expect(loaded.trigger().getAttribute('value')).toBe(early))
    expect(early).toBe('elm')
    now.mockRestore()
  })

  it('opens the list for Enter given before Select was in, as a press', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().focus()
    c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await c.swapped()
    await vi.waitFor(() => expect(c.target.querySelector('[role="listbox"]')).not.toBeNull())
    expect(document.activeElement).toBe(c.trigger())
  })

  it('picks the row typed letters reach when Enter follows them before Select was in', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().focus()
    for (const key of ['p', 'l', 'Enter'])
      c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await c.swapped()
    await vi.waitFor(() => expect(c.trigger().getAttribute('value')).toBe('plum'))
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('opens nothing for a touch that turned into a scroll', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    c.trigger().dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }))
    await c.swapped()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('opens nothing once the focus left its document (an editor frame)', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().focus()
    c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    window.dispatchEvent(new FocusEvent('blur'))
    await c.swapped()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('gives every typed letter to the Select, in order', async () => {
    const c = await cold({ value: 'pear', options: [...FRUIT, { value: 'peach', label: 'Peach' }] })
    c.trigger().focus()
    for (const key of ['p', 'e', 'a', 'c'])
      c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await c.swapped()
    await vi.waitFor(() => expect(focusedOption()).toBe('peach'))
  })

  it('opens nothing and takes no focus once the user has gone on to another field', async () => {
    const c = await cold({ value: 'pear' })
    const other = document.body.appendChild(document.createElement('button'))
    c.trigger().focus()
    c.trigger().click()
    other.focus()
    await c.swapped()
    await new Promise((resolve) => setTimeout(resolve, 0))
    c.flushSync()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
    expect(document.activeElement).toBe(other)
  })

  it('sends its value with the form its `form` attribute names', async () => {
    const form = document.body.appendChild(document.createElement('form'))
    form.id = 'order'
    const c = await cold({ value: 'plum', name: 'fruit', form: 'order' })
    expect(new FormData(form).get('fruit')).toBe('plum')
    await c.swapped()
    expect(new FormData(form).get('fruit')).toBe('plum')
  })
})
