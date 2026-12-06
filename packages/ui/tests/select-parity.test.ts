// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
// docs/spec/shell.md, UI consistency: Selects are our own. The parity table: every scenario
// runs on a bound native <select> and on the shared Select, and both must end the same
// (the bound value, the label shown, the form data, the events a form sees). A converted
// file needs no other change than the markup (MIGRATION-native-controls.md).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { loadSelect } from '../src/svelte/lazy-select.svelte'
import Harness, { type Handle, type Logged } from './fixtures/SelectParity.svelte'

type Option = { value: string | number; label: string; disabled?: boolean }
type Kind = 'native' | 'own' | 'lazy'

const FRUIT: Option[] = [
  { value: 'apple', label: 'Apple', disabled: true },
  { value: 'pear', label: 'Pear' },
  { value: 'plum', label: 'Plum' },
]

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  document.body.replaceChildren()
})

function setup(
  kind: Kind,
  props: {
    options?: Option[]
    initial?: unknown
    name?: string
    disabled?: boolean
    reset?: unknown
    hideOn?: string
  } = {},
) {
  const target = document.body.appendChild(document.createElement('div'))
  const log: Logged[] = []
  let handle!: Handle
  const app = mount(Harness, {
    target,
    props: {
      kind,
      options: props.options ?? FRUIT,
      initial: props.initial,
      name: props.name,
      disabled: props.disabled ?? false,
      reset: props.reset,
      hideOn: props.hideOn,
      log,
      expose: (h: Handle) => (handle = h),
    },
  })
  flushSync()
  cleanups.push(() => void unmount(app))
  const control = () =>
    target.querySelector<HTMLElement>(kind === 'native' ? 'select' : '[role="combobox"]')!
  return {
    log,
    handle,
    /** what the closed control shows */
    shown: () =>
      kind === 'native'
        ? ((control() as HTMLSelectElement | null)?.selectedOptions[0]?.textContent ?? '')
        : (control()?.querySelector('.menu-select-value')?.textContent ?? ''),
    formData: () => [...new FormData(handle.form)].map(([k, v]) => [k, String(v)]),
    /** the user picks the row at `index`, as a browser does it */
    pick(index: number) {
      if (kind === 'native') {
        const select = control() as HTMLSelectElement | null
        if (!select || select.disabled || select.options[index]!.disabled) return
        select.selectedIndex = index
        select.dispatchEvent(new Event('input', { bubbles: true }))
        select.dispatchEvent(new Event('change', { bubbles: true }))
      } else {
        control().click()
        flushSync()
        if (!control()) return
        const row = target.querySelectorAll<HTMLElement>('[role="option"]')[index]
        row?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      }
      flushSync()
    },
    set(change: (h: Handle) => void) {
      change(handle)
      flushSync()
    },
  }
}

// jsdom sends a disabled chosen option with the form; browsers do not (HTML, constructing the
// form data set: an option that is disabled is skipped), which is what Select does
const JSDOM_SENDS_DISABLED = { value: 'pear', shown: 'Pear', form: [['fruit', 'pear']] }

