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
  import { Ellipsis } from 'lucide'
  import Icon from './Icon.svelte'
  import { menuBarStyles } from '../menu-bar-styles'
  import { onPressOutside } from '../popover-dismiss'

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
  /** each group's last measured width with its gap: a hidden group keeps the one it had */
  const widths: number[] = []
  let moreWidth = 44

  function fit() {
    if (!row) return
    const gap = parseFloat(getComputedStyle(row).columnGap) || 0
    const elements = row.querySelectorAll<HTMLElement>(':scope > [data-toolbar-group]')
    elements.forEach((element, index) => {
      const width = element.hidden ? 0 : element.getBoundingClientRect().width
      if (width) widths[index] = width + gap
    })
    widths.length = elements.length
    const more = moreButton?.hidden ? 0 : (moreButton?.getBoundingClientRect().width ?? 0)
    if (more) moreWidth = more
    shown = fitGroups(widths, row.clientWidth, moreWidth)
    if (shown >= groups.length) open = false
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
    // the menu takes the keyboard when it opens (WAI-ARIA menu button)
    row?.querySelector<HTMLButtonElement>('.gladoffice-menu > button:not(:disabled)')?.focus()
    return onPressOutside(
      () => moreButton?.parentElement,
      () => (open = false),
      {
        capture: false,
      },
    )
  })

  function menuKey(event: KeyboardEvent) {
    const rows = [
      ...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>(
        ':scope > button:not(:disabled)',
      ),
    ]
    const at = rows.indexOf(document.activeElement as HTMLButtonElement)
    const index = {
      ArrowDown: at + 1,
      ArrowUp: at < 0 ? -1 : at - 1,
      Home: 0,
      End: -1,
    }[event.key]
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      open = false
      moreButton?.focus()
    } else if (event.key === 'Tab') open = false
    else if (index !== undefined && rows.length) {
      event.preventDefault()
      rows.at(index % rows.length)?.focus()
    }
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
    <div class="gladoffice-toolbar-group" data-toolbar-group={group.id} hidden={index >= shown}>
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
      <div class="gladoffice-menu" role="menu" aria-label={moreLabel} onkeydown={menuKey}>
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
                onclick={() => {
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
  /* at the row's end, the menu opens towards the start so it stays in the window */
  .gladoffice-toolbar-more-wrap > .gladoffice-menu.gladoffice-menu {
    inset-inline: auto 0;
  }
</style>
