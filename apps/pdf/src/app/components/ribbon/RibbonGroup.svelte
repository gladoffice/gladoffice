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

<div
  class="flex h-full shrink-0 flex-col border-r border-slate-200 px-1.5 last:border-r-0"
  data-ribbon-group={label}
>
  {#if folded}
    <div class="flex flex-1 items-start pt-1">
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
      class="fixed inset-auto z-50 m-0 hidden h-auto max-w-[100vw] flex-wrap items-start [&:popover-open]:flex gap-0.5 rounded-md border border-slate-200 bg-slate-50 p-1 text-inherit shadow-xl"
    >
      {@render children()}
    </div>
    <div class="pb-0.5 text-center text-[11px] leading-none text-transparent" aria-hidden="true">
      .
    </div>
  {:else}
    <div class="flex flex-1 items-start gap-0.5 pt-1">{@render children()}</div>
    <div
      class="w-0 min-w-full truncate pb-0.5 text-center text-[11px] leading-none text-slate-500"
      title={label}
    >
      {label}
    </div>
  {/if}
</div>
