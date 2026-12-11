<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A button that opens a menu of commands (a WAI-ARIA menu button): the `.gladoffice-menu`
     rows of the menu bar, placed under the button and kept in the window. -->
<script lang="ts">
  import { menuBarStyles } from '../menu-bar-styles'
  import { menuAt } from '../menu-position'
  import { onPressOutside } from '../popover-dismiss'
  import type { MenuBarAction } from './MenuBar.svelte'
  import { menuRowsKey } from './menu'

  let {
    label,
    title,
    className = '',
    items,
  }: {
    /** the button's text and the menu's name */
    label: string
    /** the button's tooltip and accessible name, when it says more than the label */
    title?: string
    /** the button's own classes, which the caller styles */
    className?: string
    items: MenuBarAction[]
  } = $props()

  let open = $state(false)
  let wrap = $state<HTMLElement>()
  let button = $state<HTMLButtonElement>()

  function close(refocus: boolean): void {
    open = false
    if (refocus) button?.focus()
  }

  $effect(() => {
    if (!open) return
    // the menu takes the keyboard when it opens
    wrap?.querySelector<HTMLButtonElement>('.gladoffice-menu > button:not(:disabled)')?.focus()
    return onPressOutside(
      () => wrap,
      () => (open = false),
      { capture: false },
    )
  })

  /** 2 px under the button, kept in the window (shell.md, Menus stay in the window) */
  function belowButton(node: HTMLElement) {
    const box = button!.getBoundingClientRect()
    const rtl = getComputedStyle(node).direction === 'rtl'
    return menuAt({ x: rtl ? box.right : box.left, y: box.bottom + 2 }, { rtl })(node)
  }
</script>

<span class="gladoffice-menu-button" bind:this={wrap} {@attach menuBarStyles}>
  <button
    type="button"
    class={className}
    {title}
    aria-label={title}
    aria-haspopup="menu"
    aria-expanded={open}
    bind:this={button}
    onclick={() => (open = !open)}
    onkeydown={(event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      open = true
    }}
    >{label}<svg class="gladoffice-menu-button-caret" viewBox="0 0 16 16" aria-hidden="true"
      ><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" /></svg
    ></button
  >
  {#if open}
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div
      class="gladoffice-menu"
      role="menu"
      aria-label={label}
      onkeydown={(event) => menuRowsKey(event, close)}
      {@attach belowButton}
    >
      {#each items as item (item.label)}
        <button
          type="button"
          role="menuitem"
          data-command={item.command}
          disabled={item.disabled}
          {...item.attrs}
          onclick={() => {
            close(true)
            item.run()
          }}><span class="gladoffice-menu-label">{item.label}</span></button
        >
      {/each}
    </div>
  {/if}
</span>

<style>
  .gladoffice-menu-button {
    position: relative;
    display: inline-flex;
  }
  .gladoffice-menu-button button {
    cursor: pointer;
  }
  .gladoffice-menu-button-caret {
    width: 12px;
    height: 12px;
    flex: none;
  }
</style>
