<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { pageObject } from '@/engine/pdfdoc/page-labels';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore, RECT_TOOLS } from '@/app/stores/viewStore';
  import PageView from './PageView.svelte';
  import type { CommentMarginProps } from '@/app/annotations/comment-threads';
  import MarqueeSelector from '@/app/editor/components/MarqueeSelector.svelte';
  import { editorStore } from '@/app/editor/editorSession';
  import { uiStore } from '@/app/stores/uiStore';
  import { annotationStore } from '@/app/stores/annotationStore';
  import { formStore } from '@/app/forms/formActions';
  import { deviceRectToPage } from '@/engine/pdfium/coords';
  import type { PageInfo } from '@/engine/pdfium/document';
  import { protectActions } from '@/app/protect/protectActions';
  import '@/web-svelte/view-controls.css';
  import {
    fitRows,
    layoutRows,
    STAGE_PADDING as PADDING,
    type PageMarginGeometry,
  } from '@/app/view/spread';
  import {
    captureReadingPosition,
    readReadingPosition,
    flushReadingPositions,
  } from '@/app/view/reading-position';

  /** Pages within this many viewport heights are rendered ahead of time. */
  const NEAR_FACTOR = 1;

  /** Continuous vertical page stage with virtualised rendering. */
  let {
    pageMargins = [],
    pageComments = [],
  }: {
    pageMargins?: readonly (PageMarginGeometry | undefined)[];
    pageComments?: readonly (CommentMarginProps | undefined)[];
  } = $props();
  const documentState = documentStore;
  const view = viewStore;
  const pages = $derived(documentState.current.pages);
  const pageRevisions = $derived(documentState.current.pageRevisions);
  const zoom = $derived(view.current.zoom);
  const facing = $derived(view.current.facing);
  const readingKey = $derived(view.current.readingKey);
  const night = $derived(view.current.night);
  const zoomMode = $derived(view.current.zoomMode);
  const tool = $derived(view.current.tool);
  const scrollTarget = $derived(view.current.scrollTarget);
  const currentPage = $derived(view.current.currentPage);
  let dpr = $state(window.devicePixelRatio);
  $effect(() => {
    const mq = window.matchMedia(`(resolution: ${dpr}dppx)`);
    const onChange = () => {
      dpr = window.devicePixelRatio;
    };
    mq.addEventListener('change', onChange);
    // Re-subscribe whenever the ratio changes so the media query tracks the new value.
    return () => mq.removeEventListener('change', onChange);
  });

  let scroller: HTMLDivElement;
  let viewport = $state.raw({ width: 0, height: 0 });
  const viewportWidth = $derived(viewport.width);
  const viewportHeight = $derived(viewport.height);
  const pageCount = $derived(pages.length);
  let scrollTop = $state(0);

  // Track viewport size for fit modes and virtualisation.
  $effect(() => {
    const el = scroller;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      viewport = { width: el.clientWidth, height: el.clientHeight };
    });
    ro.observe(el);
    viewport = { width: el.clientWidth, height: el.clientHeight };
    return () => ro.disconnect();
  });

  const layout = $derived(layoutRows(pages, facing, zoom, viewportWidth, pageMargins));
  let restoredKey: string | null = null;
  let pendingRestore: ReturnType<typeof readReadingPosition> = null;
  let anchor: { page: number; fraction: number } | null = null;
  let previousLayout: ReturnType<typeof layoutRows>;
  const anchorTop = (at: { page: number; fraction: number }) => {
    const row = layout.rows[layout.rowForPage[Math.min(pages.length - 1, at.page)] ?? 0]!;
    return Math.max(0, row.top + at.fraction * row.height - PADDING);
  };

  // Restore preferences only once per file identity, after real measurement.
  $effect(() => {
    void [readingKey, pageCount, viewportWidth, viewportHeight];
    if (
      !readingKey ||
      !pageCount ||
      !viewportWidth ||
      !viewportHeight ||
      restoredKey === readingKey
    )
      return;
    restoredKey = readingKey;
    const saved = readReadingPosition(readingKey, pageCount);
    anchor = null;
    if (!saved && scroller) {
      scroller.scrollTop = 0;
      scrollTop = 0;
    }
    if (saved) {
      pendingRestore = saved;
      viewStore.setState({
        facing: saved.facing,
        zoom: saved.zoom,
        zoomMode: saved.zoomMode,
        currentPage: saved.page,
      });
    }
  });

  // Fit uses the same row geometry as virtualization, navigation and hit testing.
  $effect(() => {
    void [pages, facing, viewport, zoomMode, currentPage, zoom, pageMargins];
    const saved = pendingRestore;
    // The restore above updates the store before this render's layout effects finish.
    // Do not let the previous fit preferences overwrite the newly restored zoom.
    if (
      saved &&
      (facing !== saved.facing || zoomMode !== saved.zoomMode || currentPage !== saved.page)
    )
      return;
    if (!pages.length || !viewport.width || !viewport.height || zoomMode === 'custom') return;
    const next = fitRows(pages, facing, zoomMode, viewport, currentPage, pageMargins);
    if (Math.abs(next - zoom) > 1e-3) viewStore.setState({ zoom: next });
  });

  $effect(() => {
    void [layout, pages, viewport, facing, zoom, zoomMode, pageMargins];
    const el = scroller;
    if (!el || !viewport.width || !pages.length) return;
    const saved = pendingRestore;
    // Wait until restored preferences and derived fit zoom have reached the DOM.
    if (saved) {
      const expectedZoom =
        saved.zoomMode === 'custom'
          ? saved.zoom
          : fitRows(pages, saved.facing, saved.zoomMode, viewport, saved.page, pageMargins);
      if (
        facing !== saved.facing ||
        zoomMode !== saved.zoomMode ||
        Math.abs(zoom - expectedZoom) > 1e-3
      )
        return;
      const row = layout.rows[layout.rowForPage[saved.page] ?? 0]!;
      el.scrollTop = Math.max(0, row.top + saved.fraction * row.height - PADDING);
      pendingRestore = null;
    } else if (previousLayout !== layout && anchor) el.scrollTop = anchorTop(anchor);
    previousLayout = layout;
    scrollTop = el.scrollTop;
  });

  function captureCurrent() {
    const el = scroller;
    // The shell may detach the iframe before pagehide/disposal; its zero scroll is not reading.
    if (
      !el ||
      !el.isConnected ||
      !el.clientWidth ||
      !el.clientHeight ||
      !pages.length ||
      !readingKey ||
      restoredKey !== readingKey ||
      pendingRestore
    )
      return;
    const top = el.scrollTop + PADDING;
    const row =
      layout.rows.find((r) => top < r.top + r.height + 16) ?? layout.rows[layout.rows.length - 1]!;
    const fraction = Math.max(0, Math.min(1, (top - row.top) / Math.max(1, row.height)));
    anchor = { page: row.pages[0]!, fraction };
    captureReadingPosition(readingKey, { ...anchor, zoom, zoomMode, facing });
  }

  const onScroll = () => {
    const el = scroller;
    // Hiding/removing an iframe can emit a zero scroll before its final pagehide.
    if (!el || !el.isConnected || !el.clientWidth || !el.clientHeight) return;
    scrollTop = el.scrollTop;
    captureCurrent();
  };

  // Keep a requested second page selected while its shared row remains current.
  $effect(() => {
    void [scrollTop, viewportHeight, layout, pages, zoom, zoomMode, facing, readingKey];
    if (!pages.length || !viewportHeight || pendingRestore) return;
    const centre = scrollTop + viewportHeight / 2;
    let best = layout.rows[0]!;
    let distance = Infinity;
    for (const row of layout.rows) {
      // Comment margins reserve layout space but are not part of the displayed paper.
      const paperHeight = Math.max(
        ...row.pages.map((page) => Math.round(pages[page]!.height * zoom)),
      );
      const next = Math.max(row.top - centre, centre - row.top - paperHeight, 0);
      if (next < distance) {
        best = row;
        distance = next;
      }
    }
    const selected = viewStore.getState().currentPage;
    if (!best.pages.includes(selected)) viewStore.getState().setCurrentPage(best.pages[0]!);
    // Persist the row intersecting the viewport's top, not its centre.
    const top = scrollTop + PADDING;
    const row =
      layout.rows.find((r) => top < r.top + r.height + 16) ?? layout.rows[layout.rows.length - 1]!;
    const fraction = Math.max(0, Math.min(1, (top - row.top) / Math.max(1, row.height)));
    anchor = { page: row.pages[0]!, fraction };
    if (readingKey && restoredKey === readingKey)
      captureReadingPosition(readingKey, { ...anchor, zoom, zoomMode, facing });
  });

  $effect(() => {
    const flush = () => {
      captureCurrent();
      flushReadingPositions();
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  });

  // Fractions belong to each displayed page, even when its partner is taller.
  $effect(() => {
    void [scrollTarget, layout, viewportWidth, pages, zoom];
    if (!scrollTarget || !viewportWidth) return;
    const el = scroller;
    const page = Math.max(0, Math.min(pages.length - 1, scrollTarget.page));
    const top = layout.tops[page];
    if (el && top !== undefined) {
      el.scrollTop = Math.max(
        0,
        top + (scrollTarget.fraction ?? 0) * Math.round(pages[page]!.height * zoom) - PADDING,
      );
      scrollTop = el.scrollTop;
    }
    viewStore.setState({ scrollTarget: null });
  });

  // Ctrl/⌘ + wheel zooms.
  $effect(() => {
    const el = scroller;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const s = viewStore.getState();
      if (e.deltaY < 0) s.zoomIn();
      else s.zoomOut();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  // Hand tool: drag to pan.
  let drag: { x: number; y: number; left: number; top: number } | null = null;
  let panning = $state(false);
  const editing = $derived(tool === 'edit' || tool === 'addText');
  // Rectangle tools (link, sign, redact area): drag a box on a page.
  const rectTool = $derived(RECT_TOOLS.includes(tool));
  let band: { page: number; el: HTMLElement; x0: number; y0: number } | null = null;
  let bandRect = $state<{
    page: number;
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    if (rectTool && e.button === 0) {
      const pageEl = (e.target as HTMLElement).closest<HTMLElement>('[data-page]');
      if (!pageEl) return;
      const page = Number(pageEl.dataset.page);
      const r = pageEl.getBoundingClientRect();
      band = { page, el: pageEl, x0: e.clientX - r.left, y0: e.clientY - r.top };
      bandRect = { page, left: band.x0, top: band.y0, width: 0, height: 0 };
      (e.target as Element).setPointerCapture?.(e.pointerId);
      e.preventDefault();
      return;
    }
    if (!editing && !rectTool && e.button === 0) {
      // A press on bare page (not on an annotation hit box) clears the annotation selection.
      const onAnnot = (e.target as HTMLElement).closest(
        '[data-testid^="annot-"], [data-testid^="field-"], textarea, input, select',
      );
      if (!onAnnot && annotationStore.getState().selected) annotationStore.getState().select(null);
      if (!onAnnot && formStore.getState().selected) formStore.getState().select(null);
    }
    if (editing) {
      // A plain press on bare page clears the selection; shift extends and
      // ctrl/cmd+shift starts the marquee, neither may wipe what it adds to.
      const target = e.target as HTMLElement;
      const onObject = target.closest(
        '[data-testid^="pdf-editor-run-"], [data-testid^="pdf-editor-image-"], [contenteditable="true"]',
      );
      if (!onObject && !e.shiftKey) editorStore.selection.clear();
      return;
    }
    if (tool !== 'hand' || e.button !== 0) return;
    const el = scroller!;
    drag = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    panning = true;
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (band) {
      const r = band.el.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      bandRect = {
        page: band.page,
        left: Math.min(x, band.x0),
        top: Math.min(y, band.y0),
        width: Math.abs(x - band.x0),
        height: Math.abs(y - band.y0),
      };
      return;
    }
    if (!drag) return;
    const el = scroller!;
    el.scrollLeft = drag.left - (e.clientX - drag.x);
    el.scrollTop = drag.top - (e.clientY - drag.y);
  };
  const onPointerUp = () => {
    if (band && bandRect) {
      const b = band;
      const bounds = bandRect;
      band = null;
      bandRect = null;
      const doc = documentStore.getState().doc;
      if (!doc) return;
      const big = bounds.width > 4 && bounds.height > 4;
      const rect = big
        ? deviceRectToPage(
            doc,
            b.page,
            bounds.left,
            bounds.top,
            bounds.left + bounds.width,
            bounds.top + bounds.height,
            zoom,
          )
        : undefined;
      if (tool === 'link') {
        if (rect) uiStore.getState().openDialog('link', { pageIndex: b.page, rect });
      } else if (tool === 'sign') {
        // A click without a drag asks for an invisible signature.
        uiStore
          .getState()
          .openDialog(
            'sign',
            rect ? { pageObject: pageObject(doc, b.page), rect } : { pageIndex: b.page },
          );
      } else if (tool === 'redact-area') {
        if (rect) void protectActions.markArea(b.page, rect);
      }
      return;
    }
    drag = null;
    panning = false;
  };
  const onPointerCancel = () => {
    // A browser-owned touch gesture can cancel a pointer before its intended release.
    band = null;
    bandRect = null;
    drag = null;
    panning = false;
  };

  // A new layout is scrolled to its place only once its frames are made: until then `scrollTop` is
  // the old layout's.
  const windowAt = $derived.by(() => {
    const at = scrollTop;
    if (previousLayout === layout || !anchor || !pages.length || pendingRestore) return at;
    return Math.min(anchorTop(anchor), Math.max(0, layout.total - viewportHeight));
  });
  const windowTop = $derived(windowAt - viewportHeight * NEAR_FACTOR);
  const windowBottom = $derived(windowAt + viewportHeight * (1 + NEAR_FACTOR));
  // A page that goes takes the box typed in with it, and the typing after that.
  let focusedPage = $state(-1);
  const onFocusIn = (e: FocusEvent) => {
    const page = (e.target as Element).closest<HTMLElement>('[data-page]');
    focusedPage = page ? Number(page.dataset.page) : -1;
  };
  const onFocusOut = (e: FocusEvent) => {
    // the box is still the active one when it is the window that lost the focus
    if (e.target !== document.activeElement) focusedPage = -1;
  };
  const isNear = (info: PageInfo, i: number) => {
    if (i === focusedPage) return true;
    const top = layout.tops[i] ?? 0;
    return top + Math.round(info.height * zoom) >= windowTop && top <= windowBottom;
  };
  // 2,000 frames took 0.3 s to lay out after each operation. A page with comments keeps its frame:
  // its margin sets the row's height and may hold a reply being written.
  const framed = $derived(
    pages.flatMap((info, i) =>
      isNear(info, i) || pageComments[i] || bandRect?.page === i ? [{ info, i }] : [],
    ),
  );
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
<div
  bind:this={scroller}
  onscroll={onScroll}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={onPointerCancel}
  onfocusin={onFocusIn}
  onfocusout={onFocusOut}
  data-testid="page-stage"
  tabindex={0}
  data-pdf-night={night}
  class={['stage', tool === 'hand' && (panning ? 'grabbing' : 'grab'), rectTool && 'crosshair']}
>
  {#if editing}<MarqueeSelector store={editorStore} />{/if}
  <div
    class="pages"
    style:height={`${layout.total}px`}
    style:width={`${layout.width}px`}
    style:min-width="100%"
  >
    {#each framed as { info, i } (i)}
      {@const top = layout.tops[i] ?? 0}
      {@const h = Math.round(info.height * zoom)}
      {@const visible = top + h >= windowAt && top <= windowAt + viewportHeight}
      <div
        class="slot"
        style:top={`${top}px`}
        style:left={`${layout.lefts[i]}px`}
        style:width={`${Math.round(info.width * zoom)}px`}
        style:height={`${h}px`}
      >
        {#if bandRect && bandRect.page === info.index}
          <div
            data-testid="stage-preview"
            class={['band', tool === 'redact-area' && 'redact']}
            style:left={`${bandRect.left}px`}
            style:top={`${bandRect.top}px`}
            style:width={`${bandRect.width}px`}
            style:height={`${bandRect.height}px`}
          ></div>
        {/if}
        <PageView
          {info}
          {zoom}
          revision={pageRevisions[i] ?? 0}
          active={isNear(info, i)}
          priority={visible ? 0 : 1}
          {dpr}
          {editing}
          commentMargin={pageComments[i]}
        />
      </div>
    {/each}
  </div>
</div>

<style>
  .stage {
    position: relative;
    height: 100%;
    width: 100%;
    overflow: auto;
    background-color: color-mix(in oklab, var(--border-strong) 70%, transparent);
  }

  /* The page stage is full-bleed, so the shared focus ring is drawn inset (shell.md, UI
     consistency). */
  .stage:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  .grab {
    cursor: grab;
  }

  .grabbing {
    cursor: grabbing;
  }

  .crosshair {
    cursor: crosshair;
  }

  .pages {
    position: relative;
  }

  .slot {
    position: absolute;
  }

  .band {
    pointer-events: none;
    position: absolute;
    z-index: 20;
    border-style: solid;
    border-width: 2px;
    border-color: var(--accent);
    background-color: color-mix(in oklab, var(--accent) 10%, transparent);
  }

  .redact {
    border-color: var(--danger);
    background-color: color-mix(in oklab, var(--danger) 10%, transparent);
  }
</style>
