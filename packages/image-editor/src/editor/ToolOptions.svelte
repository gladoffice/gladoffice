<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw } from '../vendor/lucide/icons'
  import Icon from '../Icon.svelte'
  import { flipH, flipV, rotate } from '../transform'
  import { contentAwareFill, removeBackground } from './actions'
  import type { EditorState } from './state.svelte'
  import { cancelTransform, commitTransform, transformBy } from './transform'

  /**
   * the options of the editor's own tools other than the brush, the eraser and the smudge
   * (docs/spec/image-editor.md, Options bar), loaded when one is first chosen (Budgets)
   */
  let { ed }: { ed: EditorState } = $props()
</script>

{#if ed.tool === 'text'}
  <label>{ed.t('font')}
    <select bind:value={ed.font}>
      {#each ed.fonts as family (family)}<option value={family}>{family}</option>{/each}
    </select></label
  >
  <label>{ed.t('fontSize')} <input type="number" min="4" max="1000" bind:value={ed.fontSize} class="pe-number" /></label>
  <label><input type="checkbox" bind:checked={ed.bold} /> {ed.t('bold')}</label>
  <span class="pe-hint">{ed.t('textHint')}</span>
{:else if ed.tool === 'selectColor'}
  <label>{ed.t('tolerance')} <input type="range" min="0" max="100" bind:value={ed.tolerance} data-pe-tolerance /><span class="pe-num">{ed.tolerance}</span></label>
  <label><input type="checkbox" bind:checked={ed.contiguous} /> {ed.t('contiguous')}</label>
  <span class="pe-hint">{ed.t('selectHint')}</span>
  <!-- the Image menu's Remove background…: the cut-out dialog loads on the click -->
  <button type="button" class="pe-text-button" onclick={() => removeBackground(ed)} disabled={ed.busy} data-command="image.options.remove-background"
    >{ed.t('removeBackground')}…</button
  >
{:else if ed.tool === 'move'}
  <button type="button" title={ed.t('flipH')} aria-label={ed.t('flipH')} onclick={() => transformBy(ed, flipH)} data-pe-flip-h><Icon icon={FlipHorizontal2} size={16} /></button>
  <button type="button" title={ed.t('flipV')} aria-label={ed.t('flipV')} onclick={() => transformBy(ed, flipV)}><Icon icon={FlipVertical2} size={16} /></button>
  <button type="button" title={ed.t('rotateLeft')} aria-label={ed.t('rotateLeft')} onclick={() => transformBy(ed, (q) => rotate(q, -90))}><Icon icon={RotateCcw} size={16} /></button>
  <button type="button" title={ed.t('rotateRight')} aria-label={ed.t('rotateRight')} onclick={() => transformBy(ed, (q) => rotate(q, 90))}><Icon icon={RotateCw} size={16} /></button>
  {#if ed.moving?.framed}
    <span class="pe-pending"
      ><button type="button" class="pe-text-button" onclick={() => cancelTransform(ed)} data-pe-cancel>{ed.t('cancel')}</button
      ><button type="button" class="pe-text-button pe-primary" onclick={() => commitTransform(ed)} data-pe-transform-apply>{ed.t('apply')}</button></span
    >
  {/if}
  <span class="pe-hint">{ed.t('transformHint')}</span>
{:else if ed.tool === 'selectRect' || ed.tool === 'lasso'}
  <span class="pe-hint">{ed.t('selectHint')}</span>
{:else if ed.tool === 'patch'}
  <span class="pe-hint">{ed.t('patchSourceHint')}</span>
{:else if ed.tool === 'contentAwareFill'}
  <button type="button" class="pe-text-button" onclick={() => contentAwareFill(ed)} disabled={ed.busy || !ed.hasSelection} data-pe-fill>{ed.t('fillSelection')}</button>
{/if}
