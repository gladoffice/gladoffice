// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
// docs/spec/shell.md, UI consistency: Selects are our own. The drop-in for a native select:
// a combobox over MenuSelect's list, with a select's keys, its look in any document or
// shadow root, and a hidden field for a form.
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Select from '../src/svelte/Select.svelte'
import { createComponentProps } from '../src/svelte/component-props.svelte'
import Harness, { type Handle, type Logged } from './fixtures/SelectParity.svelte'
import type { MenuOption } from '../src/svelte/menu'

const OPTIONS: MenuOption[] = [
  { value: 'apple', label: 'Apple', group: 'Fruit' },
  { value: 'apricot', label: 'Apricot', group: 'Fruit' },
  { value: 'banana', label: 'Banana', group: 'Fruit', disabled: true },
  { value: 'beet', label: 'Beet', group: 'Vegetables' },
  { value: 'carrot', label: 'Carrot', group: 'Vegetables' },
  ...Array.from({ length: 20 }, (_, i) => ({ value: `v${i}`, label: `Value ${i}` })),
]

const cleanups: (() => void)[] = []

/** a Select with reactive options and value (the parity harness) */
function harness(
  options: { value: string | number; label: string; group?: string; disabled?: boolean }[],
  initial: unknown,
) {
  const target = document.body.appendChild(document.createElement('div'))
  const log: Logged[] = []
  let handle!: Handle
  const app = mount(Harness, {
    target,
    props: { kind: 'own', options, initial, log, expose: (h) => (handle = h) },
  })
  cleanups.push(() => void unmount(app))
  flushSync()
  return { target, handle, log }
}
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  document.body.replaceChildren()
})

function setup(props: Record<string, unknown> = {}, shadow = false) {
  const host = document.body.appendChild(document.createElement(shadow ? 'div' : 'form'))
  const root: Document | ShadowRoot = shadow ? host.attachShadow({ mode: 'open' }) : document
  const target = shadow
    ? (root as ShadowRoot).appendChild(document.createElement('div'))
    : host.appendChild(document.createElement('div'))
  const onchange = vi.fn()
  const state = createComponentProps<Record<string, unknown>>({
    value: 'apple',
    options: OPTIONS,
    label: 'Food',
    disabled: false,
    onchange,
    ...props,
  })
  const app = mount(Select, { target, props: state as never })
  flushSync()
  cleanups.push(() => void unmount(app))
  const trigger = target.querySelector<HTMLButtonElement>('[role="combobox"]')!
  const focused = () => root.activeElement as HTMLElement | null
  const key = async (name: string) => {
    ;(focused() ?? trigger).dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true }),
    )
    flushSync()
    await Promise.resolve()
    flushSync()
  }
  return { host, root, target, trigger, onchange, focused, key, state }
}

