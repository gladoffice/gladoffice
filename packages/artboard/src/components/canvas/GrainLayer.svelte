<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { grainBlend, grainSvg, type Grain } from '../../textures/grain'

  /** film grain or halftone dots over a picture or a page (design-styles.md, Grain and halftone) */
  let { grain }: { grain: Grain } = $props()
  const uid = $props.id()
</script>

<div
  aria-hidden="true"
  data-grain={grain.kind}
  style:position="absolute"
  style:inset="0"
  style:pointer-events="none"
  style:mix-blend-mode={grainBlend(grain)}
  style:opacity={grain.amount}
>
  {@html trustedHtml(grainSvg(grain, `grain-${uid}`))}
</div>
