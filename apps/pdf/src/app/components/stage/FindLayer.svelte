<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { rectToDevice, type DeviceRect } from '@/engine/pdfium/coords';
  import { documentStore } from '@/app/stores/documentStore';
  import { annotationStore } from '@/app/stores/annotationStore';
  import { watch } from '@/web-svelte/reactive';
  const documentState = watch(documentStore);
  const annotation = watch(annotationStore);
  /** Highlights search hits on a page. */
  let { pageIndex, zoom }: { pageIndex: number; zoom: number } = $props();
  const doc = $derived(documentState.current.doc);
  const hits = $derived(annotation.current.findHits);
  const current = $derived(annotation.current.findCurrent);
  const rects = $derived.by(() => {
    if (!doc || doc.isDisposed) return [];
    const out: (DeviceRect & { current: boolean })[] = [];
    hits.forEach((h, i) => {
      if (h.pageIndex !== pageIndex) return;
      for (const r of h.rects)
        out.push({ ...rectToDevice(doc, pageIndex, r, zoom), current: i === current });
    });
    return out;
  });
</script>

{#if rects.length}
  <div class="find-layer">
    {#each rects as r, i (i)}
      <div
        class="match"
        style:left={`${r.left - 1}px`}
        style:top={`${r.top - 1}px`}
        style:width={`${r.width + 2}px`}
        style:height={`${r.height + 2}px`}
        style:outline={r.current ? '1px solid var(--pdf-search-hit-outline)' : undefined}
        style:background={r.current ? 'var(--pdf-search-hit-active)' : 'var(--pdf-search-hit)'}
      ></div>
    {/each}
  </div>
{/if}

<style>
  .find-layer {
    pointer-events: none;
    position: absolute;
    inset: 0;
  }

  .match {
    position: absolute;
    border-radius: var(--radius-sm);
  }
</style>
