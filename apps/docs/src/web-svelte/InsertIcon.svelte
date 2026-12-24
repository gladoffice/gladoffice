<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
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
  {#if kind === 'Book'}
    <path
      d="M 8 4.09 C 6.96 3.3 5.22 2.95 3.22 3.13 v 9.05 c 2 -0.17 3.74 0.17 4.79 0.96 1.04 -0.78 2.78 -1.13 4.79 -0.96 V 3.13 c -2 -0.17 -3.74 0.17 -4.78 0.96 z"
    />
    <path d="M 8 4.09 v 9.05" />
  {:else if kind === 'Comment'}
    <path d="M 2.99 3.91 h 10.01 v 6.83 h -5.46 L 4.81 13.46 v -2.73 h -1.82 z" />
    <path d="M 5.27 6.18 h 5.46 M 5.27 8.46 h 3.64" />
  {:else if kind === 'Doc'}
    <path d="M4.92 3h4.62l1.93 1.93v8.09h-6.55z" />
    <path d="M 9.54 3 V 4.92 h 1.93" />
    <path d="M 6.08 6.84 h 3.85 M 6.08 8.77 h 3.85 M 6.08 10.7 h 2.7" />
  {:else if kind === 'Equation'}
    <text
      x="4"
      y="12.5"
      font-size="12"
      font-family="Segoe UI, sans-serif"
      fill="currentColor"
      stroke="none"
    >
      π
    </text>
  {:else if kind === 'Footer'}
    <rect x="4.15" y="3" width="7.7" height="10.01" rx="0.62" />
    <path d="M 5.31 9.69 h 5.39 M 5.31 11.08 h 5.39" stroke-width="1" opacity="0.9" />
  {:else if kind === 'Header'}
    <rect x="4.15" y="3" width="7.7" height="10.01" rx="0.62" />
    <path d="M 5.31 4.92 h 5.39 M 5.31 6.31 h 5.39" stroke-width="1" opacity="0.9" />
  {:else if kind === 'Link'}
    <path d="M 6.91 9.09 9.09 6.91" />
    <path d="M 7.55 5.09 8.91 3.72 a 2.37 2.37 0 0 1 3.37 3.37 L 10.91 8.46" />
    <path d="M 8.46 10.91 7.09 12.28 a 2.37 2.37 0 0 1 -3.37 -3.37 l 1.37 -1.36" />
  {:else if kind === 'PageBreak'}
    <path
      d="M 4.92 3 h 6.16 v 3.47 M 4.92 3 v 3.47 M 4.92 13.01 h 6.16 v -3.46 M 4.92 13.01 v -3.46"
    />
    <path
      d="M 3 8 h 1.54 M 5.69 8 h 1.54 M 8.39 8 h 1.54 M 11.08 8 h 1.93"
      stroke-dasharray="none"
    />
  {:else if kind === 'PageNumber'}
    <rect x="4.15" y="3" width="7.7" height="10.01" rx="0.62" />
    <text
      x="6.15"
      y="10.31"
      font-size="5.39"
      font-family="Segoe UI, sans-serif"
      fill="currentColor"
      stroke="none"
    >
      #
    </text>
  {:else if kind === 'SmartArt'}
    <rect x="5.5" y="2.5" width="5" height="3" rx="0.6" />
    <rect x="2" y="10.5" width="4.5" height="3" rx="0.6" />
    <rect x="9.5" y="10.5" width="4.5" height="3" rx="0.6" />
    <path d="M 8 5.5 v 2.5 M 4.25 10.5 v -2.5 h 7.5 v 2.5" />
  {:else if kind === 'Chart'}
    <path d="M 3.02 3.02 v 9.96 h 9.96" />
    <rect x="5.09" y="8" width="1.83" height="3.32" fill="currentColor" stroke="none" />
    <rect x="8" y="5.51" width="1.83" height="5.81" fill="currentColor" stroke="none" />
    <rect x="10.91" y="6.75" width="1.83" height="4.57" fill="currentColor" stroke="none" />
  {:else if kind === 'Picture'}
    <rect x="3.02" y="3.85" width="9.96" height="8.3" rx="0.66" />
    <circle cx="5.84" cy="6.51" r="0.91" />
    <path d="M 3.44 11.32 6.76 8 l 2.49 2.49 1.66 -1.66 1.66 1.66" />
  {:else if kind === 'Model3d'}
    <path d="M 8 2.4 L 13 5.2 V 10.8 L 8 13.6 L 3 10.8 V 5.2 Z" />
    <path d="M 3 5.2 L 8 8 L 13 5.2 M 8 8 V 13.6" />
  {:else if kind === 'Refresh'}
    <path d="M 12.68 6.65 a 4.86 4.86 0 0 0 -9 -1.08 M 3.32 9.35 a 4.86 4.86 0 0 0 9 1.08" />
    <path d="M 12.95 3.05 v 2.7 h -2.7 M 3.05 12.95 v -2.7 h 2.7" />
  {:else if kind === 'Shapes'}
    <circle cx="6.28" cy="6.28" r="3.1" />
    <rect x="7.57" y="7.57" width="5.59" height="5.59" rx="0.69" fill="var(--surface, #fff)" />
  {:else if kind === 'Symbol'}
    <text
      x="3.2"
      y="13"
      font-size="13"
      font-family="Segoe UI, sans-serif"
      fill="currentColor"
      stroke="none"
    >
      Ω
    </text>
  {:else if kind === 'Table'}
    <rect x="3.02" y="3.44" width="9.96" height="9.13" rx="0.66" />
    <path d="M 3.02 6.51 h 9.96 M 3.02 9.58 h 9.96 M 6.34 3.44 v 9.13 M 9.66 3.44 v 9.13" />
  {:else if kind === 'TextBox'}
    <rect x="2.99" y="3.77" width="10.01" height="8.47" rx="0.77" />
    <path d="M 5.69 6.07 h 4.62 M 8 6.07 v 4.23" />
  {:else if kind === 'WordArt'}
    <!-- Stylized A with gradient effect hint. -->
    <path d="M8 3 3.5 13h2.3l1-2.5h2.4l1 2.5h2.3L8 3Z" />
    <path d="M5.6 9.2h4.8" />
  {:else if kind === 'Close'}
    <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
  {:else if kind === 'Caret'}<path d="m4 6 4 4 4-4" />
  {/if}
</svg>
