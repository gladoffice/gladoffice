<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Threshold: the level over the histogram of the greys, a slider under it
     (docs/spec/image-editor.md, More adjustments). -->
<script lang="ts">
  import '../late/words'
  import Buttons from './Buttons.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import Histogram from './Histogram.svelte'
  import { luma } from './maths'
  import type { AdjustDialogProps } from './registry'

  let { ctx, close, def, values: start, session }: AdjustDialogProps = $props()

  // the histogram of the greys the level splits: the layer, or what is under an adjustment layer
  const bins = new Uint32Array(256)
  // svelte-ignore state_referenced_locally
  const source = (ctx.doc.layer.pixels.width ? ctx.doc.layer.pixels : ctx.snapshot()).data
  for (let i = 0; i < source.length; i += 4)
    if (source[i + 3]) bins[Math.round(luma(source[i]!, source[i + 1]!, source[i + 2]!))]!++

  // svelte-ignore state_referenced_locally
  let values = $state({ ...start } as { level: number })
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
</script>

<Buttons
  {ctx}
  {session}
  title={def.name}
  reset={() => (values = def.defaults(ctx) as { level: number })}
  ok={() => (ok(), close())}
  cancel={() => (cancel(), close())}
>
  <Histogram {bins} marks={[values.level]} />
  <SliderField
    class="pe-adjust-slider"
    label={ctx.t('level')}
    min={1}
    max={255}
    bind:value={values.level}
    fieldClass="pe-number"
    fieldAttrs={{ 'data-pe-slider': 'level' }}
  />
</Buttons>
