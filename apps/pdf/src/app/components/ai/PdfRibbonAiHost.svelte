<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { watch } from '@/web-svelte/reactive';
  import { getPdfAgentEntry, subscribePdfAgentEntry } from './pdf-agent-entry';
  import PdfAgentControls from './PdfAgentControls.svelte';
  const entry = watch({ getState: getPdfAgentEntry, subscribe: subscribePdfAgentEntry });
</script>

{#if entry.current.available}<PdfAgentControls entry={entry.current} mode="ribbon" />{/if}
