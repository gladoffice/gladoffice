<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The retouch tools' options (docs/spec/image-editor.md, Retouch tools): Size; Opacity
     (clone stamp); Hardness, Aligned and Sample (clone stamp, healing brush); AI (spot healing). -->
<script lang="ts">
  import AiFillOption from '../ai-fill/AiFillOption.svelte'
  import BrushSize from '../BrushSize.svelte'
  import type { ToolOptionsProps } from '../context'
  import type { RetouchHandler } from './clone-brush.svelte'

  let { ctx, handler }: ToolOptionsProps = $props()
  const tool = $derived(handler as RetouchHandler)
</script>

<BrushSize brush={ctx.brush} label={ctx.t('size')} />
{#if tool.kind === 'spotHeal'}
  <AiFillOption lang={ctx.lang} disabled={ctx.busy} />
{/if}
{#if tool.kind === 'stamp'}
  <label>{ctx.t('opacity')} <input type="range" min="1" max="100" bind:value={ctx.brush.opacity} /><span class="pe-num">{ctx.brush.opacity}</span></label>
{/if}
{#if tool.state}
  <label>{ctx.t('hardness')} <input type="range" min="0" max="100" bind:value={ctx.brush.hardness} /><span class="pe-num">{ctx.brush.hardness}</span></label>
  <label><input type="checkbox" bind:checked={tool.state.aligned} /> {ctx.t('aligned')}</label>
  <label
    >{ctx.t('sample')}
    <select bind:value={tool.state.sampleAll}>
      <option value={false}>{ctx.t('currentLayer')}</option>
      <option value={true}>{ctx.t('allLayers')}</option>
    </select></label
  >
{/if}
