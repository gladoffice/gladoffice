<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Layer style dialog (docs/spec/image-editor.md, Layer styles): drop shadow, stroke,
     outer glow and colour overlay, each a checkbox with its fields, previewed on the canvas;
     OK is one undo step. -->
<script lang="ts">
  import '../late/words'
  import Buttons from '../adjust/Buttons.svelte'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import type { AdjustSession } from '../adjust/registry'
  import type { Key } from '../i18n'
  import type { DialogProps } from '../tools/context'
  import { valuesOf, type StyleValues } from './style-dialog.svelte'
  import type { EffectName } from './style'

  let {
    ctx,
    close,
    values: start,
    session,
  }: DialogProps & { values: StyleValues; session: AdjustSession } = $props()
  const uid = $props.id()

  // svelte-ignore state_referenced_locally
  let values = $state(structuredClone(start))
  $effect(() => {
    void ctx.version
    void session.preview
    session.show($state.snapshot(values))
  })

  export function ok() {
    session.ok($state.snapshot(values))
  }
  export function cancel() {
    session.cancel()
  }

  type Slider = { key: string; label: Key; min: number; max: number; unit: '%' | '°' | 'px' }
  const OPACITY: Slider = { key: 'opacity', label: 'opacity', min: 0, max: 100, unit: '%' }
  const SECTIONS: { name: EffectName; title: Key; sliders: Slider[] }[] = [
    {
      name: 'dropShadow',
      title: 'dropShadow',
      sliders: [
        OPACITY,
        { key: 'angle', label: 'angle', min: -180, max: 180, unit: '°' },
        { key: 'distance', label: 'distance', min: 0, max: 200, unit: 'px' },
        { key: 'size', label: 'size', min: 0, max: 100, unit: 'px' },
      ],
    },
    {
      name: 'stroke',
      title: 'stroke',
      sliders: [{ key: 'size', label: 'size', min: 1, max: 50, unit: 'px' }, OPACITY],
    },
    {
      name: 'outerGlow',
      title: 'outerGlow',
      sliders: [OPACITY, { key: 'size', label: 'size', min: 1, max: 100, unit: 'px' }],
    },
    { name: 'colorOverlay', title: 'colorOverlay', sliders: [OPACITY] },
  ]
  const fields = (name: EffectName) =>
    values[name] as unknown as Record<string, number | string | boolean>
</script>

<Buttons
  {ctx}
  {session}
  title="layerStyle"
  reset={() => (values = valuesOf(undefined))}
  ok={() => (ok(), close())}
  cancel={() => (cancel(), close())}
>
  {#each SECTIONS as section (section.name)}
    <fieldset class="pe-style-effect" data-pe-style={section.name}>
      <legend
        ><label
          ><input
            type="checkbox"
            bind:checked={values[section.name].on}
            data-pe-style-on={section.name}
          />
          {ctx.t(section.title)}</label
        ></legend
      >
      {#if values[section.name].on}
        <div class="pe-adjust-slider">
          <span>{ctx.t('effectColor')}</span>
          <ColorDropdown
            label={ctx.t('effectColor')}
            value={values[section.name].color}
            onPick={(hex) => {
              if (hex) values[section.name].color = hex
            }}
            data-pe-style-color={section.name}
          />
        </div>
        {#if section.name === 'stroke'}
          <div class="pe-adjust-slider pe-field">
            <span id="{uid}-position">{ctx.t('strokePosition')}</span>
            <Select
              bind:value={values.stroke.position}
              labelledby="{uid}-position"
              options={[
                { value: 'outside', label: ctx.t('strokeOutside') },
                { value: 'inside', label: ctx.t('strokeInside') },
                { value: 'center', label: ctx.t('strokeCenter') },
              ]}
              data-pe-style-position=""
            />
          </div>
        {/if}
        {#each section.sliders as { key, label, min, max, unit } (key)}
          <SliderField
            class="pe-adjust-slider"
            label={ctx.t(label)}
            {min}
            {max}
            {unit}
            bind:value={
              () => fields(section.name)[key] as number, (v) => (fields(section.name)[key] = v)
            }
            fieldClass="pe-number"
            fieldAttrs={{ 'data-pe-style-slider': `${section.name}.${key}` }}
          />
        {/each}
      {/if}
    </fieldset>
  {/each}
</Buttons>

<style>
  .pe-style-effect {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 0;
    padding: 4px 8px 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
  }
  .pe-style-effect legend label {
    cursor: pointer;
  }
  .pe-adjust-slider span:first-child {
    flex: 1;
  }
</style>
