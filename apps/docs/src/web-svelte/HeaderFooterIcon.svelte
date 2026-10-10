<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: port header/footer glyphs from renderer/components/icons.tsx to Svelte. -->
<script lang="ts">
  let {
    name,
    size = name === 'caret' ? 10 : 20,
  }: {
    name: 'header' | 'footer' | 'pageNumber' | 'clock' | 'caret' | 'checkbox' | 'checked' | 'close'
    size?: number
  } = $props()
  const stroke = $derived(((size >= 20 ? 1.5 : size >= 13 ? 1.25 : 1.1) * 16) / size)
</script>

{#if name === 'caret'}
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
    aria-hidden="true"><path d="M5.5 9.25 12 15.75l6.5-6.5" /></svg
  >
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
    {#if name === 'header' || name === 'footer' || name === 'pageNumber'}
      <rect x="4.15" y="3" width="7.7" height="10.01" rx=".62" />
      {#if name === 'header'}<path
          d="M 5.31 4.92 h 5.39 M 5.31 6.31 h 5.39"
          stroke-width="1"
          opacity=".9"
        />
      {:else if name === 'footer'}<path
          d="M 5.31 9.69 h 5.39 M 5.31 11.08 h 5.39"
          stroke-width="1"
          opacity=".9"
        />
      {:else}<text
          x="6.15"
          y="10.31"
          font-size="5.39"
          fill="currentColor"
          stroke="none"
          font-family="Segoe UI, sans-serif"
          font-weight="400">#</text
        >{/if}
    {:else if name === 'clock'}<circle cx="8" cy="8" r="4.98" /><path
        d="M 8 5.34 V 8 l 1.91 1.33"
      />
    {:else if name === 'checkbox' || name === 'checked'}<rect
        x="2.99"
        y="2.99"
        width="10.01"
        height="10.01"
        rx="1.37"
      />{#if name === 'checked'}<path d="M 5.45 8.27 l 1.91 2 3.37 -4.19" />{/if}
    {:else}<path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />{/if}
  </svg>
{/if}
