<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The smudge's Finger painting option: each stroke starts with the foreground colour. -->
<script lang="ts">
  import '../late/words'
  import { smudgeFeel } from '../paint'
  import type { ExtraOptionsProps } from '../tools/context'

  let { ctx }: ExtraOptionsProps = $props()
</script>

<label
  ><input
    type="checkbox"
    checked={smudgeFeel.finger}
    onchange={(e) => (smudgeFeel.finger = e.currentTarget.checked)}
    data-pe-finger-painting
  />
  {ctx.t('fingerPainting')}</label
>
