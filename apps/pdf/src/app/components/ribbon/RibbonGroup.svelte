<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { LayoutGrid, type IconNode } from 'lucide';
  import RibbonButton from './RibbonButton.svelte';
  import { positionPopover } from '@/web-svelte/ActionMenu.svelte';
  import { collapsedGroups } from './ribbon-collapse';

  let {
    label,
    icon = LayoutGrid,
    children,
  }: { label: string; icon?: IconNode; children: Snippet } = $props();
  const collapsed = collapsedGroups();
  const folded = $derived(collapsed?.has(label) ?? false);
  const id = $props.id();
  let panel = $state<HTMLDivElement>();
  let open = $state(false);
</script>

<!-- a labelled group (folded, its menu is): the command search's path -->
<div
  class="pdf-group"
  data-ribbon-group={label}
  role={folded ? undefined : 'group'}
  aria-label={folded ? undefined : label}
>
  {#if folded}
    <div class="folded">
      <RibbonButton
        {icon}
        {label}
        menu
        expanded={open}
        popoverTarget={`${id}-menu`}
        testId={`group-menu-${label}`}
        onclick={(event) => {
          event.preventDefault();
          if (open) panel?.hidePopover();
          else {
            panel?.showPopover();
            if (panel) positionPopover(panel, event.currentTarget as HTMLElement);
          }
        }}
      />
    </div>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <div
      id={`${id}-menu`}
      bind:this={panel}
      popover="auto"
      role="group"
      aria-label={label}
      ontoggle={(event) => (open = event.newState === 'open')}
      onclick={(event) => {
        // a command closes the group's menu; one that opens its own menu or expands a part
        // (a palette's More Colors) keeps it
        const button = (event.target as Element).closest('button');
        if (
          button &&
          !button.matches('[aria-haspopup], [aria-expanded]') &&
          panel?.contains(button)
        )
          panel.hidePopover();
      }}
      class="fold-panel"
    >
      {@render children()}
    </div>
    <div class="label-spacer" aria-hidden="true"></div>
  {:else}
    <div class="controls">{@render children()}</div>
    <div class="group-label" title={label}>
      {label}
    </div>
  {/if}
</div>

<style>
  .pdf-group {
    display: flex;
    height: 100%;
    flex-shrink: 0;
    flex-direction: column;
    border-right-style: solid;
    border-right-width: 1px;
    border-color: var(--border);
    padding-inline: 0.375rem;
  }

  .pdf-group:last-child {
    border-right-width: 0;
  }

  .folded {
    display: flex;
    flex: 1;
    align-items: flex-start;
    padding-top: 0.25rem;
  }

  .fold-panel {
    position: fixed;
    inset: auto;
    z-index: 50;
    margin: 0;
    display: none;
    height: auto;
    max-width: 100vw;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 0.125rem;
    border-radius: var(--radius-md);
    border-style: solid;
    border-width: 1px;
    border-color: var(--border);
    background-color: var(--surface-subtle);
    padding: 0.25rem;
    color: inherit;
    box-shadow:
      0 20px 25px -5px var(--pdf-black-10),
      0 8px 10px -6px var(--pdf-black-10);
  }

  .fold-panel:popover-open {
    display: flex;
  }

  /* the height of a group label (11px at line-height 1), with no glyph of its own */
  .label-spacer {
    box-sizing: content-box;
    height: 11px;
    padding-bottom: 0.125rem;
  }

  .controls {
    display: flex;
    flex: 1;
    align-items: flex-start;
    gap: 0.125rem;
    padding-top: 0.25rem;
  }

  .group-label {
    width: 0;
    min-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    /* Thai letters reach past the line: the box that cuts is taller, its margins as much
       smaller */
    margin-block: -0.1875rem -0.0625rem;
    padding-block: 0.1875rem;
    text-align: center;
    font-size: 11px;
    line-height: 1;
    color: var(--text-muted);
  }
</style>
