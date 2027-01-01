<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  let {
    kind,
    rtl = false,
  }: {
    /** the paragraph's direction: the indent arrows show where its text goes */
    rtl?: boolean
    kind:
      | 'Bullets'
      | 'Numbered'
      | 'Multilevel'
      | 'IndentDec'
      | 'IndentInc'
      | 'AlignLeft'
      | 'AlignCenter'
      | 'AlignRight'
      | 'AlignJustify'
      | 'DirLtr'
      | 'DirRtl'
      | 'LineSpacing'
      | 'BorderAll'
      | 'Pilcrow'
      | 'Shading'
      | 'Caret'
  } = $props()
</script>

{#if kind === 'Caret'}
  <svg
    class="rb-caret-svg"
    width="10"
    height="10"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"><path d="M5.5 9.25 12 15.75l6.5-6.5" /></svg
  >
{:else}
  <svg
    class:mirrored={rtl && (kind === 'IndentDec' || kind === 'IndentInc')}
    width="20"
    height="20"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width="1.2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {#if kind === 'Bullets'}
      <circle cx="3.66" cy="4.31" r="0.87" fill="currentColor" stroke="none" />
      <circle cx="3.66" cy="8.21" r="0.87" fill="currentColor" stroke="none" />
      <circle cx="3.66" cy="12.11" r="0.87" fill="currentColor" stroke="none" />
      <path d="M 6.42 4.31 h 6.32 M 6.42 8.21 h 6.32 M 6.42 12.11 h 6.32" />
    {:else if kind === 'Numbered'}
      <text
        x="1"
        y="5.4"
        font-size="5.4"
        fill="currentColor"
        stroke="none"
        font-family="Segoe UI, sans-serif"
      >
        1
      </text>
      <text
        x="1"
        y="10.4"
        font-size="5.4"
        fill="currentColor"
        stroke="none"
        font-family="Segoe UI, sans-serif"
      >
        2
      </text>
      <text
        x="1"
        y="15.4"
        font-size="5.4"
        fill="currentColor"
        stroke="none"
        font-family="Segoe UI, sans-serif"
      >
        3
      </text>
      <path d="M6.5 3.5h8M6.5 8.5h8M6.5 13.5h8" />
    {:else if kind === 'Multilevel'}
      <rect x="2.61" y="3.62" width="1.39" height="1.39" fill="currentColor" stroke="none" />
      <path d="M 5.69 4.31 h 6.93" />
      <rect x="4.54" y="7.52" width="1.39" height="1.39" fill="currentColor" stroke="none" />
      <path d="M 7.62 8.21 h 5.01" />
      <rect x="6.46" y="11.42" width="1.39" height="1.39" fill="currentColor" stroke="none" />
      <path d="M 9.54 12.11 h 3.08" />
    {:else if kind === 'IndentDec'}
      <path
        d="M 3.02 3.44 h 9.96 M 8 6.17 h 4.98 M 8 8.41 h 4.98 M 8 10.66 h 4.98 M 3.02 12.98 h 9.96"
      />
      <path d="M 5.68 6.17 3.19 8.41 l 2.49 2.24 z" fill="currentColor" stroke="none" />
    {:else if kind === 'IndentInc'}
      <path
        d="M 3.02 3.44 h 9.96 M 8 6.17 h 4.98 M 8 8.41 h 4.98 M 8 10.66 h 4.98 M 3.02 12.98 h 9.96"
      />
      <path d="M 3.19 6.17 l 2.49 2.24 -2.49 2.24 z" fill="currentColor" stroke="none" />
    {:else if kind === 'AlignLeft'}
      <path d="M 3.02 3.44 h 9.96 M 3.02 6.62 h 6.64 M 3.02 9.8 h 9.96 M 3.02 12.98 h 6.64" />
    {:else if kind === 'AlignCenter'}
      <path d="M 3.02 3.44 h 9.96 M 4.68 6.62 h 6.64 M 3.02 9.8 h 9.96 M 4.68 12.98 h 6.64" />
    {:else if kind === 'AlignRight'}
      <path d="M 3.02 3.44 h 9.96 M 6.34 6.62 h 6.64 M 3.02 9.8 h 9.96 M 6.34 12.98 h 6.64" />
    {:else if kind === 'AlignJustify'}
      <path d="M 3.02 3.44 h 9.96 M 3.02 6.62 h 9.96 M 3.02 9.8 h 9.96 M 3.02 12.98 h 9.96" />
    {:else if kind === 'DirLtr'}
      <path d="M 3.02 3.85 h 9.96 M 3.02 6.34 h 6.64 M 3.02 11.32 h 7.1" />
      <path d="M 9.8 9.4 l 2.9 1.92 -2.9 1.92 z" fill="currentColor" stroke="none" />
    {:else if kind === 'DirRtl'}
      <path d="M 3.02 3.85 h 9.96 M 6.34 6.34 h 6.64 M 5.88 11.32 h 7.1" />
      <path d="M 6.2 9.4 l -2.9 1.92 2.9 1.92 z" fill="currentColor" stroke="none" />
    {:else if kind === 'LineSpacing'}
      <path d="M 8 3.44 h 4.92 M 8 6.62 h 4.92 M 8 9.8 h 4.92 M 8 12.98 h 4.92" />
      <path
        d="M 4.31 3.75 v 8.9 M 2.92 5.39 l 1.39 -1.64 1.39 1.64 M 2.92 11.01 l 1.39 1.64 1.39 -1.64"
      />
    {:else if kind === 'BorderAll'}
      <rect x="3.02" y="3.02" width="9.96" height="9.96" rx="0.42" />
      <path d="M 3.02 8 h 9.96 M 8 3.02 v 9.96" />
    {:else if kind === 'Pilcrow'}
      <path
        d="M 12.1 2.99 H 7.45 a 2.73 2.73 0 0 0 0 5.46 h 1.91 M 9.36 2.99 v 10.01 M 12.1 2.99 v 10.01"
      />
    {:else if kind === 'Shading'}
      <rect x="2.99" y="3.44" width="10.01" height="9.54" rx="0.46" />
      <path
        d="M 2.99 7.7 7.25 3.44 M 2.99 11.9 11.45 3.44 M 5.5 12.98 13 5.48 M 9.2 12.98 13 9.18"
        opacity="0.55"
      />
    {/if}
  </svg>
{/if}

<style>
  .mirrored {
    scale: -1 1;
  }
</style>
