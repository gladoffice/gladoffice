// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: persistent Svelte comment margin and captured signature launch.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SvelteFeature } from '../SvelteFeature';
import CommentMargin from '@/web-svelte/CommentMargin.svelte';
import DecorationSelection from '@/web-svelte/DecorationSelection.svelte';
import type { DecorationSelectionProps } from '@/web-svelte/decoration-selection';
import { readPageDecorationRegions } from '@/engine/pdfium/decoration-groups';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
import { decorationActions } from '@/app/document/decoration-actions';
import { useDecorationSelectionStore } from '@/app/stores/decorationSelectionStore';
import type { CommentMarginProps } from '@/app/annotations/comment-threads';
import { useUiStore } from '@/app/stores/uiStore';
import type { PageInfo } from '@/engine/pdfium/document';
import { deviceScale, renderPage } from '@/engine/pdfium/render';
import { useDocumentStore } from '@/app/stores/documentStore';
import { cancelRender, enqueueRender, RenderCancelled } from '@/app/render/renderQueue';
import { EditOverlay } from '@/app/editor/components/EditOverlay';
import { LinkLayer } from './LinkLayer';
import { TextLayer } from './TextLayer';
import { AnnotLayer } from './AnnotLayer';
import { DrawLayer } from './DrawLayer';
import { FindLayer } from './FindLayer';
import { FormLayer } from './FormLayer';
import { useViewStore, MARKUP_TOOLS, isAnnotTool } from '@/app/stores/viewStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';

export interface PageViewProps {
  info: PageInfo;
  /** CSS pixels per PDF point. */
  zoom: number;
  /** Bumps when the page content changed. */
  revision: number;
  /** Whether the page is within the render window. */
  active: boolean;
  /** 0 = on screen, 1 = near. */
  priority: 0 | 1;
  dpr: number;
  /** Mount the editing overlay (edit mode). */
  editing: boolean;
  commentMargin?: CommentMarginProps;
}

