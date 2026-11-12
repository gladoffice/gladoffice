<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Colour balance: the tone range (shadows, midtones, highlights), its three sliders, and
     Preserve luminosity (docs/spec/picture-editor.md, More adjustments). -->
<script lang="ts">
  import type { Key } from '../i18n'
  import Buttons from './Buttons.svelte'
  import type { AdjustDialogProps } from './registry'

  let { ctx, close, def, values: start, session }: AdjustDialogProps = $props()

  type Tone = 'shadows' | 'midtones' | 'highlights'
  type V = Record<Tone, number[]> & { preserveLuminosity: boolean }
  const TONES: Tone[] = ['shadows', 'midtones', 'highlights']
  const AXES: Key[] = ['cyanRed', 'magentaGreen', 'yellowBlue']

  // svelte-ignore state_referenced_locally
  let values = $state(structuredClone(start) as V)
  let tone = $state<Tone>('midtones')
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
  reset={() => (values = structuredClone(def.defaults(ctx)) as V)}
  ok={() => (ok(), close())}
  cancel={() => (cancel(), close())}
>
  <span class="pe-balance-tones">
    {#each TONES as t (t)}
      <label><input type="radio" name="pe-balance-tone" value={t} bind:group={tone} data-pe-balance-tone={t} /> {ctx.t(t)}</label>
    {/each}
  </span>
  {#each AXES as key, k (key)}
    <label class="pe-adjust-slider"
      ><span>{ctx.t(key)}</span>
      <input type="range" min="-100" max="100" bind:value={values[tone][k]} data-pe-slider={key} /><span class="pe-num"
        >{values[tone][k]}</span
      ></label
    >
  {/each}
  <label><input type="checkbox" bind:checked={values.preserveLuminosity} data-pe-preserve-luminosity /> {ctx.t('preserveLuminosity')}</label>
</Buttons>

<style>
  .pe-balance-tones {
    display: flex;
    gap: 12px;
  }
  .pe-adjust-slider span:first-child {
    flex: 1;
  }
  .pe-adjust-slider input {
    width: 160px;
  }
</style>
