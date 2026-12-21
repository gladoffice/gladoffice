// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
// LazySelect (docs/spec/shell.md, UI consistency: Selects are our own): a field of an editor's
// opening draws the closed Select at once and loads Select later; once it is in, the Select
// takes its place (its parity with a native select: select-parity.test.ts). Before that, a
// press or an opening key only asks for the list, which opens once Select is in if the field
// still has the focus. These tests run in order: the first ones before Select is in.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { escapeIsInner } from '../src/popover-dismiss'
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
  const listOpen = () => !!target.querySelector('[role="listbox"]')
  return { target, trigger, swapped, loaded, listOpen, flushSync: svelte.flushSync }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const key = (to: Element, k: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })
  to.dispatchEvent(event)
  return event
}

describe('LazySelect before Select is in', () => {
  it('carries every attribute of the field, data-command among them', async () => {
    const c = await cold({ value: 'pear', 'data-command': 'fruit.pick', title: 'Fruit' })
    expect(drawn(c.target)).toBe(true)
    expect(c.trigger().dataset.command).toBe('fruit.pick')
    expect(c.trigger().title).toBe('Fruit')
    await c.swapped()
    expect(c.trigger().dataset.command).toBe('fruit.pick')
  })

  for (const k of ['Enter', ' ', 'ArrowDown', 'ArrowUp'])
    it(`opens the list once Select is in for ${JSON.stringify(k)} given before`, async () => {
      const c = await cold({ value: 'pear' })
      c.trigger().focus()
      expect(key(c.trigger(), k).defaultPrevented).toBe(true)
      c.flushSync()
      expect(c.trigger().getAttribute('aria-expanded')).toBe('true')
      await c.swapped()
      await vi.waitFor(() => expect(c.listOpen()).toBe(true))
      expect(c.trigger().getAttribute('value')).toBe('pear')
    })

  it('leaves letters, modified keys and Escape on a closed field to the page, uncancelled', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().focus()
    for (const [k, init] of [
      ['p', {}],
      ['Escape', {}],
      [' ', { ctrlKey: true }],
      [' ', { shiftKey: true }],
    ] as const)
      expect(key(c.trigger(), k, init).defaultPrevented).toBe(false)
    await c.swapped()
    await settle()
    expect(c.listOpen()).toBe(false)
  })

  it('takes back the list asked for on Escape, which then goes no further', async () => {
    const c = await cold({ value: 'pear' })
    const page = vi.fn()
    c.target.addEventListener('keydown', (e) => e.key === 'Escape' && page())
    c.trigger().click()
    const escape = key(c.trigger(), 'Escape')
    expect(escape.defaultPrevented).toBe(true)
    expect(page).not.toHaveBeenCalled()
    await c.swapped()
    await settle()
    expect(c.listOpen()).toBe(false)
  })

  it('counts as an open Select for a popover on the window once the list is asked for', async () => {
    const c = await cold({ value: 'pear' })
    const seen: boolean[] = []
    const onKey = (event: KeyboardEvent) =>
      event.key === 'Escape' && seen.push(escapeIsInner(event))
    window.addEventListener('keydown', onKey, true)
    c.trigger().click()
    c.flushSync()
    for (let i = 0; i < 2; i++) {
      key(c.trigger(), 'Escape')
      c.flushSync()
    }
    window.removeEventListener('keydown', onKey, true)
    // the first Escape belongs to the list, the second (nothing asked) to the popover
    expect(seen).toEqual([true, false])
    await c.swapped()
  })

  it('takes the request back when the focus leaves the field: Escape there goes to the page', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().focus()
    key(c.trigger(), 'ArrowDown')
    const url = c.target.appendChild(document.createElement('input'))
    url.focus()
    c.flushSync()
    expect(c.trigger().getAttribute('aria-expanded')).toBe('false')
    // and coming back before Select is in opens nothing by itself
    c.trigger().focus()
    await c.swapped()
    await settle()
    expect(c.listOpen()).toBe(false)
  })

  it('leaves the focus to a dialog that took it while Select came in', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().click()
    await c.loaded()
    const dialog = document.body.appendChild(document.createElement('input'))
    dialog.focus()
    await settle()
    await settle()
    expect(document.activeElement).toBe(dialog)
    expect(c.listOpen()).toBe(false)
  })

  it('opens for Alt+Down and does not replay a letter typed after it', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().focus()
    expect(key(c.trigger(), 'ArrowDown', { altKey: true }).defaultPrevented).toBe(true)
    expect(key(c.trigger(), 'p').defaultPrevented).toBe(false)
    await c.swapped()
    await vi.waitFor(() => expect(c.listOpen()).toBe(true))
    expect(document.activeElement).toBe(c.trigger())
  })

  it('a second click takes the asked list back, as a second click closes it', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().click()
    c.trigger().click()
    await c.swapped()
    await settle()
    expect(c.listOpen()).toBe(false)
  })

  it('opens nothing and takes no focus once the user has gone on to another field', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().click()
    const other = document.body.appendChild(document.createElement('input'))
    other.focus()
    const blurred = vi.fn()
    other.addEventListener('blur', blurred)
    await c.swapped()
    await settle()
    expect(c.listOpen()).toBe(false)
    expect(document.activeElement).toBe(other)
    expect(blurred).not.toHaveBeenCalled()
  })

  it('waits for a held press: its click on the drawn field opens the Select', async () => {
    const c = await cold({ value: 'pear' })
    c.trigger().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    await c.loaded()
    await settle()
    expect(drawn(c.target)).toBe(true)
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    c.trigger().click()
    await c.swapped()
    await vi.waitFor(() => expect(c.listOpen()).toBe(true))
  })

  it('keeps a held press holding when another pointer clicks or is lifted, and a cancel ends it at once', async () => {
    const c = await cold({ value: 'pear' })
    const by = (type: string, pointerId: number) => {
      const event = new PointerEvent(type, { bubbles: true, button: 0 })
      Object.defineProperty(event, 'pointerId', { value: pointerId })
      return event
    }
    c.trigger().dispatchEvent(by('pointerdown', 7))
    await c.loaded()
    document.dispatchEvent(by('pointerup', 9))
    c.trigger().dispatchEvent(by('click', 9))
    c.trigger().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await settle()
    c.flushSync()
    expect(drawn(c.target)).toBe(true)
    document.dispatchEvent(by('pointercancel', 7))
    c.flushSync()
    expect(drawn(c.target)).toBe(false)
  })

  it('keeps the drawn field for a second press of the same pointer before the first release settles', async () => {
    const c = await cold({ value: 'pear' })
    const by = (type: string) => {
      const event = new PointerEvent(type, { bubbles: true, button: 0 })
      Object.defineProperty(event, 'pointerId', { value: 7 })
      return event
    }
    c.trigger().dispatchEvent(by('pointerdown'))
    await c.loaded()
    document.dispatchEvent(by('pointerup'))
    const drawnButton = c.trigger()
    // pressed again before the first release's timer ran
    drawnButton.dispatchEvent(by('pointerdown'))
    await settle()
    c.flushSync()
    expect(c.trigger()).toBe(drawnButton)
  })

  for (const [name, end] of [
    ['released off the field (no click)', 'pointerup'],
    ['that became a scroll', 'pointercancel'],
  ] as const)
    it(`opens nothing for a held press ${name}`, async () => {
      const c = await cold({ value: 'pear' })
      c.trigger().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
      await c.loaded()
      document.body.dispatchEvent(new PointerEvent(end, { bubbles: true }))
      await c.swapped()
      await settle()
      expect(c.listOpen()).toBe(false)
    })

  for (const mode of ['open', 'closed'] as const)
    it(`opens the list of an early click inside a ${mode} shadow root`, async () => {
      const c = await cold({ value: 'pear' }, mode)
      const outside = document.body.appendChild(document.createElement('input'))
      outside.focus()
      c.trigger().click()
      await c.swapped()
      await vi.waitFor(() => expect(c.listOpen()).toBe(true))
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
