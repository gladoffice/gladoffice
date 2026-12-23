<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Black and white: six colour sliders (−200 to 300 %) and Tint with its colour
     (docs/spec/image-editor.md, More adjustments). -->
<script lang="ts">
  import '../late/words'
  import type { Key } from '../i18n'
  import Buttons from './Buttons.svelte'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import type { AdjustDialogProps } from './registry'

  let { ctx, close, def, values: start, session }: AdjustDialogProps = $props()

  const COLORS: Key[] = ['reds', 'yellows', 'greens', 'cyans', 'blues', 'magentas']
  type V = Record<string, number> & { tint: boolean; tintColor: string }

  // svelte-ignore state_referenced_locally
  let values = $state({ ...start } as V)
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
  reset={() => (values = def.defaults(ctx) as V)}
  ok={() => (ok(), close())}
  cancel={() => (cancel(), close())}
>
  {#each COLORS as key (key)}
    <SliderField
      class="pe-adjust-slider"
      label={ctx.t(key)}
      min={-200}
      max={300}
      unit="%"
      bind:value={() => values[key] as number, (v) => ((values as Record<string, number>)[key] = v)}
      fieldClass="pe-number"
      fieldAttrs={{ 'data-pe-slider': key }}
    />
  {/each}
  <span class="pe-tint">
    <label><input type="checkbox" bind:checked={values.tint} data-pe-tint /> {ctx.t('tint')}</label>
    <ColorDropdown
      label={ctx.t('tint')}
      value={values.tintColor}
      disabled={!values.tint}
      onPick={(hex) => {
        if (hex) values.tintColor = hex
      }}
      data-pe-tint-color=""
    />
  </span>
</Buttons>

<style>
  .pe-tint {
    display: flex;
    align-items: center;
    gap: 8px;
  }
</style>
