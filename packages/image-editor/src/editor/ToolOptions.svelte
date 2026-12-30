<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import '../late/words'
  import { RotateCcw } from '../vendor/lucide/icons'
  import { FlipHorizontal2, FlipVertical2, RotateCw } from '../vendor/lucide/late-icons'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import AiFillOption from '../tools/ai-fill/AiFillOption.svelte'
  import { flipH, flipV, rotate } from '../transform'
  import { contentAwareFill } from './actions'
  import { removeBackground, transformBy } from './long-actions'
  import type { EditorState } from './state.svelte'
  import { cancelTransform, commitTransform, startTransform } from './transform'
  // the Move tool's Rotate by angle… and Transform buttons
  import { IS_MAC } from '@gladoffice/i18n'
  import { formatCombo } from '../keys'
  import { lateText } from '../late/strings.svelte'
  import { AngleIcon } from '../rotate/angle-icon'
  // the Move tool's Align buttons
  import {
    AlignCenterHorizontal,
    AlignCenterVertical,
    AlignEndHorizontal,
    AlignEndVertical,
    AlignStartHorizontal,
    AlignStartVertical,
    AlignHorizontalDistributeCenter,
    AlignVerticalDistributeCenter,
  } from '../vendor/lucide/late-icons'
  import { ALIGNS, alignLayer, canAlign, canDistribute, DISTRIBUTES, distribute } from './align'

  /**
   * the options of the editor's own tools other than the brush, the eraser and the smudge
   * (docs/spec/image-editor.md, Options bar), loaded when one is first chosen (Budgets);
   * `after`: the part the options bar draws after the tool's modes (Move: after Warp)
   */
  let { ed, after = false }: { ed: EditorState; after?: boolean } = $props()

  /** the key table's free transform keys (src/keys.ts), for the Transform button's tooltip */
  const TRANSFORM_KEYS = ['Mod+T', 'Mod+Alt+Shift+T']

  const ALIGN_ICONS = {
    left: AlignStartVertical,
    hCenter: AlignCenterVertical,
    right: AlignEndVertical,
    top: AlignStartHorizontal,
    vCenter: AlignCenterHorizontal,
    bottom: AlignEndHorizontal,
  }
  const DISTRIBUTE_ICONS = {
    horizontal: AlignHorizontalDistributeCenter,
    vertical: AlignVerticalDistributeCenter,
  }
  const hasGroup = $derived.by(() => {
    void ed.version
    return ed.doc.layers.some((l) => l.kind === 'group')
  })
  const alignKey = (how: string) => `align${how[0]!.toUpperCase()}${how.slice(1)}` as 'alignLeft'

  /** Rotate by angle…'s dialog, loaded on the click; OK turns the free transform's frame (started if need be) */
  async function rotateFrame() {
    const { default: dialog } = await import('../rotate/RotateAngle.svelte')
    ed.ctx.dialog(dialog, {
      apply: (degrees: number) => ed.interact(() => transformBy(ed, (q) => rotate(q, degrees))),
    })
  }
</script>

