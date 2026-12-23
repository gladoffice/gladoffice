<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Canvas size… (docs/spec/image-editor.md, Start card and canvas size): width, height and
     the anchor; OK cuts or extends the canvas about the anchor as one undo step. Loaded when
     the command is first chosen. -->
<script lang="ts">
  import '../late/words'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import { MAX_SIDE } from '../doc'
  import type { Key } from '../i18n'
  import DialogHeader from '../DialogHeader.svelte'
  import type { DialogProps } from '../tools/context'
  import { canvasSize, type Anchor } from './canvas'

  let { ctx, close }: DialogProps = $props()

  // svelte-ignore state_referenced_locally
  let width = $state(ctx.doc.width)
  // svelte-ignore state_referenced_locally
  let height = $state(ctx.doc.height)
  let anchor = $state<Anchor>(4)

  const ANCHORS: Key[] = [
    'anchorTopLeft',
    'anchorTop',
    'anchorTopRight',
    'anchorLeft',
    'anchorCentre',
    'anchorRight',
    'anchorBottomLeft',
    'anchorBottom',
    'anchorBottomRight',
  ]

  const side = (n: number) => Math.min(MAX_SIDE, Math.max(1, Math.round(n)))

  export function ok() {
    const w = width
    const h = height
    const at = anchor
    void ctx.enqueue(() => canvasSize(ctx.doc, w, h, at))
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
<div class="pe-size" {onkeydown} data-pe-canvas-size>
  <DialogHeader
    title={ctx.t('canvasSize')}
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
        oninput={(n) => (width = side(n))}
        onCommit={(n) => n !== null && (width = side(n))}
        attrs={{ 'data-pe-canvas-width': '' }}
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
        oninput={(n) => (height = side(n))}
        onCommit={(n) => n !== null && (height = side(n))}
        attrs={{ 'data-pe-canvas-height': '' }}
      /></label
    >
    <div class="pe-anchor-row">
      <span id="pe-anchor-label">{ctx.t('anchor')}</span>
      <div class="pe-anchor" role="radiogroup" aria-labelledby="pe-anchor-label">
        {#each ANCHORS as name, i (name)}
          <button
            type="button"
            role="radio"
            aria-checked={anchor === i}
            aria-label={ctx.t(name)}
            title={ctx.t(name)}
            onclick={() => (anchor = i as Anchor)}
            data-pe-anchor={i}
          ></button>
        {/each}
      </div>
    </div>
  </div>
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={() => (cancel(), close())}>{ctx.t('cancel')}</button>
    <button
      type="button"
      class="gladoffice-dialog-primary"
      onclick={() => (ok(), close())}
      data-pe-canvas-ok>{ctx.t('ok')}</button
    >
  </div>
</div>

<style>
  .pe-size-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .pe-size label span,
  .pe-anchor-row > span {
    flex: 1;
    min-width: 72px;
  }
  .pe-anchor-row {
    display: flex;
    align-items: flex-start;
  }
  .pe-anchor {
    display: grid;
    grid-template-columns: repeat(3, 28px);
    gap: 2px;
  }
  .pe-anchor button {
    width: 28px;
    height: 28px;
    min-width: 0;
    padding: 0;
    cursor: pointer;
    border: 1px solid var(--border);
    background: var(--surface);
  }
  .pe-anchor button[aria-checked='true'] {
    background: var(--accent);
    border-color: var(--accent);
  }
</style>
