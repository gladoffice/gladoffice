import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore, RECT_TOOLS } from '@/app/stores/viewStore';
import { PageView } from './PageView';
import { MarqueeSelector } from '@/app/editor/components/MarqueeSelector';
import { editorStore } from '@/app/editor/editorSession';
import { useUiStore } from '@/app/stores/uiStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useFormStore } from '@/app/forms/formActions';
import { deviceRectToPage } from '@/engine/pdfium/coords';
import { protectActions } from '@/app/protect/protectActions';

const GAP = 16;
const PADDING = 24;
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
export function PageStage() {
  const pages = useDocumentStore((s) => s.pages);
  const pageRevisions = useDocumentStore((s) => s.pageRevisions);
  const zoom = useViewStore((s) => s.zoom);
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

  // Fit modes derive the zoom from the viewport.
  useLayoutEffect(() => {
    if (!pages.length || !viewport.width || zoomMode === 'custom') return;
    const maxW = Math.max(...pages.map((p) => p.width));
    const current = pages[Math.min(currentPage, pages.length - 1)] ?? pages[0]!;
    const usableW = viewport.width - PADDING * 2;
    const usableH = viewport.height - PADDING * 2;
    const next =
      zoomMode === 'fit-width'
        ? usableW / maxW
        : Math.min(usableW / current.width, usableH / current.height);
    if (Number.isFinite(next) && Math.abs(next - zoom) > 1e-3) {
      setZoomRaw({ zoom: Math.min(8, Math.max(0.1, next)) });
    }
  }, [pages, viewport, zoomMode, currentPage, zoom, setZoomRaw]);

  // Layout: page tops in CSS px.
  const layout = useMemo(() => {
    const tops: number[] = [];
    let y = PADDING;
    for (const p of pages) {
      tops.push(y);
      y += Math.round(p.height * zoom) + GAP;
    }
    return { tops, total: y - GAP + PADDING };
  }, [pages, zoom]);

  // Keep the same page anchored when the zoom changes.
  const anchor = useRef<{ page: number; fraction: number } | null>(null);
  const prevZoom = useRef(zoom);
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    if (prevZoom.current !== zoom && anchor.current) {
      const top = layout.tops[anchor.current.page] ?? 0;
      const h = Math.round((pages[anchor.current.page]?.height ?? 0) * zoom);
      el.scrollTop = top + anchor.current.fraction * h - viewport.height / 2;
      setScrollTop(el.scrollTop);
    }
    prevZoom.current = zoom;
  }, [zoom, layout, pages, viewport.height]);

  const onScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setScrollTop(el.scrollTop);
  }, []);

  // Current page = page whose box is nearest the viewport centre.
  useEffect(() => {
    if (!pages.length) return;
    const centre = scrollTop + viewport.height / 2;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < pages.length; i++) {
      const top = layout.tops[i] ?? 0;
      const h = Math.round(pages[i]!.height * zoom);
      const dist = centre < top ? top - centre : centre > top + h ? centre - (top + h) : 0;
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    setCurrentPage(best);
    const top = layout.tops[best] ?? 0;
    const h = Math.max(1, Math.round(pages[best]!.height * zoom));
    anchor.current = { page: best, fraction: (centre - top) / h };
  }, [scrollTop, viewport.height, layout, pages, zoom, setCurrentPage]);

  // Programmatic navigation.
  useEffect(() => {
    // A freshly mounted stage (e.g. a tab brought back) must measure itself first.
    if (!scrollTarget || !viewport.width) return;
    const el = scrollerRef.current;
    const top = layout.tops[scrollTarget.page];
    if (el && top !== undefined) {
      el.scrollTop = Math.max(0, top - PADDING);
      setScrollTop(el.scrollTop);
    }
    useViewStore.setState({ scrollTarget: null });
  }, [scrollTarget, layout, viewport.width]);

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

  const windowTop = scrollTop - viewport.height * NEAR_FACTOR;
  const windowBottom = scrollTop + viewport.height * (1 + NEAR_FACTOR);

  return (
    <div
      ref={scrollerRef}
      onScroll={onScroll}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      data-testid="page-stage"
      className={clsx(
        'relative h-full w-full overflow-auto bg-slate-300/70',
        tool === 'hand' && (panning ? 'cursor-grabbing' : 'cursor-grab'),
        rectTool && 'cursor-crosshair',
      )}
    >
      {editing && <MarqueeSelector store={editorStore} />}
      <div className="relative" style={{ height: layout.total, minWidth: '100%' }}>
        {pages.map((info, i) => {
          const top = layout.tops[i] ?? 0;
          const h = Math.round(info.height * zoom);
          const visible = top + h >= scrollTop && top <= scrollTop + viewport.height;
          const active = top + h >= windowTop && top <= windowBottom;
          return (
            <div key={info.index} className="absolute left-0 right-0" style={{ top }}>
              {bandRect && bandRect.page === info.index && (
                <div
                  className={clsx(
                    'pointer-events-none absolute z-20 border-2',
                    tool === 'redact-area'
                      ? 'border-red-600 bg-red-600/10'
                      : 'border-blue-500 bg-blue-500/10',
                  )}
                  style={{
                    left: `calc(50% - ${Math.round(info.width * zoom) / 2}px + ${bandRect.left}px)`,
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
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
