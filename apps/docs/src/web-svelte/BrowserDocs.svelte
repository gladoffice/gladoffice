<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { BrowserDocsProps } from '../web/browser-props'
  import Docs from './Docs.svelte'
  import AiWriterStatus from './AiWriterStatus.svelte'

  let { agentWriter, ...props }: BrowserDocsProps = $props()
</script>

<Docs {...props} legacyWindowBridge={true} />
{#if agentWriter && props.aiAvailable}
  <AiWriterStatus writer={agentWriter} lang={props.lang} />
{/if}
