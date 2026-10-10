<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: extract Font glyphs from the Docs React icons into Svelte. -->
<script lang="ts">
  let {
    name,
    size = 20,
  }: {
    name: 'grow' | 'shrink' | 'case' | 'clear' | 'color' | 'subscript' | 'superscript' | 'highlight'
    size?: number
  } = $props()
  const dx = $derived(
    name === 'clear' ? -0.45 : name === 'case' ? -0.9 : name === 'color' ? 2.33 : 0,
  )
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 16 16"
  fill="none"
  stroke="currentColor"
  stroke-width={(1.4 * 16) / size}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#if ['grow', 'shrink', 'case', 'clear', 'color'].includes(name)}
    <path d={`M${2.43 + dx} 12.5 ${5.67 + dx} 4l3.25 8.5M${3.55 + dx} 9.56h4.24`} />
  {/if}
  {#if name === 'grow'}<path d="M12 12.1V4.6M9.93 6.67 12 4.6l2.07 2.07" />
  {:else if name === 'shrink'}<path d="M12 4.6v7.5M9.93 10.03 12 12.1l2.07-2.07" />
  {:else if name === 'case'}<circle cx="11.3" cy="10.55" r="1.95" fill="none" /><path
      d="M13.25 8.15v4.35"
    />
  {:else if name === 'clear'}<path d="M 2.45 5.9 l 1.2 -1.2" /><g transform="rotate(45 11.55 11.05)"
      ><rect x="8.95" y="9.15" width="5.2" height="3.8" rx="0.55" /><path
        d="M 10.5 9.15 v 3.8"
      /></g
    >
  {:else if name === 'superscript'}<path d="M2.7 6.6 8.3 13M8.3 6.6 2.7 13" /><path
      d="M10.6 4.7a1.5 1.5 0 0 1 3 0c0 .9-.85 1.6-3 3.1h3.15"
    />
  {:else if name === 'subscript'}<path d="M2.7 4.6 8.3 11M8.3 4.6 2.7 11" /><path
      d="M10.6 9.9a1.5 1.5 0 0 1 3 0c0 .9-.85 1.6-3 3.1h3.15"
    />
  {:else if name === 'highlight'}<path
      d="M3 10.5 9.5 4a1.4 1.4 0 0 1 2 0l0.5 0.5a1.4 1.4 0 0 1 0 2L5.5 13H3z"
      fill="none"
    /><path d="M2.2 13h4" />{/if}
</svg>
