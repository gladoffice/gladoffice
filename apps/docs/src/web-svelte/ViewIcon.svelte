<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: retain View and status glyphs in Svelte. -->
<script lang="ts">
  let { kind, size = 28 }: { kind: string; size?: number } = $props()
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 16 16"
  fill="none"
  stroke="currentColor"
  stroke-width={((size >= 20 ? 1.5 : size >= 13 ? 1.25 : 1.1) * 16) / size}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#if kind === 'PrintLayout'}
    <rect x="4.54" y="3" width="6.93" height="10.01" rx="0.62" />
    <path
      d="M 6.08 5.31 h 3.85 M 6.08 7.23 h 3.85 M 6.08 9.16 h 3.85 M 6.08 11.08 h 2.31"
      stroke-width="1"
    />
  {:else if kind === 'WebLayout'}
    <rect x="3" y="3.76" width="10.01" height="8.47" rx="0.62" />
    <path d="M 3 5.69 h 10.01" />
    <path d="M 4.54 7.62 h 6.93 M 4.54 9.16 h 6.93 M 4.54 10.7 h 4.62" stroke-width="1" />
  {:else if kind === 'OutlineView'}
    <circle cx="3.65" cy="4.09" r="0.87" fill="currentColor" stroke="none" />
    <path d="M 5.83 4.09 h 6.96" />
    <circle cx="5.83" cy="8" r="0.87" fill="currentColor" stroke="none" />
    <path d="M 8 8 h 4.79" />
    <circle cx="5.83" cy="11.92" r="0.87" fill="currentColor" stroke="none" />
    <path d="M 8 11.92 h 4.79" />
  {:else if kind === 'ReadMode'}
    <path
      d="M 8 4.09 C 6.96 3.3 5.22 2.95 3.22 3.13 v 9.05 c 2 -0.17 3.74 0.17 4.79 0.96 1.04 -0.78 2.78 -1.13 4.79 -0.96 V 3.13 c -2 -0.17 -3.74 0.17 -4.78 0.96 z"
    />
    <path d="M 8 4.09 v 9.05" />
  {:else if kind === 'WholePage'}
    <rect x="4.15" y="3" width="7.7" height="10.01" rx="0.62" />
    <path d="M 6.08 8 h 3.85 M 8 6.08 v 3.85" stroke-width="1" />
  {:else if kind === 'Zoom'}
    <circle cx="7.15" cy="7.15" r="4.08" /><path d="M 10.21 10.21 13.1 13.1" stroke-width="1" />
  {:else if kind === 'ZoomOut'}
    <circle cx="7.15" cy="7.15" r="4.08" /><path d="M 10.21 10.21 13.1 13.1" stroke-width="1" />
    <path d="M 5.28 7.15 h 3.74" />
  {:else if kind === 'ZoomIn'}
    <circle cx="7.15" cy="7.15" r="4.08" /><path d="M 10.21 10.21 13.1 13.1" stroke-width="1" />
    <path d="M 5.28 7.15 h 3.74 M 7.15 5.28 v 3.74" />
  {:else if kind === 'Zoom100'}
    <circle cx="7.15" cy="7.15" r="4.08" /><path d="M 10.21 10.21 13.1 13.1" stroke-width="1" />
    <text
      x="4.43"
      y="8.85"
      font-size="4.25"
      font-weight="700"
      font-family="Segoe UI, sans-serif"
      fill="currentColor"
      stroke="none">1:1</text
    >
  {:else if kind === 'PageWidth'}
    <rect x="3.02" y="3.02" width="9.96" height="9.96" rx="0.66" />
    <path
      d="M 4.68 8 h 6.64 M 6.17 6.51 4.68 8 l 1.49 1.49 M 9.83 6.51 11.32 8 l -1.49 1.49"
      stroke-width="1"
    />
  {:else if kind === 'AiPanel'}
    <rect x="3" y="3.76" width="10.01" height="8.47" rx="0.62" />
    <path d="M 9.39 3.76 v 8.47" />
    <path
      d="M 10.31 6.61 l 0.39 1 1 0.39 -1 0.39 -0.38 1 -0.38 -1 -1 -0.38 1 -0.38 z"
      fill="currentColor"
      stroke="none"
    />
  {:else if kind === 'Moon'}
    <path d="M 12.52 9.57 A 5.05 5.05 0 0 1 6.43 3.48 a 5.05 5.05 0 1 0 6.09 6.09 z" />
  {:else if kind === 'Ruler'}
    <rect x="3" y="6.08" width="10.01" height="3.85" rx="0.62" />
    <path
      d="M 5.31 6.08 v 1.54 M 7.23 6.08 v 2.31 M 9.16 6.08 v 1.54 M 11.08 6.08 v 2.31"
      stroke-width="1"
    />
  {:else if kind === 'Gridlines'}
    <rect x="3.02" y="3.02" width="9.96" height="9.96" rx="0.66" />
    <path
      d="M 3.02 6.34 h 9.96 M 3.02 9.66 h 9.96 M 6.34 3.02 v 9.96 M 9.66 3.02 v 9.96"
      stroke-width="1"
    />
  {:else if kind === 'NavPane'}
    <rect x="3" y="3.76" width="10.01" height="8.47" rx="0.62" />
    <path d="M 6.46 3.76 v 8.47" />
    <path d="M 4 5.69 h 1.54 M 4 7.62 h 1.54 M 4 9.54 h 1.54" stroke-width="1" />
  {:else if kind === 'NewWindow'}
    <rect x="3" y="5.31" width="7.7" height="7.7" rx="0.62" />
    <path
      d="M 5.31 5.31 v -1.54 a 0.77 0.77 0 0 1 0.77 -0.77 h 6.16 a 0.77 0.77 0 0 1 0.77 0.77 v 6.16 a 0.77 0.77 0 0 1 -0.77 0.77 h -1.54"
    />
    <path d="M 6.85 9.16 h 3.08 M 8.39 7.62 v 3.08" />
  {:else if kind === 'Split'}
    <rect x="3.02" y="3.02" width="9.96" height="9.96" rx="0.66" />
    <path d="M 3.02 8 h 9.96" stroke-width="1" />
  {:else if kind === 'SwitchWindows'}
    <rect x="3" y="6.08" width="6.93" height="6.16" rx="0.62" />
    <path
      d="M 5.69 6.08 v -1.54 a 0.77 0.77 0 0 1 0.77 -0.77 h 5.78 a 0.77 0.77 0 0 1 0.77 0.77 v 5.39 a 0.77 0.77 0 0 1 -0.77 0.77 h -2.31"
    />
  {/if}
</svg>
