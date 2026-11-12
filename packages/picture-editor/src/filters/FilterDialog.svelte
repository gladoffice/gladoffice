<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A filter's dialog (docs/spec/picture-editor.md, More adjustments and filters): its fields
     (sliders with a number box, choices, check boxes) in the adjustments' frame with Preview,
     Reset, Cancel and OK. -->
<script lang="ts">
  import Buttons from '../adjust/Buttons.svelte'
  import type { AdjustSession } from '../adjust/registry'
  import type { DialogProps } from '../tools/context'
  import type { FilterDef, FilterValues } from './filter'

  let { ctx, close, def, session }: DialogProps & { def: FilterDef; session: AdjustSession } = $props()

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
  {#each def.fields as field (field.key)}
    {#if field.kind === 'range'}
      <label class="pe-filter-row"
        ><span>{ctx.t(field.key)}</span>
        <input
          type="range"
          min={field.min}
          max={field.max}
          step={field.step ?? 1}
          bind:value={values[field.key]}
          data-pe-filter-field={field.key}
        /><input
          type="number"
          class="pe-number"
          min={field.min}
          max={field.max}
          step={field.step ?? 1}
          bind:value={values[field.key]}
          aria-label={ctx.t(field.key)}
        /></label
      >
    {:else if field.kind === 'choice'}
      <label class="pe-filter-row"
        ><span>{ctx.t(field.key)}</span>
        <select bind:value={values[field.key]} data-pe-filter-field={field.key}>
          {#each field.options as option (option)}
            <option value={option}>{ctx.t(option)}</option>
          {/each}
        </select></label
      >
    {:else}
      <label><input type="checkbox" bind:checked={values[field.key]} data-pe-filter-field={field.key} /> {ctx.t(field.key)}</label>
    {/if}
  {/each}
</Buttons>

<style>
  .pe-filter-row span:first-child {
    flex: 1;
  }
  .pe-filter-row input[type='range'] {
    width: 140px;
  }
</style>
