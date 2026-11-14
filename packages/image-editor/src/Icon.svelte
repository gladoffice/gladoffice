<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A lucide icon from its plain data, drawn as lucide draws it: 24 × 24, stroke 2, round caps;
     the picture editor's own copy, so it shares no chunk with the editors. -->
<script lang="ts">
  let {
    icon,
    size = 14,
  }: {
    /** lucide's `IconNode`: [tag, attributes] pairs */
    icon: readonly (readonly [string, Record<string, string | number | undefined>])[]
    size?: number
  } = $props()
</script>

<svg
  xmlns="http://www.w3.org/2000/svg"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#each icon as [tag, attrs], i (i)}
    <svelte:element this={tag} {...attrs} />
  {/each}
</svg>
