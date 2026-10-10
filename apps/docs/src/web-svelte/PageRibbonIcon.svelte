<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: retain the Design and Layout ribbon glyphs in Svelte. -->
<script lang="ts">
  let {
    kind,
    size = 28,
  }: {
    kind:
      | 'Theme'
      | 'ThemeFonts'
      | 'ThemeColors'
      | 'PageColor'
      | 'Watermark'
      | 'PageBorders'
      | 'Margins'
      | 'Orientation'
      | 'PageSize'
      | 'Columns'
      | 'PageBreak'
      | 'Position'
      | 'WrapText'
    size?: number
  } = $props()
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
  {#if kind === 'Theme'}
    <text
      x="1.5"
      y="11.5"
      font-size="11"
      font-family="Segoe UI, sans-serif"
      font-weight="400"
      fill="currentColor"
      stroke="none">A</text
    >
    <text
      x="8.5"
      y="11.5"
      font-size="8"
      font-family="Segoe UI, sans-serif"
      font-weight="400"
      fill="currentColor"
      stroke="none">a</text
    >
    <path d="M2.5 13.8h11" stroke-width="1" />
  {:else if kind === 'ThemeFonts'}
    <text
      x="2"
      y="12"
      font-size="11"
      font-family="Segoe UI, sans-serif"
      font-weight="400"
      fill="currentColor"
      stroke="none">F</text
    >
    <path d="M9.5 12 12 4.5 14.5 12M10.3 9.6h3.4" stroke-width="1" />
  {:else if kind === 'ThemeColors'}
    <circle cx="4.89" cy="5.33" r="1.87" />
    <circle cx="11.11" cy="5.33" r="1.87" />
    <circle cx="4.89" cy="11.11" r="1.87" />
    <circle cx="11.11" cy="11.11" r="1.87" fill="currentColor" />
  {:else if kind === 'PageColor'}
    <path
      d="M 8.56 3.36 4.4 7.52 a 1.04 1.04 0 0 0 0 1.44 l 2.64 2.64 a 1.04 1.04 0 0 0 1.44 0 l 4.16 -4.16 z"
    />
    <path d="M 8.56 3.36 7.2 4.8" />
    <path
      d="M 12.48 10.08 s 1.12 1.36 1.12 2.16 a 1.12 1.12 0 0 1 -2.24 0 c 0 -0.8 1.12 -2.16 1.12 -2.16 z"
      fill="currentColor"
      stroke="none"
    />
  {:else if kind === 'Watermark'}
    <path d="M4.92 3h4.62l1.93 1.93v8.09h-6.55z" />
    <path d="M 5.84 10.7 10.16 5.69" stroke-width="1" opacity="0.45" />
  {:else if kind === 'PageBorders'}
    <rect x="3.02" y="3.02" width="9.96" height="9.96" rx="0.66" />
    <rect x="5.01" y="5.01" width="5.98" height="5.98" />
  {:else if kind === 'Margins'}
    <rect x="4.15" y="3" width="7.7" height="10.01" rx="0.62" />
    <rect x="5.84" y="4.69" width="4.31" height="6.62" stroke-dasharray="1.6 1.4" />
  {:else if kind === 'Orientation'}
    <rect x="3.2" y="4.8" width="6" height="8" rx="0.64" />
    <rect x="6" y="7.6" width="7.2" height="5.2" rx="0.64" fill="var(--surface)" />
    <path d="M 10.4 3.36 a 4 4 0 0 1 2.4 2.08 M 12.8 3.6 v 2 h -2" stroke-width="1" />
  {:else if kind === 'PageSize'}
    <rect x="4.15" y="3" width="7.7" height="10.01" rx="0.62" />
    <path
      d="M 6.08 8 h 3.85 M 8 6.08 v 3.85 M 7 7 6.08 6.08 m 3.85 0 -0.92 0.92 m 0 2.01 0.92 0.92 m -3.85 0 0.92 -0.92"
      stroke-width="1"
    />
  {:else if kind === 'Columns'}
    <path
      d="M 2.99 3.45 h 4.1 M 2.99 5.73 h 4.1 M 2.99 8 h 4.1 M 2.99 10.27 h 4.1 M 2.99 12.55 h 4.1"
    />
    <path
      d="M 8.91 3.45 h 4.1 M 8.91 5.73 h 4.1 M 8.91 8 h 4.1 M 8.91 10.27 h 4.1 M 8.91 12.55 h 4.1"
    />
  {:else if kind === 'PageBreak'}
    <path
      d="M 4.92 3 h 6.16 v 3.47 M 4.92 3 v 3.47 M 4.92 13.01 h 6.16 v -3.46 M 4.92 13.01 v -3.46"
    />
    <path
      d="M 3 8 h 1.54 M 5.69 8 h 1.54 M 8.39 8 h 1.54 M 11.08 8 h 1.93"
      stroke-dasharray="none"
    />
  {:else if kind === 'Position'}
    <rect x="3" y="3" width="10.01" height="10.01" rx="0.77" />
    <rect x="5.69" y="5.69" width="4.62" height="4.62" />
  {:else if kind === 'WrapText'}
    <rect x="3" y="5.69" width="4.62" height="4.62" />
    <path
      d="M 9.16 3.38 h 3.85 M 9.16 5.69 h 3.85 M 9.16 8 h 3.85 M 9.16 10.31 h 3.85 M 3 12.62 h 10.01 M 3 3.38 h 4.62"
    />
  {/if}
</svg>
