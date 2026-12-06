// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shared value menu: '' is "no value" unless the caller says it is an option of its own
// (the libraries' Any color), and a caller may name the value in the closed trigger.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import MenuSelect from '../src/svelte/MenuSelect.svelte'

let host: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  document.body.replaceChildren()
})

const OPTIONS = [
  { value: '', label: 'Any' },
  { value: 'a', label: 'A' },
]

function open(props: Record<string, unknown>) {
  host = mount(MenuSelect, {
    target: document.body,
    props: { label: 'Pick', options: () => OPTIONS, onPick: () => {}, ...props },
  })
  flushSync()
  const trigger = document.querySelector<HTMLButtonElement>('[aria-haspopup="listbox"]')!
  trigger.click()
  flushSync()
  const selected = [...document.querySelectorAll('[role="option"]')].map((option) =>
    option.getAttribute('aria-selected'),
  )
  return { trigger, selected }
}

it("a value menu treats '' as no value unless it is an option of its own", async () => {
  // the other callers: '' selects nothing and the trigger is named by its label alone
  const plain = open({ value: '' })
  expect(plain.selected).toEqual(['false', 'false'])
  expect(plain.trigger.getAttribute('aria-label')).toBe('Pick')
  await unmount(host!)
  host = undefined
  document.body.replaceChildren()
  // '' as an option: it is the current one, and the trigger says so
  const own = open({ value: '', emptyIsOption: true, valueText: 'Any' })
  expect(own.selected).toEqual(['true', 'false'])
  expect(own.trigger.getAttribute('aria-label')).toBe('Pick: Any')
})
