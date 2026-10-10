<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import AgentPanel from '../../src/AgentPanel.svelte'
  import type { AgentPanelProps } from '../../src/agent-panel'
  let { initial }: { initial: AgentPanelProps } = $props()
  let options = $state.raw(untrack(() => initial))
  export function update(next: Partial<AgentPanelProps>) {
    options = { ...options, ...next }
  }
</script>

<div style="inline-size: 280px; block-size: 620px">
  <AgentPanel {...options} />
</div>
