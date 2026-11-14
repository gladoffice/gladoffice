<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import type { ArtboardDocument } from './types'
  import { editor } from './store/editorStore.svelte'
  import { ensureDocumentFonts } from './fonts/loader'
  import { setEditorConfig, type EditorConfig } from './components/config'
  import { host } from './components/host.svelte'
  import { bindShortcuts } from './components/shortcuts'
  import { ui } from './components/uiState.svelte'
  import OverlayHost from './components/OverlayHost.svelte'
  import CanvasViewport from './components/canvas/CanvasViewport.svelte'
  import BulkCreateDialog from './components/dialogs/BulkCreateDialog.svelte'
  import CommandPalette from './components/dialogs/CommandPalette.svelte'
  import ExportDialog from './components/dialogs/ExportDialog.svelte'
  import PrintDialog from './components/print/PrintDialog.svelte'
  import HeaderFooterDialog from './components/dialogs/HeaderFooterDialog.svelte'
  import CustomShowsDialog from './components/dialogs/CustomShowsDialog.svelte'
  import ZoomDialog from './components/dialogs/ZoomDialog.svelte'
  import EquationDialog from './components/dialogs/EquationDialog.svelte'
  import RemoveBackgroundDialog from './components/dialogs/RemoveBackgroundDialog.svelte'
  import RecordingBar from './components/dialogs/RecordingBar.svelte'
  import PresentMode from './components/dialogs/PresentMode.svelte'
  import WebPresent from './components/dialogs/WebPresent.svelte'
  import PresenterView from './components/dialogs/PresenterView.svelte'
  import ResizeDialog from './components/dialogs/ResizeDialog.svelte'
  import ShortcutsDialog from './components/dialogs/ShortcutsDialog.svelte'
  import NotesPane from './components/panels/NotesPane.svelte'
  import PagesBar from './components/panels/PagesBar.svelte'
  import Splitter from './components/panels/Splitter.svelte'
  import { t } from './i18n'
  import { CANVAS_MIN_HEIGHT, ICON_RAIL, RAIL, rowRoom } from './components/panels/paneSize'
  import SlideSorter from './components/canvas/SlideSorter.svelte'
  import OutlineView from './components/canvas/OutlineView.svelte'
  import MasterViewBar from './components/canvas/MasterViewBar.svelte'
  import FindBar from './components/find/FindBar.svelte'
  import PenChip from './components/canvas/PenChip.svelte'
  import AnnotateBar from './annotate/AnnotateBar.svelte'
  import { annotate } from './annotate/state.svelte'
  import PanelRail from './components/panels/PanelRail.svelte'
  import PanelSheet from './components/panels/PanelSheet.svelte'
  import PanelTabs from './components/panels/PanelTabs.svelte'
  import StatusBar from './components/panels/StatusBar.svelte'
  import ContextToolbar from './components/toolbar/ContextToolbar.svelte'
  import TopBar from './components/toolbar/TopBar.svelte'
  import { resolveKind } from './export/html/kind'
  import { nearSounds } from './sound/sounds'
  import { warmSounds } from './sound/player'

  /**
   * The whole editor, filling its container. It edits a copy of `doc` (loaded on mount);
   * the host reads the document back from the store when it saves.
   */
  let { doc, config }: { doc: ArtboardDocument; config: EditorConfig } = $props()

  setEditorConfig(untrack(() => config))
  editor.loadDoc(untrack(() => doc))
  // request every font the document references as soon as it opens
  ensureDocumentFonts(editor.doc)

  let root = $state<HTMLElement>()

  // the sounds of the page on the canvas and the next are rendered in idle time, so a show
  // started from here plays its first sound on time (docs/spec/sound-effects.md, Ready before
  // they play); a document without sounds loads none of the sound code
  $effect(() => warmSounds(nearSounds(editor.doc, editor.pageIndex)))

  /** phone-sized layout: bottom tabs + sheets instead of side rail + drawer */
  const narrow = new MediaQuery('(max-width: 639px)')

  const kind = $derived(resolveKind(editor.doc))
  /** a deck edits like slides: a slide rail beside the canvas and speaker notes under it */
  const deck = $derived(kind === 'deck')
  /** the accent follows the kind of document (theme.css): Website & App share one */
  const accentKind = $derived(kind === 'app' ? 'site' : kind)

  // the panes never take the canvas: the room each may show in, from the measured window
  // (docs/spec/editors.md, Resizable panes)
  let rowWidth = $state(0)
  let canvasHeight = $state(0)
  $effect(() => {
    const room = rowRoom(
      rowWidth - (narrow.current ? 0 : ICON_RAIL),
      editor.activePanel && !narrow.current ? ui.panelWidth : null,
      deck && !narrow.current ? ui.railWidth : null,
    )
    ui.panelRoom = rowWidth ? room.panel : Infinity
    ui.railRoom = rowWidth ? room.rail : Infinity
  })
  $effect(() => {
    ui.notesRoom =
      canvasHeight && ui.notesMeasured
        ? canvasHeight + ui.notesMeasured - CANVAS_MIN_HEIGHT
        : Infinity
  })

  // phones open on the design, not on a sheet covering it; a deck opens on its slide
  $effect(() => {
    if (narrow.current) editor.activePanel = null
  })
  if (untrack(() => deck)) editor.activePanel = null

  $effect(() => {
    if (root) return bindShortcuts(config, root)
  })

  // the show, print and exports work on the slides: leave Slide Master view first
  $effect(() => {
    const leaving = ui.presenting || ui.presenter || ui.dialog === 'export' || ui.dialog === 'print'
    if (leaving && editor.masterView) untrack(() => editor.closeMasterView())
  })

  // Ctrl/⌘+P from the host (the shell, or a key outside the editor): our Print dialog
  $effect(() => {
    const print = (e: Event) => {
      e.preventDefault()
      ui.dialog = 'print'
    }
    window.addEventListener('gladoffice-print-request', print)
    return () => window.removeEventListener('gladoffice-print-request', print)
  })

  // report the title and the unsaved state to the host as they change
  $effect(() => {
    config.onTitle?.(editor.doc.name)
  })
  $effect(() => {
    config.onKind?.(kind)
  })
  $effect(() => {
    void editor.doc.updatedAt
    config.onDirty?.(editor.dirty)
  })
