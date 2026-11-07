<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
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
  const drawing = $derived(editor.activePanel === 'draw' && (!!ui.pen || !!ui.drawShape))

  // anything the sheet added or applied is shown right away: close on change (Layers and
  // Design stay: their changes show in the sheet, and trying options takes several)
  $effect(() => {
    if (
      version !== lastVersion &&
      editor.activePanel &&
      editor.activePanel !== 'layers' &&
      editor.activePanel !== 'design' &&
      editor.activePanel !== 'draw'
    )
      editor.activePanel = null
    lastVersion = version
  })
</script>

{#if editor.activePanel}
  {#if !drawing}
    <div
      data-sheet-scrim
      class="absolute inset-0 z-30 bg-scrim/20"
      onpointerdown={() => (editor.activePanel = null)}
      aria-hidden="true"
    ></div>
  {/if}
  <div
    class="artboard-sheet absolute inset-x-0 bottom-0 z-40 flex max-h-[62%] min-h-[45%] flex-col rounded-t-2xl bg-surface shadow-[0_-12px_40px_-12px_rgba(31,35,45,0.35)]"
  >
    <div class="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-ink-200" aria-hidden="true"></div>
    <PanelContent id={editor.activePanel} />
  </div>
{/if}
