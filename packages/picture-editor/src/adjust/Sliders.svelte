<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Brightness/Contrast and Hue/Saturation: sliders with a live preview on the canvas
     (docs/spec/picture-editor.md, Adjustments). -->
<script lang="ts">
  import type { Key } from '../i18n'
  import type { DialogProps } from '../tools/context'
  import Buttons from './Buttons.svelte'
  import { brightnessContrast, hueSaturation, tables, type Render } from './maths'
  import { Session } from './session.svelte'

  type Kind = 'brightnessContrast' | 'hueSaturation'
  let { ctx, close, kind }: DialogProps & { kind: Kind } = $props()

  const SLIDERS: Record<Kind, [Key, number][]> = {
    brightnessContrast: [
      ['brightness', 100],
      ['contrast', 100],
    ],
    hueSaturation: [
      ['hue', 180],
      ['saturation', 100],
      ['lightness', 100],
    ],
  }
  // svelte-ignore state_referenced_locally
  const sliders = SLIDERS[kind]
  // svelte-ignore state_referenced_locally
  const session = new Session(ctx, kind)
  let values = $state(sliders.map(() => 0))
  const render: Render = $derived.by(() => {
    const [a = 0, b = 0, c = 0] = values
    return kind === 'brightnessContrast' ? tables(brightnessContrast(a, b)) : (src, dst) => hueSaturation(src, dst, a, b, c)
  })
  $effect(() => {
    void ctx.version
    session.show(session.preview ? render : null)
  })

  export function ok() {
    session.ok(render)
  }
  export function cancel() {
    session.cancel()
  }
</script>

<Buttons
  {ctx}
  {session}
  title={kind}
  reset={() => (values = sliders.map(() => 0))}
  ok={() => (ok(), close())}
  cancel={() => (cancel(), close())}
>
  {#each sliders as [key, range], i (key)}
    <label class="pe-adjust-slider"
      ><span>{ctx.t(key)}</span>
      <input type="range" min={-range} max={range} bind:value={values[i]} data-pe-slider={key} /><span class="pe-num">{values[i]}</span></label
    >
  {/each}
</Buttons>

<style>
  .pe-adjust-slider span:first-child {
    flex: 1;
  }
  .pe-adjust-slider input {
    width: 160px;
  }
</style>
