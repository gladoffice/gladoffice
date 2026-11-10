<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A tab's context menu (docs/spec/shell.md, Header › Tabs › Tab menu): the shared File
     menu's look, opened at the pointer or under the focused tab. Its own copy of the look:
     importing file-menu.css here would move it ahead of the editors' styles in their frames. -->
<script lang="ts" module>
  export interface TabMenuItem {
    label: string
    disabled?: boolean
    separatorBefore?: boolean
    run: () => void
  }
</script>

<script lang="ts">
  import { tick } from 'svelte'
  import { installPopoverDismiss } from '@gladoffice/ui/popover-dismiss'

  let {
    label,
    items,
    at,
    onClose,
  }: {
    /** the menu's accessible name: the tab's */
    label: string
    items: TabMenuItem[]
    /** where it opens, in viewport pixels (its inline-start top corner) */
    at: { x: number; y: number }
    /** closed by Escape, a choice or a press outside; `refocus`: give the tab its focus back */
    onClose: (refocus: boolean) => void
  } = $props()

  let root: HTMLDivElement
  let panel: HTMLDivElement
  const enabled = () => [...panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]

  $effect(() => {
    panel.showPopover()
    const rtl = getComputedStyle(root).direction === 'rtl'
    const x = rtl ? at.x - panel.offsetWidth : at.x
    panel.style.left = `${Math.max(0, Math.min(x, window.innerWidth - panel.offsetWidth))}px`
    panel.style.top = `${Math.max(0, Math.min(at.y, window.innerHeight - panel.offsetHeight))}px`
    void tick().then(() => enabled()[0]?.focus())
    const dismiss = installPopoverDismiss(() => onClose(false), { inside: () => [root] })
    window.addEventListener('keydown', keydown, true)
    return () => {
      dismiss()
      window.removeEventListener('keydown', keydown, true)
      if (panel.matches(':popover-open')) panel.hidePopover()
    }
  })

  function keydown(event: KeyboardEvent): void {
    const buttons = enabled()
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const target =
      event.key === 'ArrowDown'
        ? buttons[(index + 1) % buttons.length]
        : event.key === 'ArrowUp'
          ? buttons[(Math.max(index, 0) - 1 + buttons.length) % buttons.length]
          : event.key === 'Home'
            ? buttons[0]
            : event.key === 'End'
              ? buttons.at(-1)
              : undefined
    if (event.key === 'Escape' || event.key === 'Tab') onClose(true)
    else if (target) target.focus()
    else return
    event.preventDefault()
    event.stopPropagation()
  }
</script>

<div class="tab-menu" bind:this={root}>
  <div
    bind:this={panel}
    class="tab-menu-panel"
    id="tab-menu"
    popover="manual"
    role="menu"
    aria-label={label}
  >
    {#each items as item, index (index)}
      {#if item.separatorBefore}<div class="tab-menu-separator" role="separator"></div>{/if}
      <button
        type="button"
        role="menuitem"
        disabled={item.disabled}
        onclick={() => {
          // the item decides where focus goes (Rename's field, a new tab's editor)
          onClose(false)
          item.run()
        }}>{item.label}</button
      >
    {/each}
  </div>
</div>

<style>
  /* the shared File menu's panel (packages/ui/src/file-menu.css) */
  .tab-menu {
    position: absolute;
    inline-size: 0;
    block-size: 0;
  }
  .tab-menu-panel {
    position: fixed;
    inset: auto;
    margin: 0;
    box-sizing: border-box;
    width: min(230px, calc(100vw - 12px));
    padding: 4px;
    overflow: auto;
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: var(--shadow-menu);
    font:
      400 13px/normal 'Segoe UI',
      -apple-system,
      BlinkMacSystemFont,
      'PingFang SC',
      'Microsoft YaHei',
      sans-serif;
    text-align: start;
  }
  .tab-menu-panel > button {
    display: flex;
    align-items: center;
    width: 100%;
    margin: 0;
    border: 0;
    border-radius: 5px;
    padding: 7px 10px;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .tab-menu-panel > button:hover:not(:disabled),
  .tab-menu-panel > button:focus-visible {
    background: var(--hover);
    outline: none;
  }
  .tab-menu-panel > button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .tab-menu-separator {
    height: 1px;
    margin: 4px 6px;
    background: var(--border);
  }
</style>
