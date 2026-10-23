// Modified by GladOffice.
import { useRef, useState } from 'react';
import { charIndexAt, selectionRects, wordAt } from '@/engine/pdfium/textsel';
import { deviceToPage, rectToDevice, type DeviceRect } from '@/engine/pdfium/coords';
import { ANNOT } from '@/engine/pdfium/annots';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useViewStore, MARKUP_TOOLS, type AnnotTool } from '@/app/stores/viewStore';
import { annotationActions, hexToRgb } from '@/app/annotations/annotationActions';
import { protectActions } from '@/app/protect/protectActions';
import { capturePdfAgentSelection } from '../ai/pdf-agent-entry';
import PdfSelectionAiHost from '../ai/PdfSelectionAiHost.svelte';
import { SvelteFeature } from '../SvelteFeature';

const MARKUP_SUBTYPE: Record<string, 9 | 10 | 11 | 12> = {
  highlight: ANNOT.HIGHLIGHT,
  underline: ANNOT.UNDERLINE,
  strikeout: ANNOT.STRIKEOUT,
  squiggly: ANNOT.SQUIGGLY,
};

/** Text selection by dragging; markup tools apply on release. */
export function TextLayer({ pageIndex, zoom }: { pageIndex: number; zoom: number }) {
  const displayedDocument = useDocumentStore((s) => s.doc);
  const sourceGeneration = useDocumentStore((s) => s.sourceGeneration);
  const revision = useDocumentStore((s) => s.revision);
  const pageRevision = useDocumentStore((s) => s.pageRevisions[pageIndex]);
  const gesture = useRef<{
    document: typeof displayedDocument;
    sourceGeneration: number;
    revision: number;
    pageRevision: number | undefined;
  } | null>(null);
  const tool = useViewStore((s) => s.tool);
  const selection = useAnnotationStore((s) => s.textSelection);
  const setSelection = useAnnotationStore((s) => s.setTextSelection);
  const style = useAnnotationStore((s) => s.style);
  const anchor = useRef<number | null>(null);
  const [rects, setRects] = useState<DeviceRect[]>([]);
  const isMarkup = (MARKUP_TOOLS as readonly string[]).includes(tool);

  const currentDocument = () => {
    const current = useDocumentStore.getState();
    const captured = gesture.current;
    if (
      !captured ||
      !captured.document ||
      captured.document.isDisposed ||
      current.loading ||
      current.doc !== captured.document ||
      current.sourceGeneration !== captured.sourceGeneration ||
      current.revision !== captured.revision ||
      current.pageRevisions[pageIndex] !== captured.pageRevision
    )
      return null;
    return captured.document;
  };

  const local = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const indexAt = (e: React.PointerEvent): number => {
    const doc = currentDocument();
    if (!doc) return -1;
    const { x, y } = local(e);
    const p = deviceToPage(doc, pageIndex, x, y, zoom);
    return charIndexAt(doc, pageIndex, p.x, p.y, 6 / zoom);
  };
  const apply = (start: number, count: number) => {
    const doc = currentDocument();
    if (!doc) return;
    setRects(
      selectionRects(doc, pageIndex, start, count).map((r) =>
        rectToDevice(doc, pageIndex, r, zoom),
      ),
    );
    setSelection({ pageIndex, start, count });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    gesture.current = { document: displayedDocument, sourceGeneration, revision, pageRevision };
    if (!currentDocument()) return;
    const i = indexAt(e);
    // A press beside the text still starts a drag: the anchor becomes the
    // first character the pointer reaches.
    anchor.current = i;
    setRects([]);
    setSelection(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (i < 0) return;
    if (e.detail >= 2) {
      const doc = currentDocument();
      if (!doc) return;
      const [ws, wc] = wordAt(doc, pageIndex, i);
      apply(ws, wc);
      anchor.current = null;
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (anchor.current === null) return;
    const i = indexAt(e);
    if (i < 0) return;
    if (anchor.current < 0) anchor.current = i;
    const a = Math.min(anchor.current, i);
    const b = Math.max(anchor.current, i);
    apply(a, b - a + 1);
  };
  const onPointerUp = () => {
    anchor.current = null;
    const sel = useAnnotationStore.getState().textSelection;
    const captured = currentDocument();
    gesture.current = null;
    if (!captured) {
      setSelection(null);
      setRects([]);
      return;
    }
    if (tool === 'select' && sel?.pageIndex === pageIndex && sel.count > 0)
      capturePdfAgentSelection(captured, sel);
    if (tool === 'redact-text' && sel && sel.pageIndex === pageIndex && sel.count > 0) {
      const quads = selectionRects(captured, pageIndex, sel.start, sel.count);
      setSelection(null);
      setRects([]);
      void protectActions.markText(pageIndex, quads);
      return;
    }
    if (isMarkup && sel && sel.pageIndex === pageIndex && sel.count > 0) {
      const quads = selectionRects(captured, pageIndex, sel.start, sel.count);
      const subtype = MARKUP_SUBTYPE[tool as AnnotTool]!;
      const color = hexToRgb(
        subtype === ANNOT.HIGHLIGHT ? style.highlightColor : style.strokeColor,
      );
      setSelection(null);
      setRects([]);
      void annotationActions.create(
        pageIndex,
        { subtype, quads, color, opacity: style.opacity },
        false,
      );
    }
  };

  const showRects = selection?.pageIndex === pageIndex ? rects : [];
  return (
    <div
      className="absolute inset-0 cursor-text select-none"
      data-testid={`text-layer-${pageIndex}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        anchor.current = null;
        gesture.current = null;
        setSelection(null);
        setRects([]);
      }}
    >
      {tool === 'select' && (
        <SvelteFeature component={PdfSelectionAiHost} props={{ pageIndex, rects: showRects, zoom }} />
      )}
      {showRects.map((r, i) => (
        <div
          key={i}
          className="pointer-events-none absolute"
          style={{
            left: r.left,
            top: r.top,
            width: r.width,
            height: r.height,
            background:
              tool === 'redact-text'
                ? 'rgba(220, 38, 38, 0.35)'
                : isMarkup
                  ? `${style.highlightColor}66`
                  : 'rgba(37, 99, 235, 0.3)',
          }}
        />
      ))}
    </div>
  );
}