describe('Select', () => {
  it('is a combobox with the chosen label, a labelled list and its groups', () => {
    const { trigger, target } = setup()
    expect(trigger.getAttribute('aria-haspopup')).toBe('listbox')
    expect(trigger.getAttribute('aria-label')).toBe('Food')
    expect(trigger.textContent?.trim()).toBe('Apple')
    trigger.click()
    flushSync()
    const list = target.querySelector('[role="listbox"]')!
    expect(trigger.getAttribute('aria-controls')).toBe(list.id)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const groups = [...list.querySelectorAll('[role="group"]')].map((g) =>
      g.getAttribute('aria-label'),
    )
    expect(groups).toEqual(['Fruit', 'Vegetables'])
    expect(list.querySelector('[data-value="banana"]')?.getAttribute('aria-disabled')).toBe('true')
    expect(list.querySelector('[aria-selected="true"]')?.getAttribute('data-value')).toBe('apple')
  })

  it('picks with the keys a select has and skips disabled rows', async () => {
    const { trigger, onchange, focused, key } = setup()
    trigger.focus()
    await key('ArrowDown')
    await vi.waitFor(() => expect(focused()?.dataset.value).toBe('apple'))
    await key('ArrowDown')
    await key('ArrowDown')
    // Banana is disabled
    expect(focused()?.dataset.value).toBe('beet')
    await key('PageDown')
    expect(focused()?.dataset.value).toBe('v8')
    await key('End')
    expect(focused()?.dataset.value).toBe('v19')
    await key('Home')
    expect(focused()?.dataset.value).toBe('apple')
    // type-ahead: the next row starting with the letters
    await key('c')
    expect(focused()?.dataset.value).toBe('carrot')
    focused()!.click()
    flushSync()
    // the change event's target is the trigger, its value the chosen value
    expect((onchange.mock.calls[0]![0] as Event).target).toBe(trigger)
    expect(trigger.value).toBe('carrot')
    expect(trigger.textContent?.trim()).toBe('Carrot')
    expect(focused()).toBe(trigger)
  })

  it('typing on the closed select opens it at the match; Tab closes and leaves from the trigger', async () => {
    const { trigger, focused, key, target } = setup()
    trigger.focus()
    await key('b')
    await vi.waitFor(() => expect(focused()?.dataset.value).toBe('beet'))
    await key('Tab')
    expect(target.querySelector('[role="listbox"]')).toBeNull()
    expect(focused()).toBe(trigger)
  })

  it('a disabled select does not open and sends nothing with the form', () => {
    const { trigger, target } = setup({ disabled: true, name: 'food' })
    expect(trigger.disabled).toBe(true)
    trigger.click()
    flushSync()
    expect(target.querySelector('[role="listbox"]')).toBeNull()
    const form = target.closest('form')!
    expect(new FormData(form).get('food')).toBeNull()
  })

  it('Page keys reach the next enabled row however far it is', async () => {
    const options = Array.from({ length: 12 }, (_, i) => ({
      value: `r${i}`,
      label: `Row ${i}`,
      disabled: i !== 0 && i !== 11,
    }))
    const { trigger, focused, key } = setup({ value: 'r0', options })
    trigger.focus()
    await key('ArrowDown')
    await vi.waitFor(() => expect(focused()?.dataset.value).toBe('r0'))
    await key('PageDown')
    expect(focused()?.dataset.value).toBe('r11')
    await key('PageUp')
    expect(focused()?.dataset.value).toBe('r0')
    await key('ArrowDown')
    expect(focused()?.dataset.value).toBe('r11')
    // the last row stays the last
    await key('ArrowDown')
    expect(focused()?.dataset.value).toBe('r11')
  })

  it('an open list follows its options: a removed or disabled row is no pick', () => {
    const target = document.body.appendChild(document.createElement('div'))
    const log: Logged[] = []
    let handle!: Handle
    const fruit = [
      { value: 'pear', label: 'Pear' },
      { value: 'plum', label: 'Plum' },
      { value: 'fig', label: 'Fig' },
    ]
    const app = mount(Harness, {
      target,
      props: { kind: 'own', options: fruit, initial: 'pear', log, expose: (h) => (handle = h) },
    })
    cleanups.push(() => void unmount(app))
    flushSync()
    target.querySelector<HTMLElement>('[role="combobox"]')!.click()
    flushSync()
    // the options change and the stale row is clicked before the list is drawn again
    const plum = target.querySelector<HTMLElement>('[data-value="plum"]')!
    handle.options = [fruit[0]!, fruit[2]!]
    plum.click()
    flushSync()
    expect(handle.value).toBe('pear')
    expect(log).toEqual([])
    expect(target.querySelector('[data-value="plum"]')).toBeNull()
    const fig = target.querySelector<HTMLElement>('[data-value="fig"]')!
    handle.options = [fruit[0]!, { ...fruit[2]!, disabled: true }]
    fig.click()
    flushSync()
    expect(handle.value).toBe('pear')
    expect(target.querySelector('[data-value="fig"]')?.getAttribute('aria-disabled')).toBe('true')
    // disabling the whole select closes its list
    handle.disabled = true
    flushSync()
    expect(target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('a pick fires its events across a shadow root', () => {
    const { root, trigger } = setup({}, true)
    const host = (root as ShadowRoot).host
    const seen: string[] = []
    for (const type of ['input', 'change']) host.addEventListener(type, (e) => seen.push(e.type))
    trigger.click()
    flushSync()
    ;(root as ShadowRoot).querySelector<HTMLElement>('[data-value="beet"]')!.click()
    flushSync()
    expect(seen).toEqual(['input', 'change'])
  })

  it('a stale row whose value changed type is no pick', () => {
    const { target, handle, log } = harness(
      [
        { value: 1, label: 'One' },
        { value: 2, label: 'Two' },
      ],
      2,
    )
    target.querySelector<HTMLElement>('[role="combobox"]')!.click()
    flushSync()
    const one = target.querySelector<HTMLElement>('[data-value="1"]')!
    handle.options = [
      { value: '1', label: 'One' },
      { value: 2, label: 'Two' },
    ]
    one.click()
    flushSync()
    expect(handle.value).toBe(2)
    expect(log).toEqual([])
  })

  it('the focused row keeps the focus while other rows come and go', async () => {
    const abc = [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
      { value: 'c', label: 'C' },
    ]
    const { target, handle } = harness(abc, 'a')
    target.querySelector<HTMLElement>('[role="combobox"]')!.click()
    flushSync()
    target.querySelector<HTMLElement>('[data-value="b"]')!.focus()
    handle.options = abc.slice(1)
    flushSync()
    expect((document.activeElement as HTMLElement).dataset.value).toBe('b')
    // the focused last row removed: the focus goes to the row now last
    target.querySelector<HTMLElement>('[data-value="c"]')!.focus()
    handle.options = abc.slice(1, 2)
    flushSync()
    await vi.waitFor(() => expect((document.activeElement as HTMLElement).dataset.value).toBe('b'))
  })

  it('every other attribute a select carried goes on the trigger; aria-label names it', () => {
    const onkeydown = vi.fn()
    const { trigger, target } = setup({
      label: undefined,
      'aria-label': 'Fruit',
      'aria-describedby': 'fruit-help',
      'aria-invalid': 'true',
      title: 'Pick a fruit',
      style: 'width: 120px',
      onkeydown,
    })
    expect(trigger.getAttribute('aria-label')).toBe('Fruit')
    expect(trigger.getAttribute('aria-describedby')).toBe('fruit-help')
    expect(trigger.getAttribute('aria-invalid')).toBe('true')
    expect(trigger.title).toBe('Pick a fruit')
    expect(trigger.style.width).toBe('120px')
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }))
    expect(onkeydown).toHaveBeenCalled()
    trigger.click()
    flushSync()
    expect(target.querySelector('[role="listbox"]')?.getAttribute('aria-label')).toBe('Fruit')
  })

  it('an action select runs each pick and keeps showing the value it is given', () => {
    const styles = [
      { value: '', label: 'Choose a style' },
      { value: 'swing', label: 'Swing' },
    ]
    const seen: string[] = []
    const { trigger, target } = setup({
      action: true,
      value: '',
      options: styles,
      onchange: (e: Event & { currentTarget: HTMLButtonElement }) =>
        seen.push(e.currentTarget.value),
    })
    for (let i = 0; i < 2; i++) {
      trigger.click()
      flushSync()
      target.querySelector<HTMLElement>('[data-value="swing"]')!.click()
      flushSync()
    }
    expect(seen).toEqual(['swing', 'swing'])
    expect(trigger.textContent).toContain('Choose a style')
    expect(trigger.getAttribute('value')).toBe('')
  })

  it('an action select runs a pick of the value it shows too', () => {
    const seen: string[] = []
    const { trigger, target } = setup({
      action: true,
      value: 'swing',
      options: [
        { value: 'swing', label: 'Swing' },
        { value: 'waltz', label: 'Waltz' },
      ],
      onchange: (e: Event & { currentTarget: HTMLButtonElement }) =>
        seen.push(e.currentTarget.value),
    })
    trigger.click()
    flushSync()
    target.querySelector<HTMLElement>('[data-value="swing"]')!.click()
    flushSync()
    expect(seen).toEqual(['swing'])
  })

  it('the focused row keeps the focus when a group before it goes', () => {
    const grouped = [
      { value: 'a', label: 'A', group: 'One' },
      { value: 'b', label: 'B', group: 'Two' },
      { value: 'c', label: 'C', group: 'Two' },
    ]
    const { target, handle } = harness(grouped, 'a')
    target.querySelector<HTMLElement>('[role="combobox"]')!.click()
    flushSync()
    target.querySelector<HTMLElement>('[data-value="b"]')!.focus()
    handle.options = grouped.slice(1)
    flushSync()
    expect((document.activeElement as HTMLElement).dataset.value).toBe('b')
  })

  it('each opening starts a new type-ahead search', async () => {
    const { key, focused, trigger } = setup({
      value: 'swing',
      options: [
        { value: 'swing', label: 'Swing' },
        { value: 'waltz', label: 'Waltz' },
      ],
    })
    trigger.focus()
    await key('s')
    await vi.waitFor(() => expect(focused()?.dataset.value).toBe('swing'))
    await key('Escape')
    await key('w')
    await vi.waitFor(() => expect(focused()?.dataset.value).toBe('waltz'))
  })

  it('a row keeps the focus when an equal-looking value of another type goes in another group', () => {
    const rows = [
      { value: 1, label: 'One (number)', group: 'A' },
      { value: '1', label: 'One (text)', group: 'B' },
      { value: 'c', label: 'C', group: 'B' },
    ]
    const { target, handle } = harness(rows, 'c')
    target.querySelector<HTMLElement>('[role="combobox"]')!.click()
    flushSync()
    const text = [...target.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (row) => row.textContent?.trim() === 'One (text)',
    )!
    text.focus()
    handle.options = rows.slice(1)
    flushSync()
    expect((document.activeElement as HTMLElement).textContent?.trim()).toBe('One (text)')
  })

  it('a removed focused row passes the focus to the next enabled row, else the previous one', async () => {
    const rows = [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
      { value: 'c', label: 'C', disabled: true },
      { value: 'd', label: 'D' },
    ]
    const { target, handle } = harness(rows, 'a')
    target.querySelector<HTMLElement>('[role="combobox"]')!.click()
    flushSync()
    target.querySelector<HTMLElement>('[data-value="b"]')!.focus()
    handle.options = rows.filter((row) => row.value !== 'b')
    flushSync()
    await vi.waitFor(() => expect((document.activeElement as HTMLElement).dataset.value).toBe('d'))
    // the last enabled row removed: the previous enabled row
    handle.options = rows.filter((row) => row.value === 'a' || row.value === 'c')
    flushSync()
    await vi.waitFor(() => expect((document.activeElement as HTMLElement).dataset.value).toBe('a'))
  })

  it("the trigger's value follows a change listener that sets the binding back", () => {
    const target = document.body.appendChild(document.createElement('div'))
    const app = mount(Harness, {
      target,
      props: {
        kind: 'own',
        options: [
          { value: 'pear', label: 'Pear' },
          { value: 'plum', label: 'Plum' },
        ],
        initial: 'pear',
        name: 'fruit',
        reset: 'pear',
        log: [],
        expose: () => {},
      },
    })
    cleanups.push(() => void unmount(app))
    flushSync()
    const trigger = target.querySelector<HTMLButtonElement>('[role="combobox"]')!
    trigger.click()
    flushSync()
    target.querySelector<HTMLElement>('[data-value="plum"]')!.click()
    flushSync()
    expect(trigger.value).toBe('pear')
    expect(target.querySelector<HTMLInputElement>('input[type="hidden"]')!.value).toBe('pear')
  })

  it('a focused row that becomes disabled passes the focus on, as a removed one does', async () => {
    const rows = ['a', 'b', 'c'].map((value) => ({ value, label: value.toUpperCase() }))
    const { target, handle } = harness(rows, 'a')
    target.querySelector<HTMLElement>('[role="combobox"]')!.click()
    flushSync()
    target.querySelector<HTMLElement>('[data-value="b"]')!.focus()
    handle.options = rows.map((row) => ({ ...row, disabled: row.value === 'b' }))
    flushSync()
    await vi.waitFor(() => expect((document.activeElement as HTMLElement).dataset.value).toBe('c'))
    // the last one disabled too: the previous one
    handle.options = rows.map((row) => ({ ...row, disabled: row.value !== 'a' }))
    flushSync()
    await vi.waitFor(() => expect((document.activeElement as HTMLElement).dataset.value).toBe('a'))
    // none left: the trigger
    handle.options = rows.map((row) => ({ ...row, disabled: true }))
    flushSync()
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(target.querySelector('[role="combobox"]')),
    )
  })

  it('a removed focused row passes the focus to the nearest row that stays, in the old order', async () => {
    const rows = ['a', 'b', 'c', 'd', 'e'].map((value) => ({ value, label: value.toUpperCase() }))
    const { target, handle } = harness(rows, 'a')
    target.querySelector<HTMLElement>('[role="combobox"]')!.click()
    flushSync()
    target.querySelector<HTMLElement>('[data-value="c"]')!.focus()
    handle.options = rows.filter((row) => row.value !== 'b' && row.value !== 'c')
    flushSync()
    await vi.waitFor(() => expect((document.activeElement as HTMLElement).dataset.value).toBe('d'))
  })

  it('a focused row stays focused when the plain runs around a removed group join', async () => {
    const rows = [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B', group: 'G' },
      { value: 'c', label: 'C' },
      { value: 'd', label: 'D' },
    ]
    const { target, handle } = harness(rows, 'a')
    target.querySelector<HTMLElement>('[role="combobox"]')!.click()
    flushSync()
    target.querySelector<HTMLElement>('[data-value="c"]')!.focus()
    handle.options = rows.filter((row) => row.value !== 'b')
    flushSync()
    await vi.waitFor(() => expect((document.activeElement as HTMLElement).dataset.value).toBe('c'))
  })

  it('focus() focuses the trigger, as on a select', () => {
    const target = document.body.appendChild(document.createElement('div'))
    const app = mount(Select, {
      target,
      props: { value: 'apple', options: OPTIONS, label: 'Food' },
    })
    cleanups.push(() => void unmount(app))
    flushSync()
    ;(app as { focus: () => void }).focus()
    expect(document.activeElement).toBe(target.querySelector('[role="combobox"]'))
  })

  it('a pointer pick leaves the focus on the trigger, as a native select does', () => {
    const { trigger, target, focused } = setup()
    trigger.click()
    flushSync()
    target
      .querySelector('[data-value="beet"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    flushSync()
    expect(focused()).toBe(trigger)
    expect(trigger.textContent?.trim()).toBe('Beet')
  })

  it('a list opened by a pointer scrolls to the chosen row (the Calendar year list)', async () => {
    const scrolled: Element[] = []
    const scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this)
    })
    Element.prototype.scrollIntoView = scrollIntoView
    cleanups.push(() => delete (Element.prototype as Partial<Element>).scrollIntoView)
    const { trigger } = setup({ value: 'v15' })
    trigger.click()
    flushSync()
    await tick()
    await tick()
    expect(scrolled.map((row) => row.getAttribute('data-value'))).toEqual(['v15'])
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect(document.activeElement).toBe(trigger)
  })

  it('takes the focus when its list opens (WebKit leaves it outside a clicked button), so Escape closes the list and only it', () => {
    const { trigger, target } = setup()
    const field = document.body.appendChild(document.createElement('input'))
    cleanups.push(() => field.remove())
    field.focus()
    trigger.click()
    flushSync()
    expect(document.activeElement).toBe(trigger)
    const later = vi.fn()
    window.addEventListener('keydown', later)
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    window.removeEventListener('keydown', later)
    expect(target.querySelector('[role="listbox"]')).toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(later).not.toHaveBeenCalled()
  })

  it('closes its list when the focus goes elsewhere (a dialog opened by a shortcut), as a native select', () => {
    const { trigger, target } = setup()
    const dialog = document.body.appendChild(document.createElement('button'))
    cleanups.push(() => dialog.remove())
    trigger.click()
    flushSync()
    expect(target.querySelector('[role="listbox"]')).not.toBeNull()
    dialog.focus()
    flushSync()
    expect(target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('keeps its list when a press moves the focus to the dialog around it (Safari)', () => {
    const { trigger, target, onchange } = setup()
    // the dialog (tabindex -1) Safari focuses on a press on an option, which takes no focus
    target.tabIndex = -1
    trigger.click()
    flushSync()
    target.focus()
    flushSync()
    const option = target.querySelector<HTMLElement>('[role="option"]:not([aria-selected="true"])')
    expect(option).not.toBeNull()
    option!.click()
    flushSync()
    expect(onchange).toHaveBeenCalled()
  })

  it('closes its list when the focus moves to another field of its shadow root (AI settings)', () => {
    const { trigger, target } = setup({}, true)
    const model = target.appendChild(document.createElement('input'))
    trigger.click()
    flushSync()
    expect(target.querySelector('[role="listbox"]')).not.toBeNull()
    model.focus()
    flushSync()
    expect(target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('id, class and data attributes are on the trigger; a label for names it and its list', () => {
    const { trigger, target } = setup({
      label: undefined,
      id: 'food',
      class: 'compact',
      'data-command': 'panel.food',
    })
    expect(trigger.id).toBe('food')
    expect(trigger.classList.contains('compact')).toBe(true)
    expect(trigger.dataset.command).toBe('panel.food')
    const caption = document.createElement('label')
    caption.htmlFor = 'food'
    caption.textContent = 'Food'
    target.prepend(caption)
    trigger.click()
    flushSync()
    const list = target.querySelector<HTMLElement>('[role="listbox"]')!
    expect(list.getAttribute('aria-label')).toBe('Food')
    // never wider than the window, even after the window narrows
    expect(list.style.minWidth).toMatch(/^min\(.*100vw/)
    // nor wider than the editor pane it opens in (a fixed box's 100% is that pane)
    expect(list.style.minWidth).toContain('100% - 16px')
  })

  it('brings its look into a shadow root and names itself by labelledby', () => {
    const { root, trigger } = setup({ label: undefined, labelledby: 'food-title' }, true)
    expect(trigger.getAttribute('aria-labelledby')).toBe('food-title')
    expect(trigger.hasAttribute('aria-label')).toBe(false)
    const style = (root as ShadowRoot).querySelector('style[data-gladoffice-menu-select]')
    expect(style?.textContent).toContain('.gladoffice-select')
  })
})
