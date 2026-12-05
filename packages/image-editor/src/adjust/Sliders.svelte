<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- An adjustment with sliders (its `AdjustmentDef.sliders`: Brightness/Contrast,
     Hue/Saturation, …) and a live preview (docs/spec/image-editor.md, Adjustments). The same
     dialog serves the Image menu and an adjustment layer: the session decides what OK does.
     It also shows a choice of part with that part's sliders (`parts`: an output channel or a
     colour range), colour pickers (`colors`) and on/off boxes (`toggles`). -->
<script lang="ts">
  import Buttons from './Buttons.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import type { AdjustDialogProps } from './registry'

  let { ctx, close, def, values: start, session }: AdjustDialogProps = $props()

  // svelte-ignore state_referenced_locally
  let values = $state(structuredClone(start) as Record<string, unknown>)
  // svelte-ignore state_referenced_locally
  let part = $state(def.parts?.options[0] ?? '')
  $effect(() => {
    void ctx.version
    void session.preview
    session.show($state.snapshot(values))
  })

  const numbers = (key: string) => values[key] as Record<string, number>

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
  reset={() => (values = def.defaults(ctx))}
  ok={() => (ok(), close())}
  cancel={() => (cancel(), close())}
>
  {#if def.parts}
    <label class="pe-adjust-slider"
      ><span>{ctx.t(def.parts.label)}</span>
      <select bind:value={part} data-pe-part>
        {#each def.parts.options as option (option)}<option value={option}>{ctx.t(option)}</option
          >{/each}
      </select></label
    >
    {#each def.parts.sliders as { key, min, max, unit } (key)}
      <SliderField
        class="pe-adjust-slider"
        label={ctx.t(key)}
        {min}
        {max}
        unit={unit ?? ''}
        bind:value={() => numbers(part)[key]!, (v) => (numbers(part)[key] = v)}
        fieldClass="pe-number"
        fieldAttrs={{ 'data-pe-slider': key }}
      />
    {/each}
  {/if}
  {#each def.colors ?? [] as { key, label } (key)}
    <label class="pe-adjust-slider"
      ><span>{ctx.t(label)}</span>
      <input
        type="color"
        bind:value={() => values[key] as string, (v) => (values[key] = v)}
        data-pe-color={key}
      /></label
    >
  {/each}
  {#each def.sliders ?? [] as { key, min, max, unit } (key)}
    <SliderField
      class="pe-adjust-slider"
      label={ctx.t(key)}
      {min}
      {max}
      unit={unit ?? ''}
      bind:value={() => values[key] as number, (v) => (values[key] = v)}
      fieldClass="pe-number"
      fieldAttrs={{ 'data-pe-slider': key }}
    />
  {/each}
  {#each def.toggles ?? [] as key (key)}
    <label
      ><input
        type="checkbox"
        bind:checked={() => values[key] as boolean, (v) => (values[key] = v)}
        data-pe-toggle={key}
      />
      {ctx.t(key)}</label
    >
  {/each}
</Buttons>

<style>
  .pe-adjust-slider span:first-child {
    flex: 1;
  }
  .pe-adjust-slider input[type='color'],
  .pe-adjust-slider select,
  label:has(> input[type='checkbox']) {
    cursor: pointer;
  }
</style>
