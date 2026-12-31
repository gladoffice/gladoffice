<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { editor } from '../../store/editorStore.svelte'
  import PanelContent from './PanelContent.svelte'
  import { ui } from '../uiState.svelte'

  /** Phones: the active panel as a bottom sheet over the canvas. */

  // a real edit (not derived syncs like text auto-height) bumps updatedAt
  const version = $derived(`${editor.doc.id}:${editor.doc.updatedAt}:${editor.pageIndex}`)
  let lastVersion = untrack(() => version)
  /** the Draw sheet with a pen, eraser or shape armed: the canvas above it stays reachable,
   * and its strokes leave the sheet (and the pen) up (docs/spec/editors.md, Draw tab) */
  const drawing = $derived(
    (editor.activePanel === 'draw' && (!!ui.pen || !!ui.drawShape)) ||
      // Living Photo paints, fills and drags on the picture above it (living-photo.md, 4.2)
      editor.activePanel === 'living',
  )

  // anything the sheet added or applied is shown right away: close on change (Layers and
  // Design stay: their changes show in the sheet, and trying options takes several; so does
  // the two checks, where one fix follows another)
  $effect(() => {
    if (
      version !== lastVersion &&
      editor.activePanel &&
      editor.activePanel !== 'layers' &&
      editor.activePanel !== 'design' &&
      editor.activePanel !== 'draw' &&
      editor.activePanel !== 'check' &&
      editor.activePanel !== 'accessibility' &&
      editor.activePanel !== 'living'
    )
      editor.activePanel = null
    lastVersion = version
  })
</script>

{#if editor.activePanel}
  {#if !drawing}
    <div
      data-sheet-scrim
      class="sheet-scrim"
      onpointerdown={() => (editor.activePanel = null)}
      aria-hidden="true"
    ></div>
  {/if}
  <div class="artboard-sheet">
    <div class="grip" aria-hidden="true"></div>
    <PanelContent id={editor.activePanel} />
  </div>
{/if}

<style>
  .sheet-scrim {
    position: absolute;
    inset: 0;
    z-index: 30;
    background-color: color-mix(in oklab, var(--color-scrim) 20%, transparent);
  }

  .artboard-sheet {
    position: absolute;
    inset-inline: 0;
    bottom: 0;
    z-index: 40;
    display: flex;
    max-height: 62%;
    min-height: 45%;
    flex-direction: column;
    border-top-left-radius: 1rem;
    border-top-right-radius: 1rem;
    background-color: var(--color-surface);
    box-shadow: 0 -12px 40px -12px var(--ab-drop-35);
  }

  .grip {
    margin-inline: auto;
    margin-top: 0.5rem;
    height: 0.25rem;
    width: 2.5rem;
    flex-shrink: 0;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-200);
  }
</style>
