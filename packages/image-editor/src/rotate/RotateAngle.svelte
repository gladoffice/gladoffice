<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Rotate by angle… (docs/spec/image-editor.md, Rotate and flip the image): one signed angle,
     a number field and a slider. From the Image menu, OK turns the whole image as one undo
     step; from the Move tool's options (`apply`), it turns the free transform's frame. Loaded
     when first chosen. -->
<script lang="ts">
  import DialogHeader from '../DialogHeader.svelte'
  import type { Key } from '../i18n'
  import type { DialogProps } from '../tools/context'
  import { rotateByAngle } from './angle'
  import { lateText, type LateKey } from '../late/strings.svelte'

  /** `apply`: what OK does with the angle instead of turning the whole image (the Move tool's frame) */
  let { ctx, close, apply }: DialogProps & { apply?: (degrees: number) => void } = $props()

  const MAX = 359.9
  const rt = (key: LateKey) => lateText(ctx.lang ?? 'en', key)
  let angle = $state(0)

  /** a number typed or slid (an empty or half-typed field changes nothing) */
  function typed(e: Event & { currentTarget: HTMLInputElement }) {
    const n = e.currentTarget.valueAsNumber
    if (Number.isFinite(n)) angle = Math.round(Math.min(MAX, Math.max(-MAX, n)) * 10) / 10
  }

  export function ok() {
    if (apply) apply(angle)
    // the step keeps the row's name in the language it was made in (not a main dictionary key)
    else rotateByAngle(ctx.doc, angle, rt('rotateAngle') as Key)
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
<div class="pe-rotate-angle" {onkeydown} data-pe-rotate-angle-dialog>
  <DialogHeader title={rt('rotateAngle')} close={ctx.t('close')} onclose={() => (cancel(), close())} />
  <label class="pe-rotate-angle-row"
    ><span>{rt('rotateAngleField')}</span>
    <input
      type="number"
      class="pe-number"
      min={-MAX}
      max={MAX}
      step="0.1"
      value={angle}
      oninput={typed}
      aria-describedby="pe-rotate-angle-hint"
      data-pe-rotate-angle-value
    /> °</label
  >
  <input
    type="range"
    min={-MAX}
    max={MAX}
    step="0.1"
    value={angle}
    oninput={typed}
    aria-label={rt('rotateAngleField')}
    data-pe-rotate-angle-slider
  />
  <p id="pe-rotate-angle-hint" class="pe-rotate-angle-hint">{rt('rotateAngleHint')}</p>
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={() => (cancel(), close())}>{ctx.t('cancel')}</button>
    <button type="button" class="gladoffice-dialog-primary" onclick={() => (ok(), close())} data-pe-rotate-angle-ok
      >{ctx.t('ok')}</button
    >
  </div>
</div>

<style>
  .pe-rotate-angle {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .pe-rotate-angle-row {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .pe-rotate-angle-row span {
    flex: 1;
    min-width: 72px;
  }
  .pe-rotate-angle input[type='range'] {
    cursor: pointer;
  }
  .pe-rotate-angle-hint {
    margin: 0;
    max-width: 220px;
    color: var(--text-muted);
    font-size: 12px;
  }
</style>
