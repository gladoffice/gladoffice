// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
// LazySelect (docs/spec/shell.md, UI consistency: Selects are our own): a field of an editor's
// opening draws the closed Select at once and loads Select later; once it is in, the Select
// takes its place (its parity with a native select: select-parity.test.ts). These tests run
// in order: the first ones before Select is in.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { inOpenSelect } from '../src/popover-dismiss'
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
async function cold(props: Record<string, unknown>, shadow?: 'open' | 'closed') {
  vi.resetModules()
  const svelte = await import('svelte')
  const { default: LazySelect } = await import('../src/svelte/LazySelect.svelte')
  const outer = document.body.appendChild(document.createElement('div'))
  const target = shadow
    ? outer.attachShadow({ mode: shadow }).appendChild(document.createElement('div'))
    : outer
  const app = svelte.mount(LazySelect, {
    target,
    props: { options: FRUIT, label: 'Fruit', ...props } as never,
  })
  svelte.flushSync()
  cleanups.push(() => void svelte.unmount(app))
  const trigger = () => target.querySelector<HTMLButtonElement>('[role="combobox"]')!
  /** waits until the Select is in (its host inside the drawn one) */
  const swapped = () => vi.waitFor(() => expect(drawn(target)).toBe(false))
  /** waits until Select itself is in (the field may still be drawn: a press is down on it) */
  const loaded = async () => {
    const { loadSelect } = await import('../src/svelte/lazy-select.svelte')
    await loadSelect()
    svelte.flushSync()
  }
  return { target, trigger, swapped, loaded, flushSync: svelte.flushSync }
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

  it('waits for a held press: its click on the drawn field opens the Select, also while another field kept the focus', async () => {
    const c = await cold({ value: 'pear' })
    // a press on a button leaves the focus where it was in WebKit
    const search = document.body.appendChild(document.createElement('input'))
    search.focus()
    const at = { pointerId: 7, clientX: 20, clientY: 20 }
    c.trigger().dispatchEvent(pointer('pointerdown', at))
    await c.loaded()
    // the drawn field stays while the press is down; another finger's release changes nothing
    expect(drawn(c.target)).toBe(true)
    document.dispatchEvent(pointer('pointerup', { ...at, pointerId: 8 }))
    await settle()
    expect(drawn(c.target)).toBe(true)
    // the browser's click follows the release of the press over the field
    c.trigger().dispatchEvent(pointer('pointerup', at))
    c.trigger().click()
    await c.swapped()
    await vi.waitFor(() => expect(c.target.querySelector('[role="listbox"]')).not.toBeNull())
  })

  for (const [name, end] of [
    ['released off the field (no click)', 'pointerup'],
    ['that became a scroll', 'pointercancel'],
  ] as const)
    it(`opens nothing for a held press ${name}`, async () => {
      const c = await cold({ value: 'pear' })
      const at = { pointerId: 7, clientX: 20, clientY: 20 }
      c.trigger().dispatchEvent(pointer('pointerdown', at))
      await c.loaded()
      document.body.dispatchEvent(pointer(end, at))
      await c.swapped()
      await settle()
      expect(c.target.querySelector('[role="listbox"]')).toBeNull()
    })

  it('opens nothing for a held press once the focus went to another field', async () => {
    const c = await cold({ value: 'pear' })
    const at = { pointerId: 7, clientX: 20, clientY: 20 }
    c.trigger().dispatchEvent(pointer('pointerdown', at))
    await c.loaded()
    const other = document.body.appendChild(document.createElement('input'))
    other.focus()
    await c.swapped()
    document.dispatchEvent(pointer('pointerup', at))
    await settle()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
    expect(document.activeElement).toBe(other)
  })

  it('gives arrows and Enter to the Select in order: the row they reach is picked', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().focus()
    for (const key of ['ArrowDown', 'ArrowDown', 'Enter'])
      c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await c.swapped()
    await vi.waitFor(() => expect(c.trigger().getAttribute('value')).toBe('plum'))
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
  })

  /** the keys given to a cold field and, for the same keys, to a loaded one: value, list */
  async function both(keys: string[], value = 'pear') {
    const run = async (c: Awaited<ReturnType<typeof cold>>, ready: boolean) => {
      if (ready) await c.swapped()
      c.trigger().focus()
      const escaped = vi.fn()
      c.target.addEventListener('keydown', (e) => e.key === 'Escape' && escaped())
      for (const key of keys) {
        const into = document.activeElement as HTMLElement
        // Enter and Space on a button are its click, as the browser makes them
        if ((key === 'Enter' || key === ' ') && ready) into.click()
        else {
          // `Ctrl+Key`: the key with Ctrl held
          const ctrlKey = key.startsWith('Ctrl+')
          const init = { key: key.replace('Ctrl+', ''), ctrlKey, bubbles: true }
          into.dispatchEvent(new KeyboardEvent('keydown', init))
          into.dispatchEvent(new KeyboardEvent('keyup', init))
        }
        // the cold field gets all its keys before Select can come in
        if (ready) await settle()
      }
      if (!ready) await c.swapped()
      await settle()
      await settle()
      return {
        value: c.trigger().getAttribute('value'),
        open: !!c.target.querySelector('[role="listbox"]'),
        escaped: escaped.mock.calls.length,
      }
    }
    const early = await run(await cold({ value }), false)
    cleanups.splice(0).forEach((cleanup) => cleanup())
    const loaded = await run(await cold({ value }), true)
    return { early, loaded }
  }

  for (const keys of [
    ['ArrowDown', 'ArrowDown', 'Enter', 'Escape'],
    ['Enter', 'Enter'],
    ['ArrowDown', 'Escape'],
    ['Escape'],
    ['z', 'Enter'],
    ['ArrowDown', 'End', 'Enter'],
    ['ArrowDown', 'ArrowDown', 'Home', 'Enter'],
    ['ArrowDown', 'ArrowDown', ' '],
    ['p', 'l', 'Enter'],
    ['ArrowDown', 'Ctrl+ArrowDown', 'Enter'],
    [' ', ' '],
  ])
    it(`ends as a loaded Select does after ${keys.join(', ')}`, async () => {
      const { early, loaded } = await both(keys)
      expect(early).toEqual(loaded)
    })

  it('counts as an open Select for a popover listening on the window once its keys open the list', async () => {
    const c = await cold({ value: 'pear' })
    const seen: boolean[] = []
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && seen.push(inOpenSelect(event))
    window.addEventListener('keydown', onKey, true)
    c.trigger().focus()
    c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    c.flushSync()
    for (let i = 0; i < 2; i++) {
      c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      c.flushSync()
    }
    window.removeEventListener('keydown', onKey, true)
    // the first Escape belongs to the list, the second (list closed) to the popover
    expect(seen).toEqual([true, false])
    // no load of this module graph may still be running in the next test
    await c.swapped()
  })

  for (const mode of ['open', 'closed'] as const)
    it(`opens the list of an early click inside a ${mode} shadow root`, async () => {
      const c = await cold({ value: 'pear' }, mode)
      const outside = document.body.appendChild(document.createElement('input'))
      outside.focus()
      c.trigger().click()
      await c.swapped()
      await vi.waitFor(() => expect(c.target.querySelector('[role="listbox"]')).not.toBeNull())
    })

  it('closes the list a click asked for on Escape from a field that kept the focus (WebKit)', async () => {
    const c = await cold({ value: 'pear' })
    const other = c.target.appendChild(document.createElement('input'))
    other.focus()
    c.trigger().click()
    c.flushSync()
    other.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await c.swapped()
    await settle()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('keeps a dialog around it from closing on the Escape that closes its list (WebKit)', async () => {
    const c = await cold({ value: 'pear' })
    const other = c.target.appendChild(document.createElement('input'))
    const dialogEscape = vi.fn((event: Event) => event.stopPropagation())
    c.target.addEventListener('keydown', (e) => e.key === 'Escape' && dialogEscape(e))
    other.focus()
    c.trigger().click()
    c.flushSync()
    other.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(dialogEscape).not.toHaveBeenCalled()
    // the list is closed now: the next Escape is the dialog's
    other.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(dialogEscape).toHaveBeenCalledTimes(1)
    await c.swapped()
  })

  it('leaves Escape to the page after a press elsewhere closed the list it would open', async () => {
    const c = await cold({ value: 'pear' })
    const page = vi.fn()
    document.addEventListener('keydown', page)
    c.trigger().click()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    document.removeEventListener('keydown', page)
    expect(page).toHaveBeenCalledTimes(1)
    await c.swapped()
    await settle()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('holds the swap while Space is down; its release opens the Select', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().focus()
    c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    await c.loaded()
    await settle()
    expect(drawn(c.target)).toBe(true)
    c.trigger().dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }))
    await c.swapped()
    await vi.waitFor(() => expect(c.target.querySelector('[role="listbox"]')).not.toBeNull())
  })

  it('leaves Ctrl+Space on a closed field to the page, uncancelled', async () => {
    const c = await cold({ value: 'pear' })
    for (const mod of ['ctrlKey', 'shiftKey'] as const) {
      const event = new KeyboardEvent('keydown', {
        key: ' ',
        [mod]: true,
        bubbles: true,
        cancelable: true,
      })
      c.trigger().dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)
    }
    await c.swapped()
  })

  it('is not held by a Space released after the focus left the field', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().focus()
    c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    ;(document.activeElement as HTMLElement).blur()
    document.body.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }))
    await c.swapped()
    await settle()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('never takes the focus back from a field the user moved to (early input is dropped)', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().focus()
    for (const key of ['ArrowDown', 'ArrowDown', 'Enter', 'ArrowDown'])
      c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    const other = document.body.appendChild(document.createElement('input'))
    other.focus()
    const blurred = vi.fn()
    other.addEventListener('blur', blurred)
    await c.swapped()
    await settle()
    expect(document.activeElement).toBe(other)
    expect(blurred).not.toHaveBeenCalled()
    expect(c.trigger().getAttribute('value')).toBe('pear')
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('keeps an early pick when a press elsewhere closes the list opened after it', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().focus()
    for (const key of ['ArrowDown', 'ArrowDown', 'Enter', 'ArrowDown'])
      c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await c.swapped()
    await vi.waitFor(() => expect(c.trigger().getAttribute('value')).toBe('plum'))
    await settle()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('leaves the focus on the field when an early press closes the list a key opened', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().focus()
    c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    c.trigger().click()
    await c.swapped()
    await vi.waitFor(() => expect(document.activeElement).toBe(c.trigger()))
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('gives no click for a held press whose focus went elsewhere before Select was in', async () => {
    const c = await cold({ value: 'pear' })
    const at = { pointerId: 7, clientX: 20, clientY: 20 }
    c.trigger().dispatchEvent(pointer('pointerdown', at))
    const other = document.body.appendChild(document.createElement('input'))
    other.focus()
    // the release over the field still makes the browser's click on it
    c.trigger().dispatchEvent(pointer('pointerup', at))
    c.trigger().click()
    await c.swapped()
    await settle()
    expect(c.target.querySelector('[role="listbox"]')).toBeNull()
    expect(document.activeElement).toBe(other)
  })

  it('keeps the first press held when a second pointer comes and is cancelled', async () => {
    const c = await cold({ value: 'pear' })
    const at = { pointerId: 7, clientX: 20, clientY: 20 }
    c.trigger().dispatchEvent(pointer('pointerdown', at))
    c.trigger().dispatchEvent(pointer('pointerdown', { ...at, pointerId: 9 }))
    document.dispatchEvent(pointer('pointercancel', { ...at, pointerId: 9 }))
    await c.loaded()
    await settle()
    expect(drawn(c.target)).toBe(true)
  })

  it('measures a pause across the swap from the time the early letter was typed', async () => {
    const real = Date.now.bind(Date)
    let skipped = 0
    const now = vi.spyOn(Date, 'now').mockImplementation(() => real() + skipped)
    const options = [
      { value: 'apple', label: 'Apple' },
      { value: 'elder', label: 'Elder' },
      { value: 'pear', label: 'Pear' },
      { value: 'elm', label: 'Elm' },
    ]
    const c = await cold({ value: 'apple', options })
    c.trigger().focus()
    c.trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'p', bubbles: true }))
    // 900 ms pass before Select is in and the letter is given to it
    skipped += 900
    await c.swapped()
    await vi.waitFor(() => expect(focusedOption()).toBe('pear'))
    // a live `e` 10 ms later is a new search (900 ms after the `p`), from Pear: Elm
    skipped += 10
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }))
    await settle()
    expect(focusedOption()).toBe('elm')
    now.mockRestore()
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
