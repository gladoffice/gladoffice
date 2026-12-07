<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The drop-in for a native select (docs/spec/shell.md, UI consistency: Selects are our
     own): MenuSelect's list behind a combobox trigger with the shared closed-select look,
     which it brings along into any document or shadow root (menu-select.css). It behaves as a
     bound native select does (tests/select-parity.test.ts): an undefined binding takes the
     first enabled option; a value that is no option shows nothing and submits nothing; values
     may be numbers; a pick sets the binding and the form field, then fires bubbling `input`
     and `change` events on the trigger, whose `value` is the chosen value as text (so
     `onchange={(e) => f(e.currentTarget.value)}` works as on a select). `name` adds a hidden
     form field (not sent while disabled). Every other attribute a select carried (`id`,
     `class`, `title`, `style`, `aria-*`, `data-*`, key and focus listeners) goes on the
     trigger; `aria-label` and `aria-labelledby` name the list too. `bind:this` gives
     `focus()`; `action` makes a pick-to-run select that keeps showing the value it is given. -->
<script lang="ts" generics="T extends string | number">
  import css from '../menu-select.css?inline'
  import { stylesOnce } from '../styles-once'
  import MenuSelect from './MenuSelect.svelte'
  import type { HTMLButtonAttributes } from 'svelte/elements'
  import type { MenuOption } from './menu'

  type Option = {
    readonly value: T
    readonly label: string
    readonly disabled?: boolean
    readonly group?: string
    readonly lang?: string
  }

  let {
    value = $bindable(),
    options,
    label,
    labelledby,
    id,
    name,
    disabled = false,
    action = false,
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
    /**
     * A pick-to-run select (insert a style, add a piece): a pick fires the events with the
     * picked value, and the select keeps showing `value` as given (often a "Choose…" option
     * or the current state), so the same choice runs again next time
     */
    action?: boolean
    /** classes on the trigger */
    class?: string
    /** after a pick: the event's target is the trigger, its `value` the chosen value as text */
    oninput?: ((event: Event & { currentTarget: HTMLButtonElement }) => void) | undefined
    onchange?: ((event: Event & { currentTarget: HTMLButtonElement }) => void) | undefined
    /** data-* attributes on the trigger (test hooks, command ids) */
    [data: `data-${string}`]: unknown
  } & Omit<
    HTMLButtonAttributes,
    'value' | 'name' | 'type' | 'class' | 'id' | 'disabled' | 'oninput' | 'onchange' | 'children'
  > = $props()

  /** the name as a select gave it: `aria-label` and `aria-labelledby` name the list too */
  const name_ = $derived(label ?? (rest['aria-label'] as string | undefined))
  const labelledBy = $derived(labelledby ?? (rest['aria-labelledby'] as string | undefined))

  // as a bound native select: an undefined value takes the first enabled option
  $effect.pre(() => {
    if (value !== undefined) return
    const first = options.find((option) => !option.disabled)
    if (first) value = first.value
  })

  /** the first option with the value, as a bound native select shows (options may share one) */
  const chosen = $derived(options.findIndex((option) => option.value === value))
  /** sent with a form: an option holds the value, and neither it nor the select is disabled */
  const sent = $derived(chosen >= 0 && !options[chosen]!.disabled && !disabled)

  /** each drawn row's own value, so a pick is checked against the options as they are now */
  const source = new WeakMap<MenuOption, T>()
  /** the rows as the list draws them, read again at each pick */
  const rows = (): MenuOption[] =>
    options.map((option) => {
      const row: MenuOption = {
        value: String(option.value),
        key: `${typeof option.value}:${option.value}`,
        label: option.label,
        ...(option.disabled === undefined ? {} : { disabled: option.disabled }),
        ...(option.group === undefined ? {} : { group: option.group }),
        ...(option.lang === undefined ? {} : { lang: option.lang }),
      }
      source.set(row, option.value)
      return row
    })

  function pick(_: string, index: number, row: MenuOption): void {
    // the row's value as drawn, typed: a row replaced by another value ("1" for 1) is no pick
    const picked = source.get(row)
    const at =
      options[index]?.value === picked
        ? index
        : options.findIndex((option) => option.value === picked)
    if (at < 0 || options[at]!.disabled || disabled) return
    const next = options[at]!.value
    // an action select runs every pick, the one it shows too
    if (next === value && !action) return
    if (!action) value = next
    // the trigger and the form field show the pick before a listener reads them, and the events
    // leave before Svelte redraws (a pick may remove the select); they cross a shadow root
    const button = host?.querySelector<HTMLButtonElement>('[role="combobox"]')
    if (!button) return
    button.value = String(next)
    if (field && !action) {
      field.value = String(next)
      field.disabled = false
    }
    for (const type of ['input', 'change'])
      button.dispatchEvent(new Event(type, { bubbles: true, composed: true }))
    // the trigger and the field follow the binding as the listeners left it (one may set it
    // back; an action select shows its given value again); Svelte redraws only what changed
    if (!button.isConnected) return
    const now = options.findIndex((option) => option.value === value)
    button.value = now >= 0 ? String(value) : ''
    if (field) {
      const send = now >= 0 && !options[now]!.disabled && !disabled
      field.value = send ? String(value) : ''
      field.disabled = !send
    }
  }

  let host: HTMLElement | undefined = $state()
  let field: HTMLInputElement | undefined = $state()

  /** focuses the trigger, as `select.focus()` (`bind:this` on the Select) */
  export function focus(options?: FocusOptions): void {
    host?.querySelector<HTMLElement>('[role="combobox"]')?.focus(options)
  }
  /** the closed-select look, once per document, or first in a shadow root (AI settings) */
  function styles(node: Element): void {
    const root = node.getRootNode()
    if (!(root instanceof ShadowRoot)) return stylesOnce(node, 'data-gladoffice-menu-select', css)
    if (root.querySelector('style[data-gladoffice-menu-select]')) return
    const style = document.createElement('style')
    style.setAttribute('data-gladoffice-menu-select', '')
    style.textContent = css
    root.prepend(style)
  }
</script>

<span class="gladoffice-select-host" bind:this={host} {@attach styles}>
  <MenuSelect
    combobox
    wrapClass="gladoffice-select"
    {className}
    {id}
    label={name_}
    labelledby={labelledBy}
    {disabled}
    picker
    value={String(value ?? '')}
    selected={chosen}
    options={rows}
    triggerProps={{ ...rest, value: chosen >= 0 ? String(value) : '', oninput, onchange }}
    onPick={pick}
  />
  {#if name}<input
      bind:this={field}
      type="hidden"
      {name}
      form={rest.form}
      value={sent ? String(value) : ''}
      disabled={!sent}
    />{/if}
</span>

<style>
  .gladoffice-select-host {
    display: contents;
  }
</style>
