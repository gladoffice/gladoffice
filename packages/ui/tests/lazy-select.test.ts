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
