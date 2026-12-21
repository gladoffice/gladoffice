<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A submenu row of the shared menu bar (docs/spec/shell.md, Editor families › Submenus):
     the row and its menu beside it. An editor passes it as the entry's `view` from its own
     lazily loaded rows, so an editor whose menus have none never loads it. -->
<script lang="ts">
  import { on } from 'svelte/events'
  import { submenuOf } from '../menu-position'
  import type { MenuBarSubmenu } from './MenuBar.svelte'

  let {
    entry,
    close,
  }: {
    entry: MenuBarSubmenu
    /** closes the whole menu for a chosen row, given its click */
    close: (event?: MouseEvent) => void
  } = $props()

  let open = $state(false)
  let row = $state<HTMLButtonElement>()
  let panel = $state<HTMLElement>()

  const rtl = () => !!row && getComputedStyle(row).direction === 'rtl'
  const rows = () => [
    ...(panel?.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)') ?? []),
  ]

  /** opens the submenu, its first row focused when the keyboard opened it */
  function show(focus: boolean) {
    open = true
    if (focus) queueMicrotask(() => rows()[0]?.focus())
  }
  function hide() {
    open = false
    row?.focus()
  }

  // pointing at or focusing another row of the parent menu closes the submenu
  $effect(() => {
    const parent = row?.parentElement
    if (!open || !parent) return
    const away = (event: Event) => {
      const target = event.target as Node
      if (!row!.contains(target) && !panel?.contains(target)) open = false
    }
    const stops = [on(parent, 'pointerover', away), on(parent, 'focusin', away)]
    return () => stops.forEach((stop) => stop())
  })

  function rowKey(event: KeyboardEvent) {
    if (
      event.key === (rtl() ? 'ArrowLeft' : 'ArrowRight') ||
      event.key === 'Enter' ||
      event.key === ' '
    ) {
      event.preventDefault()
      show(true)
    }
  }

  function panelKey(event: KeyboardEvent) {
    const list = rows()
    const at = list.indexOf(document.activeElement as HTMLButtonElement)
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    const next = step
      ? (at + step + list.length) % list.length
      : event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? list.length - 1
          : -1
    const back = event.key === 'Escape' || event.key === (rtl() ? 'ArrowRight' : 'ArrowLeft')
    if (next < 0 && !back) return
    // the parent menu and the editor never see the keys the submenu takes
    event.preventDefault()
    event.stopPropagation()
    if (back) hide()
    else list[next]?.focus()
  }
</script>

<button
  type="button"
  role="menuitem"
  class="gladoffice-submenu-row"
  aria-haspopup="menu"
  aria-expanded={open}
  data-command={entry.command}
  {...entry.attrs}
  disabled={entry.disabled}
  bind:this={row}
  onclick={() => show(false)}
  onpointerenter={() => show(false)}
  onkeydown={rowKey}
>
  <span class="gladoffice-menu-label">{entry.label}</span>
  <span class="gladoffice-submenu-arrow" aria-hidden="true">›</span>
</button>
{#if open}
  <div
    class="gladoffice-menu gladoffice-submenu"
    role="menu"
    aria-label={entry.label}
    tabindex="-1"
    data-menubar-submenu
    bind:this={panel}
    onkeydown={panelKey}
    {@attach submenuOf(row, { rtl: rtl() })}
  >
    {#each entry.entries as item, index (item === 'separator' ? `separator-${index}` : `${index}-${item.label}`)}
      {#if item === 'separator'}
        <div role="separator"></div>
      {:else}
        <button
          type="button"
          role="menuitem"
          data-command={item.command}
          {...item.attrs}
          class={item.danger ? 'is-danger' : undefined}
          disabled={item.disabled}
          onclick={(event) => (close(event), item.run())}
        >
          <span class="gladoffice-menu-label">{item.label}</span>
          {#if item.shortcut}<kbd>{item.shortcut}</kbd>{/if}
        </button>
      {/if}
    {/each}
  </div>
{/if}

<style>
  .gladoffice-submenu-row[aria-expanded='true'] {
    background: var(--hover);
  }
  .gladoffice-submenu-arrow {
    color: var(--text-dim);
  }
  /* the arrow points the way the submenu opens */
  .gladoffice-submenu-row:dir(rtl) .gladoffice-submenu-arrow {
    transform: scaleX(-1);
  }
</style>
