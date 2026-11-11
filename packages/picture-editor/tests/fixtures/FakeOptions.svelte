<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A test tool's options: shows the shared brush size. -->
<script lang="ts">
  import type { ToolOptionsProps } from '../../src/tools/context'

  let { ctx }: ToolOptionsProps = $props()
</script>

<span data-fake-options>{ctx.brush.size}</span>
