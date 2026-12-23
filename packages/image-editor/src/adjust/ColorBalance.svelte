<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Colour balance: the tone range (shadows, midtones, highlights), its three sliders, and
     Preserve luminosity (docs/spec/image-editor.md, More adjustments). -->
<script lang="ts">
  import '../late/words'
  import type { Key } from '../i18n'
  import Buttons from './Buttons.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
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
      <label
        ><input
          type="radio"
          name="pe-balance-tone"
          value={t}
          bind:group={tone}
          data-pe-balance-tone={t}
        />
        {ctx.t(t)}</label
      >
    {/each}
  </span>
  {#each AXES as key, k (key)}
    <SliderField
      class="pe-adjust-slider"
      label={ctx.t(key)}
      min={-100}
      max={100}
      bind:value={() => values[tone][k]!, (v) => (values[tone][k] = v)}
      fieldClass="pe-number"
      fieldAttrs={{ 'data-pe-slider': key }}
    />
  {/each}
  <label
    ><input type="checkbox" bind:checked={values.preserveLuminosity} data-pe-preserve-luminosity />
    {ctx.t('preserveLuminosity')}</label
  >
</Buttons>

<style>
  .pe-balance-tones {
    display: flex;
    gap: 12px;
  }
</style>
