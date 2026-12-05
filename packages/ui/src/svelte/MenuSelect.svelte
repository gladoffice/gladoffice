<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. Svelte port of the ribbon's MenuSelect (ExcelShell.tsx), moved
     from the Sheets chrome (@gladoffice/ui/svelte/MenuSelect.svelte). -->
<!-- The suite's one list of choices: a panel anchored below its trigger (the native select's
     OS-drawn popup looks and works differently in every engine). The ribbon dropdowns use it
     directly; Select.svelte wraps it as the drop-in for a native select (docs/spec/shell.md,
     UI consistency: Selects are our own). In `cover` mode the trigger is an invisible button
     stretched over the host tool. Keys: ArrowDown or ArrowUp on the trigger opens the list
     (typing a letter there opens it at the first match); in the list arrows, Home, End,
     Page Up and Page Down move the focus over the enabled rows, typed letters jump to the
     next row that starts with them, Enter or Space picks, Escape closes and Tab closes and
     moves on, focus going back to the trigger first. The list stays inside the window
     (dropdownOf, shell.md › Menus stay in the window), at least as wide as its trigger; a long
     row wraps. Without trigger content the trigger shows the chosen option's label. Options
     may be disabled and may carry a group, drawn as a labelled group of rows. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { tick, type Snippet } from 'svelte'
  import { dropdownOf } from '../menu-position'
  import { closeOnEscape, dismissPopover } from '../popover-dismiss'
  import { CARET_SVG, nextEnabledIndex, type MenuOption } from './menu'

  let {
    label,
    labelledby,
    tip,
    className = '',
    wrapClass = '',
    cover = false,
    value = '',
    options,
    onPick,
    children,
    command,
    picker = false,
    id,
    combobox = false,
    disabled = false,
  }: {
    /** aria-label of the trigger and the list (unless `labelledby` names them) */
    label?: string | undefined
    /** the id of the element that names the trigger and the list */
    labelledby?: string | undefined
    tip?: string | undefined
    /** trigger classes for the combobox look (e.g. 'select-like compact') */
    className?: string
    /** classes on the wrapping element (`gladoffice-select` gives it the shared look) */
    wrapClass?: string
    cover?: boolean
    /** the applied value, highlighted in the open list */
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
    /** the trigger's id (a `<label for>` or a test reaches it) */
    id?: string | undefined
    /** the trigger is a `combobox` controlling the list (the select pattern) */
    combobox?: boolean
    disabled?: boolean
  } = $props()

  let open = $state(false)
  let wrap: HTMLDivElement | undefined = $state()
  let trigger: HTMLButtonElement | undefined = $state()
  let shown: readonly MenuOption[] = $state.raw([])
  const listId = `menu-select-${Math.random().toString(36).slice(2, 10)}`

  /** the rows in runs of one group each (a group of none is the plain list) */
  const runs = $derived.by(() => {
    const out: { group: string | undefined; rows: { option: MenuOption; index: number }[] }[] = []
    shown.forEach((option, index) => {
      const last = out.at(-1)
      if (last && last.group === option.group) last.rows.push({ option, index })
      else out.push({ group: option.group, rows: [{ option, index }] })
    })
    return out
  })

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
    if (disabled) return
    if (!open) shown = options()
    open = !open
  }

  const rows = () => [...(wrap?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]
  /** the focused row's index, also inside a shadow root (the AI settings panel) */
  function focusedIndex(): number {
    const root = wrap?.getRootNode() as Document | ShadowRoot | undefined
    return rows().indexOf((root?.activeElement ?? document.activeElement) as HTMLElement)
  }

  let typed = ''
  let typedAt = 0
  /** the next enabled row from `from` whose label starts with the typed letters, or -1 */
  function match(key: string, from: number): number {
    const now = Date.now()
    typed = now - typedAt > 700 ? key : typed + key
    typedAt = now
    const text = typed.toLocaleLowerCase()
    // the same letter again steps through the rows that start with it
    const same = [...text].every((c) => c === text[0])
    const start = same && typed.length > 1 ? from + 1 : from
    for (let i = 0; i < shown.length; i++) {
      const at = (start + i + shown.length) % shown.length
      const option = shown[at]!
      if (option.disabled) continue
      const label = option.label.toLocaleLowerCase()
      if (label.startsWith(same ? text[0]! : text)) return at
    }
    return -1
  }

  async function keydown(event: KeyboardEvent): Promise<void> {
    if (disabled) return
    const printable =
      event.key.length === 1 &&
      event.key !== ' ' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    if (open && event.key === 'Tab') {
      // the focus leaves from the trigger, so Tab reaches the next field
      open = false
      trigger?.focus()
      return
    }
    if (printable) {
      event.preventDefault()
      if (!open) {
        toggle()
        await tick()
      }
      const at = focusedIndex()
      const selected = shown.findIndex((option) => option.value === value)
      const next = match(event.key, at >= 0 ? at : Math.max(0, selected))
      if (next >= 0) rows()[next]?.focus()
      return
    }
    const moves = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp']
    if (!(open ? moves : ['ArrowDown', 'ArrowUp']).includes(event.key)) return
    event.preventDefault()
    const down = ['ArrowDown', 'Home', 'PageDown'].includes(event.key)
    let start: number
    if (!open) {
      toggle()
      await tick()
      const selected = shown.findIndex((option) => option.value === value)
      start = selected >= 0 ? selected : down ? 0 : shown.length - 1
    } else {
      const at = focusedIndex()
      if (event.key === 'Home') start = 0
      else if (event.key === 'End') start = shown.length - 1
      else if (at < 0) start = down ? 0 : shown.length - 1
      else if (event.key === 'PageDown') start = Math.min(shown.length - 1, at + 10)
      else if (event.key === 'PageUp') start = Math.max(0, at - 10)
      else start = at + (down ? 1 : -1)
    }
    // a page step that lands on a disabled row looks back toward where it came from
    const step =
      event.key === 'PageDown' || event.key === 'End'
        ? -1
        : event.key === 'PageUp' || event.key === 'Home'
          ? 1
          : down
            ? 1
            : -1
    let next = nextEnabledIndex(shown, start, step)
    if (next < 0) next = nextEnabledIndex(shown, start, step === 1 ? -1 : 1)
    if (next >= 0) rows()[next]?.focus()
  }

  function pickRow(option: MenuOption, event: MouseEvent): void {
    if (option.disabled) return
    open = false
    // picked with the keyboard (Enter or Space): focus goes back to the trigger
    if (event.detail === 0) trigger?.focus()
    onPick(option.value)
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={wrap}
  class={['menu-select', wrapClass]}
  class:menu-select-cover={cover}
  onkeydown={(event) => void keydown(event)}
>
  <button
    bind:this={trigger}
    {id}
    type="button"
    class={cover ? 'cover-select' : className}
    role={combobox ? 'combobox' : undefined}
    data-tip={tip}
    data-command={command}
    data-picker={picker || undefined}
    aria-label={labelledby ? undefined : label}
    aria-labelledby={labelledby}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={combobox && open ? listId : undefined}
    {disabled}
    onclick={toggle}
  >
    {#if !cover}
      <span class="menu-select-value"
        >{#if children}{@render children()}{:else}{options().find(
            (option) => option.value === value,
          )?.label ?? ''}{/if}</span
      >
      {@html trustedHtml(CARET_SVG)}
    {/if}
  </button>
  {#if open}
    <div
      class="menu-select-drop"
      id={listId}
      role="listbox"
      aria-label={labelledby ? undefined : label}
      aria-labelledby={labelledby}
      {@attach dropdownOf(trigger)}
    >
      {#each runs as run, r (r)}
        {#if run.group === undefined}
          {#each run.rows as { option } (option.value)}
            {@render row(option)}
          {/each}
        {:else}
          <div class="menu-select-group" role="group" aria-label={run.group}>
            <div class="menu-select-group-label" aria-hidden="true">{run.group}</div>
            {#each run.rows as { option } (option.value)}
              {@render row(option)}
            {/each}
          </div>
        {/if}
      {/each}
    </div>
  {/if}
</div>

{#snippet row(option: MenuOption)}
  {@const on = option.value === value}
  <button
    type="button"
    role="option"
    aria-selected={on}
    aria-disabled={option.disabled || undefined}
    disabled={option.disabled}
    data-value={option.value}
    data-command={command && `${command}/${option.value}`}
    class:on
    onclick={(event) => pickRow(option, event)}
  >
    {#if option.icon}<span class="menu-option-icon">{@html trustedHtml(option.icon)}</span>{/if}
    {option.label}
  </button>
{/snippet}
