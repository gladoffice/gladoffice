<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Stands in for the dock's AI settings (the AI client's settings panel) in the dock tests. -->
<script lang="ts">
  let { expanded, focusRequest = 0 }: { expanded: boolean; focusRequest?: number } = $props()
</script>

<div
  class="agent-dock-settings"
  data-fake-ai-settings
  data-expanded={String(expanded)}
  data-focus-request={focusRequest}
>
  <select aria-label="Provider"></select>
</div>
