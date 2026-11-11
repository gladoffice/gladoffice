<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A test panel: shows how many steps the history has. -->
<script lang="ts">
  import type { ToolContext } from '../../src/tools/context'

  let { ctx }: { ctx: ToolContext } = $props()
  const steps = $derived.by(() => {
    void ctx.version
    return ctx.doc.history.steps.length
  })
</script>

<p data-fake-panel>{steps}</p>
