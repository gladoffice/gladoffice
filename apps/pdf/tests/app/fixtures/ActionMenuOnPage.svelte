<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import ActionMenu from '@/web-svelte/ActionMenu.svelte';
  import type { ActionMenuEntry } from '@/web-svelte/action-menu-entry';

  let {
    entries,
    onPagePress,
  }: { entries: ActionMenuEntry[]; onPagePress: (type: string) => void } = $props();
  let menu = $state<ActionMenu>();
  export function open(at: { x: number; y: number }) {
    menu?.open(at);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  data-testid="page-under-menu"
  onpointerdown={(e) => onPagePress(e.type)}
  onpointerup={(e) => onPagePress(e.type)}
  oncontextmenu={(e) => onPagePress(e.type)}
>
  <ActionMenu bind:this={menu} {entries} />
</div>
