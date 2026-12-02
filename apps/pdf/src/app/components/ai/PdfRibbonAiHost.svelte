<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { lang, watch } from '@/web-svelte/reactive';
  import { getPdfAgentEntry, subscribePdfAgentEntry, loadPdfAgentControls } from './pdf-agent-entry';
  const entry = watch({ getState: getPdfAgentEntry, subscribe: subscribePdfAgentEntry });
</script>

{#if entry.current.available}
  {#await loadPdfAgentControls() then { default: PdfAgentControls }}
    <PdfAgentControls language={lang()} entry={entry.current} mode="ribbon" />
  {:catch}<!-- no Ask AI when its code cannot load; kept for Report on GitHub -->{/await}
{/if}
