<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The menus beside File in the SVG family (docs/spec/shell.md, Editor families), lifted
     from the SVG Vector editor's menu bar. -->
<script lang="ts" module>
  import type { Component, Snippet } from 'svelte'

  export interface MenuBarAction {
    label: string
    /** shown as is at the row's end: the editor formats it for the platform */
    shortcut?: string
    disabled?: boolean | undefined
    danger?: boolean
    /** present on radio and checkbox rows only; the checked one carries the mark */
    checked?: boolean
    /** a checkbox row rather than one of a radio group */
    checkbox?: boolean
    /** the row's `data-command`, by which tests find the command wherever its row is */
    command?: string
    /** more attributes for the row (an editor's own test hooks, `data-…`) */
    attrs?: Record<string, string> | undefined
    run(): void
  }

  /**
   * A row that opens a submenu beside it (docs/spec/shell.md, Editor families › Submenus): on
   * hover, a click, or → (← in right to left); ← or Escape closes it.
   */
  export interface MenuBarSubmenu {
    label: string
    entries: MenuBarRow[]
    /**
     * `MenuBarSubmenu.svelte`, which draws the row and its submenu: the editor imports it with
     * its own lazily loaded rows, so the bar, in every editor's first open, never carries it
     */
    view: Component<{ entry: MenuBarSubmenu; close: (event?: MouseEvent) => void }>
    disabled?: boolean
    command?: string
    attrs?: Record<string, string>
  }

  export type MenuBarEntry = MenuBarAction | MenuBarSubmenu | 'separator'
  /** a row of a menu that has no submenus (a submenu's own rows, the toolbar's More menu) */
  export type MenuBarRow = MenuBarAction | 'separator'

  export interface MenuBarMenu {
    id: string
    label: string
    /** read while the menu is open, so the rows follow the editor's state */
    entries?: () => MenuBarEntry[]
    /**
     * rows the entry list cannot express (a field in a row): drawn after the entries,
     * with `close` to call when a row has run; they use the `.gladoffice-menu` row styles
     */
    extra?: Snippet<[close: () => void]>
    /** data attribute names put on the menu's button, as `data-<name>` */
    data?: string
    /** the button's `data-command`, by which tests find the menu */
    command?: string
    /** more attributes for the open menu's panel (an editor's own test hooks, `data-…`) */
    panelAttrs?: Record<string, string>
  }
</script>

