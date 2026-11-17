<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The SVG asset picker in the assets dialog's tests: one button per asset. -->
<script lang="ts">
  let {
    busy,
    onpick,
  }: { busy: string | null; onpick(asset: { id: string; name: string; url: string }): void } =
    $props()
  const assets = [
    { id: 'svg-ball', name: 'Ball', url: 'https://assets/svg-ball.svg' },
    { id: 'svg-dog', name: 'Dog', url: 'https://assets/svg-dog.svg' },
  ]
</script>

{#each assets as asset (asset.id)}
  <button class="stub-asset" disabled={busy === asset.id} onclick={() => onpick(asset)}
    >{asset.name}</button
  >
{/each}
