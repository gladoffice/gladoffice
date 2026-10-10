<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: extract existing Shape Format glyphs for Svelte; reuse picture alignment glyphs. -->
<script lang="ts">
  import PictureIcon from './PictureTabIcon.svelte'
  let {
    kind,
    size = 20,
  }: {
    kind:
      | 'Shading'
      | 'BorderAll'
      | 'FontColorA'
      | 'AlignLeft'
      | 'AlignCenter'
      | 'AlignRight'
      | 'AlignJustify'
      | 'BringToFront'
      | 'BringForward'
      | 'SendBackward'
      | 'SendToBack'
    size?: number
  } = $props()
</script>

{#if kind === 'AlignLeft' || kind === 'AlignCenter' || kind === 'AlignRight'}
  <PictureIcon {kind} {size} />
{:else}
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width={((kind === 'FontColorA' ? 1.4 : size >= 20 ? 1.5 : size >= 13 ? 1.25 : 1.1) *
      16) /
      size}
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {#if kind === 'Shading'}
      <rect x="2.99" y="3.44" width="10.01" height="9.54" rx=".46" /><path
        d="M 2.99 7.7 7.25 3.44 M 2.99 11.9 11.45 3.44 M 5.5 12.98 13 5.48 M 9.2 12.98 13 9.18"
        opacity=".55"
      />
    {:else if kind === 'BorderAll'}
      <rect x="3.02" y="3.02" width="9.96" height="9.96" rx=".42" /><path
        d="M 3.02 8 h 9.96 M 8 3.02 v 9.96"
      />
    {:else if kind === 'FontColorA'}<path d="M4.76 12.5 8 4l3.25 8.5M5.88 9.56h4.24" />
    {:else if kind === 'AlignJustify'}<path
        d="M 3.02 3.44 h 9.96 M 3.02 6.62 h 9.96 M 3.02 9.8 h 9.96 M 3.02 12.98 h 9.96"
      />
    {:else if kind === 'BringForward'}<path d="M 5.69 5.69 8 3.38 10.31 5.69" /><rect
        x="3"
        y="8"
        width="10.01"
        height="4.62"
        rx=".62"
      />
    {:else if kind === 'BringToFront'}<path
        d="M 5.69 6.46 8 4.15 10.31 6.46 M 5.69 3.38 8 1.08 10.31 3.38"
      /><rect x="3" y="9.23" width="10.01" height="3.38" rx=".62" />
    {:else if kind === 'SendBackward'}<rect
        x="3"
        y="3.38"
        width="10.01"
        height="4.62"
        rx=".62"
      /><path d="M 5.69 10.31 8 12.62 10.31 10.31" />
    {:else if kind === 'SendToBack'}<rect
        x="3"
        y="3.38"
        width="10.01"
        height="3.38"
        rx=".62"
      /><path d="M 5.69 9.54 8 11.85 10.31 9.54 M 5.69 12.62 8 14.92 10.31 12.62" />{/if}
  </svg>
{/if}
