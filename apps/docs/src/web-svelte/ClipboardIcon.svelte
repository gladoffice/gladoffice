<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: share the unchanged clipboard ribbon glyphs between Svelte controls. -->
<script lang="ts">
  let {
    kind,
    size = 20,
  }: {
    kind: 'paste' | 'source' | 'merge' | 'text' | 'cut' | 'copy' | 'painter' | 'caret'
    size?: number
  } = $props()
  const stroke = $derived(((size >= 20 ? 1.5 : size >= 13 ? 1.25 : 1.1) * 16) / size)
</script>

{#snippet board()}
  <path
    d="M 5.43 12.11 H 3.93 C 3.23 12.11 2.67 11.54 2.67 10.84 V 4.53 C 2.67 3.83 3.23 3.26 3.93 3.26 H 4.88 M 11.51 5.16 V 4.53 C 11.51 3.83 10.94 3.26 10.25 3.26 H 9.3"
  />
  <rect x="5.19" y="2" width="3.79" height="1.89" rx="0.63" />
  <path
    d="M 12.14 5.16 H 6.46 C 5.76 5.16 5.19 5.72 5.19 6.42 V 12.74 C 5.19 13.43 5.76 14 6.46 14 H 12.14 C 12.84 14 13.4 13.43 13.4 12.74 V 6.42 C 13.4 5.72 12.84 5.16 12.14 5.16 Z"
  />
{/snippet}
{#if kind === 'caret'}
  <svg
    class="rb-caret-svg"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M5.5 9.25 12 15.75l6.5-6.5" />
  </svg>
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
    {#if kind === 'paste'}
      <path
        d="M 5.43 12.11 H 3.93 C 3.23 12.11 2.67 11.54 2.67 10.84 V 4.53 C 2.67 3.83 3.23 3.26 3.93 3.26 H 4.88 M 11.51 5.16 V 4.53 C 11.51 3.83 10.94 3.26 10.25 3.26 H 9.3"
      />
      <rect x="5.19" y="2" width="3.79" height="1.89" rx="0.63" />
      <path
        d="M 12.14 5.16 H 6.46 C 5.76 5.16 5.19 5.72 5.19 6.42 V 12.74 C 5.19 13.43 5.76 14 6.46 14 H 10.32 L 13.4 10.68 V 6.42 C 13.4 5.72 12.84 5.16 12.14 5.16 Z"
      />
      <path d="M 7.09 7.37 H 11.51 M 7.09 9.58 H 9.61" />
      <path d="M 10.25 14 V 11.16 C 10.25 10.81 10.53 10.53 10.88 10.53 H 13.4" />
    {:else if kind === 'source'}
      {@render board()}
      <path
        d="M 11.6 6.9 L 8.6 9.9 M 8.6 9.9 C 7.6 9.9 7.1 10.6 7.1 11.7 C 7.9 11.9 9 11.6 9.2 10.5"
      />
    {:else if kind === 'merge'}
      {@render board()}
      <path d="M 7 7.2 L 9.3 9.5 L 7 11.8 M 11.6 7.2 L 9.3 9.5 L 11.6 11.8" />
    {:else if kind === 'text'}
      {@render board()}
      <path d="M 7.2 12 L 9.3 7 L 11.4 12 M 7.9 10.4 H 10.7" />
    {:else if kind === 'cut'}
      <path d="M 5.27 12.85 L 5.94 11.71 L 11.32 2.4 M 4.68 2.33 L 10.05 11.65 L 10.73 12.85" />
      <circle cx="3.89" cy="12.08" r="1.58" />
      <circle cx="12.11" cy="12.08" r="1.58" />
    {:else if kind === 'copy'}
      <rect x="4.67" y="4.67" width="9.33" height="9.33" rx="2" />
      <path d="M 9.67 2.67 H 4.67 C 3.56 2.67 2.67 3.56 2.67 4.67 V 9.67" />
    {:else if kind === 'painter'}
      <rect x="7.1" y="2.7" width="1.8" height="3.4" rx="0.9" />
      <rect x="3" y="6.1" width="10" height="7.2" rx="1" />
      <path d="M 3 8.9 H 13" />
      <path d="M 6.2 10.9 V 12.1 M 9.8 10.9 V 12.1" />
    {/if}
  </svg>
{/if}
