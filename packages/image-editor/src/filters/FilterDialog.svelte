<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A filter's dialog (docs/spec/image-editor.md, More adjustments and filters): its fields
     (sliders with a number box, choices, check boxes) in the adjustments' frame with Preview,
     Reset, Cancel and OK. -->
<script lang="ts">
  import '../late/words'
  import Buttons from '../adjust/Buttons.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import type { AdjustSession } from '../adjust/registry'
  import type { DialogProps } from '../tools/context'
  import type { FilterDef, FilterValues } from './filter'
  import PlaceHandles from './PlaceHandles.svelte'

  let { ctx, close, def, session }: DialogProps & { def: FilterDef; session: AdjustSession } =
    $props()
  const uid = $props.id()

  // svelte-ignore state_referenced_locally
  let values = $state(def.defaults() as Record<string, never>)
  $effect(() => {
    void ctx.version
    void session.preview
    session.show($state.snapshot(values) as FilterValues)
  })

  export function ok() {
    session.ok($state.snapshot(values) as FilterValues)
  }
  export function cancel() {
    session.cancel()
  }
</script>

<Buttons
  {ctx}
  {session}
  title={def.name}
  reset={() => (values = def.defaults() as Record<string, never>)}
  ok={() => (ok(), close())}
  cancel={() => (cancel(), close())}
>
  {#if def.place && session.preview}<PlaceHandles {ctx} {def} bind:values />{/if}
  {#each def.fields as field (field.key)}
    {#if field.kind === 'range'}
      <SliderField
        class="pe-adjust-slider"
        label={ctx.t(field.key)}
        min={field.min}
        max={field.max}
        step={field.step ?? 1}
        unit={field.px ? 'px' : (field.unit ?? '')}
        bind:value={values[field.key]}
        fieldClass="pe-number"
        fieldAttrs={{ 'data-pe-filter-field': field.key }}
      />
    {:else if field.kind === 'choice'}
      <div class="pe-filter-row pe-field">
        <span id="{uid}-{field.key}">{ctx.t(field.key)}</span>
        <Select
          bind:value={values[field.key]}
          labelledby="{uid}-{field.key}"
          options={field.options.map((option) => ({ value: option, label: ctx.t(option) }))}
          data-pe-filter-field={field.key}
        />
      </div>
    {:else}
      <label
        ><input type="checkbox" bind:checked={values[field.key]} data-pe-filter-field={field.key} />
        {ctx.t(field.key)}</label
      >
    {/if}
  {/each}
</Buttons>

<style>
  .pe-filter-row span:first-child {
    flex: 1;
  }
</style>
