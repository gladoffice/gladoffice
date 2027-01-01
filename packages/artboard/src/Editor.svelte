<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import type { ArtboardDocument } from './types'
  import { loadPresetPlayer } from './animation/preset-player'
  import { editor } from './store/editorStore.svelte'
  import { ensureDocumentFonts } from './fonts/loader'
  import { setEditorConfig, type EditorConfig } from './components/config'
  import { host } from './components/host.svelte'
  import { seen } from './components/seen.svelte'
  import { bindShortcuts } from './components/shortcuts'
  import { ui } from './components/uiState.svelte'
  import { bindGeneratedEditToast } from './components/overlays.svelte'
  import OverlayHost from './components/OverlayHost.svelte'
  import CanvasViewport from './components/canvas/CanvasViewport.svelte'
  import LazyPart from './components/LazyPart.svelte'
  import { lazyParts } from './components/lazy-parts'
  import NotesPane from './components/panels/NotesPane.svelte'
  import PagesBar from './components/panels/PagesBar.svelte'
  import Splitter from './components/panels/Splitter.svelte'
  import { t } from './i18n'
  import {
    CANVAS_MIN_HEIGHT,
    ICON_RAIL,
    RAIL,
    roomNextFrame,
    rowRoom,
  } from './components/panels/paneSize'
  import { annotate } from '@gladoffice/annotate/state'
  import PanelRail from './components/panels/PanelRail.svelte'
  import PanelSheet from './components/panels/PanelSheet.svelte'
  import PanelTabs from './components/panels/PanelTabs.svelte'
  import StatusBar from './components/panels/StatusBar.svelte'
  import ContextToolbar from './components/toolbar/ContextToolbar.svelte'
  import TopBar from './components/toolbar/TopBar.svelte'
  import { resolveKind } from './export/html/kind'
  import { docHoldsFlyThrough } from './fly-through/edit'
  import { nearSounds } from './sound/sounds'
  import { warmSounds } from './sound/player'
  import { forEachDocumentElement } from './utils/pages'

  /**
   * The whole editor, filling its container. It edits a copy of `doc` (loaded on mount);
   * the host reads the document back from the store when it saves.
   */
  let { doc, config }: { doc: ArtboardDocument; config: EditorConfig } = $props()

  setEditorConfig(untrack(() => config))
  editor.loadDoc(untrack(() => doc))
  // every deck opens with its slides shown, however the last one was left (presentation.md)
  ui.railCollapsed = false
  // request every font the document references as soon as it opens
  ensureDocumentFonts(editor.doc)

  let root = $state<HTMLElement>()

  // the sounds of the page on the canvas and the next are rendered in idle time, so a show
  // started from here plays its first sound on time (docs/spec/sound-effects.md, Ready before
  // they play); a document without sounds loads none of the sound code
  $effect(() => warmSounds(nearSounds(editor.doc, editor.pageIndex)))

  /** phone-sized layout: bottom tabs + sheets instead of side rail + drawer */
  const narrow = new MediaQuery('(max-width: 639px)')
  /** a phone's keyboard, or a phone on its side, leaves the slide no room beside the strips */
  const typing = $derived(!!editor.editingTextId && seen.height <= 560)
  /** a phone then keeps the toolbars above the slide only */
  const cramped = $derived(typing && narrow.current)
  const covered = $derived(editor.editingTextId ? seen.covered : 0)

  const kind = $derived(resolveKind(editor.doc))
  $effect(() => (kind === 'site' ? bindGeneratedEditToast(editor) : undefined))
  /** a deck edits like slides: a slide rail beside the canvas and speaker notes under it */
  const deck = $derived(kind === 'deck')
  /** a video, or a slide with a timeline (docs/spec/editors/design-animation.md) */
  const timed = $derived(
    kind === 'video' || (deck && !!editor.page?.timeline && !ui.sorter && !ui.outline),
  )
  /** the accent follows the kind of document (theme.css): Website & App share one */
  const accentKind = $derived(kind === 'app' ? 'site' : kind)
  /** Fly-through mode (docs/spec/fly-through.md, 4.1): a deck's, a video's or a website page's */
  const flyThroughModeOpen = $derived(
    ui.flyThrough && (docHoldsFlyThrough(editor.doc) || kind === 'site') && !editor.masterView,
  )
  const endShow = () => (ui.presenting = false)
  /** a deck with PowerPoint's own effects waits for their player (pptx-mapping.md, Animation presets) */
  let showReady = $state(true)
  const showing = $derived(ui.presenting || ui.presenter)
  // asked as a show opens, never while one is on: it must not leave the screen
  $effect.pre(() => {
    if (!showing) return
    const loading = untrack(() => loadPresetPlayer(editor.doc.pages))
    if (!loading) return
    showReady = false
    void loading.then(() => (showReady = true))
  })
  const flyThroughMode = () => import('./components/fly-through/index')
  /** the trust prompt loads only for a document with code (docs/spec/code-layer.md, 4) */
  const holdsCode = $derived.by(() => {
    let found = false
    forEachDocumentElement(editor.doc, (el) => {
      if (el.type === 'code') found = true
    })
    return found
  })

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
  $effect(() =>
    roomNextFrame(
      canvasHeight && ui.notesMeasured
        ? canvasHeight + ui.notesMeasured - CANVAS_MIN_HEIGHT
        : Infinity,
      (room) => (ui.notesRoom = room),
    ),
  )

  // every kind opens with no side panel (design.md, No side panel on open); a phone's sheet
  // never covers the design when the window narrows
  editor.activePanel = null
  $effect(() => {
    if (narrow.current) editor.activePanel = null
  })

  $effect(() => {
    if (root) return bindShortcuts(config, root)
  })

  // the show, print and exports work on the slides: leave Slide Master view first
  $effect(() => {
    const leaving = ui.presenting || ui.presenter || ui.dialog === 'export' || ui.dialog === 'print'
    if (leaving && editor.masterView) untrack(() => editor.closeMasterView())
  })

  // a show held the keys: at its end they go to the canvas, not to the page's body
  $effect(() => {
    if (!ui.presenting && !ui.presenter) return
    return () =>
      void tick().then(() => {
        if (document.activeElement === document.body && !ui.presenting && !ui.presenter)
          root?.querySelector<HTMLElement>('.artboard-viewport')?.focus({ preventScroll: true })
      })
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
  <div
    bind:this={root}
    class="artboard-root"
    style:padding-bottom={covered ? `${covered}px` : undefined}
  >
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
        {#if editor.masterView}<LazyPart part={lazyParts.masterView} />{/if}
        {#if holdsCode}<LazyPart part={lazyParts.codeTrust} />{/if}
        <!-- the annotate bar sits beside the canvas (below it on a phone): never over the page -->
        <div class="stage" class:narrow={narrow.current}>
          <div class="canvas-area" data-canvas-area bind:clientHeight={canvasHeight}>
            {#if deck && ui.sorter}<LazyPart
                part={lazyParts.sorter}
              />{:else if deck && ui.outline}<LazyPart
                part={lazyParts.outline}
              />{:else}<CanvasViewport />{/if}
            {#if flyThroughModeOpen}{#await flyThroughMode() then flyThrough}<flyThrough.FlyThroughCanvas
                />{/await}{/if}
            {#if ui.find}<LazyPart part={lazyParts.find} />{/if}
            {#if ui.pen}<LazyPart part={lazyParts.pen} />{/if}
            <!-- a video's preview stage over the canvas (loaded only for a video) -->
            {#if timed}
              {#await import('./components/video/index') then video}<video.StageHost />{/await}
            {/if}
          </div>
          {#if annotate.active}<LazyPart part={lazyParts.annotate} side={!narrow.current} />{/if}
          {#if flyThroughModeOpen}{#await flyThroughMode() then flyThrough}<flyThrough.FlyThroughMode
                narrow={narrow.current}
              />{/await}{/if}
        </div>
        <!-- a video's timeline (docs/spec/video.md, 3): loaded only for a video or a slide on a clock -->
        {#if timed && !editor.masterView}
          {#await import('./components/video/index') then video}<video.Timeline
              {canvasHeight}
              phone={narrow.current}
            />{/await}
        {/if}
        {#if deck}
          {#if narrow.current && !ui.railCollapsed && !cramped}<PagesBar />{/if}
          {#if flyThroughModeOpen}{#await flyThroughMode() then flyThrough}<flyThrough.FlyThroughRibbon
              />{/await}
          {:else if !editor.masterView && !typing}<NotesPane {kind} />{/if}
        {:else}
          <!-- a website page's ribbon is its sections; the pages bar still picks the page -->
          {#if flyThroughModeOpen}{#await flyThroughMode() then flyThrough}<flyThrough.FlyThroughRibbon
              />{/await}{/if}
          {#if !ui.pagesFolded(kind === 'video') && !cramped}<PagesBar />{/if}
        {/if}
        {#if !cramped}<StatusBar />{/if}
      </div>
      {#if narrow.current}<PanelSheet />{/if}
    </div>
    {#if narrow.current && !cramped}<PanelTabs />{/if}

    <!-- the dialogs load when they first open (lazy-parts.ts), then stay mounted; one that
         cannot load closes, as an open dialog keeps the shortcuts off -->
    {#snippet dialog(part: typeof lazyParts.print, names: (typeof ui.dialog)[])}
      <LazyPart
        {part}
        when={names.includes(ui.dialog)}
        onfail={() => {
          if (names.includes(ui.dialog)) ui.dialog = ui.exportPreset = ui.exportDoc = null
        }}
      />
    {/snippet}
    {@render dialog(lazyParts.export, ['export'])}
    {@render dialog(lazyParts.print, ['print'])}
    {@render dialog(lazyParts.headerFooter, ['footer'])}
    {@render dialog(lazyParts.customShows, ['custom-shows'])}
    {@render dialog(lazyParts.recordTalk, ['record-talk'])}
    {@render dialog(lazyParts.recordScreen, ['record-screen'])}
    {@render dialog(lazyParts.zoom, ['zoom-slide', 'zoom-section'])}
    {@render dialog(lazyParts.equation, ['equation'])}
    {@render dialog(lazyParts.removeBackground, [
      'remove-background',
      'upscale-picture',
      'edit-picture',
    ])}
    {@render dialog(lazyParts.resize, ['resize'])}
    {@render dialog(lazyParts.foldPreview, ['fold-preview'])}
    {@render dialog(lazyParts.bulk, ['bulk'])}
    {@render dialog(lazyParts.shortcuts, ['shortcuts'])}
    <!-- these start anew each time they open -->
    {#if ui.dialog === 'background-music'}
      {@render dialog(lazyParts.backgroundMusic, ['background-music'])}
    {:else if ui.dialog === 'document-properties'}
      {@render dialog(lazyParts.documentProperties, ['document-properties'])}
    {:else if ui.dialog === 'translate'}
      {@render dialog(lazyParts.translate, ['translate'])}
    {:else if ui.dialog === 'site-settings'}
      {@render dialog(lazyParts.siteSettings, ['site-settings'])}
    {:else if ui.dialog === 'publish-site'}
      {@render dialog(lazyParts.publishSite, ['publish-site'])}
    {/if}
    <LazyPart part={lazyParts.recording} when={!!ui.recording} />
    <LazyPart part={lazyParts.templateLibrary} when={!!ui.templateLibrary} />
    <!-- a website or an app presents its HTML export; decks and designs page by page -->
    <!-- a video plays full screen instead (docs/spec/video.md, 2), loaded only for a video -->
    {#if ui.presenting}{#if kind === 'site' || kind === 'app'}<LazyPart
          part={lazyParts.webPresent}
          onfail={endShow}
        />{:else if kind === 'video' || ui.playDoc}{#await import('./components/video/index') then video}<video.PlayFullScreen
          />{/await}{:else if showReady}<LazyPart
          part={lazyParts.present}
          onfail={endShow}
        />{/if}{/if}
    {#if ui.presenter && showReady}<LazyPart part={lazyParts.presenter} />{/if}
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
