<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Gradient map: the foreground-to-background gradient or two colours of its own, the
     gradient shown, and Reverse (docs/spec/image-editor.md, More adjustments). -->
<script lang="ts">
  import '../late/words'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import Buttons from './Buttons.svelte'
  import { rgbHex } from './maths'
  import type { AdjustDialogProps } from './registry'

  let { ctx, close, def, values: start, session }: AdjustDialogProps = $props()

  type V = {
    colors: 'foregroundToBackground' | 'twoColors'
    from: string
    to: string
    reverse: boolean
  }

  // svelte-ignore state_referenced_locally
  let values = $state({ ...start } as V)
  $effect(() => {
    void ctx.version
    void session.preview
    session.show($state.snapshot(values))
  })
  /** choosing the foreground-to-background gradient takes the editor's colours as they are now */
  function choose() {
    if (values.colors !== 'foregroundToBackground') return
    values.from = rgbHex(ctx.rgb('foreground'))
    values.to = rgbHex(ctx.rgb('background'))
  }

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
  <Select
    bind:value={values.colors}
    onchange={choose}
    options={[
      { value: 'foregroundToBackground', label: ctx.t('foregroundToBackground') },
      { value: 'twoColors', label: ctx.t('twoColors') },
    ]}
    aria-label={ctx.t('gradientColors')}
    data-pe-gradient-colors=""
  />
  <span class="pe-gradient-row">
    <ColorDropdown
      label={ctx.t('gradientColors')}
      value={values.from}
      disabled={values.colors !== 'twoColors'}
      onPick={(hex) => {
        if (hex) values.from = hex
      }}
      data-pe-gradient-from=""
    />
    <span
      class="pe-gradient-bar"
      style:background="linear-gradient(to right, {values.reverse ? values.to : values.from}, {values.reverse
        ? values.from
        : values.to})"
    ></span>
    <ColorDropdown
      label={ctx.t('gradientColors')}
      value={values.to}
      disabled={values.colors !== 'twoColors'}
      onPick={(hex) => {
        if (hex) values.to = hex
      }}
      data-pe-gradient-to=""
    />
  </span>
  <label
    ><input type="checkbox" bind:checked={values.reverse} data-pe-gradient-reverse />
    {ctx.t('reverse')}</label
  >
</Buttons>

<style>
  .pe-gradient-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .pe-gradient-bar {
    flex: 1;
    min-width: 160px;
    height: 16px;
    border: 1px solid var(--border);
  }
</style>
