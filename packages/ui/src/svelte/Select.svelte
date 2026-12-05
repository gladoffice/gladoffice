<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The drop-in for a native <select> (docs/spec/shell.md, UI consistency: Selects are our
     own): MenuSelect's list behind a combobox trigger with the shared closed-select look,
     which it brings along into any document or shadow root (menu-select.css). `bind:value`,
     `options` (value, label, disabled, group), `disabled`, a `name` for a form, and an
     accessible name from `label` or `labelledby`. `onchange` runs after a pick changed the
     value. -->
<script lang="ts">
  import css from '../menu-select.css?inline'
  import { stylesOnce } from '../styles-once'
  import MenuSelect from './MenuSelect.svelte'
  import type { MenuOption } from './menu'

  let {
    value = $bindable(''),
    options,
    label,
    labelledby,
    id,
    name,
    disabled = false,
    class: className = '',
    onchange,
    ...rest
  }: {
    value?: string
    options: readonly MenuOption[]
    /** the accessible name (or `labelledby`) */
    label?: string | undefined
    labelledby?: string | undefined
    /** the trigger's id, for a `<label for>` */
    id?: string | undefined
    /** submitted with a form as a hidden field */
    name?: string | undefined
    disabled?: boolean
    /** classes on the trigger */
    class?: string
    onchange?: (value: string) => void
    /** data-* attributes on the trigger's wrapper (test hooks, commands) */
    [data: `data-${string}`]: unknown
  } = $props()

  function styles(node: Element): void {
    stylesOnce(node, 'data-gladoffice-menu-select', css)
  }
</script>

<span class="gladoffice-select-host" {...rest} {@attach styles}>
  <MenuSelect
    combobox
    wrapClass="gladoffice-select"
    {className}
    {id}
    {label}
    {labelledby}
    {disabled}
    picker
    {value}
    options={() => options}
    onPick={(next) => {
      if (next === value) return
      value = next
      onchange?.(next)
    }}
  />
  {#if name}<input type="hidden" {name} {value} />{/if}
</span>

<style>
  .gladoffice-select-host {
    display: contents;
  }
</style>
