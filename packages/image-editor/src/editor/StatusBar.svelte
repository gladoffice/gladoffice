<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Keyboard } from '../vendor/lucide/icons'
  import Icon from '../Icon.svelte'
  import type { EditorState } from './state.svelte'

  /** the picture's size, the selection's, the zoom group and the Layers sheet's button (docs/spec/image-editor.md, Status bar) */
  let { ed, layersId }: { ed: EditorState; layersId: string } = $props()

  /** the zoom group (and the zoom keys) load after the editor's first open (Budgets) */
  const zoomBar = import('./ZoomBar.svelte')
</script>

<div class="pe-status">
  <span>{ed.t('pictureSize', ed.size)}</span>
  {#if ed.selectionSize}<span data-pe-selection-size>{ed.t('selectionSize', ed.selectionSize)}</span>{/if}
  <span class="pe-spacer"></span>
  <!-- right before Zoom out, as Present in the design editor -->
  <button type="button" aria-label={ed.t('shortcuts')} title={`${ed.t('shortcuts')} (?)`} onclick={() => (ed.shortcutsOpen = true)} data-pe-shortcuts><Icon icon={Keyboard} size={14} /></button>
  {#await zoomBar then bar}<bar.default {ed} />{/await}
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
