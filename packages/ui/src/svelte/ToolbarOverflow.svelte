<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A toolbar row that never wraps (docs/spec/shell.md, Editor families): its groups stand in
     order, parted by dividers; the trailing ones that do not fit are hidden and their
     commands listed as rows of the More (…) menu at the row's end. -->
<script lang="ts" module>
  import type { Snippet } from 'svelte'
  import type { MenuBarRow } from './MenuBar.svelte'

  export interface ToolbarGroup {
    id: string
    /** the group's controls in the row */
    content: Snippet
    /** its commands as rows of the More menu while it is folded; read when the menu opens */
    items: () => MenuBarRow[]
  }

  /**
   * How many leading groups fit in `available` px: all of them, or as many as leave room for
   * the More button.
   */
  export function fitGroups(widths: readonly number[], available: number, more: number): number {
    const total = widths.reduce((sum, width) => sum + width, 0)
    if (total <= available) return widths.length
    let used = more
    let shown = 0
    for (const width of widths) {
      if (used + width > available) break
      used += width
      shown++
    }
    return shown
  }
</script>

<script lang="ts">
  import { tick } from 'svelte'
  import { Ellipsis } from 'lucide'
  import Icon from './Icon.svelte'
  import { menuBarStyles } from '../menu-bar-styles'
  import { dropdownOf } from '../menu-position'
  import { onPressOutside } from '../popover-dismiss'
  import { focusFirstRow, menuRowsKey } from './menu'

  let {
    groups,
    label,
    moreLabel,
  }: {
    groups: ToolbarGroup[]
    /** the toolbar's accessible name */
    label: string
    /** the More button's name and tooltip */
    moreLabel: string
  } = $props()

  let row = $state<HTMLElement>()
  let moreButton = $state<HTMLButtonElement>()
  let shown = $state(Infinity)
  let open = $state(false)
  /**
   * each group's last measured width: a hidden group keeps the one it had. The row's gap is
   * added at each fit, as WebKit can measure a group before the gap's stylesheet applies.
   */
  const widths: number[] = []
  let moreWidth = 44

  function fit() {
    if (!row) return
    const gap = parseFloat(getComputedStyle(row).columnGap) || 0
    const elements = row.querySelectorAll<HTMLElement>(':scope > [data-toolbar-group]')
    elements.forEach((element, index) => {
      const width = element.hidden ? 0 : element.getBoundingClientRect().width
      if (width) widths[index] = width
    })
    widths.length = elements.length
    const more = moreButton?.hidden ? 0 : (moreButton?.getBoundingClientRect().width ?? 0)
    if (more) moreWidth = more
    const before = shown
    shown = fitGroups(
      widths.map((width) => width + gap),
      row.clientWidth,
      moreWidth,
    )
    // the menu would list other commands, beside a button that has moved
    if (shown !== before) open = false
    // a control that hides drops the focus: More takes it from a group that folds, the last
    // group from More
    const focused = document.activeElement
    if ([...elements].findIndex((element) => element.contains(focused)) >= shown)
      void tick().then(() => moreButton?.focus())
    else if (shown !== before && moreButton?.parentElement?.contains(focused))
      (shown < groups.length
        ? moreButton
        : elements[groups.length - 1]?.querySelector<HTMLElement>('button:enabled')
      )?.focus()
  }

  // the row and every group are watched: a resized window or a group that grows (a meter
  // appearing) fits the row again
  $effect(() => {
    if (!row) return
    void groups.length
    fit()
    // no observer where there is no layout (a test's document): the row is fitted once
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(() => fit())
    observer.observe(row)
    for (const element of row.querySelectorAll(':scope > [data-toolbar-group]'))
      observer.observe(element)
    return () => observer.disconnect()
  })

  const folded = $derived(groups.slice(Math.min(shown, groups.length)))

  $effect(() => {
    if (!open) return
    focusFirstRow(row)
    return onPressOutside(
      () => moreButton?.parentElement,
      () => (open = false),
      {
        capture: false,
      },
    )
  })

  function menuKey(event: KeyboardEvent) {
    menuRowsKey(event, (refocus) => {
      open = false
      if (refocus) moreButton?.focus()
    })
  }
</script>

<div
  class="gladoffice-toolbar gladoffice-toolbar-overflow"
  role="toolbar"
  aria-label={label}
  bind:this={row}
  {@attach menuBarStyles}
>
  {#each groups as group, index (group.id)}
    <!-- the width is on the element: WebKit can apply the row's stylesheet after fit() runs,
         a group in a row that is still a block is as wide as the row, and a folded group is
         never measured again -->
    <div
      class="gladoffice-toolbar-group"
      data-toolbar-group={group.id}
      hidden={index >= shown}
      style="width: max-content"
    >
      {#if index > 0}<span class="gladoffice-tool-separator" aria-hidden="true"></span>{/if}
      {@render group.content()}
    </div>
  {/each}
  <div class="gladoffice-toolbar-more-wrap">
    <button
      type="button"
      class="gladoffice-tool-button gladoffice-toolbar-more"
      aria-label={moreLabel}
      title={moreLabel}
      aria-haspopup="menu"
      aria-expanded={open}
      hidden={folded.length === 0}
      bind:this={moreButton}
      onclick={() => (open = !open)}><Icon icon={Ellipsis} size={16} /></button
    >
    {#if open && folded.length}
      <!-- svelte-ignore a11y_interactive_supports_focus -->
      <div
        class="gladoffice-menu"
        role="menu"
        aria-label={moreLabel}
        onkeydown={menuKey}
        {@attach dropdownOf(moreButton)}
      >
        {#each folded as group, index (group.id)}
          {#if index > 0}<div role="separator"></div>{/if}
          {#each group.items() as entry, row (entry === 'separator' ? `separator-${row}` : `${row}-${entry.label}`)}
            {#if entry === 'separator'}
              <div role="separator"></div>
            {:else}
              <button
                type="button"
                role="menuitem"
                data-command={entry.command}
                disabled={entry.disabled}
                onclick={(event) => {
                  // chosen with the keyboard: as in MenuBar
                  if (event.detail === 0 && document.activeElement === event.currentTarget)
                    moreButton?.focus()
                  open = false
                  entry.run()
                }}
              >
                <span class="gladoffice-menu-label">{entry.label}</span>
                {#if entry.shortcut}<kbd>{entry.shortcut}</kbd>{/if}
              </button>
            {/if}
          {/each}
        {/each}
      </div>
    {/if}
  </div>
</div>

<style>
  /* the row's room, whatever its groups need: they fold to fit it */
  .gladoffice-toolbar-overflow {
    flex: 1 1 0;
    flex-wrap: nowrap;
  }
  .gladoffice-toolbar-group {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
  }
  .gladoffice-toolbar-group[hidden],
  .gladoffice-toolbar-more[hidden] {
    display: none;
  }
  .gladoffice-toolbar-more-wrap {
    position: relative;
    display: flex;
    flex: none;
  }
</style>
