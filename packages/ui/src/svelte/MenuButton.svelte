<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A button that opens a menu of commands (a WAI-ARIA menu button): the `.gladoffice-menu`
     rows of the menu bar, placed under the button and kept in the window. -->
<script lang="ts">
  import { menuBarStyles } from '../menu-bar-styles'
  import { menuAt } from '../menu-position'
  import { onPressOutside } from '../popover-dismiss'
  import type { MenuBarAction } from './MenuBar.svelte'
  import type { ComponentProps } from 'svelte'
  import Icon from './Icon.svelte'
  import { focusFirstRow, menuRowsKey } from './menu'

  const uid = $props.id()
  let {
    label,
    title,
    className = '',
    icon,
    items,
    note,
  }: {
    /** the button's text and the menu's name */
    label: string
    /** stands for the label and its caret, which `title` or the label then names */
    icon?: ComponentProps<typeof Icon>['icon']
    /** a sentence below the rows */
    note?: string | undefined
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
    focusFirstRow(wrap)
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
    title={title ?? (icon && label)}
    aria-label={title ?? (icon && label)}
    aria-haspopup="menu"
    aria-expanded={open}
    bind:this={button}
    onclick={() => (open = !open)}
    onkeydown={(event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      open = true
    }}
    >{#if icon}<Icon {icon} size={18} />{:else}{label}<svg
        class="gladoffice-menu-button-caret"
        viewBox="0 0 16 16"
        aria-hidden="true"
        ><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" /></svg
      >{/if}</button
  >
  {#if open}
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div
      class="gladoffice-menu"
      role="menu"
      aria-label={label}
      aria-describedby={note && `${uid}-note`}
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
      {#if note}<p class="note" id="{uid}-note" role="presentation">{note}</p>{/if}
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
  .note {
    max-width: 260px;
    margin: var(--space-1) 0 0;
    padding: var(--space-3);
    border-top: 1px solid var(--border);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 1.4;
  }
  .gladoffice-menu-button-caret {
    width: 12px;
    height: 12px;
    flex: none;
  }
</style>
