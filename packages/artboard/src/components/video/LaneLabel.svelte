<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The sticky label at the left of a timeline lane (the audio lanes and the captions row):
     the lane's icon and name, then the lane's own buttons. -->
<script lang="ts">
  import type { ComponentProps, Snippet } from 'svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'

  let {
    icon,
    name,
    width,
    children,
  }: {
    icon: ComponentProps<typeof Icon>['icon']
    name: string
    /** px, the timeline's label column */
    width: number
    children: Snippet
  } = $props()
</script>

<div class="lane-label" style:width="{width}px">
  <Icon {icon} size={13} class="lane-icon" />
  <span class="lane-name">{name}</span>
  {@render children()}
</div>

<style>
  .lane-label {
    position: sticky;
    left: 0;
    z-index: 3;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
    border-right-style: solid;
    border-right-width: 1px;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-600);
  }

  .lane-label :global(.lane-icon) {
    flex-shrink: 0;
    opacity: 70%;
  }

  .lane-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
