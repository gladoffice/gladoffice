<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Quick selection's options: Size, Sample all layers and Select subject (docs/spec/picture-editor.md). -->
<script lang="ts">
  import type { ToolOptionsProps } from '../context'
  import type { QuickSelectHandler } from '../quick-select'
  import { selectSubject } from './subject'

  let { ctx, handler }: ToolOptionsProps = $props()
  const o = $derived((handler as QuickSelectHandler).state)
</script>

<label>{ctx.t('size')} <input type="range" min="1" max="300" bind:value={ctx.brush.size} /><span class="pe-num">{ctx.brush.size}</span></label>
<label><input type="checkbox" bind:checked={o.allLayers} data-pe-sample-all /> {ctx.t('sampleAllLayers')}</label>
<button type="button" class="pe-text-button" disabled={ctx.busy} onclick={() => void selectSubject(ctx)} data-pe-select-subject>{ctx.t('selectSubject')}</button>