function PageViewImpl({
  info,
  zoom,
  revision,
  active,
  priority,
  dpr,
  editing,
  commentMargin,
}: PageViewProps) {
  const { i18n } = useTranslation();
  const doc = useDocumentStore((state) => state.doc);
  const selectedDecoration = useDecorationSelectionStore((state) => state.selectedId);
  const tool = useViewStore((s) => s.tool);
  const tab = useViewStore((s) => s.tab);
  const hasHits = useAnnotationStore((s) => s.findHits.length > 0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendered, setRendered] = useState<{ zoom: number; revision: number } | null>(null);
  // Monotonic "the bitmap changed" counter for overlays that mask edited text
  // until the page repaints underneath them.
  const [paintCount, setPaintCount] = useState(0);
  const cssWidth = Math.round(info.width * zoom);
  const cssHeight = Math.round(info.height * zoom);
  const decorationRegions = useMemo(
    () =>
      doc && !doc.isDisposed && active && !editing && tool === 'hand'
        ? readPageDecorationRegions(doc, info.index)
        : [],
    // PDFium can mutate in place; the page revision invalidates this native read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, info.index, revision, active, editing, tool],
  );
  const canModify = () =>
    !!doc &&
    !doc.isDisposed &&
    useDocumentStore.getState().doc === doc &&
    (isOwnerUnlocked(doc) || readPermissions(doc).modify);
  const decorationProps: DecorationSelectionProps | null =
    doc && decorationRegions.length
      ? {
          documentKey: doc,
          lang: i18n.language,
          regions: decorationRegions,
          zoom: cssWidth / info.width,
          selectedId: selectedDecoration,
          canRemove: canModify(),
          onSelect: (id) => useDecorationSelectionStore.getState().select(id),
          async onRemove(id, signal) {
            const ok = await decorationActions.remove(id, {
              document: doc,
              signal,
              canApply: canModify,
            });
            if (ok && useDecorationSelectionStore.getState().selectedId === id)
              useDecorationSelectionStore.getState().select(null);
            return ok;
          },
        }
      : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    const key = `page:${info.index}`;
    if (!active) {
      cancelRender(key);
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      setRendered(null);
      return;
    }
    if (!canvas) return;
    if (rendered && rendered.zoom === zoom && rendered.revision === revision) return;

    let cancelled = false;
    const timer = setTimeout(
      () => {
        enqueueRender(key, priority, () => {
          const doc = useDocumentStore.getState().doc;
          if (!doc || doc.isDisposed) return null;
          const scale = deviceScale(info, zoom, dpr);
          return renderPage(doc, info.index, { scale });
        })
          .then((bitmap) => {
            if (cancelled || !bitmap || !canvasRef.current) return;
            const c = canvasRef.current;
            c.width = bitmap.width;
            c.height = bitmap.height;
            const ctx = c.getContext('2d');
            if (!ctx) return;
            ctx.putImageData(new ImageData(bitmap.data, bitmap.width, bitmap.height), 0, 0);
            setRendered({ zoom, revision });
            setPaintCount((n) => n + 1);
          })
          .catch((e: unknown) => {
            if (!(e instanceof RenderCancelled)) console.error('render failed', e);
          });
      },
      // Debounce zoom storms: the old bitmap is CSS-scaled in the meantime.
      rendered && rendered.zoom !== zoom ? 120 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `rendered` is intentionally excluded: it only records what the canvas holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, zoom, revision, priority, dpr, info]);

  return (
    <div
      data-page={info.index}
      data-testid={`page-${info.index}`}
      className="pdf-paper relative mx-auto bg-white shadow-[0_1px_4px_rgba(0,0,0,0.25)]"
      style={{ width: cssWidth, height: cssHeight }}
    >
      {commentMargin && <SvelteFeature component={CommentMargin} props={commentMargin} />}
      <canvas
        ref={canvasRef}
        data-page={info.index}
        className="absolute inset-0 block h-full w-full"
        aria-label={`Page ${info.index + 1}`}
      />
      {active && !rendered && (
        <div className="absolute inset-0 animate-pulse bg-slate-100" aria-hidden />
      )}
      {decorationProps && (
        <div
          className="absolute inset-0"
          style={{ pointerEvents: 'none' }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <SvelteFeature component={DecorationSelection} props={decorationProps} />
        </div>
      )}
      {active && !editing && (tool === 'hand' || tool === 'select') && (
        <LinkLayer pageIndex={info.index} zoom={cssWidth / info.width} revision={revision} />
      )}
      {active && !editing && hasHits && (
        <FindLayer pageIndex={info.index} zoom={cssWidth / info.width} />
      )}
      {active && !editing && (
        <FormLayer
          pageIndex={info.index}
          zoom={cssWidth / info.width}
          revision={revision}
          design={tab === 'forms'}
          onSignField={(target) => useUiStore.getState().openDialog('quickSign', { target })}
        />
      )}
      {active && !editing && (
        <AnnotLayer pageIndex={info.index} zoom={cssWidth / info.width} revision={revision} />
      )}
      {active &&
        !editing &&
        (tool === 'select' ||
          tool === 'redact-text' ||
          (MARKUP_TOOLS as readonly string[]).includes(tool)) && (
          <TextLayer pageIndex={info.index} zoom={cssWidth / info.width} />
        )}
      {active &&
        !editing &&
        isAnnotTool(tool) &&
        !(MARKUP_TOOLS as readonly string[]).includes(tool) &&
        tool !== 'eraser' && <DrawLayer pageIndex={info.index} zoom={cssWidth / info.width} />}
      {editing && active && (
        <EditOverlay
          pageIndex={info.index}
          cssScale={cssWidth / info.width}
          paintedRevision={paintCount}
        />
      )}
    </div>
  );
}

export const PageView = memo(PageViewImpl);
