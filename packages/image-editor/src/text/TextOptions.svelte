<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The text pack's Text options (docs/spec/image-editor.md, Full image editor → Text):
     orientation, stroke and shadow; loaded when the Text tool is first chosen. -->
<script lang="ts">
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import type { ExtraOptionsProps } from '../tools/context'
  import { textDefaults, VERTICAL_CSS, type TextExtra } from './extra'

  let { ctx, text }: ExtraOptionsProps = $props()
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

<label
  >{ctx.t('textOrientation')}
  <select
    value={extra.vertical ? 'vertical' : 'horizontal'}
    onchange={(e) => orient(e.currentTarget.value === 'vertical')}
    data-pe-text-orientation
  >
    <option value="horizontal">{ctx.t('horizontal')}</option>
    <option value="vertical">{ctx.t('vertical')}</option>
  </select></label
>
{#snippet px(
  key: 'strokeWidth' | 'shadowX' | 'shadowY' | 'shadowBlur',
  min: number,
  max: number,
  attrs: Record<string, string> = {},
)}
  <UnitField
    unit="px"
    {min}
    {max}
    value={extra[key]}
    oninput={(n) => (extra[key] = n)}
    onCommit={(n) => n !== null && (extra[key] = n)}
    class="pe-number"
    {attrs}
  />
{/snippet}

<label
  >{ctx.t('stroke')}
  {@render px('strokeWidth', 0, 250, { 'data-pe-text-stroke': '' })}</label
>
<input
  type="color"
  class="pe-text-color"
  title={ctx.t('strokeColor')}
  aria-label={ctx.t('strokeColor')}
  bind:value={extra.strokeColor}
/>
<label
  ><input type="checkbox" bind:checked={extra.shadow} data-pe-text-shadow />
  {ctx.t('shadow')}</label
>
{#if extra.shadow}
  <label
    >{ctx.t('offsetX')}
    {@render px('shadowX', -1000, 1000, { 'data-pe-text-shadow-x': '' })}</label
  >
  <label
    >{ctx.t('offsetY')}
    {@render px('shadowY', -1000, 1000)}</label
  >
  <label
    >{ctx.t('blur')}
    {@render px('shadowBlur', 0, 250)}</label
  >
  <input
    type="color"
    class="pe-text-color"
    title={ctx.t('shadowColor')}
    aria-label={ctx.t('shadowColor')}
    bind:value={extra.shadowColor}
  />
  <SliderField
    label={ctx.t('opacity')}
    min={0}
    max={100}
    unit="%"
    bind:value={extra.shadowOpacity}
    fieldClass="pe-number"
    fieldAttrs={{ 'data-pe-text-shadow-opacity': '' }}
  />
{/if}

<style>
  .pe-text-color {
    width: 28px;
    height: 24px;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-6, 6px);
    background: none;
    cursor: pointer;
  }
</style>
