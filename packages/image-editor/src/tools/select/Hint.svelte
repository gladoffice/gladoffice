<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The options of Ellipse select and the polygonal lasso: how Shift, Alt and the clicks work. -->
<script lang="ts">
  import '../../late/words'
  import type { Key } from '../../i18n'
  import type { ToolOptionsProps } from '../context'

  let { ctx, handler }: ToolOptionsProps = $props()
  const hint = $derived((handler as { hint?: Key }).hint ?? 'selectHint')
</script>

<span class="pe-hint">{ctx.t(hint)}</span>
