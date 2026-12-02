<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { lang, watch } from '@/web-svelte/reactive';
  import { documentStore } from '@/app/stores/documentStore';
  import type { DeviceRect } from '@/engine/pdfium/coords';
  import { getPdfAgentEntry, subscribePdfAgentEntry, loadPdfAgentControls } from './pdf-agent-entry';
  let { pageIndex, rects, zoom }: { pageIndex: number; rects: DeviceRect[]; zoom: number } =
    $props();
  const entry = watch({ getState: getPdfAgentEntry, subscribe: subscribePdfAgentEntry });
  const document = documentStore;
  const page = $derived(document.current.pages[pageIndex]);
  const last = $derived(rects[rects.length - 1]);
</script>

{#if entry.current.available && entry.current.selection?.native.pageIndex === pageIndex && rects.length && page}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    onpointerdown={(event) => event.stopPropagation()}
    onpointermove={(event) => event.stopPropagation()}
    onpointerup={(event) => event.stopPropagation()}
    onpointercancel={(event) => event.stopPropagation()}
    onclick={(event) => event.stopPropagation()}
    style:position="absolute"
    style:z-index={30}
    style:left={`${Math.max(4, Math.min(last.left, page.width * zoom - 300))}px`}
    style:top={`${Math.min(last.top + last.height + 6, page.height * zoom - 44)}px`}
    style:max-width="calc(100% - 8px)"
  >
    {#await loadPdfAgentControls() then { default: PdfAgentControls }}
      <PdfAgentControls language={lang()} entry={entry.current} mode="selection" />
    {:catch}<!-- no Ask AI when its code cannot load; kept for Report on GitHub -->{/await}
  </div>
{/if}