{#if after}
  {#if ed.tool === 'move'}
    <button
      type="button"
      class="pe-text-button"
      title={`${lateText(ed.code, 'transform')} (${TRANSFORM_KEYS.map((k) => formatCombo(k, IS_MAC, ed.code)).join(', ')})`}
      onclick={() => ed.interact(() => ed.moving || startTransform(ed))}
      disabled={ed.busy}
      data-pe-transform
      data-command="image.transform">{lateText(ed.code, 'transform')}</button
    >
    {#if ed.moving?.framed}
      <span class="pe-pending"
        ><button
          type="button"
          class="pe-text-button"
          onclick={() => ed.interact(() => cancelTransform(ed))}
          data-pe-cancel>{ed.t('cancel')}</button
        ><button
          type="button"
          class="pe-text-button pe-primary"
          onclick={() => ed.interact(() => commitTransform(ed))}
          data-pe-transform-apply>{ed.t('apply')}</button
        ></span
      >
      <span class="pe-hint" data-pe-transform-hint>{lateText(ed.code, 'transformHint')}</span>
    {/if}
  {/if}
{:else if ed.tool === 'text'}
  <!-- the Text tool's options (src/text/TextToolOptions.svelte) load with it -->
  {#await import('../text/TextToolOptions.svelte') then options}<options.default {ed} />{/await}
{:else if ed.tool === 'selectColor'}
  <SliderField
    label={ed.t('tolerance')}
    min={0}
    max={100}
    unit="%"
    bind:value={ed.tolerance}
    fieldClass="pe-number"
    fieldAttrs={{ 'data-pe-tolerance': '' }}
  />
  <label><input type="checkbox" bind:checked={ed.contiguous} /> {ed.t('contiguous')}</label>
  <span class="pe-hint">{ed.t('selectHint')}</span>
  <!-- the Image menu's Remove background…: the cut-out dialog loads on the click -->
  <button
    type="button"
    class="pe-text-button"
    onclick={() => removeBackground(ed)}
    disabled={ed.busy || !!ed.several}
    data-command="image.options.remove-background">{ed.t('removeBackground')}…</button
  >
{:else if ed.tool === 'move'}
  <button
    type="button"
    title={ed.t('flipH')}
    aria-label={ed.t('flipH')}
    onclick={() => ed.interact(() => transformBy(ed, flipH))}
    data-pe-flip-h><Icon icon={FlipHorizontal2} size={16} /></button
  >
  <button
    type="button"
    title={ed.t('flipV')}
    aria-label={ed.t('flipV')}
    onclick={() => ed.interact(() => transformBy(ed, flipV))}
    ><Icon icon={FlipVertical2} size={16} /></button
  >
  <button
    type="button"
    title={ed.t('rotateLeft')}
    aria-label={ed.t('rotateLeft')}
    onclick={() => ed.interact(() => transformBy(ed, (q) => rotate(q, -90)))}
    ><Icon icon={RotateCcw} size={16} /></button
  >
  <button
    type="button"
    title={ed.t('rotateRight')}
    aria-label={ed.t('rotateRight')}
    onclick={() => ed.interact(() => transformBy(ed, (q) => rotate(q, 90)))}
    ><Icon icon={RotateCw} size={16} /></button
  >
  <button
    type="button"
    title={`${lateText(ed.code, 'rotateAngle')}…`}
    aria-label={`${lateText(ed.code, 'rotateAngle')}…`}
    onclick={() => void rotateFrame()}
    disabled={ed.busy}
    data-pe-rotate-frame><Icon icon={AngleIcon} size={16} /></button
  >
  <!-- Align: the active layer to the selection, or to the canvas, or several to each other
       (Tools › Move, Align; Layer model › Several layers) -->
  <span class="pe-align" role="group" aria-label={lateText(ed.code, 'alignGroup')}>
    {#each ALIGNS as how (how)}
      <button
        type="button"
        title={lateText(ed.code, alignKey(how))}
        aria-label={lateText(ed.code, alignKey(how))}
        onclick={() => alignLayer(ed, how)}
        disabled={!canAlign(ed)}
        data-pe-align={how}
        data-command="image.align.{how}"><Icon icon={ALIGN_ICONS[how]} size={16} /></button
      >
    {/each}
    {#each DISTRIBUTES as [axis, name] (axis)}
      <button
        type="button"
        title={lateText(ed.code, name)}
        aria-label={lateText(ed.code, name)}
        onclick={() => distribute(ed, axis)}
        disabled={!canDistribute(ed)}
        data-pe-distribute={axis}
        data-command="image.distribute.{axis}"
        ><Icon icon={DISTRIBUTE_ICONS[axis]} size={16} /></button
      >
    {/each}
  </span>
  {#if hasGroup}
    <label
      ><input type="checkbox" bind:checked={ed.selectGroup} data-pe-auto-group />
      {lateText(ed.code, 'autoSelectGroup')}</label
    >
  {/if}
{:else if ed.tool === 'selectRect' || ed.tool === 'lasso'}
  <span class="pe-hint">{ed.t('selectHint')}</span>
{:else if ed.tool === 'patch'}
  <span class="pe-hint">{ed.t('patchSourceHint')}</span>
{:else if ed.tool === 'contentAwareFill'}
  <span class="pe-hint" data-pe-fill-hint>{lateText(ed.code, 'contentFillToolHint')}</span>
  <button
    type="button"
    class="pe-text-button"
    onclick={() => contentAwareFill(ed)}
    disabled={ed.busy || !ed.hasSelection}
    title={lateText(ed.code, ed.hasSelection ? 'contentAwareFillTip' : 'selectAreaFirst')}
    data-pe-fill>{ed.t('fillSelection')}</button
  >
  <AiFillOption lang={ed.code} disabled={ed.busy} />
{/if}

<style>
  /* the Align and Distribute buttons: one group, closer together than the bar's items */
  .pe-align {
    display: flex;
    align-items: center;
    gap: 4px;
  }
</style>
