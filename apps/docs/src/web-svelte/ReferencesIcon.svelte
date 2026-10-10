<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render existing References glyphs in Svelte and reuse shared Review glyphs. -->
<script lang="ts">
  import ReviewIcon from './ReviewIcon.svelte'
  let {
    kind,
    size = 28,
  }: {
    kind:
      | 'Toc'
      | 'Refresh'
      | 'Footnote'
      | 'Endnote'
      | 'Citation'
      | 'Caption'
      | 'Index'
      | 'Book'
      | 'Caret'
    size?: number
  } = $props()
  const stroke = $derived(((size >= 20 ? 1.5 : size >= 13 ? 1.25 : 1.1) * 16) / size)
</script>

{#if kind === 'Book' || kind === 'Caret'}
  <ReviewIcon {kind} {size} />
{:else}
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width={stroke}
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {#if kind === 'Toc'}
      <path d="M4.92 3h4.62l1.93 1.93v8.09h-6.55z" /><path
        d="M 6.08 5.69 h 3.85 M 7 7.46 h 2.93 M 7 9.23 h 2.93 M 6.08 11 h 3.85"
      />
    {:else if kind === 'Refresh'}
      <path d="M 12.68 6.65 a 4.86 4.86 0 0 0 -9 -1.08 M 3.32 9.35 a 4.86 4.86 0 0 0 9 1.08" /><path
        d="M 12.95 3.05 v 2.7 h -2.7 M 3.05 12.95 v -2.7 h 2.7"
      />
    {:else if kind === 'Footnote' || kind === 'Endnote'}
      <text
        x="1.5"
        y="12"
        font-size="9"
        fill="currentColor"
        stroke="none"
        font-family="Segoe UI, sans-serif"
        font-weight="400">AB</text
      >
      <text
        x={kind === 'Footnote' ? 11.5 : 11.3}
        y="8"
        font-size="7"
        fill="currentColor"
        stroke="none"
        font-family="Segoe UI, sans-serif"
        font-weight="700">{kind === 'Footnote' ? '1' : 'n'}</text
      >
    {:else if kind === 'Citation'}
      <path
        d="M6.9 4.9c-2 .7-3.3 2.3-3.3 4.3 0 1.3.9 2.3 2.1 2.3s2.1-1 2.1-2.2c0-1.2-.8-2.1-1.9-2.1.3-.8 1-1.4 1.9-1.8z"
        fill="currentColor"
        stroke="none"
      />
      <path
        d="M12.9 4.9c-2 .7-3.3 2.3-3.3 4.3 0 1.3.9 2.3 2.1 2.3s2.1-1 2.1-2.2c0-1.2-.8-2.1-1.9-2.1.3-.8 1-1.4 1.9-1.8z"
        fill="currentColor"
        stroke="none"
      />
    {:else if kind === 'Caption'}
      <path d="M 3.02 5.1 h 7.06 L 12.98 8 l -2.9 2.91 H 3.02 z" /><circle
        cx="5.51"
        cy="8"
        r="0.75"
        fill="currentColor"
        stroke="none"
      />
    {:else if kind === 'Index'}
      <text
        x="1.8"
        y="6.5"
        font-size="6.5"
        fill="currentColor"
        stroke="none"
        font-family="Segoe UI, sans-serif"
        font-weight="400">A</text
      >
      <text
        x="1.8"
        y="13.5"
        font-size="6.5"
        fill="currentColor"
        stroke="none"
        font-family="Segoe UI, sans-serif"
        font-weight="400">B</text
      >
      <path d="M8 4.5h6M8 8h6M8 11.5h6" />
    {/if}
  </svg>
{/if}
