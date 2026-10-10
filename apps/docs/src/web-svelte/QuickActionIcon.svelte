<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  let { kind, size = 16 }: { kind: 'save' | 'undo' | 'redo'; size?: number } = $props()
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.6"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#if kind === 'save'}
    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" />
    <path d="M17 21v-8H7v8M7 3v5h8" />
  {:else if kind === 'undo'}
    <path d="M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12" />
  {:else}
    <path d="m15 5 5 5-5 5M20 10H10a6 6 0 0 0 0 12" />
  {/if}
</svg>
