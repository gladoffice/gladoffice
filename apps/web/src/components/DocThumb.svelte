<script lang="ts">
  import { PageThumbnail, type ArtboardDocument } from '@artboard/editor'

  /**
   * Live render of a stored document's first page, fitted (never cropped) inside
   * its container — tall designs in a height-capped card stay fully visible.
   */
  let { doc }: { doc: ArtboardDocument } = $props()

  let w = $state(0)
  let h = $state(0)
  const fit = $derived(w && h ? Math.min(w, (h * doc.width) / doc.height) : 0)
</script>

<div bind:clientWidth={w} bind:clientHeight={h} class="flex h-full w-full items-center justify-center">
  {#if fit > 0 && doc.pages[0]}
    <PageThumbnail page={doc.pages[0]} width={doc.width} height={doc.height} targetWidth={fit} />
  {/if}
</div>
