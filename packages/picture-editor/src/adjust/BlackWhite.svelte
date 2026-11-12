<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Black and white: six colour sliders (−200 to 300 %) and Tint with its colour
     (docs/spec/picture-editor.md, More adjustments). -->
<script lang="ts">
  import type { Key } from '../i18n'
  import Buttons from './Buttons.svelte'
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
    <label class="pe-adjust-slider"
      ><span>{ctx.t(key)}</span>
      <input type="range" min="-200" max="300" bind:value={values[key]} data-pe-slider={key} /><span class="pe-num">{values[key]}</span></label
    >
  {/each}
  <span class="pe-tint">
    <label><input type="checkbox" bind:checked={values.tint} data-pe-tint /> {ctx.t('tint')}</label>
    <input type="color" bind:value={values.tintColor} disabled={!values.tint} aria-label={ctx.t('tint')} data-pe-tint-color />
  </span>
</Buttons>

<style>
  .pe-adjust-slider span:first-child {
    flex: 1;
  }
  .pe-adjust-slider input {
    width: 160px;
  }
  .pe-tint {
    display: flex;
    align-items: center;
    gap: 8px;
  }
</style>
