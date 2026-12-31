<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Layer from '@gladoffice/annotate/AnnotateLayer.svelte';
  import type { Point } from '@gladoffice/annotate/payload';
  import { annotate } from '@gladoffice/annotate/state';
  import { documentStore } from '@/app/stores/documentStore';
  import { pageIdOf, toDisplay, toPage } from './page';

  /** The marks for the AI over one page of the viewer (docs/spec/ai.md, PDF editor). */
  let {
    pageIndex,
    zoom,
    revision,
  }: {
    pageIndex: number;
    /** CSS pixels per PDF point */
    zoom: number;
    /** bumps when the page changed: it may be turned or cropped */
    revision: number;
  } = $props();
  let root: HTMLElement;

  const place = $derived.by(() => {
    void revision;
    const { doc } = documentStore.current;
    if (!doc || doc.isDisposed) return null;
    return {
      pageId: pageIdOf(pageIndex),
      toScreen(point: Point) {
        const at = toDisplay(doc, pageIndex, point);
        return { x: at.x * zoom, y: at.y * zoom };
      },
      toPagePoint(clientX: number, clientY: number) {
        const { left, top } = root.getBoundingClientRect();
        return toPage(doc, pageIndex, { x: (clientX - left) / zoom, y: (clientY - top) / zoom });
      },
    };
  });

  /** A comment typed before the first mark belongs to the page that gets the mark. */
  function takeComment() {
    const { set, faded } = annotate;
    if (place && set && !faded && !set.marks.length && !set.pins.length) set.pageId = place.pageId;
  }
</script>

<div bind:this={root} class="annotate-page" onpointerdowncapture={takeComment} role="presentation">
  {#if place}<Layer {...place} {zoom} />{/if}
</div>

<style>
  .annotate-page {
    --font-sans: var(--font-ui);

    position: absolute;
    inset: 0;
    pointer-events: none;
  }
</style>
