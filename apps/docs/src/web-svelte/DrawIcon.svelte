<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: retain the GenOffice drawing glyphs in the Svelte ribbon. -->
<script lang="ts">
  import type { InkTool } from '@gladoffice/docs-core/editor/ink'
  let { kind, size = 28 }: { kind: InkTool; size?: number } = $props()
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 16 16"
  fill="none"
  stroke="currentColor"
  stroke-width={(1.5 * 16) / size}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#if kind === 'select'}
    <path d="M 3.98 3.01 12.02 8.53 l -3.41 0.81 L 6.99 12.95 3.98 3.01 Z" />
  {:else if kind === 'pen'}
    <path d="m3 13 .8-3L10.6 3.2a1.4 1.4 0 0 1 2 0l.2.2a1.4 1.4 0 0 1 0 2L6 12.2 3 13Z" />
    <path d="M9.6 4.2 11.8 6.4" />
  {:else if kind === 'highlighter'}
    <path
      d="M 5.68 9.4 10.6 4.47 a 1.21 1.21 0 0 1 1.77 0 l -0.84 -0.84 0.84 0.84 a 1.21 1.21 0 0 1 0 1.77 L 7.44 11.16 l -2.42 0.65 0.65 -2.42 Z"
    />
    <path d="M 3.35 13.58 h 9.3" stroke-width="1" opacity="0.5" />
  {:else}
    <path
      d="m8.3 3.6 4.1 4.1a1.2 1.2 0 0 1 0 1.7L9.6 12.2H6.8L3.6 9a1.2 1.2 0 0 1 0-1.7l3-3a1.2 1.2 0 0 1 1.7 0Z"
    />
    <path d="M5.5 5.8 10.2 10.5" /><path d="M6.8 12.2h6.4" />
  {/if}
</svg>
