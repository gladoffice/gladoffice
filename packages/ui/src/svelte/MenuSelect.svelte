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
  import { tick, untrack, type Snippet } from 'svelte'
  import { dropdownOf } from '../menu-position'
  import { closeOnEscape, dismissPopover } from '../popover-dismiss'
  import { CARET_SVG } from '../caret'
  import { nextEnabledIndex, type MenuOption } from './menu'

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
    onOpen,
    children,
    command,
    picker = false,
    id,
    combobox = false,
    disabled = false,
    selected,
    triggerProps,
    emptyIsOption = false,
    valueText,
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
    /** a pick of an enabled row still in `options()`; `index` is its place there */
    onPick: (value: string, index: number, option: MenuOption) => void
    /** the list is about to open: a menu that fetches or works out its rows starts here */
    onOpen?: (() => void) | undefined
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
    /** the chosen row's index, when rows may share a value (Select); else the row of `value` */
    selected?: number | undefined
    /** more attributes and listeners of the trigger (Select: data-*, value, input, change) */
    triggerProps?: Record<string, unknown> | undefined
    /** '' is an option of its own (an "Any" choice), selected like any other value */
    emptyIsOption?: boolean | undefined
    /** the current value's name: the closed trigger is named "<label>: <valueText>" */
    valueText?: string | undefined
  } = $props()

  let open = $state(false)
  let wrap: HTMLDivElement | undefined = $state()
  let trigger: HTMLButtonElement | undefined = $state()
  let shown: readonly MenuOption[] = $state.raw([])
  const listId = `menu-select-${Math.random().toString(36).slice(2, 10)}`

  /**
   * Each row's key: its group, its own key (or value) and how often that pair came before in
   * the whole list, so a row keeps its key while rows or groups before it come and go, when
   * the plain runs around a removed group join, and when values repeat
   */
  function keysOf(list: readonly MenuOption[]): string[] {
    const seen = new Map<string, number>()
    return list.map((option) => {
      const id = `${option.group ?? ''}|${option.key ?? option.value}`
      const n = seen.get(id) ?? 0
      seen.set(id, n + 1)
      return `${n}|${id}`
    })
  }

  /** the rows in runs of one group each (a group of none is the plain list) */
  type Row = { option: MenuOption; index: number; key: string }
  const runs = $derived.by(() => {
    const out: { group: string | undefined; key: string; rows: Row[] }[] = []
    const keys = keysOf(shown)
    // a run's key is its group and how often that group came before
    const groups = new Map<string, number>()
    shown.forEach((option, index) => {
      const last = out.at(-1)
      const row = { option, index, key: keys[index]! }
      if (last && last.group === option.group) last.rows.push(row)
      else {
        const name = option.group ?? ''
        const g = groups.get(name) ?? 0
        groups.set(name, g + 1)
        out.push({ group: option.group, key: `${g}|${name}`, rows: [row] })
      }
    })
    return out
  })

  // the open list follows its options (a Select's options may change while it is open); the
  // focused row keeps the focus while it stays enabled (its run may be redrawn), else the
  // nearest row that stays and is enabled, next in the old order, then previous, else the
  // trigger: a disabled button cannot hold the focus, and the list's keys would stop
  $effect(() => {
    if (!open) return
    const next = options()
    const old = untrack(() => shown)
    const at = untrack(focusedIndex)
    shown = next
    if (at < 0) return
    const oldKeys = keysOf(old)
    const newKeys = keysOf(next)
    const usable = (j: number): number => {
      const i = newKeys.indexOf(oldKeys[j]!)
      return i >= 0 && !next[i]!.disabled ? i : -1
    }
    let pick = usable(at)
    for (let j = at + 1; pick < 0 && j < old.length; j++) pick = usable(j)
    for (let j = at - 1; pick < 0 && j >= 0; j--) pick = usable(j)
    void tick().then(() => {
      if (pick >= 0 && focusedIndex() === pick) return
      ;(pick >= 0 ? rows()[pick] : trigger)?.focus()
    })
  })
  $effect(() => {
    if (open && disabled) open = false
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
    const node = wrap
    const close = (): void => {
      open = false
      trigger?.focus()
    }
    const off = closeOnEscape(node, close)
    // as a native select's popup: the list closes when the focus goes elsewhere (a dialog
    // opened by a shortcut takes its Escape back)
    // in a shadow root (the AI settings) a move inside it never reaches the document
    const roots = new Set<Document | ShadowRoot>([
      node.ownerDocument,
      node.getRootNode() as Document | ShadowRoot,
    ])
    const away = (event: Event): void => {
      // Safari focuses no clicked option but the nearest focusable element around it (a
      // dialog): that is no move elsewhere, and the list must stay for the click to land
      const around = (event.target as Node | null)?.contains?.(node)
      if (!around && !event.composedPath().includes(node)) open = false
    }
    for (const root of roots) root.addEventListener('focusin', away)
    return () => {
      off()
      for (const root of roots) root.removeEventListener('focusin', away)
    }
  })

  function toggle(): void {
    if (disabled) return
    if (!open) {
      onOpen?.()
      shown = options()
    }
    open = !open
    // a Select takes the focus when its list opens, as a native select does; WebKit leaves it
    // outside a clicked button, where Escape would reach the page instead of the list. Not a
    // ribbon menu: those keep the document's selection and focus.
    if (open && combobox) trigger?.focus({ preventScroll: true })
    // a long list opens at its chosen row, as a native select's popup does
    if (open) void tick().then(() => rows()[chosenIndex()]?.scrollIntoView?.({ block: 'nearest' }))
  }

  const isChosen = (option: MenuOption, index: number) =>
    selected === undefined
      ? (emptyIsOption || value !== '') && option.value === value
      : index === selected
  const chosenIndex = () => shown.findIndex(isChosen)

  const rows = () => [...(wrap?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]
  /** the focused row's index, also inside a shadow root (the AI settings panel) */
  function focusedIndex(): number {
    const root = wrap?.getRootNode() as Document | ShadowRoot | undefined
    return rows().indexOf((root?.activeElement ?? document.activeElement) as HTMLElement)
  }

  let typed = ''
  let typedAt = 0
  // each opening starts a new search
  $effect(() => {
    if (!open) typed = ''
  })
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
      const next = match(event.key, at >= 0 ? at : Math.max(0, chosenIndex()))
      if (next >= 0) rows()[next]?.focus()
      return
    }
    const moves = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp']
    if (!(open ? moves : ['ArrowDown', 'ArrowUp']).includes(event.key)) return
    event.preventDefault()
    const down = ['ArrowDown', 'End', 'PageDown'].includes(event.key)
    const dir = down ? 1 : -1
    let next: number
    if (!open) {
      toggle()
      await tick()
      const chosen = chosenIndex()
      next =
        chosen >= 0 && !shown[chosen]!.disabled
          ? chosen
          : nextEnabledIndex(shown, down ? 0 : shown.length - 1, dir)
    } else {
      const at = focusedIndex()
      if (event.key === 'Home') next = nextEnabledIndex(shown, 0, 1)
      else if (event.key === 'End') next = nextEnabledIndex(shown, shown.length - 1, -1)
      else if (at < 0) next = nextEnabledIndex(shown, down ? 0 : shown.length - 1, dir)
      else if (event.key === 'PageDown' || event.key === 'PageUp') {
        // a page (ten rows) on, or the last enabled row before it; never back past the start
        const target = Math.max(0, Math.min(shown.length - 1, at + 10 * dir))
        next = nextEnabledIndex(shown, target, -dir as 1 | -1)
        if (next < 0 || (next - at) * dir <= 0) next = nextEnabledIndex(shown, target, dir)
      } else next = nextEnabledIndex(shown, at + dir, dir)
    }
    if (next >= 0) rows()[next]?.focus()
  }

  function pickRow(option: MenuOption, index: number): void {
    // the options as they are now: a row removed or disabled since it was drawn is no pick
    const now = options()
    const at =
      now[index]?.value === option.value ? index : now.findIndex((o) => o.value === option.value)
    if (disabled || at < 0 || now[at]!.disabled) {
      shown = now
      return
    }
    open = false
    // as after a native select's pick, by pointer or by key, the focus is on the trigger
    trigger?.focus()
    onPick(option.value, at, option)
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
    aria-label={labelledby ? undefined : valueText && label ? `${label}: ${valueText}` : label}
    aria-labelledby={labelledby}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={combobox && open ? listId : undefined}
    {disabled}
    {...triggerProps}
    onclick={toggle}
  >
    {#if !cover}
      <span class="menu-select-value"
        >{#if children}{@render children()}{:else}{options().find(isChosen)?.label ?? ''}{/if}</span
      >
      {@html trustedHtml(CARET_SVG)}
    {/if}
  </button>
  {#if open}
    <div
      class="menu-select-drop"
      id={listId}
      role="listbox"
      aria-label={labelledby ? undefined : (label ?? trigger?.labels?.[0]?.textContent?.trim())}
      aria-labelledby={labelledby}
      {@attach dropdownOf(trigger)}
    >
      {#each runs as run (run.key)}
        {#if run.group === undefined}
          {#each run.rows as { option, index, key } (key)}
            {@render row(option, index)}
          {/each}
        {:else}
          <div class="menu-select-group" role="group" aria-label={run.group}>
            <div class="menu-select-group-label" aria-hidden="true">{run.group}</div>
            {#each run.rows as { option, index, key } (key)}
              {@render row(option, index)}
            {/each}
          </div>
        {/if}
      {/each}
    </div>
  {/if}
</div>

{#snippet row(option: MenuOption, index: number)}
  {@const on = isChosen(option, index)}
  <button
    type="button"
    role="option"
    lang={option.lang}
    aria-selected={on}
    aria-disabled={option.disabled || undefined}
    disabled={option.disabled}
    data-value={option.value}
    data-command={command && `${command}/${option.value}`}
    class:on
    onclick={() => pickRow(option, index)}
  >
    {#if option.icon}<span class="menu-option-icon">{@html trustedHtml(option.icon)}</span>{/if}
    {option.label}
  </button>
{/snippet}
