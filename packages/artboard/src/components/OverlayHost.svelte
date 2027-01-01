<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. Modified by GladOffice. -->
<script lang="ts">
  import { platformShortcuts } from '@gladoffice/i18n'
  import { canCopyEditorError, copyEditorError } from '@gladoffice/platform/error-report'
  import { lazyToastHost } from '@gladoffice/ui/svelte/lazy-part'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { t, locale } from '../i18n'
  import { closeContextMenu, finishDialog, overlays } from './overlays.svelte'
  import LazyPart from './LazyPart.svelte'
  import { lazyParts } from './lazy-parts'
  // the shared toast, loaded with the first toast (shell.md, One editor toast)
  const toastHost = lazyToastHost()

  let menuNode = $state<HTMLElement>()

  $effect(() => {
    const menu = overlays.menu
    if (!menu || !menuNode) return
    const offPress = onPressOutside(
      () => menuNode,
      () => closeContextMenu(),
      { escape: true, blur: true },
    )
    window.addEventListener('wheel', closeContextMenu, { passive: true })
    return () => {
      offPress()
      window.removeEventListener('wheel', closeContextMenu)
    }
  })
</script>

<!-- the editors' shared toast (docs/spec/shell.md, One editor toast) -->
{#if toastHost.component}<toastHost.component
    copyError={{ label: t('Report on GitHub'), can: canCopyEditorError, copy: copyEditorError }}
  />{/if}

<LazyPart
  part={lazyParts.choice}
  when={!!overlays.dialog}
  onfail={() => finishDialog(overlays.dialog?.unasked ?? null)}
/>

{#if overlays.menu}
  <div
    bind:this={menuNode}
    role="menu"
    tabindex="-1"
    class="artboard-pop menu"
    {@attach menuAt({ x: overlays.menu.x, y: overlays.menu.y })}
    oncontextmenu={(e) => e.preventDefault()}
  >
    {#each overlays.menu.items as item, i (item === 'divider' ? `d${i}` : 'heading' in item ? `h${i}` : item.label)}
      {#if item === 'divider'}
        <div class="separator"></div>
      {:else if 'heading' in item}
        <div class="menu-heading" data-menu-heading>
          {item.heading}
        </div>
      {:else}
        <button
          type="button"
          role="menuitem"
          data-command={item.command}
          disabled={item.disabled}
          onmousedown={(e) => e.preventDefault()}
          onclick={() => {
            closeContextMenu()
            item.onClick()
          }}
          class="menuitem"
          class:danger={item.danger}
        >
          {#if item.hint}
            <span class="item-with-hint" title={item.hint}>
              <span>{item.label}</span>
              <span class="item-hint">{item.hint}</span>
            </span>
          {:else}
            <span>{item.label}</span>
          {/if}
          {#if item.shortcut}
            <span class="shortcut">{platformShortcuts(item.shortcut, locale.current)}</span>
          {/if}
        </button>
      {/if}
    {/each}
  </div>
{/if}

<style>
  .separator {
    margin-block: 0.25rem;
    height: 1px;
    background-color: var(--color-ink-100);
  }

  .danger {
    border-color: var(--color-danger-strong);
    color: var(--color-danger);
  }

  /* the suite's menu (docs/spec/shell.md, UI consistency: Menus) */
  .menu {
    position: fixed;
    z-index: 96;
    min-width: 220px;
    border-radius: 8px;
    border: 1px solid var(--ab-border);
    background-color: var(--color-surface);
    padding: 4px;
    box-shadow: var(--ab-shadow-menu);
  }

  .menu-heading {
    padding-inline: 10px;
    padding-top: 0.375rem;
    padding-bottom: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .menuitem {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    gap: 1.5rem;
    border-radius: 5px;
    padding: 7px 10px;
    text-align: start;
    font-size: 13px;
    line-height: normal;
    color: var(--color-ink-800);
  }

  .menuitem:disabled {
    pointer-events: none;
  }

  @media (hover: hover) {
    .menuitem:hover {
      background-color: var(--ab-hover);
    }
  }

  .item-with-hint {
    display: flex;
    flex-direction: column;
  }

  .item-hint {
    max-width: 240px;
    font-size: 11px;
    color: var(--color-ink-400);
  }

  .shortcut {
    font-size: 11px;
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }
</style>
