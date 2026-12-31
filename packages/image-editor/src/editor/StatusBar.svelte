<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import ShortcutsButton from '@gladoffice/ui/svelte/ShortcutsButton.svelte'
  import type { EditorState } from './state.svelte'

  /** the picture's size, the selection's, the zoom group and the Layers sheet's button (docs/spec/image-editor.md, Status bar) */
  let { ed, layersId }: { ed: EditorState; layersId: string } = $props()

  /** the zoom group (and the zoom keys) load after the editor's first open (Budgets) */
  const zoomBar = import('./ZoomBar.svelte')
</script>

<div class="pe-status" data-status-bar role="group" aria-label={ed.t('shortcutView')}>
  <span>{ed.t('pictureSize', ed.size)}</span>
  {#if ed.selectionSize}<span data-pe-selection-size>{ed.t('selectionSize', ed.selectionSize)}</span
    >{/if}
  <span class="pe-spacer"></span>
  <!-- the last control before Zoom out (docs/spec/editors.md, Keyboard shortcuts button) -->
  <ShortcutsButton label={ed.t('shortcuts')} onclick={() => (ed.shortcutsOpen = true)} />
  {#await zoomBar then bar}<bar.default {ed} />{/await}
  <button
    type="button"
    class="pe-text-button pe-layers-toggle"
    aria-pressed={ed.layersOpen}
    aria-controls={layersId}
    onclick={() => {
      ed.layersOpen = !ed.layersOpen
      if (ed.layersOpen) ed.brushSettings.open = false
    }}
    data-command="image.layers.toggle"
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
