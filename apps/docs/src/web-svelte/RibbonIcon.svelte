<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: extract the legacy Home Editing glyphs into the Svelte ribbon. -->
<script lang="ts">
  let { kind }: { kind: 'find' | 'replace' | 'select-all' | 'fold' } = $props()
</script>

<svg
  width="16"
  height="16"
  viewBox="0 0 16 16"
  fill="none"
  stroke="currentColor"
  stroke-width="1.4"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#if kind === 'find'}
    <circle cx="6.9" cy="6.9" r="4.2" /><path d="M10 10 13.4 13.4" />
  {:else if kind === 'replace'}
    <path d="M2.5 6V3.5H7M5.3 1.9 7 3.5 5.3 5.1M13.5 10v2.5H9M10.7 14.1 9 12.5l1.7-1.6" /><rect
      x="8.5"
      y="2"
      width="5"
      height="5"
      rx=".8"
    /><rect x="2.5" y="9" width="5" height="5" rx=".8" />
  {:else if kind === 'select-all'}
    <rect x="2.5" y="2.5" width="11" height="11" rx="1" stroke-dasharray="2 1.4" /><path
      d="m5 8.2 2 2 4-4"
    />
  {:else}
    <path d="m4 6 4 4 4-4" />
  {/if}
</svg>
