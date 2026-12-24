<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Crop's options: Aspect (with Custom's two numbers and the swap button), Straighten, Delete cropped pixels, Cancel and Apply. -->
<script lang="ts">
  import '../../late/words'
  import { untrack } from 'svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ArrowLeftRight } from '../../vendor/lucide/icons'
  import type { ToolOptionsProps } from '../context'
  import { ASPECTS, type Aspect, type CropHandler } from '../crop.svelte'

  let { ctx, handler }: ToolOptionsProps = $props()
  const uid = $props.id()
  const tool = $derived(handler as CropHandler)
  const s = $derived(tool.state)
  // the frame follows the picture's size through undo and redo
  $effect(() => {
    void ctx.version
    untrack(() => tool.sync())
  })
  const names = { free: 'aspectFree', original: 'aspectOriginal', custom: 'aspectCustom' } as const
  const label = (a: Aspect) => (a in names ? ctx.t(names[a as keyof typeof names]) : a)
  const value = (e: Event) => Number((e.currentTarget as HTMLInputElement).value)
</script>

<span class="pe-field">
  <span id="{uid}-aspect">{ctx.t('aspect')}</span>
  <Select
    value={s.aspect}
    labelledby="{uid}-aspect"
    options={ASPECTS.map((a) => ({ value: a, label: label(a) }))}
    onchange={(e) => tool.setAspect(e.currentTarget.value as Aspect)}
    data-pe-crop-aspect=""
  />
</span>
{#if s.aspect === 'custom'}
  <input
    type="number"
    class="pe-number"
    min="1"
    value={s.customWidth}
    aria-label={ctx.t('width')}
    oninput={(e) => tool.setCustom(value(e), s.customHeight)}
  />
  <span>:</span>
  <input
    type="number"
    class="pe-number"
    min="1"
    value={s.customHeight}
    aria-label={ctx.t('height')}
    oninput={(e) => tool.setCustom(s.customWidth, value(e))}
  />
{/if}
<button
  type="button"
  title={ctx.t('swapSides')}
  aria-label={ctx.t('swapSides')}
  onclick={() => tool.swap()}><Icon icon={ArrowLeftRight} size={16} /></button
>
<SliderField
  label={ctx.t('straighten')}
  min={-45}
  max={45}
  step={0.1}
  unit="°"
  value={s.angle}
  oninput={(angle) => tool.setAngle(angle)}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-straighten': '' }}
/>
<label
  ><input type="checkbox" bind:checked={s.deleteCropped} data-pe-crop-delete />
  {ctx.t('deleteCropped')}</label
>
<span class="pe-pending"
  ><button
    type="button"
    class="pe-text-button"
    data-pe-cancel
    disabled={!s.changed && !s.touched}
    onclick={() => tool.cancel?.() && ctx.draw()}>{ctx.t('cancel')}</button
  ><button
    type="button"
    class="pe-text-button pe-primary"
    disabled={!s.changed}
    onclick={() => ctx.enqueue(() => tool.commit?.(), { finish: false })}
    data-pe-crop-apply>{ctx.t('apply')}</button
  ></span
>
