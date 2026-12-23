<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Warp Text (docs/spec/image-editor.md, Tools › Text: Warp Text): Photoshop's dialog, its
     styles, Horizontal or Vertical, Bend and the two Distortions. OK hands the warp (null:
     None) to the session, which previews it live as the filter dialogs do. Loaded when the Text options' Warp text button is first pressed. -->
<script lang="ts">
  import '../late/words'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import DialogHeader from '../DialogHeader.svelte'
  import { lateText, type LateKey } from '../late/strings.svelte'
  import type { DialogProps } from '../tools/context'
  import { WARP_STYLES, type TextWarp, type WarpStyle } from './warp'
  import type { WarpPreview } from './warp-preview.svelte'

  let {
    ctx,
    close,
    start,
    session,
  }: DialogProps & { start: TextWarp | null; session: WarpPreview } = $props()
  const uid = $props.id()
  const rt = (key: LateKey) => lateText(ctx.lang ?? 'en', key)
  const name = (s: WarpStyle) => rt(`warp${s[0]!.toUpperCase()}${s.slice(1)}` as LateKey)

  // svelte-ignore state_referenced_locally
  let style = $state<WarpStyle | 'none'>(start?.style ?? 'none')
  // svelte-ignore state_referenced_locally
  let vertical = $state(start?.vertical === true)
  // Photoshop's defaults: Bend 50 %, no distortion
  // svelte-ignore state_referenced_locally
  let bend = $state(start?.bend ?? 50)
  // svelte-ignore state_referenced_locally
  let h = $state(start?.h ?? 0)
  // svelte-ignore state_referenced_locally
  let v = $state(start?.v ?? 0)

  const warp = (): TextWarp | null =>
    style === 'none' ? null : { style, bend, h, v, ...(vertical ? { vertical } : {}) }
  // svelte-ignore state_referenced_locally
  let preview = $state(session.preview)
  $effect(() => {
    session.preview = preview
    session.show(warp())
  })
  function reset() {
    style = 'none'
    vertical = false
    bend = 50
    h = 0
    v = 0
  }

  export function ok() {
    void session.ok(warp())
  }
  export function cancel() {
    session.cancel()
  }

  function onkeydown(e: KeyboardEvent) {
    if (!(e.target as Element).closest('input') || (e.key !== 'Enter' && e.key !== 'Escape')) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Enter') ok()
    close()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="pe-warp-text" {onkeydown} data-pe-warp-text-dialog>
  <DialogHeader title={rt('warpText')} close={ctx.t('close')} onclose={() => (cancel(), close())} />
  <span class="pe-field">
    <span id="{uid}-style">{rt('warpStyle')}</span>
    <Select
      bind:value={style}
      labelledby="{uid}-style"
      options={[
        { value: 'none', label: rt('warpNone') },
        ...WARP_STYLES.map((s) => ({ value: s, label: name(s) })),
      ]}
      data-pe-warp-style=""
    />
  </span>
  {#if style !== 'none'}
    <span class="pe-field">
      <span id="{uid}-direction">{ctx.t('textOrientation')}</span>
      <Select
        bind:value={
          () => (vertical ? 'vertical' : 'horizontal'), (d) => (vertical = d === 'vertical')
        }
        labelledby="{uid}-direction"
        options={[
          { value: 'horizontal', label: ctx.t('horizontal') },
          { value: 'vertical', label: ctx.t('vertical') },
        ]}
        data-pe-warp-direction=""
      />
    </span>
    <SliderField
      class="pe-adjust-slider"
      label={rt('warpBend')}
      min={-100}
      max={100}
      unit="%"
      bind:value={bend}
      fieldClass="pe-number"
      fieldAttrs={{ 'data-pe-warp-bend': '' }}
    />
    <SliderField
      class="pe-adjust-slider"
      label={rt('warpDistortH')}
      min={-100}
      max={100}
      unit="%"
      bind:value={h}
      fieldClass="pe-number"
    />
    <SliderField
      class="pe-adjust-slider"
      label={rt('warpDistortV')}
      min={-100}
      max={100}
      unit="%"
      bind:value={v}
      fieldClass="pe-number"
    />
  {/if}
  <div class="gladoffice-dialog-actions pe-warp-actions">
    <label
      ><input type="checkbox" bind:checked={preview} data-pe-warp-preview />
      {ctx.t('preview')}</label
    >
    <button type="button" onclick={reset}>{ctx.t('reset')}</button>
    <button type="button" onclick={() => (cancel(), close())}>{ctx.t('cancel')}</button>
    <button
      type="button"
      class="gladoffice-dialog-primary"
      onclick={() => (ok(), close())}
      data-pe-warp-ok>{ctx.t('ok')}</button
    >
  </div>
</div>

<style>
  .pe-warp-text {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  /* Preview stays at the start of the actions' row, as in the adjustment dialogs */
  .pe-warp-actions {
    align-items: center;
  }
  .pe-warp-actions label {
    margin-inline-end: auto;
  }
</style>
