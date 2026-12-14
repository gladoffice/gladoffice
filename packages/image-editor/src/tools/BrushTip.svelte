<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The brush tip and taper of Brush, Eraser and Smudge in the options bar (docs/spec/
     image-editor.md, Tools › Brush tip and taper): Tip, Roundness, Angle, Follow stroke,
     Taper start and Taper end. Loaded after the editor's first paint, its words late. -->
<script lang="ts">
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import { lateText } from '../late/strings.svelte'
  import type { TipShape } from '../paint'

  interface BrushTip {
    tip: TipShape
    roundness: number
    angle: number
    angleFollowsStroke: boolean
    taperStart: number
    taperEnd: number
  }
  let { brush, lang }: { brush: BrushTip; lang: string } = $props()
  const uid = $props.id()
  const t = (key: Parameters<typeof lateText>[1]) => lateText(lang, key)
</script>

<span class="pe-field">
  <span id="{uid}-tip">{t('brushTip')}</span>
  <Select
    bind:value={brush.tip}
    labelledby="{uid}-tip"
    options={[
      { value: 'round', label: t('tipRound') },
      { value: 'flat', label: t('tipFlat') },
      { value: 'bristle', label: t('tipBristle') },
    ]}
    data-pe-tip=""
  />
</span>
<SliderField
  label={t('tipRoundness')}
  min={1}
  max={100}
  unit="%"
  bind:value={brush.roundness}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-roundness': '' }}
/>
<SliderField
  label={t('tipAngle')}
  min={-180}
  max={180}
  unit="°"
  bind:value={brush.angle}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-angle': '' }}
/>
<label
  ><input type="checkbox" bind:checked={brush.angleFollowsStroke} data-pe-follow-stroke />
  {t('tipFollowStroke')}</label
>
<SliderField
  label={t('taperStart')}
  min={0}
  max={1000}
  unit="px"
  bind:value={brush.taperStart}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-taper-start': '' }}
/>
<SliderField
  label={t('taperEnd')}
  min={0}
  max={1000}
  unit="px"
  bind:value={brush.taperEnd}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-taper-end': '' }}
/>
