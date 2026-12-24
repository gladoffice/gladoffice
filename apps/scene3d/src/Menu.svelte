<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  export interface MenuEntry {
    /** a heading over the entries after it */
    heading?: string
    label: string
    disabled?: boolean
    run?: () => void
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte'
  import { tick } from 'svelte'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'

  /**
   * A button with a menu under it (or at a point, for a context menu): arrows, Home and End
   * move between entries, Enter runs one, Escape and a click elsewhere close it.
   */
  let {
    label,
    tip,
    entries,
    onOpen,
    button,
    at = null,
    disabled = false,
    onClose,
  }: {
    label: string
    tip?: string
    entries: () => MenuEntry[]
    /** before the menu shows (loads what it lists) */
    onOpen?: () => void
    /** the trigger's face; without it the menu shows at `at` with no trigger */
    button?: Snippet
    at?: { x: number; y: number } | null
    /** the trigger is off (it keeps its place and its tip) */
    disabled?: boolean
    onClose?: () => void
  } = $props()

  let open = $state(false)
  let trigger = $state<HTMLButtonElement>()
  let panel = $state<HTMLDivElement>()
  /** a context menu's row, which gets the focus back */
  let opener: Element | null = null
  const shown = $derived(open || Boolean(at))

  const items = () => [
    ...(panel?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []),
  ]

  async function show() {
    onOpen?.()
    open = true
    await tick()
    items()[0]?.focus()
  }

  function close(refocus = true) {
    open = false
    onClose?.()
    if (refocus) (trigger ?? (opener as HTMLElement | null))?.focus()
  }

  // a context menu at the pointer, a button's menu under the button; fixed, so a scrolling
  // toolbar does not clip it, and inside the window (docs/spec/shell.md, Menus stay in the window)
  $effect(() => {
    if (!panel) return
    if (at) return menuAt(at)(panel)
    const box = trigger?.getBoundingClientRect()
    if (open && box) return menuAt({ x: box.left, y: box.bottom })(panel)
  })

  $effect(() => {
    if (!shown) return
    if (at) {
      opener = document.activeElement
      void tick().then(() => items()[0]?.focus())
    }
    return onPressOutside(
      () => [panel, trigger],
      () => close(false),
      {
        defer: true,
        capture: false,
      },
    )
  })

  function keydown(event: KeyboardEvent) {
    const list = items()
    const at = list.indexOf(document.activeElement as HTMLButtonElement)
    const go = (index: number) => {
      event.preventDefault()
      list[(index + list.length) % list.length]?.focus()
    }
    if (event.key === 'ArrowDown') go(at + 1)
    else if (event.key === 'ArrowUp') go(at - 1)
    else if (event.key === 'Home') go(0)
    else if (event.key === 'End') go(list.length - 1)
    else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }
</script>

<div class="s3-menu-wrap">
  {#if button}
    <button
      bind:this={trigger}
      type="button"
      class="s3-tool"
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={label}
      title={tip ?? label}
      {disabled}
      onclick={() => (open ? close() : void show())}
    >
      {@render button()}
    </button>
  {/if}
  {#if shown}
    <div
      bind:this={panel}
      class="s3-menu"
      role="menu"
      tabindex="-1"
      aria-label={label}
      onkeydown={keydown}
    >
      {#each entries() as entry, i (i)}
        {#if entry.heading}
          <div class="s3-menu-heading" role="presentation">{entry.heading}</div>
        {/if}
        <button
          type="button"
          role="menuitem"
          disabled={entry.disabled}
          onclick={() => {
            close()
            entry.run?.()
          }}>{entry.label}</button
        >
      {/each}
    </div>
  {/if}
</div>

<style>
  .s3-menu-wrap {
    position: relative;
  }
  .s3-menu {
    position: fixed;
    z-index: 10;
    display: grid;
    min-width: 200px;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .s3-menu-heading {
    padding: 6px 10px 2px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: 600;
  }
  .s3-menu button {
    padding: 6px 10px;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    text-align: start;
    font: inherit;
    cursor: pointer;
  }
  .s3-menu button:hover:not(:disabled),
  .s3-menu button:focus-visible {
    background: var(--bg-hover);
  }
</style>
