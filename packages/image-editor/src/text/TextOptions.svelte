<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The text pack's Text options (docs/spec/image-editor.md, Full image editor → Text):
     orientation, stroke and shadow; loaded when the Text tool is first chosen. -->
<script lang="ts">
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import type { ExtraOptionsProps } from '../tools/context'
  import { textDefaults, VERTICAL_CSS, type TextExtra } from './extra'

  let { ctx, text }: ExtraOptionsProps = $props()
  const uid = $props.id()
  // the settings stay in the editor's text box from one choice of the tool to the next
  $effect.pre(() => {
    for (const [key, value] of Object.entries(textDefaults))
      if (!(key in text.extra)) text.extra[key] = value
  })
  const extra = $derived(text.extra as unknown as TextExtra)

  function orient(vertical: boolean) {
    text.extra.vertical = vertical
    text.css = vertical ? VERTICAL_CSS : ''
  }
</script>

<span class="pe-field">
  <span id="{uid}-orientation">{ctx.t('textOrientation')}</span>
  <Select
    value={extra.vertical ? 'vertical' : 'horizontal'}
    labelledby="{uid}-orientation"
    options={[
      { value: 'horizontal', label: ctx.t('horizontal') },
      { value: 'vertical', label: ctx.t('vertical') },
    ]}
    onchange={(e) => orient(e.currentTarget.value === 'vertical')}
    data-pe-text-orientation=""
  />
</span>
<label
  >{ctx.t('stroke')}
  <input
    type="number"
    min="0"
    max="250"
    class="pe-number"
    bind:value={extra.strokeWidth}
    data-pe-text-stroke
  /></label
>
<span class="pe-text-color">
  <ColorDropdown
    label={ctx.t('strokeColor')}
    tip={ctx.t('strokeColor')}
    value={extra.strokeColor}
    onPick={(hex) => {
      if (hex) text.extra.strokeColor = hex
    }}
  />
</span>
<label
  ><input type="checkbox" bind:checked={extra.shadow} data-pe-text-shadow />
  {ctx.t('shadow')}</label
>
{#if extra.shadow}
  <label
    >{ctx.t('offsetX')}
    <input
      type="number"
      min="-1000"
      max="1000"
      class="pe-number"
      bind:value={extra.shadowX}
      data-pe-text-shadow-x
    /></label
  >
  <label
    >{ctx.t('offsetY')}
    <input
      type="number"
      min="-1000"
      max="1000"
      class="pe-number"
      bind:value={extra.shadowY}
    /></label
  >
  <label
    >{ctx.t('blur')}
    <input type="number" min="0" max="250" class="pe-number" bind:value={extra.shadowBlur} /></label
  >
  <span class="pe-text-color">
    <ColorDropdown
      label={ctx.t('shadowColor')}
      tip={ctx.t('shadowColor')}
      value={extra.shadowColor}
      onPick={(hex) => {
        if (hex) text.extra.shadowColor = hex
      }}
    />
  </span>
  <SliderField
    label={ctx.t('opacity')}
    min={0}
    max={100}
    bind:value={extra.shadowOpacity}
    fieldClass="pe-number"
    fieldAttrs={{ 'data-pe-text-shadow-opacity': '' }}
  />
{/if}

<style>
  .pe-text-color :global(.color-well) {
    width: 28px;
    border-color: var(--border);
    border-radius: var(--radius-6, 6px);
  }
</style>
