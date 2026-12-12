<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A lucide icon from its plain data (`import { Globe } from 'lucide'`), drawn as lucide draws
     it: 24 × 24, stroke 2, round caps. The editors' status bars, the PDF editor, the design
     editor and the image editor use it. -->
<script lang="ts">
  let {
    icon,
    size = 14,
    strokeWidth = 2,
    class: className,
  }: {
    /** lucide's `IconNode`: [tag, attributes] pairs */
    icon: readonly (readonly [string, Record<string, string | number | undefined>])[]
    size?: number
    strokeWidth?: number
    class?: string
  } = $props()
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
