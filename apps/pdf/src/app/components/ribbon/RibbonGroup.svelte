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

<div class="ribbon-group" data-ribbon-group={label}>
  {#if folded}
    <div class="row">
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
        // a command closes the group's menu; a command that opens its own menu keeps it
        const button = (event.target as Element).closest('button');
        if (button && !button.hasAttribute('aria-haspopup') && panel?.contains(button))
          panel.hidePopover();
      }}
      class="group-box"
    >
      {@render children()}
    </div>
    <div class="box" aria-hidden="true">.</div>
  {:else}
    <div class="ribbon-group-row">{@render children()}</div>
    <div class="ribbon-group-box" title={label}>
      {label}
    </div>
  {/if}
</div>

<style>
  .ribbon-group {
    display: flex;
    height: 100%;
    flex-shrink: 0;
    flex-direction: column;
    border-right-style: solid;
    border-right-width: 1px;
    border-color: var(--border);
    padding-inline: 0.375rem;
  }

  .ribbon-group:last-child {
    border-right-width: 0;
  }

  .row {
    display: flex;
    flex: 1;
    align-items: flex-start;
    padding-top: 0.25rem;
  }

  .group-box {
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

  .group-box:popover-open {
    display: flex;
  }

  .box {
    padding-bottom: 0.125rem;
    text-align: center;
    font-size: 11px;
    line-height: 1;
    color: transparent;
  }

  .ribbon-group-row {
    display: flex;
    flex: 1;
    align-items: flex-start;
    gap: 0.125rem;
    padding-top: 0.25rem;
  }

  .ribbon-group-box {
    width: 0;
    min-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-bottom: 0.125rem;
    text-align: center;
    font-size: 11px;
    line-height: 1;
    color: var(--text-muted);
  }
</style>