</script>

<!-- the stylesheet is scoped to .gladoffice-artboard; this wrapper adds no box of its own -->
<div
  class="gladoffice-artboard"
  data-theme={host.theme}
  data-kind={accentKind}
  style="display: contents"
>
  <div bind:this={root} class="artboard-root">
    <TopBar />
    <ContextToolbar />
    <div class="workspace" bind:clientWidth={rowWidth}>
      {#if !narrow.current}<PanelRail {kind} />{/if}
      {#if deck && !narrow.current && !ui.railCollapsed}<PagesBar vertical /><Splitter
          pane={RAIL}
          {kind}
          label={t('Resize slide thumbnails')}
          bind:value={ui.railWidth}
          max={ui.railRoom}
          data-rail-resize
        />{/if}
      <div class="main">
        {#if editor.masterView}<MasterViewBar />{/if}
        <!-- the annotate bar sits beside the canvas (below it on a phone): never over the page -->
        <div class="stage" class:narrow={narrow.current}>
          <div class="canvas-area" data-canvas-area bind:clientHeight={canvasHeight}>
            {#if deck && ui.sorter}<SlideSorter />{:else if deck && ui.outline}<OutlineView
              />{:else}<CanvasViewport />{/if}
            {#if ui.find}<FindBar />{/if}
            {#if ui.pen}<PenChip />{/if}
            <!-- a video's preview stage over the canvas (loaded only for a video) -->
            {#if kind === 'video'}
              {#await import('./components/video/index') then video}<video.StageHost />{/await}
            {/if}
          </div>
          {#if annotate.active}<AnnotateBar side={!narrow.current} />{/if}
        </div>
        <!-- a video's timeline (docs/spec/video.md, 3): loaded only for a video document -->
        {#if kind === 'video' && !editor.masterView}
          {#await import('./components/video/index') then video}<video.Timeline
              {canvasHeight}
              phone={narrow.current}
            />{/await}
        {/if}
        {#if deck}
          {#if narrow.current && !ui.pagesCollapsed}<PagesBar />{/if}
          {#if !editor.masterView}<NotesPane {kind} />{/if}
        {:else if !ui.pagesFolded(kind === 'video')}<PagesBar />{/if}
        <StatusBar />
      </div>
      {#if narrow.current}<PanelSheet />{/if}
    </div>
    {#if narrow.current}<PanelTabs />{/if}

    <ExportDialog />
    <PrintDialog />
    <HeaderFooterDialog />
    <CustomShowsDialog />
    <ZoomDialog />
    <EquationDialog />
    <RemoveBackgroundDialog />
    <RecordingBar />
    <!-- loaded on first open: it brings the music library and its synthesizer Worker -->
    {#if ui.dialog === 'background-music'}
      {#await import('./components/dialogs/BackgroundMusicDialog.svelte') then dialog}
        <dialog.default />
      {/await}
    {/if}
    <ResizeDialog />
    <BulkCreateDialog />
    {#if ui.dialog === 'commands'}<CommandPalette />{/if}
    <ShortcutsDialog />
    <!-- a website or an app presents its HTML export; decks and designs page by page -->
    <!-- a video plays full screen instead (docs/spec/video.md, 2), loaded only for a video -->
    {#if ui.presenting}{#if kind === 'site' || kind === 'app'}<WebPresent
        />{:else if kind === 'video'}{#await import('./components/video/index') then video}<video.PlayFullScreen
          />{/await}{:else}<PresentMode />{/if}{/if}
    {#if ui.presenter}<PresenterView />{/if}
    <!-- toasts, confirmations and context menus -->
    <OverlayHost />
  </div>
</div>

<style>
  .artboard-root {
    display: flex;
    height: 100%;
    min-height: 0;
    flex-direction: column;
    background-color: var(--color-ink-50);
    color: var(--color-ink-900);
  }

  .workspace {
    position: relative;
    display: flex;
    min-height: 0;
    flex: 1;
  }

  .main {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
  }

  .stage {
    display: flex;
    min-height: 0;
    flex: 1;
  }

  .stage.narrow {
    flex-direction: column;
  }

  .canvas-area {
    position: relative;
    min-height: 0;
    min-width: 0;
    flex: 1;
  }
</style>
