<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. Svelte port of the ribbon's MenuSelect (ExcelShell.tsx), moved
     from the Sheets chrome (@gladoffice/ui/svelte/MenuSelect.svelte). -->
<!-- Ribbon dropdown: a panel anchored below its trigger (the native select's
     OS-drawn popup would cover ribbon content). In `cover` mode the trigger is an
     invisible button stretched over the host tool. Arrow keys, Home and End move focus
     through the list (ArrowDown or ArrowUp on the trigger opens it), Enter picks the
     focused entry and Escape closes the list, both returning focus to the trigger. The list
     stays inside the window (dropdownOf, docs/spec/shell.md › Menus stay in the window). -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { tick, type Snippet } from 'svelte'
  import { dropdownOf } from '../menu-position'
  import { closeOnEscape, dismissPopover } from '../popover-dismiss'
  import { CARET_SVG, nextEnabledIndex, type MenuOption } from './menu'

  let {
    label,
    tip,
    className = '',
    cover = false,
    value = '',
    options,
    onPick,
    children,
    command,
    picker = false,
    emptyIsOption = false,
    valueText,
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
    /** the trigger's command id (`data-command`); each option's is `<command>/<value>` */
    command?: string | undefined
    /** the list holds values (presets, names, sizes), not commands (`data-picker`) */
    picker?: boolean | undefined
    /** '' is an option of its own (an "Any" choice), selected like any other value */
    emptyIsOption?: boolean | undefined
    /** the current value's name: the closed trigger is named "<label>: <valueText>" */
    valueText?: string | undefined
  } = $props()

  /** whether `option` is the applied value */
  const isOn = (option: MenuOption) => (emptyIsOption || value !== '') && option.value === value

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

  async function keydown(event: KeyboardEvent): Promise<void> {
    const keys = open ? ['ArrowDown', 'ArrowUp', 'Home', 'End'] : ['ArrowDown', 'ArrowUp']
    if (!keys.includes(event.key)) return
    event.preventDefault()
    const down = event.key === 'ArrowDown' || event.key === 'Home'
    let start: number
    if (!open) {
      toggle()
      await tick()
      const selected = shown.findIndex(isOn)
      start = selected >= 0 ? selected : down ? 0 : shown.length - 1
    } else {
      const items = [...(wrap?.querySelectorAll('[role="option"]') ?? [])]
      const at = items.indexOf(document.activeElement as Element)
      if (event.key === 'Home') start = 0
      else if (event.key === 'End') start = shown.length - 1
      else if (at < 0) start = down ? 0 : shown.length - 1
      else start = at + (down ? 1 : -1)
    }
    const next = nextEnabledIndex(shown, start, down ? 1 : -1)
    if (next >= 0) wrap?.querySelectorAll<HTMLElement>('[role="option"]')[next]?.focus()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={wrap}
  class="menu-select"
  class:menu-select-cover={cover}
  onkeydown={(event) => void keydown(event)}
>
  <button
    bind:this={trigger}
    type="button"
    class={cover ? 'cover-select' : className}
    data-tip={tip}
    data-command={command}
    data-picker={picker || undefined}
    aria-label={valueText ? `${label}: ${valueText}` : label}
    aria-haspopup="listbox"
    aria-expanded={open}
    onclick={toggle}
  >
    {#if !cover}
      <span class="menu-select-value">{@render children?.()}</span>
      {@html trustedHtml(CARET_SVG)}
    {/if}
  </button>
  {#if open}
    <div class="menu-select-drop" role="listbox" aria-label={label} {@attach dropdownOf(trigger)}>
      {#each shown as option (option.value)}
        {@const on = isOn(option)}
        <button
          type="button"
          role="option"
          aria-selected={on}
          data-value={option.value}
          data-command={command && `${command}/${option.value}`}
          class:on
          onclick={(event) => {
            open = false
            // picked with the keyboard (Enter or Space): focus goes back to the trigger
            if (event.detail === 0) trigger?.focus()
            onPick(option.value)
          }}
        >
          {#if option.icon}<span class="menu-option-icon">{@html trustedHtml(option.icon)}</span
            >{/if}
          {option.label}
        </button>
      {/each}
    </div>
  {/if}
</div>
