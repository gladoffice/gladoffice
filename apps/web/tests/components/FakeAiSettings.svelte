<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Stands in for the dock's AI settings (the AI client's settings panel) in the dock tests. -->
<script lang="ts">
  let { focusRequest = 0, onReady }: { focusRequest?: number; onReady?: (first: boolean) => void } =
    $props()
</script>

<div class="agent-dock-settings" data-fake-ai-settings data-focus-request={focusRequest}>
  <select aria-label="Provider"></select>
  <button type="button" data-fake-ready onclick={() => onReady?.(true)}>Ready</button>
</div>
