<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Image size… (docs/spec/image-editor.md, Full image editor → Formats): width and
     height in pixels, or a percent, with Keep proportions on; OK resizes every layer as one
     undo step. Loaded when the command is first chosen. -->
<script lang="ts">
  import '../late/words'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import { MAX_SIDE } from '../doc'
  import DialogHeader from '../DialogHeader.svelte'
  import type { DialogProps } from '../tools/context'
  import { lateText, type LateKey } from '../late/strings.svelte'
  import { imageSize, ofRatio, type Ratio, type Resample } from './resize'

  let { ctx, close }: DialogProps = $props()
  const uid = $props.id()
  const rt = (key: LateKey) => lateText(ctx.lang ?? 'en', key)
  // Resampling: nearest neighbour by default in Pixel art mode (docs/spec/image-editor.md, Pixel art)
  // svelte-ignore state_referenced_locally
  let resample = $state<Resample>(ctx.doc.pixelArt ? 'nearest' : 'smooth')

  // svelte-ignore state_referenced_locally
  const start = { width: ctx.doc.width, height: ctx.doc.height }
  let width = $state(start.width)
  let height = $state(start.height)
  let percent = $state(100)
  let keep = $state(true)
  /** with Keep proportions, the factor of the side last typed (the other is rounded from it) */
  let ratio: Ratio = [1, 1]

  const side = (n: number) => Math.min(MAX_SIDE, Math.max(1, Math.round(Number(n) || 1)))
  function setWidth(value: number) {
    width = side(value)
    ratio = [width, start.width]
    percent = Math.round((width / start.width) * 1000) / 10
    if (keep) height = side(ofRatio(start.height, ratio))
  }
  function setHeight(value: number) {
    height = side(value)
    ratio = [height, start.height]
    percent = Math.round((height / start.height) * 1000) / 10
    if (keep) width = side(ofRatio(start.width, ratio))
  }
  function setPercent(value: number) {
    percent = Math.max(0.1, Number(value) || 100)
    ratio = [percent, 100]
    width = side(ofRatio(start.width, ratio))
    height = side(ofRatio(start.height, ratio))
  }

  export function ok() {
    // the factor only with Keep proportions; imageSize checks that it gives both sides
    // the values at the click, applied in the command's own turn (Busy)
    const w = width
    const h = height
    const factor = keep ? ratio : undefined
    const way = resample
    void ctx.enqueue(() => imageSize(ctx.doc, w, h, factor, way))
  }
  export function cancel() {}

  function onkeydown(e: KeyboardEvent) {
    if (!(e.target as Element).closest('input') || (e.key !== 'Enter' && e.key !== 'Escape')) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Enter') ok()
    close()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="pe-size" {onkeydown} data-pe-image-size>
  <DialogHeader
    title={ctx.t('imageSize')}
    close={ctx.t('close')}
    onclose={() => (cancel(), close())}
  />
  <div class="pe-size-body">
    <label
      ><span>{ctx.t('width')}</span>
      <UnitField
        unit="px"
        class="pe-number"
        min={1}
        max={MAX_SIDE}
        value={width}
        oninput={setWidth}
        onCommit={(n) => n !== null && setWidth(n)}
        attrs={{ 'data-pe-size-width': '' }}
      /></label
    >
    <label
      ><span>{ctx.t('height')}</span>
      <UnitField
        unit="px"
        class="pe-number"
        min={1}
        max={MAX_SIDE}
        value={height}
        oninput={setHeight}
        onCommit={(n) => n !== null && setHeight(n)}
        attrs={{ 'data-pe-size-height': '' }}
      /></label
    >
    <label
      ><span>{ctx.t('percent')}</span>
      <UnitField
        unit="%"
        class="pe-number"
        min={0.1}
        step={0.1}
        decimals={1}
        value={percent}
        oninput={setPercent}
        onCommit={(n) => n !== null && setPercent(n)}
        attrs={{ 'data-pe-size-percent': '' }}
      /></label
    >
    <label
      ><input type="checkbox" bind:checked={keep} data-pe-size-keep />
      {ctx.t('keepProportions')}</label
    >
    <div class="pe-field">
      <span id="{uid}-resample">{rt('resampling')}</span>
      <Select
        bind:value={resample}
        labelledby="{uid}-resample"
        options={[
          { value: 'smooth', label: rt('resampleSmooth') },
          { value: 'nearest', label: rt('resampleNearest') },
        ]}
        data-pe-size-resample=""
      />
    </div>
  </div>
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={() => (cancel(), close())}>{ctx.t('cancel')}</button>
    <button
      type="button"
      class="gladoffice-dialog-primary"
      onclick={() => (ok(), close())}
      data-pe-size-ok>{ctx.t('ok')}</button
    >
  </div>
</div>

<style>
  .pe-size-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .pe-size :is(label, .pe-field) span {
    flex: 1;
    min-width: 72px;
    white-space: normal;
    overflow-wrap: anywhere;
  }
</style>
