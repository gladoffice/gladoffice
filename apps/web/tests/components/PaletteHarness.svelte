<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import CommandPalette from '../../src/components/CommandPalette.svelte'

  let { onAiSettings = () => {} }: { onAiSettings?: () => void } = $props()
  let open = $state(false)
</script>

<button onclick={() => (open = true)}>Open commands</button>
<CommandPalette bind:open {onAiSettings} />
