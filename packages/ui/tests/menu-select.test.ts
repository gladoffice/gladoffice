// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
// docs/spec/shell.md, UI consistency: Selects are our own. The shared MenuSelect's
// list wraps its rows inside the window and keeps a select's keys, also in a shadow root.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MenuSelect from '../src/svelte/MenuSelect.svelte'
import { MENU_MARGIN } from '../src/menu-position'

const LONG = 'Copy the prompt to my own AI tool (connected to GladOffice through MCP)'
const OPTIONS = [
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'prompt', label: LONG },
]

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  document.body.replaceChildren()
})

function setup(shadow = false) {
  const host = document.body.appendChild(document.createElement('div'))
  const root: Document | ShadowRoot = shadow ? host.attachShadow({ mode: 'open' }) : document
  const target = shadow
    ? (root as ShadowRoot).appendChild(document.createElement('div'))
    : host.appendChild(document.createElement('div'))
  const onPick = vi.fn()
  const app = mount(MenuSelect, {
    target,
    props: { label: 'Provider', id: 'provider', value: 'openai', options: () => OPTIONS, onPick },
  })
  flushSync()
  cleanups.push(() => void unmount(app))
  const trigger = target.querySelector<HTMLButtonElement>('#provider')!
  const focused = () => root.activeElement as HTMLElement | null
  const key = (name: string) => {
    ;(focused() ?? trigger).dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true }),
    )
  }
  return { target, trigger, onPick, focused, key }
}

describe('MenuSelect', () => {
  it('without trigger content shows the chosen label and takes an id', () => {
    const { trigger } = setup()
    expect(trigger.textContent?.trim()).toBe('OpenAI')
    expect(trigger.getAttribute('aria-haspopup')).toBe('listbox')
  })

  it('a long row wraps inside the window', () => {
    const { trigger, target } = setup()
    trigger.click()
    flushSync()
    const list = target.querySelector<HTMLElement>('[role="listbox"]')!
    // never wider than the window less the menu margin; at least the trigger's width
    expect(list.style.maxWidth).toBe(`${window.innerWidth - 2 * MENU_MARGIN}px`)
    expect(list.style.minWidth).toMatch(/^min\(.*px.*100vw/)
    // the rows wrap: menu-select.css (menu-select-css.test.ts)
    expect(list.textContent).toContain(LONG)
  })

  it('keeps the select keys inside a shadow root', async () => {
    const { trigger, onPick, focused, key } = setup(true)
    trigger.focus()
    key('ArrowDown')
    await vi.waitFor(() => expect(focused()?.getAttribute('data-value')).toBe('openai'))
    key('ArrowDown')
    expect(focused()?.getAttribute('data-value')).toBe('prompt')
    key('ArrowUp')
    key('Home')
    expect(focused()?.getAttribute('data-value')).toBe('anthropic')
    key('End')
    expect(focused()?.getAttribute('data-value')).toBe('prompt')
    focused()!.click()
    flushSync()
    expect(onPick).toHaveBeenCalledWith('prompt', 2, expect.objectContaining({ value: 'prompt' }))
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    trigger.focus()
    key('ArrowUp')
    await vi.waitFor(() => expect(trigger.getAttribute('aria-expanded')).toBe('true'))
    key('Escape')
    flushSync()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(focused()).toBe(trigger)
  })
})
