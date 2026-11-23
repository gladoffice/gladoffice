<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The History panel (./HistoryPanel.svelte), fetched right after the editor's first open
     (docs/spec/image-editor.md, Budgets); it draws when it arrives. -->
<script lang="ts" module>
  import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'

  const part = lazyPart(() => import('./HistoryPanel.svelte'))
</script>

<script lang="ts">
  import type { ToolContext } from './tools/context'

  let { ctx }: { ctx: ToolContext } = $props()
  const Panel = $derived(part.need())
</script>

{#if Panel}<Panel {ctx} />{/if}
