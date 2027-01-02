<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'

  const column = lazyPart(() => import('./editor/LayersColumn.svelte'))
  type InertWalk = typeof import('./editor/inert-except').inertExcept
  let inertWalk: InertWalk | undefined
</script>

<script lang="ts">
  import { untilAborted } from '@gladoffice/platform/worker-task'
  import type { FrontSignal } from '@gladoffice/platform/front'
  import { onDestroy, untrack, type Snippet } from 'svelte'
  import { IS_MAC } from '@gladoffice/i18n'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import type { PictureDoc } from './doc'
  import { stringsFor } from './i18n'
  import { PACKS } from './packs'
  import type { OpenDialog, Pack, ToolContext } from './tools/context'
  import { loadOnUse } from './editor/load-on-use'
  import { FIT_UP_TO } from './view'
  import { onCopy, onDragOver, onDrop, onPaste } from './editor/actions'
  import { docChanged, draw, emptied, recomposite } from './editor/canvas'
  import {
    editing as editingNow,
    canStep,
    layersModel,
    redo as redoNow,
    settle,
    undo as undoNow,
  } from './editor/commands'
  import { closeDialog, makeContext, runCommand } from './editor/context'
  import { escape as escapeNow, keyHandlers } from './editor/keys'
  import OptionsBar from './editor/OptionsBar.svelte'
  import {
    onContextMenu,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onWheel,
    held as heldNow,
    releaseHeld,
    prepareCommand,
    refreshCursor,
  } from './editor/pointer'
  import HeadMenus from './editor/HeadMenus.svelte'
  import { closePopups } from './editor/popups'
  import { EditorState } from './editor/state.svelte'
  import StatusBar from './editor/StatusBar.svelte'
  import ToolRail from './editor/ToolRail.svelte'
  // the canvas scrollbars load right after the canvas first shows, in no first open
  // (docs/spec/editors.md, Canvas scrollbars)
  const scrollbars = import('@gladoffice/ui/svelte/CanvasScrollbars.svelte')

  /**
   * The image editor (docs/spec/image-editor.md): a grouped tool rail with the colours,
   * the tool's options in one row ending in the Select and Image menus, the canvas with
   * zoom and pan, the layers and panels and a status bar. The modal and the Image tab
   * mount it; `head` is what the host puts at the top (the modal's title and buttons, or the
   * tab's File row). Tools, menu commands and panels come from the packs (`src/packs/`).
   * Its state and logic live in `src/editor/` (Code layout).
   */
  let {
    doc: docProp,
    lang,
    head,
    onChange = () => {},
    onHistory = () => {},
    openPicture,
    packs = PACKS,
    zoomUpTo = FIT_UP_TO,
    start,
    onBusy,
    front,
  }: {
    doc: PictureDoc
    lang: () => string
    /** the host's head row; it places the menus (`menus`) beside its File menu or title */
    head?: Snippet<[Snippet]>
    /** after every change (the tab's dirty state) */
    onChange?: () => void
    /**
     * whether Undo and Redo can run now (the hosts' Undo and Redo buttons): they follow a
     * pending operation (docs/spec/image-editor.md, Pending operations)
     */
    onHistory?: (can: { undo: boolean; redo: boolean }) => void
    /** asks for a picture file (Add picture as layer); null when the person cancels */
    openPicture?: () => Promise<File | null>
    /** the tools, commands and panels besides the editor's own (tests pass their own) */
    packs?: readonly Pack[]
    /** the most the fit zooms a small picture in (800 %; tests that place points at 100 % pass 1) */
    zoomUpTo?: number
    /**
     * a new, blank image: the start card, whose Open image and Image library are the host's,
     * each putting its choice in this blank tab's place (Start card); without `library` the
     * card has no Image library
     */
    start?: { open(): void; library?(): void; libraryHref?: string }
    /** a long action closing the tab would stop, or null when it ended (`EditorContext.onBusy`) */
    onBusy?: (message: string | null) => void
    /** whether the tab is in front (`EditorContext.front`; the modal's host has none) */
    front?: FrontSignal | undefined
  } = $props()
  const ed = new EditorState(
    {
      get doc() {
        return docProp
      },
      get packs() {
        return packs
      },
      get lang() {
        return lang
      },
      get onChange() {
        return onChange
      },
      get openPicture() {
        return openPicture
      },
      get zoomUpTo() {
        return zoomUpTo
      },
      get onBusy() {
        return onBusy
      },
      get front() {
        return front
      },
    },
    untrack(() => Boolean(start) && !docProp.history.steps.length),
  )
  const { doc } = ed

  $effect(() => {
    const want = ed.code
    let live = true
    void stringsFor(want).then((loaded) => {
      if (live) ed.strings = loaded
    })
    return () => {
      live = false
    }
  })

  doc.onChange = (box) => docChanged(ed, box)
  ed.composite.addEventListener('contextrestored', () => emptied(ed))
  // an edit refused on a locked layer says so (Layer model › Lock)
  doc.onLocked = () => (ed.notice = ed.t('layerLocked'))
  $effect(() => untrack(() => recomposite(ed)))
  // a small opened picture opens in Pixel art mode (docs/spec/image-editor.md, Pixel art)
  // (the canvas waits for it, so a first press never paints with the soft Brush)
  if (doc.openedAs !== undefined && doc.width <= 256 && doc.height <= 256) {
    ed.loadingTool = true
    void import('./pixel/mode').then((m) => m.opened(ed)).finally(() => (ed.loadingTool = false))
  }

  // fit on open and when the viewport first gets a size; fit again when it changes size (the
  // frame strip opening under it) while the view is still the fitted one (not zoomed or panned)
  let fitted: { zoom: number; x: number; y: number } | null = null
  const untouched = () =>
    !!fitted && ed.view.zoom === fitted.zoom && ed.view.x === fitted.x && ed.view.y === fitted.y
  $effect(() => {
    if (!ed.viewport) return
    // the entry's size (the viewport has no padding, border or scrollbar), never a layout read:
    // WebKit reports before the lazy stylesheet has loaded, and a read then forces the layout
    // it held back, which it reports as a ResizeObserver loop error
    const observer = new ResizeObserver(([entry]) => {
      if (!ed.viewport || !entry) return
      ed.vw = Math.round(entry.contentRect.width)
      ed.vh = Math.round(entry.contentRect.height)
      // untracked: a test's ResizeObserver may call back inside this effect
      if ((!fitted || untrack(untouched)) && ed.vw && ed.vh) {
        fitted = ed.fit(doc.width, doc.height, ed.vw, ed.vh)
        ed.view = { ...fitted }
      }
      draw(ed)
    })
    observer.observe(ed.viewport)
    return () => observer.disconnect()
  })

  // the outline moves only in front (docs/spec/shell.md, Background tabs rest); the signal is
  // read here without `whileFront`, whose module stays out of this first open
  $effect(() => {
    if (!ed.selectionVersion || !doc.selection) return
    let timer: ReturnType<typeof setInterval> | undefined
    const run = (now = true) => {
      clearInterval(timer)
      if (now)
        timer = setInterval(() => {
          ed.antsOffset = (ed.antsOffset + 1) % 8
          draw(ed)
        }, 120)
    }
    run(front?.front)
    const unwatch = front?.watch(run)
    return () => (unwatch?.(), run(false))
  })
  $effect(() => {
    void ed.view
    void ed.tool
    void ed.handler
    draw(ed)
  })

  // the picture on screen, for the scrollbars (Document › Zoom and pan); a crop or a resize
  // changes the picture's size (`version`)
  const pictureBox = $derived.by(() => {
    void ed.version
    const { zoom, x, y } = ed.view
    return { x, y, width: doc.width * zoom, height: doc.height * zoom }
  })

  // ---- the context tools, commands and panels get ----
  ed.ctx = makeContext(ed)
  /** what the tools get, for the Image tab's AI (src/agent/): the colours and the selection's outline */
  export const context = (): ToolContext => ed.ctx
  /** opens a dialog beside the canvas from outside the editor (the Image tab's File menu) */
  export const openDialog: OpenDialog = ed.ctx.dialog
  onDestroy(() => {
    ed.lifetime.abort()
    closeDialog(ed, 'cancel')
  })

  $effect(() => {
    void [ed.tool, ed.held, ed.busy, ed.handler, ed.altDown, ed.zoomOut]
    untrack(() => refreshCursor(ed))
  })

  $effect(() => {
    void ed.version
    if (ed.LayersPanel || !doc.advanced) return
    void Promise.all([layersModel(ed), import('./layers/LayersPanel.svelte')]).then(([, panel]) => {
      ed.LayersPanel = panel.default as unknown as NonNullable<EditorState['LayersPanel']>
      recomposite(ed)
    })
  })

  // ---- commands ----
  /** an edit that finishPending would apply and close: a mode, the Move frame, a text box or a tool's pending operation */
  export function editing() {
    return editingNow(ed)
  }
  /** a Save's first step: an open dialog is cancelled, so its preview never reaches the file (Busy) */
  export function cancelDialog() {
    if (!ed.busy) closeDialog(ed, 'cancel')
  }
  /** until the function returned is called, a Save waits: a dialog that holds the turn before it is cancelled */
  export function cancelAwaited() {
    return $effect.root(() => {
      $effect(() => {
        if (ed.dialog?.awaited) untrack(() => closeDialog(ed, 'cancel'))
      })
    })
  }
  /** a dialog is open (its preview may be on the picture) */
  export function dialogOpen() {
    return !!ed.dialog
  }
  /** the open dialog's preview is in the document (Layer Style, an adjustment layer) */
  export function previewing() {
    return !!ed.dialog && ed.dialogPreviews
  }
  /** a press on the canvas is held (a stroke, a drag): a recovery capture waits for its release */
  export function held() {
    return heldNow(ed)
  }
  /** Apply, Save and agent edits reserve their place before any asynchronous preparation. */
  export function enqueue<T>(command: () => T | Promise<T>, press = true, signal?: AbortSignal) {
    if (signal?.aborted) return Promise.reject(signal.reason)
    if (press) releaseHeld(ed)
    return untilAborted(ed.enqueue(command, { press, finish: press, signal }), signal)
  }
  /** Settle inside the turn reserved for a validated agent Undo run. */
  export function finishPending() {
    return prepareCommand(ed, () => {}, { finish: true })
  }
  doc.settle = () => {
    if (doc.mayWrite()) settle(ed)
  }
  // while busy the whole editor takes no input but the job's notice and the Upscale dialog;
  // the walk is in the long actions' chunk, fetched while idle (kind-build-rules.ts, imageLikely)
  $effect(() => {
    const root = ed.busy && ed.root
    if (!root) return
    // what turns inert loses the focus; it goes back there when the hold ends (a Save
    // holds the editor while it encodes, whatever field has the focus)
    const focused = root.ownerDocument.activeElement
    let undo: (() => void) | undefined
    let over = false
    const start = (walk: InertWalk) => {
      root.inert = false
      undo = walk(root, '[data-busy-exempt]')
    }
    if (inertWalk) start(inertWalk)
    else {
      // wholly inert in the same frame until the walk's chunk frees the notice's Cancel; only
      // then, since an inert root drops the focus of the dialog whose Apply took the hold
      root.inert = true
      import('./editor/inert-except').then(
        ({ inertExcept }) => ((inertWalk = inertExcept), over || start(inertExcept)),
        () => {},
      )
    }
    return () => {
      over = true
      root.inert = false
      undo?.()
      const page = root.ownerDocument
      if (focused instanceof HTMLElement && focused.isConnected && page.activeElement === page.body)
        focused.focus({ preventScroll: true })
    }
  })

  /** Ctrl/⌘+Z, Edit › Undo and the hosts' Undo: inside a pending operation its last adjustment, else the last step */
  export function undo() {
    return undoNow(ed)
  }
  /** Ctrl/⌘+Shift+Z, Ctrl+Y: inside a pending operation its adjustment stepped back, else the step undone */
  export function redo() {
    return redoNow(ed)
  }
  /** what Undo and Redo can do now, for the Edit menu and the hosts' buttons */
  const can = (at: 0 | 1) => {
    void [ed.version, ed.ticks, ed.busy, ed.moving, ed.mode, ed.handler]
    return canStep(ed)[at]
  }
  const canUndo = $derived(can(0))
  const canRedo = $derived(can(1))
  $effect(() => {
    const can = { undo: canUndo, redo: canRedo }
    untrack(() => onHistory(can))
  })

  // in the capture phase, so the host editor under the modal never sees our keys
  const { onKey, onKeyUp } = keyHandlers(ed)
  const paste = (e: ClipboardEvent) => onPaste(ed, e)
  const copy = (e: ClipboardEvent) => onCopy(ed, e)
  // WebKit's clipboard keys (Cut, copy and paste › Safari), fetched right after the first open
  // (Budgets): a key pressed before it arrives sends no event in Safari, as before
  const clipboardKeys = (root: HTMLElement) => {
    let off: (() => void) | undefined
    let gone = false
    void import('@gladoffice/ui/clipboard-target').then(({ clipboardTarget }) => {
      if (!gone) off = clipboardTarget(root)
    })
    return () => {
      gone = true
      off?.()
    }
  }
  $effect(() => {
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('paste', paste, true)
    window.addEventListener('copy', copy, true)
    window.addEventListener('cut', copy, true)
    return () => {
      window.removeEventListener('paste', paste, true)
      window.removeEventListener('copy', copy, true)
      window.removeEventListener('cut', copy, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKeyUp, true)
    }
  })

  /** the command search's adapter (docs/spec/command-search.md), loaded on use */
  export const search = async () => {
    // Search reads layer commands from the rendered column.
    const [adapter] = await Promise.all([loadOnUse().then((m) => m.commandSearch()), column.load()])
    return adapter.source(ed)
  }

  /** runs a menu command by its id, as its menu row does (the tab's library button: libraryInsert) */
  export function command(id: string) {
    const found = ed.commands.find((c) => c.id === id)
    if (found) runCommand(ed, found)
  }

  /** what the host's Escape should do first: true when the editor used it */
  export function escape(): boolean {
    return ed.queue.input(() => escapeNow(ed))
  }

  const LayersColumn = $derived(column.need())
  const layersId = $props.id()

  // the popup takes the focus: its current row, else its first
  $effect(() => {
    if (!ed.popup) return
    const rows = [...ed.popup.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')]
    ;(rows.find((row) => row.getAttribute('aria-checked') === 'true') ?? rows[0])?.focus()
  })
  // a press outside closes it (the button that opened it toggles it or keeps it itself; another
  // menu button, such as another rail group's, closes it)
  $effect(() => {
    if (!ed.flyout && !ed.menu) return
    return onPressOutside(
      () => null,
      () => closePopups(ed),
      { selector: '.gladoffice-menu, [aria-haspopup][aria-expanded="true"]' },
    )
  })

  /** a rail group's flyout and the New adjustment layer menu: their module loads when one
   *  first opens, and stays (docs/spec/image-editor.md, Budgets) */
  let Popups = $state<typeof import('./editor/PopupMenus.svelte').default>()
  $effect(() => {
    if ((ed.flyout || ed.menu) && !Popups)
      void import('./editor/PopupMenus.svelte').then((module) => (Popups = module.default))
  })

  /** an animation loads the frame strip, playback and onion skin (src/animation/, Budgets);
   *  one open as an animation plays once it is shown */
  const openedAnimated = untrack(() => ed.animated)
  $effect(() => {
    if (ed.animated && !ed.anim) void ed.loadAnimation(openedAnimated)
  })
  // the canvas and the strip follow the active layer's frame
  $effect(() => {
    void [ed.active, ed.anim]
    untrack(() => ed.anim?.follow())
  })

  /** the extra options packs add to the active tool, loaded when it is first chosen */
  $effect(() => {
    for (const def of ed.extraOptions)
      if (def.tool === ed.tool && !ed.extras.has(def))
        void def.load().then((component) => (ed.extras = new Map(ed.extras).set(def, component)))
  })
</script>

{#snippet menus()}
  <HeadMenus {ed} {canUndo} {canRedo} />
{/snippet}

<div
  class="pe-root gladoffice-form"
  bind:this={ed.root}
  {@attach clipboardKeys}
  data-image-editor
  data-pe-starting={ed.starting && start ? '' : undefined}
>
  <div class="pe-head">
    {#if head}{@render head(menus)}{:else}{@render menus()}{/if}
  </div>
  <OptionsBar {ed} />
  <div class="pe-body">
    <ToolRail {ed} />
    <div class="pe-stage">
      <!-- a picture dropped here becomes a layer (A picture dropped on the canvas) -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="pe-viewport"
        bind:this={ed.viewport}
        data-file-drop
        ondragover={onDragOver}
        ondrop={(e) => onDrop(ed, e)}
      >
        <canvas
          bind:this={ed.canvas}
          data-pe-canvas
          tabindex="-1"
          aria-busy={ed.busy || ed.loadingTool ? 'true' : undefined}
          onpointerdown={(e) => {
            if (ed.queue.running) return
            ed.anim?.edited()
            ed.queue.input(() => onPointerDown(ed, e))
          }}
          onpointermove={(e) => {
            if (!ed.queue.running) ed.queue.input(() => onPointerMove(ed, e))
          }}
          onpointerup={(e) => onPointerUp(ed, e)}
          onpointercancel={(e) => onPointerUp(ed, e)}
          onpointerleave={() => {
            ed.pointer = null
            if (ed.ringEl) ed.ringEl.style.visibility = 'hidden'
            draw(ed)
          }}
          onwheel={(e) => onWheel(ed, e)}
          oncontextmenu={(e) => onContextMenu(ed, e)}
          {@attach (canvas) => canvas.addEventListener('contextrestored', () => draw(ed))}
          style:width="{ed.vw}px"
          style:height="{ed.vh}px"
          style:cursor={ed.canvasCursor}
          {@attach ed.cursorCode?.followRing(ed)}
        ></canvas>
        {#if ed.canvasCursor === 'none' && ed.brushRing !== null && ed.cursorCode}
          <!-- a brush too large for a cursor image: its outline, moved by the pointer events themselves (Brush cursor) -->
          <div
            class="pe-brush-ring"
            bind:this={ed.ringEl}
            style:width="{Math.ceil(ed.brushRing) + 4}px"
            style:height="{Math.ceil(ed.brushRing) + 4}px"
            style:background-image={ed.cursorCode.ringImage(ed.brushRing)}
            data-pe-brush-ring
          ></div>
        {/if}
        {#await scrollbars then { default: CanvasScrollbars }}
          <CanvasScrollbars
            view={{ width: ed.vw, height: ed.vh }}
            content={pictureBox}
            margin={24}
            onPan={(dx, dy) => (ed.view = { ...ed.view, x: ed.view.x + dx, y: ed.view.y + dy })}
            onWheel={(e) => onWheel(ed, e)}
          />
        {/await}
        {#if ed.starting && start}
          {#await import('./StartCard.svelte') then card}
            <card.default
              t={ed.t}
              onOpen={() => {
                ed.starting = false
                start.open()
              }}
              onLibrary={start.library ? () => start.library?.() : undefined}
              libraryHref={start.libraryHref}
              onDraw={(width, height, transparent) =>
                ed.enqueue(() => card.startDrawing(ed, width, height, transparent))}
            />
          {/await}
        {/if}
        {#if ed.text}
          <!-- the text box, its runs and its editing load when a box first opens (Budgets) -->
          {#await import('./text/TextBox.svelte') then box}
            <box.default {ed} />
          {/await}
        {/if}
        {#each ed.dialog ? [ed.dialog] : [] as request (request)}
          {#if request.component}
            <!-- a modal one is its own <dialog> (the library browser): no box beside the canvas -->
            <div
              class={ed.dialogModal ? undefined : 'pe-dialog gladoffice-dialog'}
              class:pe-dialog-centred={ed.dialogCentred}
              data-pe-dialog={ed.dialogModal ? undefined : ''}
            >
              <request.component
                bind:this={() => request.api, (api) => (request.api = api)}
                {...request.props}
                ctx={ed.ctx}
                close={() => ed.dismissDialog(request)}
              />
            </div>
          {/if}
        {/each}
        <!-- a standing live region, so a screen reader hears its first message too -->
        <div class="pe-notices" data-busy-exempt>
          <p class="pe-notice" role="status" hidden={!ed.notice}>{ed.notice}</p>
          {#if ed.longJob && ed.notice}
            <button
              type="button"
              class="pe-text-button pe-notice-cancel"
              onclick={() => ed.longJob?.abort()}
              data-pe-long-cancel>{ed.t('cancel')}</button
            >
          {:else if ed.notice && ed.notice === ed.noticeClose}
            <button
              type="button"
              class="pe-text-button pe-notice-cancel"
              onclick={() => (ed.notice = '')}
              data-pe-notice-close>{ed.t('close')}</button
            >
          {/if}
        </div>
      </div>
      <!-- an animation's frame strip, docked under the canvas (Animation) -->
      {#if ed.anim && ed.animated && !ed.framesClosed}<ed.anim.Strip {ed} anim={ed.anim} />{/if}
      <!-- Brush settings, loaded when first opened (Brush options UI) -->
      {#if ed.brushSettings.open}
        {#await import('./brush/BrushSettings.svelte') then panel}<panel.default
            {ed}
            id={ed.brushPanelId}
            onclose={() => {
              ed.toggleBrushSettings(false)
              ed.viewport
                ?.closest('[data-image-editor]')
                ?.querySelector<HTMLElement>('[data-pe-brush-settings]')
                ?.focus()
            }}
          />{/await}
      {/if}
    </div>
    {#if LayersColumn}
      <LayersColumn {ed} id={layersId} hasOpenPicture={Boolean(openPicture)} />
    {:else}
      <div class="pe-column-space"></div>
    {/if}
  </div>
  <StatusBar {ed} {layersId} />

  <!-- a rail group's flyout and the New adjustment layer menu load when one first opens
       (docs/spec/image-editor.md, Budgets) -->
  {#if Popups}<Popups {ed} />{/if}
  {#if ed.shortcutsOpen}
    {#await loadOnUse().then((m) => m.shortcutsDialog()) then shortcuts}
      <shortcuts.default
        rows={ed.keyRows}
        t={ed.t}
        code={ed.code}
        mac={IS_MAC}
        lang={ed.code}
        onClose={() => (ed.shortcutsOpen = false)}
      />
    {/await}
  {/if}
</div>

<style>
  .pe-root {
    /* the kind colour is the editor's accent: File, the current tool, the menus' checks, the
       focus ring (shell.md, Editor families) */
    --accent: var(--kind-image-accent, var(--color-btn-primary));
    --accent-dark: var(--kind-image-accent-hover, var(--color-btn-primary-hover));
    --on-accent: var(--kind-image-on-accent, var(--color-btn-primary-text));
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    background: var(--surface);
    color: var(--color-text-primary);
    font-family: var(--font-ui, inherit);
    font-size: 13px;
  }
  .pe-head {
    flex: none;
    border-bottom: 1px solid var(--border);
  }
  .pe-head > :global(.pe-menubar) {
    padding: 4px 8px;
  }
  /* the controls of the bar, of the packs' options, dialogs and panels share one look (a
     .pe-field holds a Select and its name, as a label held a select) */
  .pe-root :global(:where(.pe-options, .pe-dialog, .pe-panel, .pe-layers) label),
  .pe-root :global(:where(.pe-options, .pe-dialog, .pe-panel, .pe-layers) .pe-field) {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
  /* hit sizes (usability review, 2026-11-13): a check box's whole row takes the click, number
     fields as high as the buttons (a Select's trigger is that high itself), sliders 24 px */
  .pe-root
    :global(
      :where(.pe-options, .pe-dialog, .pe-panel, .pe-layers) label:has(input[type='checkbox'])
    ) {
    min-height: 28px;
    cursor: pointer;
  }
  .pe-root :global(:where(.pe-options, .pe-dialog, .pe-panel) input[type='range']) {
    width: 96px;
    height: 24px;
  }
  /* a unit inside the field (UnitBox) adds its own room to the digits' */
  .pe-root :global(.pe-number) {
    box-sizing: border-box;
    width: calc(4.5em + var(--unit-room, 0px));
    height: 28px;
  }
  /* a slider field in a dialog row: its name takes the room, the field ends the row
     (Look › Slider fields everywhere) */
  .pe-root :global(.pe-dialog .gladoffice-slider-field) {
    display: flex;
  }
  .pe-root :global(.pe-dialog .gladoffice-slider-field > label) {
    flex: 1;
    min-width: 72px;
  }
  .pe-root :global(.pe-num) {
    min-width: 2.5em;
    font-variant-numeric: tabular-nums;
  }
  .pe-root :global(.pe-hint) {
    color: var(--color-text-tertiary);
    font-size: 12px;
  }
  .pe-root
    :global(
      :where(
          .pe-options,
          .pe-dialog,
          .pe-panel,
          .pe-rail,
          .pe-layers,
          .pe-status,
          .pe-frames,
          .pe-start,
          .pe-notices
        )
        button:not(
          :where(
            .gladoffice-tool-button,
            .gladoffice-dialog-close,
            .gladoffice-dialog-actions *,
            .gladoffice-menu > button,
            .gladoffice-select button
          )
        )
    ) {
    cursor: pointer;
    font: inherit;
    color: inherit;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-width: 28px;
    height: 28px;
    padding: 0 6px;
    border: 1px solid transparent;
    border-radius: var(--radius-6, 6px);
    background: none;
  }
  /* never the shared menu bar's, menus' and toolbar buttons (menu-bar.css), the shared File
     trigger, the quick-access buttons, a dialog's primary or a Select's trigger and rows: they
     keep their own colours (shell.md, Editor families; UI consistency) */
  .pe-root
    :global(
      button:hover:not(
          :disabled,
          .gladoffice-file-menu-trigger,
          .gladoffice-quick-access-button,
          .gladoffice-dialog-primary
        ):where(
          :not(
            .gladoffice-menubar-button,
            .gladoffice-tool-button,
            .gladoffice-menu > button,
            .gladoffice-select button
          )
        )
    ) {
    background: var(--bg-hover);
  }
  .pe-root
    :global(
      button:disabled:not(.gladoffice-file-menu-trigger, .gladoffice-quick-access-button):where(
          :not(.gladoffice-select button)
        )
    ) {
    opacity: var(--disabled-opacity, 0.5);
  }
  .pe-root :global(.pe-text-button) {
    border-color: var(--border);
  }
  /* primaries in the kind colour (shell.md, UI consistency: Primary buttons) */
  .pe-root :global(.pe-primary) {
    border: 0;
    background: var(--accent);
    color: var(--on-accent, var(--surface));
  }
  .pe-root :global(.pe-primary:hover:not(:disabled)) {
    background: var(--accent-dark);
  }
  /* Fit the picture to the final viewport before Layers arrives. */
  @media (width > 640px) {
    .pe-column-space {
      flex: 0 0 var(--pe-column-width);
    }
  }
  .pe-body {
    --pe-column-width: 224px;
    flex: 1;
    min-height: 0;
    display: flex;
    /* the rail's height comes from here (100cqh) */
    container-type: size;
  }
  /* holds Brush settings at its top end corner */
  .pe-stage {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .pe-brush-ring {
    position: absolute;
    top: 0;
    left: 0;
    pointer-events: none;
    visibility: hidden;
    will-change: transform;
  }
  .pe-viewport {
    position: relative;
    min-height: 0;
    flex: 1;
    min-width: 0;
    overflow: hidden;
    background: var(--canvas);
  }
  canvas {
    display: block;
    touch-action: none;
    /* focusable (tabindex -1) so a linked tab takes the keys at once; the focus shows no ring */
    outline: none;
  }
  /* the card dialogs float at the canvas's top right (or centred); the frame is the shared
     one (packages/ui/src/dialog-frame.css), so this rule states the position only */
  .pe-dialog {
    position: absolute;
    top: 12px;
    inset-inline-end: 12px;
    z-index: 5;
    /* inside the canvas area, which a phone's tool rail narrows: the frame's window-wide
       limit would let a card run under the rail */
    max-width: calc(100% - 24px);
    max-height: calc(100% - 24px);
    overflow: auto;
  }
  .pe-dialog-centred {
    top: 50%;
    left: 50%;
    inset-inline-end: auto;
    transform: translate(-50%, -50%);
  }
  .pe-notice[hidden] {
    display: none;
  }
  .pe-notices {
    position: absolute;
    /* not inset-inline-start: the translate below has one direction in every language */
    left: 50%;
    bottom: 12px;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .pe-notices > .pe-notice-cancel {
    background: var(--surface);
    box-shadow: var(--shadow-btn-hover);
  }
  .pe-notice {
    margin: 0;
    padding: 6px 12px;
    border-radius: var(--radius-8, 8px);
    background: var(--surface);
    box-shadow: var(--shadow-btn-hover);
  }
  /* on a phone the Layers column is a sheet over the canvas (src/editor/LayersColumn.svelte) */
  @media (max-width: 640px) {
    .pe-body {
      position: relative;
    }
    /* from left: 50% a notice had half the canvas at most, and its Cancel ran over its edges */
    .pe-notices {
      width: max-content;
      max-width: calc(100% - 24px);
    }
    .pe-notices > .pe-notice-cancel {
      flex: none;
    }
  }
  /* a touch screen: buttons, rows, fields and sliders 44 px (usability review, 2026-11-13) */
  @media (pointer: coarse) {
    .pe-root
      :global(
        :where(
            .pe-options,
            .pe-dialog,
            .pe-panel,
            .pe-rail,
            .pe-layers,
            .pe-status,
            .pe-frames,
            .pe-start,
            .pe-notices
          )
          button:not(:where(.gladoffice-tool-button, .gladoffice-select [role='option']))
      ) {
      min-width: 44px;
      height: 44px;
    }
    .pe-root :global(.pe-number) {
      height: 44px;
    }
    .pe-root :global(:where(.pe-options, .pe-dialog, .pe-panel) input[type='range']) {
      height: 44px;
    }
    .pe-root
      :global(
        :where(.pe-options, .pe-dialog, .pe-panel, .pe-layers) label:has(input[type='checkbox'])
      ) {
      min-height: 44px;
    }
  }
</style>
