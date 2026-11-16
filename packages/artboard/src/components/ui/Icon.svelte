<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { IconNode } from 'lucide'

  /** A lucide icon from its plain data (`import { Bold } from 'lucide'`). */
  let {
    icon,
    size = 24,
    strokeWidth = 2,
    class: className,
  }: { icon: IconNode; size?: number; strokeWidth?: number; class?: string } = $props()
</script>

<svg
  xmlns="http://www.w3.org/2000/svg"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={strokeWidth}
  stroke-linecap="round"
  stroke-linejoin="round"
  class={className}
  aria-hidden="true"
>
  {#each icon as [tag, attrs], i (i)}
    <svelte:element this={tag} {...attrs} />
  {/each}
</svg>
