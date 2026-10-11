<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. Svelte port of the ribbon's MenuSelect (ExcelShell.tsx), moved
     from the Sheets chrome (@gladoffice/ui/svelte/MenuSelect.svelte). -->
<!-- Ribbon dropdown: a panel anchored below its trigger (the native select's
     OS-drawn popup would cover ribbon content). In `cover` mode the trigger is an
     invisible button stretched over the host tool. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { closeOnEscape, dismissPopover } from '../popover-dismiss'
  import { CARET_SVG, type MenuOption } from './menu'

  let {
    label,
    tip,
    className = '',
    cover = false,
    value = '',
    options,
    onPick,
    children,
  }: {
    /** aria-label of the trigger and the list */
    label: string
    tip?: string | undefined
    /** trigger classes for the combobox look (e.g. 'select-like compact') */
    className?: string
    cover?: boolean
    /** the applied value, highlighted in the open list ('' = none) */
    value?: string
    /** read when the list opens, so menus fed by the workbook stay current */
    options: () => readonly MenuOption[]
    onPick: (value: string) => void
    /** trigger content (combobox variants) */
    children?: Snippet
  } = $props()

  let open = $state(false)
  let wrap: HTMLDivElement | undefined = $state()
  let trigger: HTMLButtonElement | undefined = $state()
  let shown: readonly MenuOption[] = $state.raw([])

  $effect(() => {
    if (!open) return
    return dismissPopover(
      () => (open = false),
      () => [wrap],
    )
  })
  $effect(() => {
    if (!open || !wrap) return
    return closeOnEscape(wrap, () => {
      open = false
      trigger?.focus()
    })
  })

  function toggle(): void {
    if (!open) shown = options()
    open = !open
  }
</script>

<div bind:this={wrap} class="menu-select" class:menu-select-cover={cover}>
  <button
    bind:this={trigger}
    type="button"
    class={cover ? 'cover-select' : className}
    data-tip={tip}
    aria-label={label}
    aria-haspopup="listbox"
    aria-expanded={open}
    onclick={toggle}
  >
    {#if !cover}
      <span class="menu-select-value">{@render children?.()}</span>
      {@html CARET_SVG}
    {/if}
  </button>
  {#if open}
    <div class="menu-select-drop" role="listbox" aria-label={label}>
      {#each shown as option (option.value)}
        {@const on = value !== '' && option.value === value}
        <button
          type="button"
          role="option"
          aria-selected={on}
          class:on
          onclick={() => {
            open = false
            onPick(option.value)
          }}
        >
          {#if option.icon}<span class="menu-option-icon">{@html option.icon}</span>{/if}
          {option.label}
        </button>
      {/each}
    </div>
  {/if}
</div>