/** a scenario: the steps, then what both controls must show (one row of the table) */
const TABLE: {
  name: string
  props?: Parameters<typeof setup>[1]
  steps?: (s: ReturnType<typeof setup>) => void
  expect: { value: unknown; shown: string; form: string[][]; events?: string[] }
  /** the one deliberate difference: what the native select does instead */
  native?: { value: unknown; shown: string; form: string[][] }
}[] = [
  {
    name: 'an undefined binding takes the first enabled option, with no event',
    expect: { value: 'pear', shown: 'Pear', form: [], events: [] },
  },
  {
    name: 'a value given from the start is shown',
    props: { initial: 'plum', name: 'fruit' },
    expect: { value: 'plum', shown: 'Plum', form: [['fruit', 'plum']], events: [] },
  },
  {
    name: 'a value set from code is shown and fires no event',
    props: { initial: 'pear', name: 'fruit' },
    steps: (s) => s.set((h) => (h.value = 'plum')),
    expect: { value: 'plum', shown: 'Plum', form: [['fruit', 'plum']], events: [] },
  },
  {
    name: 'a value that is no option shows nothing and submits nothing; the binding keeps it',
    props: { initial: 'pear', name: 'fruit' },
    steps: (s) => s.set((h) => (h.value = 'missing')),
    expect: { value: 'missing', shown: '', form: [] },
  },
  {
    name: 'a pick fires input, then change, after the binding and the form data changed',
    props: { initial: 'pear', name: 'fruit' },
    steps: (s) => s.pick(2),
    expect: {
      value: 'plum',
      shown: 'Plum',
      form: [['fruit', 'plum']],
      events: ['input', 'change'],
    },
  },
  {
    name: 'a disabled option cannot be picked',
    props: { initial: 'pear', name: 'fruit' },
    steps: (s) => s.pick(0),
    expect: { value: 'pear', shown: 'Pear', form: [['fruit', 'pear']], events: [] },
  },
  {
    name: 'a disabled select cannot be picked and submits nothing',
    props: { initial: 'pear', name: 'fruit', disabled: true },
    steps: (s) => s.pick(2),
    expect: { value: 'pear', shown: 'Pear', form: [], events: [] },
  },
  {
    name: 'a select without a name submits nothing',
    props: { initial: 'pear' },
    steps: (s) => s.pick(2),
    expect: { value: 'plum', shown: 'Plum', form: [], events: ['input', 'change'] },
  },
  {
    name: 'numeric values stay numbers in the binding',
    props: {
      initial: 128,
      name: 'rate',
      options: [
        { value: 64, label: '64 kbit/s' },
        { value: 128, label: '128 kbit/s' },
        { value: 320, label: '320 kbit/s' },
      ],
    },
    steps: (s) => s.pick(2),
    expect: {
      value: 320,
      shown: '320 kbit/s',
      form: [['rate', '320']],
      events: ['input', 'change'],
    },
  },
  {
    // the binding selects the first option with its value again (Svelte's bind:value)
    name: 'two options with one value: the first of them is shown, and the list opens',
    props: {
      initial: 'start',
      options: [
        { value: 'start', label: 'Start' },
        { value: 'end', label: 'One' },
        { value: 'end', label: 'Two' },
      ],
    },
    steps: (s) => s.pick(2),
    expect: { value: 'end', shown: 'One', form: [], events: ['input', 'change'] },
  },
  {
    name: 'options replaced from code keep the chosen value when it is still there',
    props: { initial: 'plum', name: 'fruit' },
    steps: (s) => s.set((h) => (h.options = [{ value: 'fig', label: 'Fig' }, ...FRUIT.slice(1)])),
    expect: { value: 'plum', shown: 'Plum', form: [['fruit', 'plum']], events: [] },
  },
  {
    // the native select falls back to its first enabled option on screen and in the form
    // while its binding keeps the removed value; the shared Select shows and sends what the
    // binding holds, as it does for any value that is no option
    name: 'the chosen option removed from code: nothing is shown or submitted; the binding keeps it',
    props: { initial: 'plum', name: 'fruit' },
    steps: (s) => s.set((h) => (h.options = FRUIT.slice(0, 2))),
    expect: { value: 'plum', shown: '', form: [], events: [] },
    native: { value: 'plum', shown: 'Pear', form: [['fruit', 'pear']] },
  },
  {
    name: 'a chosen option that is disabled is shown but not submitted',
    props: {
      initial: 'pear',
      name: 'fruit',
      options: [
        { value: 'pear', label: 'Pear', disabled: true },
        { value: 'plum', label: 'Plum' },
      ],
    },
    expect: { value: 'pear', shown: 'Pear', form: [], events: [] },
    native: JSDOM_SENDS_DISABLED,
  },
  {
    name: 'the chosen option disabled from code stops being submitted',
    props: { initial: 'pear', name: 'fruit' },
    steps: (s) =>
      s.set((h) => (h.options = h.options.map((o) => ({ ...o, disabled: o.value === 'pear' })))),
    expect: { value: 'pear', shown: 'Pear', form: [], events: [] },
    native: JSDOM_SENDS_DISABLED,
  },
  {
    // a pick-to-run select: its change handler applies the choice and sets the value back
    name: 'an action select set back to its first option runs the same choice again',
    props: {
      initial: '',
      reset: '',
      options: [
        { value: '', label: 'Choose a style' },
        { value: 'swing', label: 'Swing' },
        { value: 'waltz', label: 'Waltz' },
      ],
    },
    steps: (s) => {
      s.pick(1)
      s.pick(1)
    },
    expect: {
      value: '',
      shown: 'Choose a style',
      form: [],
      events: ['input', 'change', 'input', 'change'],
    },
  },
  {
    name: 'a change listener that sets the binding back leaves the form at that value',
    props: { initial: 'pear', name: 'fruit', reset: 'pear' },
    steps: (s) => s.pick(2),
    expect: {
      value: 'pear',
      shown: 'Pear',
      form: [['fruit', 'pear']],
      events: ['input', 'change'],
    },
  },
  {
    name: 'a pick that removes the control still reaches the form with both events',
    props: { initial: 'pear', name: 'fruit', hideOn: 'plum' },
    steps: (s) => s.pick(2),
    expect: { value: 'plum', shown: '', form: [], events: ['input', 'change'] },
  },
]

describe('Select parity with a native select', () => {
  // LazySelect, once Select is in, is the same Select (its drawn field: lazy-select.test.ts)
  beforeAll(async () => {
    await loadSelect()
  })
  for (const row of TABLE)
    it(row.name, () => {
      const results = (['native', 'own', 'lazy'] as const).map((kind) => {
        const s = setup(kind, row.props)
        row.steps?.(s)
        const result = {
          value: s.handle.value,
          shown: s.shown().trim(),
          form: s.formData(),
          events: s.log.map((e) => e.type),
          // what a form's change listener sees: the new value and the new form data
          atChange: s.log.filter((e) => e.type === 'change').map((e) => [e.value, e.form]),
          atInput: s.log.filter((e) => e.type === 'input').map((e) => [e.value, e.form]),
        }
        cleanups.splice(0).forEach((cleanup) => cleanup())
        document.body.replaceChildren()
        return result
      })
      const [native, own, lazy] = results as [
        (typeof results)[0],
        (typeof results)[0],
        (typeof results)[0],
      ]
      expect(lazy).toEqual(own)
      const nativeExpect = row.native ?? row.expect
      expect({ kind: 'native', ...native }).toMatchObject({
        kind: 'native',
        value: nativeExpect.value,
        shown: nativeExpect.shown,
        form: nativeExpect.form,
      })
      expect({ kind: 'own', ...own }).toMatchObject({
        kind: 'own',
        value: row.expect.value,
        shown: row.expect.shown,
        form: row.expect.form,
      })
      if (row.expect.events) {
        expect(native.events).toEqual(row.expect.events)
        expect(own.events).toEqual(row.expect.events)
      }
      expect(own.atChange).toEqual(native.atChange)
      // the shared Select changes the binding and the form field before its input event too
      // (a bound native select's binding follows its change event)
      const atInput = (log: typeof own) => log.atInput
      expect(atInput(own)).toEqual(own.atChange)
    })
})