<script lang="ts">
  import { on } from 'svelte/events'
  import { menuAt } from '../menu-position'
  import { onPressOutside } from '../popover-dismiss'
  import { menuBarStyles } from '../menu-bar-styles'

  let {
    menus,
    label,
    open = $bindable(null),
  }: {
    menus: MenuBarMenu[]
    /** the accessible name of the bar (the application menu) */
    label: string
    /** the id of the open menu; bind it to close the menus from outside */
    open?: string | null
  } = $props()

  let bar = $state<HTMLElement>()
  const buttons: Record<string, HTMLButtonElement> = {}

  // a press anywhere outside the bar closes the open menu
  $effect(() => {
    if (!open) return
    return onPressOutside(
      () => bar,
      () => (open = null),
      { capture: false },
    )
  })

  // Escape closes the open menu and nothing else: the editor's own Escape never sees it;
  // the focus goes back to the menu's button.
  $effect(() => {
    const id = open
    if (!id) return
    return on(
      window,
      'keydown',
      (event) => {
        // inside a submenu, Escape closes that submenu only (MenuBarSubmenu.svelte)
        if (event.key !== 'Escape' || (event.target as Element).closest?.('[data-menubar-submenu]'))
          return
        event.preventDefault()
        event.stopPropagation()
        open = null
        buttons[id]?.focus()
      },
      { capture: true },
    )
  })

  function rowKey(event: KeyboardEvent) {
    if (event.key === 'Tab') return close()
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    const edge = { Home: 'first', End: 'last' }[event.key]
    if (!step && !edge) return
    const menu = event.currentTarget as HTMLElement
    const rows = [...menu.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)')]
    if (rows.length === 0) return
    event.preventDefault()
    const at = rows.indexOf(document.activeElement as HTMLButtonElement)
    const next = edge
      ? edge === 'first'
        ? 0
        : rows.length - 1
      : at < 0
        ? step! > 0
          ? 0
          : rows.length - 1
        : (at + step! + rows.length) % rows.length
    rows[next]!.focus()
  }

  // Enter, Space or ArrowDown on a button opens its menu with the first row focused
  function buttonKey(event: KeyboardEvent, id: string) {
    if (event.key !== 'ArrowDown') return
    event.preventDefault()
    open = id
    queueMicrotask(() =>
      bar?.querySelector<HTMLButtonElement>('.gladoffice-menu > button:not(:disabled)')?.focus(),
    )
  }

  /**
   * Closes the menu for a chosen row (its click). One chosen with the keyboard gives the focus
   * to the menu's button before it runs, so a dialog it opens has where to return it; after a
   * mouse press the focus stays off the button, where Space would open the menu again.
   */
  function close(event?: MouseEvent) {
    if (open && event?.detail === 0 && document.activeElement === event.currentTarget)
      buttons[open]?.focus()
    open = null
  }

  /**
   * A menu opens 2 px under its button and stays in the window, moved in from the edge on
   * a phone (docs/spec/shell.md, Menus stay in the window).
   */
  function belowButton(id: string) {
    return (node: HTMLElement) => {
      const box = buttons[id]!.getBoundingClientRect()
      const rtl = getComputedStyle(node).direction === 'rtl'
      return menuAt({ x: rtl ? box.right : box.left, y: box.bottom + 2 }, { rtl })(node)
    }
  }
</script>

<nav class="gladoffice-menubar" aria-label={label} bind:this={bar} {@attach menuBarStyles}>
  {#each menus as menu (menu.id)}
    <div class="gladoffice-menubar-item">
      <button
        class={['gladoffice-menubar-button', open === menu.id && 'is-open']}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open === menu.id}
        bind:this={buttons[menu.id]}
        {...menu.data ? { [`data-${menu.data}`]: '' } : {}}
        data-command={menu.command}
        onclick={() => (open = open === menu.id ? null : menu.id)}
        onkeydown={(event) => buttonKey(event, menu.id)}
        onpointerenter={() => {
          // while a menu is open, pointing at another opens that one
          if (open && open !== menu.id) open = menu.id
        }}>{menu.label}</button
      >
      {#if open === menu.id}
        <div
          class="gladoffice-menu"
          role="menu"
          aria-label={menu.label}
          onkeydown={rowKey}
          {@attach belowButton(menu.id)}
          {...menu.panelAttrs}
        >
          {#each menu.entries?.() ?? [] as entry, index (entry === 'separator' ? `separator-${index}` : `${index}-${entry.label}`)}
            {#if entry === 'separator'}
              <div role="separator"></div>
            {:else if 'entries' in entry}
              <entry.view {entry} {close} />
            {:else}
              <button
                type="button"
                role={entry.checked === undefined
                  ? 'menuitem'
                  : entry.checkbox
                    ? 'menuitemcheckbox'
                    : 'menuitemradio'}
                aria-checked={entry.checked}
                data-command={entry.command}
                {...entry.attrs}
                class={entry.danger ? 'is-danger' : undefined}
                disabled={entry.disabled}
                onclick={(event) => {
                  close(event)
                  entry.run()
                }}
              >
                <span class="gladoffice-menu-label"
                  >{#if entry.checked !== undefined}<span
                      class="gladoffice-menu-check"
                      aria-hidden="true">{entry.checked ? '✓' : ''}</span
                    >{/if}{entry.label}</span
                >
                {#if entry.shortcut}<kbd>{entry.shortcut}</kbd>{/if}
              </button>
            {/if}
          {/each}
          {#if menu.extra}{@render menu.extra(close)}{/if}
        </div>
      {/if}
    </div>
  {/each}
</nav>
