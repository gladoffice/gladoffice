<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- An adjustment with sliders (its `AdjustmentDef.sliders`: Brightness/Contrast,
     Hue/Saturation, …) and a live preview (docs/spec/picture-editor.md, Adjustments). The same
     dialog serves the Image menu and an adjustment layer: the session decides what OK does. -->
<script lang="ts">
  import Buttons from './Buttons.svelte'
  import type { AdjustDialogProps } from './registry'

  let { ctx, close, def, values: start, session }: AdjustDialogProps = $props()

  // svelte-ignore state_referenced_locally
  let values = $state({ ...start } as Record<string, number>)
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
  reset={() => (values = def.defaults(ctx) as Record<string, number>)}
  ok={() => (ok(), close())}
  cancel={() => (cancel(), close())}
>
  {#each def.sliders ?? [] as { key, min, max } (key)}
    <label class="pe-adjust-slider"
      ><span>{ctx.t(key)}</span>
      <input type="range" {min} {max} bind:value={values[key]} data-pe-slider={key} /><span class="pe-num">{values[key]}</span></label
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
