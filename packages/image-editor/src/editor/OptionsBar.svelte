<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { IS_MAC } from '@gladoffice/i18n'
  import { FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw } from '../vendor/lucide/icons'
  import Icon from '../Icon.svelte'
  import BrushSize from '../tools/BrushSize.svelte'
  import { formatCombo } from '../keys'
  import { flipH, flipV, rotate } from '../transform'
  import { contentAwareFill } from './actions'
  import { startMode } from './commands'
  import type { EditorState } from './state.svelte'
  import { cancelTransform, commitTransform, transformBy } from './transform'

  /** the active tool's options in one row (docs/spec/image-editor.md, Options bar) */
  let { ed }: { ed: EditorState } = $props()
</script>

<div class="pe-options" role="toolbar" aria-label={ed.t(ed.activeDef.name)} data-pe-options>
  {#if ed.handler?.options}
    {@const Options = ed.handler.options}
    <Options ctx={ed.ctx} handler={ed.handler} />
  {:else if ed.tool === 'brush' || ed.tool === 'eraser' || ed.tool === 'smudge'}
    <BrushSize brush={ed.brush} label={ed.t('size')} />
    {#if ed.tool !== 'smudge'}
      <label>{ed.t('opacity')} <input type="range" min="1" max="100" bind:value={ed.brush.opacity} data-pe-opacity /><span class="pe-num">{ed.brush.opacity}</span></label>
      <label>{ed.t('hardness')} <input type="range" min="0" max="100" bind:value={ed.brush.hardness} data-pe-hardness /><span class="pe-num">{ed.brush.hardness}</span></label>
    {/if}
    <label>{ed.t('smoothing')} <input type="range" min="0" max="90" bind:value={ed.brush.smoothing} /><span class="pe-num">{ed.brush.smoothing}</span></label>
    {#if ed.tool === 'smudge'}
      <label>{ed.t('strength')} <input type="range" min="1" max="100" bind:value={ed.brush.strength} /><span class="pe-num">{ed.brush.strength}</span></label>
    {/if}
  {:else if ed.tool === 'text'}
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
  {#if !ed.mode}
    {#each ed.extraOptions as def (def)}
      {@const Extra = def.tool === ed.tool ? ed.extras.get(def) : undefined}
      {#if Extra}<Extra ctx={ed.ctx} handler={ed.handler} text={ed.textBox} />{/if}
    {/each}
    {#each ed.modes as def (def.id)}
      {#if def.tool === ed.tool}
        {@const keys = def.shortcut?.[0] ? ` (${formatCombo(def.shortcut[0], IS_MAC)})` : ''}
        <button type="button" class="pe-text-button" title={`${ed.t(def.name)}${keys}`} onclick={() => void startMode(ed, def)} data-pe-mode={def.id}>{ed.t(def.name)}</button>
      {/if}
    {/each}
  {/if}
</div>

<style>
  /* the options bar: one row of a fixed height whatever the tool; it scrolls sideways when narrow */
  .pe-options {
    flex: none;
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 12px;
    height: 40px;
    padding: 0 12px;
    overflow-x: auto;
    overflow-y: hidden;
    white-space: nowrap;
    scrollbar-width: thin;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  /* on a narrow window the bar scrolls sideways: a pending Cancel and Apply stick to its end
     edge until it is applied */
  .pe-options :global(.pe-pending) {
    position: sticky;
    inset-inline-end: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 4px;
    background: var(--surface-subtle);
  }
  .pe-options > :global(*) {
    flex: none;
  }
  @media (pointer: coarse) {
    .pe-options {
      height: 56px;
    }
  }
</style>
