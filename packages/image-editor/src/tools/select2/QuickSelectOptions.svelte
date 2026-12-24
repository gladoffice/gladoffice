<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Quick selection's options: Size, Sample all layers and Select subject (docs/spec/image-editor.md). -->
<script lang="ts">
  import '../../late/words'
  import BrushSize from '../BrushSize.svelte'
  import type { ToolOptionsProps } from '../context'
  import type { QuickSelectHandler } from '../quick-select'
  import { selectSubject } from './subject'

  let { ctx, handler }: ToolOptionsProps = $props()
  const o = $derived((handler as QuickSelectHandler).state)
</script>

<BrushSize brush={ctx.brush} label={ctx.t('size')} />
<label
  ><input type="checkbox" bind:checked={o.allLayers} data-pe-sample-all />
  {ctx.t('sampleAllLayers')}</label
>
<button
  type="button"
  class="pe-text-button"
  disabled={ctx.busy}
  onclick={() => void ctx.enqueue(() => selectSubject(ctx))}
  data-pe-select-subject>{ctx.t('selectSubject')}</button
>
