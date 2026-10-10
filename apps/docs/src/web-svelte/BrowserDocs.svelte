<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { BrowserDocsProps } from '../web/browser-props'
  import Docs from './Docs.svelte'
  import LegacyAiSurfaces from './LegacyAiSurfaces.svelte'
  import AiWriterStatus from './AiWriterStatus.svelte'

  let { agentWriter, ...props }: BrowserDocsProps = $props()
</script>

<Docs {...props} legacyWindowBridge={true}>
  {#snippet aiPanel(controller)}
    <LegacyAiSurfaces {controller} lang={props.lang} aiAvailable={props.aiAvailable} mode="panel" />
  {/snippet}
</Docs>
{#if agentWriter && props.aiAvailable}
  <AiWriterStatus writer={agentWriter} lang={props.lang} />
{/if}
