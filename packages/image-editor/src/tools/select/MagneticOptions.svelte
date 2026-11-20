<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The magnetic lasso's options: Width, Contrast and Frequency (docs/spec/image-editor.md). -->
<script lang="ts">
  import { lateText } from '../../late/strings.svelte'
  import type { ToolOptionsProps } from '../context'
  import type { MagneticHandler } from '../magnetic'

  let { ctx, handler }: ToolOptionsProps = $props()
  const o = $derived((handler as MagneticHandler).state)
</script>

<label>{ctx.t('width')} <input type="range" min="1" max="40" bind:value={o.width} /><span class="pe-num">{o.width}</span></label>
<label>{ctx.t('contrast')} <input type="range" min="1" max="100" bind:value={o.contrast} /><span class="pe-num">{o.contrast}</span></label>
<label>{ctx.t('frequency')} <input type="range" min="0" max="100" bind:value={o.frequency} /><span class="pe-num">{o.frequency}</span></label>
<span class="pe-hint">{lateText(ctx.lang ?? 'en', 'magneticHint')}</span>
