<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The drop-in for a native select (docs/spec/shell.md, UI consistency: Selects are our
     own): MenuSelect's list behind a combobox trigger with the shared closed-select look,
     which it brings along into any document or shadow root (menu-select.css). It behaves as a
     bound native select does (tests/select-parity.test.ts): an undefined binding takes the
     first enabled option; a value that is no option shows nothing and submits nothing; values
     may be numbers; a pick sets the binding and the form field, then fires bubbling `input`
     and `change` events on the trigger, whose `value` is the chosen value as text (so
     `onchange={(e) => f(e.currentTarget.value)}` works as on a select). `name` adds a hidden
     form field (not sent while disabled); `id`, `class` and data-* go on the trigger. -->
<script lang="ts" generics="T extends string | number">
  import { flushSync } from 'svelte'
  import css from '../menu-select.css?inline'
  import { stylesOnce } from '../styles-once'
  import MenuSelect from './MenuSelect.svelte'
  import type { MenuOption } from './menu'

  type Option = {
    readonly value: T
    readonly label: string
    readonly disabled?: boolean
    readonly group?: string
  }

  let {
    value = $bindable(),
    options,
    label,
    labelledby,
    id,
    name,
    disabled = false,
    class: className = '',
    oninput,
    onchange,
    ...rest
  }: {
    value?: T | undefined
    options: readonly Option[]
    /** the accessible name (or `labelledby`, or a `<label for>` the trigger's id) */
    label?: string | undefined
    labelledby?: string | undefined
    /** the trigger's id, for a `<label for>` */
    id?: string | undefined
    /** submitted with a form as a hidden field */
    name?: string | undefined
    disabled?: boolean
    /** classes on the trigger */
    class?: string
    /** after a pick: the event's target is the trigger, its `value` the chosen value as text */
    oninput?: ((event: Event & { currentTarget: HTMLButtonElement }) => void) | undefined
    onchange?: ((event: Event & { currentTarget: HTMLButtonElement }) => void) | undefined
    /** data-* attributes on the trigger (test hooks, command ids) */
    [data: `data-${string}`]: unknown
  } = $props()

  // as a bound native select: an undefined value takes the first enabled option
  $effect.pre(() => {
    if (value !== undefined) return
    const first = options.find((option) => !option.disabled)
    if (first) value = first.value
  })

  /** the first option with the value, as a bound native select shows (options may share one) */
  const chosen = $derived(options.findIndex((option) => option.value === value))
  /** the rows as the list draws them, read again at each pick */
  const rows = (): MenuOption[] =>
    options.map((option) => ({
      value: String(option.value),
      label: option.label,
      disabled: option.disabled,
      group: option.group,
    }))
  function pick(_: string, index: number): void {
    const option = options[index]!
    if (option.value === value) return
    value = option.value
    // the binding and the form field change before a listener reads them
    flushSync()
    const button = host?.querySelector<HTMLElement>('[role="combobox"]')
    for (const type of ['input', 'change'])
      button?.dispatchEvent(new Event(type, { bubbles: true }))
  }

  let host: HTMLElement | undefined = $state()
  function styles(node: Element): void {
    stylesOnce(node, 'data-gladoffice-menu-select', css)
  }
</script>

<span class="gladoffice-select-host" bind:this={host} {@attach styles}>
  <MenuSelect
    combobox
    wrapClass="gladoffice-select"
    {className}
    {id}
    {label}
    {labelledby}
    {disabled}
    picker
    value={String(value ?? '')}
    selected={chosen}
    options={rows}
    triggerProps={{ ...rest, value: chosen >= 0 ? String(value) : '', oninput, onchange }}
    onPick={pick}
  />
  {#if name && chosen >= 0}<input type="hidden" {name} value={String(value)} {disabled} />{/if}
</span>

<style>
  .gladoffice-select-host {
    display: contents;
  }
</style>
