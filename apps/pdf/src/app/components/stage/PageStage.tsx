// Modified by GladOffice: abandon canceled gestures and track current page papers independently of margins.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore, RECT_TOOLS } from '@/app/stores/viewStore';
import { PageView } from './PageView';
import type { CommentMarginProps } from '@/app/annotations/comment-threads';
import { MarqueeSelector } from '@/app/editor/components/MarqueeSelector';
import { editorStore } from '@/app/editor/editorSession';
import { useUiStore } from '@/app/stores/uiStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useFormStore } from '@/app/forms/formActions';
import { deviceRectToPage } from '@/engine/pdfium/coords';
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

function useDevicePixelRatio(): number {
  const [dpr, setDpr] = useState(() =>
    typeof window !== 'undefined' ? window.devicePixelRatio : 1,
  );
  useEffect(() => {
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    const onChange = () => setDpr(window.devicePixelRatio);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
    // Re-subscribe whenever the ratio changes so the media query tracks the new value.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [dpr]);
  return dpr;
}

/** Continuous vertical page stage with virtualised rendering. */
const EMPTY_MARGINS: readonly (PageMarginGeometry | undefined)[] = [];

export function PageStage({
  pageMargins = EMPTY_MARGINS,
  pageComments = [],
}: {
  pageMargins?: readonly (PageMarginGeometry | undefined)[];
  pageComments?: readonly (CommentMarginProps | undefined)[];
} = {}) {
  const pages = useDocumentStore((s) => s.pages);
  const pageRevisions = useDocumentStore((s) => s.pageRevisions);
  const zoom = useViewStore((s) => s.zoom);
  const facing = useViewStore((s) => s.facing);
  const readingKey = useViewStore((s) => s.readingKey);
  const night = useViewStore((s) => s.night);
  const zoomMode = useViewStore((s) => s.zoomMode);
  const setZoomRaw = useViewStore.setState;
  const tool = useViewStore((s) => s.tool);
  const scrollTarget = useViewStore((s) => s.scrollTarget);
  const currentPage = useViewStore((s) => s.currentPage);
  const setCurrentPage = useViewStore((s) => s.setCurrentPage);
  const dpr = useDevicePixelRatio();

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [scrollTop, setScrollTop] = useState(0);

  // Track viewport size for fit modes and virtualisation.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setViewport({ width: el.clientWidth, height: el.clientHeight });
    });
    ro.observe(el);
    setViewport({ width: el.clientWidth, height: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const layout = useMemo(
    () => layoutRows(pages, facing, zoom, viewport.width, pageMargins),
    [pages, facing, zoom, viewport.width, pageMargins],
  );
  const restoredKey = useRef<string | null>(null);
  const pendingRestore = useRef<ReturnType<typeof readReadingPosition>>(null);
  const anchor = useRef<{ page: number; fraction: number } | null>(null);
  const previousLayout = useRef(layout);
  const captureCurrent = useRef<() => void>(() => {});

  // Restore preferences only once per file identity, after real measurement.
  useLayoutEffect(() => {
    if (
      !readingKey ||
      !pages.length ||
      !viewport.width ||
      !viewport.height ||
      restoredKey.current === readingKey
    )
      return;
    restoredKey.current = readingKey;
    const saved = readReadingPosition(readingKey, pages.length);
    anchor.current = null;
    if (!saved && scrollerRef.current) {
      scrollerRef.current.scrollTop = 0;
      setScrollTop(0);
    }
    if (saved) {
      pendingRestore.current = saved;
      useViewStore.setState({
        facing: saved.facing,
        zoom: saved.zoom,
        zoomMode: saved.zoomMode,
        currentPage: saved.page,
      });
    }
  }, [readingKey, pages.length, viewport.width, viewport.height]);

  // Fit uses the same row geometry as virtualization, navigation and hit testing.
  useLayoutEffect(() => {
    const saved = pendingRestore.current;
    // The restore above updates the store before this render's layout effects finish.
    // Do not let the previous fit preferences overwrite the newly restored zoom.
    if (
      saved &&
      (facing !== saved.facing || zoomMode !== saved.zoomMode || currentPage !== saved.page)
    )
      return;
    if (!pages.length || !viewport.width || !viewport.height || zoomMode === 'custom') return;
    const next = fitRows(pages, facing, zoomMode, viewport, currentPage, pageMargins);
    if (Math.abs(next - zoom) > 1e-3) setZoomRaw({ zoom: next });
  }, [pages, facing, viewport, zoomMode, currentPage, zoom, setZoomRaw, pageMargins]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || !viewport.width || !pages.length) return;
    const saved = pendingRestore.current;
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
      pendingRestore.current = null;
    } else if (previousLayout.current !== layout && anchor.current) {
      const page = Math.min(pages.length - 1, anchor.current.page);
      const row = layout.rows[layout.rowForPage[page] ?? 0]!;
      el.scrollTop = Math.max(0, row.top + anchor.current.fraction * row.height - PADDING);
    }
    previousLayout.current = layout;
    setScrollTop(el.scrollTop);
  }, [layout, pages, viewport, facing, zoom, zoomMode, pageMargins]);

  useLayoutEffect(() => {
    captureCurrent.current = () => {
      const el = scrollerRef.current;
      // The shell may detach the iframe before pagehide/disposal; its zero scroll is not reading.
      if (
        !el ||
        !el.isConnected ||
        !el.clientWidth ||
        !el.clientHeight ||
        !pages.length ||
        !readingKey ||
        restoredKey.current !== readingKey ||
        pendingRestore.current
      )
        return;
      const top = el.scrollTop + PADDING;
      const row =
        layout.rows.find((r) => top < r.top + r.height + 16) ??
        layout.rows[layout.rows.length - 1]!;
      const fraction = Math.max(0, Math.min(1, (top - row.top) / Math.max(1, row.height)));
      anchor.current = { page: row.pages[0]!, fraction };
      captureReadingPosition(readingKey, { ...anchor.current, zoom, zoomMode, facing });
    };
  }, [layout, pages.length, readingKey, zoom, zoomMode, facing]);

  const onScroll = useCallback(() => {
    const el = scrollerRef.current;
    // Hiding/removing an iframe can emit a zero scroll before its final pagehide.
    if (!el || !el.isConnected || !el.clientWidth || !el.clientHeight) return;
    setScrollTop(el.scrollTop);
    captureCurrent.current();
  }, []);

  // Keep a requested second page selected while its shared row remains current.
  useEffect(() => {
    if (!pages.length || !viewport.height || pendingRestore.current) return;
    const centre = scrollTop + viewport.height / 2;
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
    const selected = useViewStore.getState().currentPage;
    if (!best.pages.includes(selected)) setCurrentPage(best.pages[0]!);
    // Persist the row intersecting the viewport's top, not its centre.
    const top = scrollTop + PADDING;
    const row =
      layout.rows.find((r) => top < r.top + r.height + 16) ?? layout.rows[layout.rows.length - 1]!;
    const fraction = Math.max(0, Math.min(1, (top - row.top) / Math.max(1, row.height)));
    anchor.current = { page: row.pages[0]!, fraction };
    if (readingKey && restoredKey.current === readingKey)
      captureReadingPosition(readingKey, { ...anchor.current, zoom, zoomMode, facing });
  }, [
    scrollTop,
    viewport.height,
    layout,
    pages,
    zoom,
    zoomMode,
    facing,
    readingKey,
    setCurrentPage,
  ]);

  useLayoutEffect(() => {
    const flush = () => {
      captureCurrent.current();
      flushReadingPositions();
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  // Fractions belong to each displayed page, even when its partner is taller.
  useLayoutEffect(() => {
    if (!scrollTarget || !viewport.width) return;
    const el = scrollerRef.current;
    const page = Math.max(0, Math.min(pages.length - 1, scrollTarget.page));
    const top = layout.tops[page];
    if (el && top !== undefined) {
      el.scrollTop = Math.max(
        0,
        top + (scrollTarget.fraction ?? 0) * Math.round(pages[page]!.height * zoom) - PADDING,
      );
      setScrollTop(el.scrollTop);
    }
    useViewStore.setState({ scrollTarget: null });
  }, [scrollTarget, layout, viewport.width, pages, zoom]);

  // Ctrl/⌘ + wheel zooms.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const s = useViewStore.getState();
      if (e.deltaY < 0) s.zoomIn();
      else s.zoomOut();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Hand tool: drag to pan.
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [panning, setPanning] = useState(false);
  const editing = tool === 'edit' || tool === 'addText';
  // Rectangle tools (link, sign, redact area): drag a box on a page.
  const rectTool = RECT_TOOLS.includes(tool);
  const band = useRef<{ page: number; el: HTMLElement; x0: number; y0: number } | null>(null);
  const [bandRect, setBandRect] = useState<{
    page: number;
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (rectTool && e.button === 0) {
      const pageEl = (e.target as HTMLElement).closest<HTMLElement>('[data-page]');
      if (!pageEl) return;
      const page = Number(pageEl.dataset.page);
      const r = pageEl.getBoundingClientRect();
      band.current = { page, el: pageEl, x0: e.clientX - r.left, y0: e.clientY - r.top };
      setBandRect({ page, left: band.current.x0, top: band.current.y0, width: 0, height: 0 });
      (e.target as Element).setPointerCapture?.(e.pointerId);
      e.preventDefault();
      return;
    }
    if (!editing && !rectTool && e.button === 0) {
      // A press on bare page (not on an annotation hit box) clears the annotation selection.
      const onAnnot = (e.target as HTMLElement).closest(
        '[data-testid^="annot-"], [data-testid^="field-"], textarea, input, select',
      );
      if (!onAnnot && useAnnotationStore.getState().selected)
        useAnnotationStore.getState().select(null);
      if (!onAnnot && useFormStore.getState().selected) useFormStore.getState().select(null);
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
    const el = scrollerRef.current!;
    drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    setPanning(true);
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (band.current) {
      const r = band.current.el.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      setBandRect({
        page: band.current.page,
        left: Math.min(x, band.current.x0),
        top: Math.min(y, band.current.y0),
        width: Math.abs(x - band.current.x0),
        height: Math.abs(y - band.current.y0),
      });
      return;
    }
    if (!drag.current) return;
    const el = scrollerRef.current!;
    el.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
    el.scrollTop = drag.current.top - (e.clientY - drag.current.y);
  };
  const onPointerUp = () => {
    if (band.current && bandRect) {
      const b = band.current;
      band.current = null;
      setBandRect(null);
      const doc = useDocumentStore.getState().doc;
      if (!doc) return;
      const big = bandRect.width > 4 && bandRect.height > 4;
      const rect = big
        ? deviceRectToPage(
            doc,
            b.page,
            bandRect.left,
            bandRect.top,
            bandRect.left + bandRect.width,
            bandRect.top + bandRect.height,
            zoom,
          )
        : undefined;
      if (tool === 'link') {
        if (rect) useUiStore.getState().openDialog('link', { pageIndex: b.page, rect });
      } else if (tool === 'sign') {
        // A click without a drag asks for an invisible signature.
        useUiStore.getState().openDialog('sign', { pageIndex: b.page, ...(rect ? { rect } : {}) });
      } else if (tool === 'redact-area') {
        if (rect) void protectActions.markArea(b.page, rect);
      }
      return;
    }
    drag.current = null;
    setPanning(false);
  };
  const onPointerCancel = () => {
    // A browser-owned touch gesture can cancel a pointer before its intended release.
    band.current = null;
    setBandRect(null);
    drag.current = null;
    setPanning(false);
  };

  const windowTop = scrollTop - viewport.height * NEAR_FACTOR;
  const windowBottom = scrollTop + viewport.height * (1 + NEAR_FACTOR);

  return (
    <div
      ref={scrollerRef}
      onScroll={onScroll}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      data-testid="page-stage"
      tabIndex={0}
      data-pdf-night={night}
      className={clsx(
        'relative h-full w-full overflow-auto bg-slate-300/70',
        tool === 'hand' && (panning ? 'cursor-grabbing' : 'cursor-grab'),
        rectTool && 'cursor-crosshair',
      )}
    >
      {editing && <MarqueeSelector store={editorStore} />}
      <div
        className="relative"
        style={{ height: layout.total, width: layout.width, minWidth: '100%' }}
      >
        {pages.map((info, i) => {
          const top = layout.tops[i] ?? 0;
          const h = Math.round(info.height * zoom);
          const visible = top + h >= scrollTop && top <= scrollTop + viewport.height;
          const active = top + h >= windowTop && top <= windowBottom;
          return (
            <div
              key={info.index}
              className="absolute"
              style={{
                top,
                left: layout.lefts[i],
                width: Math.round(info.width * zoom),
                height: h,
              }}
            >
              {bandRect && bandRect.page === info.index && (
                <div
                  className={clsx(
                    'pointer-events-none absolute z-20 border-2',
                    tool === 'redact-area'
                      ? 'border-red-600 bg-red-600/10'
                      : 'border-blue-500 bg-blue-500/10',
                  )}
                  style={{
                    left: bandRect.left,
                    top: bandRect.top,
                    width: bandRect.width,
                    height: bandRect.height,
                  }}
                />
              )}
              <PageView
                info={info}
                zoom={zoom}
                revision={pageRevisions[i] ?? 0}
                active={active}
                priority={visible ? 0 : 1}
                dpr={dpr}
                editing={editing}
                commentMargin={pageComments[i]}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
