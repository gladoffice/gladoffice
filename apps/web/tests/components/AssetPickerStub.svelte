<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The SVG asset picker in the assets dialog's tests: the host's heading control, then one
     button per asset, and a link to its Animals category from the host's `href`. -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let {
    busy,
    onpick,
    headingAside,
    href,
  }: {
    busy: string | null
    onpick(asset: { id: string; name: string; url: string }): void
    headingAside?: Snippet
    href?: (category: string | undefined) => string
  } = $props()
  const assets = [
    { id: 'svg-ball', name: 'Ball', url: 'https://assets/svg-ball.svg' },
    { id: 'svg-dog', name: 'Dog', url: 'https://assets/svg-dog.svg' },
  ]
</script>

{@render headingAside?.()}
{#if href}<a class="stub-category" href={href('animals')}>Animals</a>{/if}
{#each assets as asset (asset.id)}
  <button class="stub-asset" disabled={busy === asset.id} onclick={() => onpick(asset)}
    >{asset.name}</button
  >
{/each}
