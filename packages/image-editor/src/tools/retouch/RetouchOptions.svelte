<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The retouch tools' options (docs/spec/image-editor.md, Retouch tools): Size; Opacity
     (clone stamp); Hardness, Aligned and Sample (clone stamp, healing brush); AI (spot healing). -->
<script lang="ts">
  import '../../late/words'
  import AiFillOption from '../ai-fill/AiFillOption.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import BrushSize from '../BrushSize.svelte'
  import type { ToolOptionsProps } from '../context'
  import type { RetouchHandler } from './clone-brush.svelte'

  let { ctx, handler }: ToolOptionsProps = $props()
  const uid = $props.id()
  const tool = $derived(handler as RetouchHandler)
</script>

<BrushSize brush={ctx.brush} label={ctx.t('size')} />
{#if tool.kind === 'spotHeal'}
  <AiFillOption lang={ctx.lang} disabled={ctx.busy} />
{/if}
{#if tool.kind === 'stamp'}
  <SliderField
    label={ctx.t('opacity')}
    min={1}
    max={100}
    unit="%"
    bind:value={ctx.brush.opacity}
    fieldClass="pe-number"
    fieldAttrs={{ 'data-pe-opacity': '' }}
  />
{/if}
{#if tool.state}
  <SliderField
    label={ctx.t('hardness')}
    min={0}
    max={100}
    unit="%"
    bind:value={ctx.brush.hardness}
    fieldClass="pe-number"
    fieldAttrs={{ 'data-pe-hardness': '' }}
  />
  <label><input type="checkbox" bind:checked={tool.state.aligned} /> {ctx.t('aligned')}</label>
  <!-- the choice is a boolean: the Select holds it as 0 or 1 -->
  <span class="pe-field">
    <span id="{uid}-sample">{ctx.t('sample')}</span>
    <Select
      bind:value={() => (tool.state!.sampleAll ? 1 : 0), (v) => (tool.state!.sampleAll = v === 1)}
      labelledby="{uid}-sample"
      options={[
        { value: 0, label: ctx.t('currentLayer') },
        { value: 1, label: ctx.t('allLayers') },
      ]}
    />
  </span>
{/if}
