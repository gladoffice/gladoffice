<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Keyboard } from '../vendor/lucide/icons'
  import Icon from '../Icon.svelte'
  import { zoomAbout } from '../view'
  import { zoomBy } from './commands'
  import type { EditorState } from './state.svelte'

  /** the picture's size, the selection's, the zoom and the Layers sheet's button (docs/spec/image-editor.md, Status bar) */
  let { ed, layersId }: { ed: EditorState; layersId: string } = $props()
</script>

<div class="pe-status">
  <span>{ed.t('pictureSize', ed.size)}</span>
  {#if ed.selectionSize}<span data-pe-selection-size>{ed.t('selectionSize', ed.selectionSize)}</span>{/if}
  <span class="pe-spacer"></span>
  <button type="button" aria-label={ed.t('zoomOut')} title={`${ed.t('zoomOut')} (${ed.keyHint('zoomOut')})`} onclick={() => zoomBy(ed, -1)}>−</button>
  <button type="button" class="pe-num pe-zoom" title={`${ed.t('actualSize')} (${ed.keyHint('actualSize')})`} onclick={() => (ed.view = zoomAbout(ed.view, 1, ed.vw / 2, ed.vh / 2))} data-pe-zoom>{ed.zoomPercent}%</button>
  <button type="button" aria-label={ed.t('zoomIn')} title={`${ed.t('zoomIn')} (${ed.keyHint('zoomIn')})`} onclick={() => zoomBy(ed, 1)}>+</button>
  <button type="button" class="pe-text-button" title={`${ed.t('fit')} (${ed.keyHint('fit')})`} onclick={() => (ed.view = ed.fit(ed.doc.width, ed.doc.height, ed.vw, ed.vh))}>{ed.t('fit')}</button>
  <button type="button" aria-label={ed.t('shortcuts')} title={`${ed.t('shortcuts')} (?)`} onclick={() => (ed.shortcutsOpen = true)} data-pe-shortcuts><Icon icon={Keyboard} size={14} /></button>
  <button
    type="button"
    class="pe-text-button pe-layers-toggle"
    aria-pressed={ed.layersOpen}
    aria-controls={layersId}
    onclick={() => (ed.layersOpen = !ed.layersOpen)}
    data-pe-layers-toggle>{ed.t('layers')}</button
  >
</div>

<style>
  .pe-status {
    flex: none;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 12px;
    padding: 4px 12px;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
    font-size: 12px;
    color: var(--color-text-secondary);
  }
  .pe-spacer {
    flex: 1;
  }
  .pe-status .pe-layers-toggle {
    display: none;
  }
  /* on a phone the Layers column is a sheet over the canvas, opened from here */
  @media (max-width: 640px) {
    .pe-status .pe-layers-toggle {
      display: inline-flex;
    }
  }
</style>
