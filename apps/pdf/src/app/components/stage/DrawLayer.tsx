import { useState } from 'react';
import { DocumentOpCancelled } from '@/app/document/runDocumentOp';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
import { imageStampSize } from '@/app/annotations/stamp-size';
import { ANNOT, LINE_ENDING, type AnnotationSpec, type Point } from '@/engine/pdfium/annots';
import { deviceToPage } from '@/engine/pdfium/coords';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useViewStore } from '@/app/stores/viewStore';
import { annotationActions, hexToRgb } from '@/app/annotations/annotationActions';

interface Pt {
  x: number;
  y: number;
}

/** Shape, ink, text-box, note and stamp tools: pointer capture + SVG preview, create on release. */
export function DrawLayer({ pageIndex, zoom }: { pageIndex: number; zoom: number }) {
  const tool = useViewStore((s) => s.tool);
  const style = useAnnotationStore((s) => s.style);
  const stamp = useAnnotationStore((s) => s.stamp);
  const [band, setBand] = useState<{ start: Pt; end: Pt } | null>(null);
  const [path, setPath] = useState<Pt[]>([]);
  const [poly, setPoly] = useState<Pt[]>([]);
  const [hover, setHover] = useState<Pt | null>(null);

  const local = (e: React.PointerEvent | React.MouseEvent): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toPage = (p: Pt): Point => {
    const doc = useDocumentStore.getState().doc!;
    return deviceToPage(doc, pageIndex, p.x, p.y, zoom);
  };
  const base = () => ({
    color: hexToRgb(style.strokeColor),
    interiorColor: style.fillColor ? hexToRgb(style.fillColor) : null,
    strokeWidth: style.strokeWidth,
    opacity: style.opacity,
  });
  const rectOf = (a: Pt, b: Pt) => {
    const p = toPage(a);
    const q = toPage(b);
    return {
      left: Math.min(p.x, q.x),
      bottom: Math.min(p.y, q.y),
      right: Math.max(p.x, q.x),
      top: Math.max(p.y, q.y),
    };
  };
  const create = (spec: AnnotationSpec, select = true) =>
    void annotationActions.create(pageIndex, spec, select);

  const finishPoly = () => {
    const pts = poly;
    setPoly([]);
    setHover(null);
    if (tool === 'polygon' && pts.length >= 3)
      create({ subtype: ANNOT.POLYGON, vertices: pts.map(toPage), ...base() });
    else if (tool === 'polyline' && pts.length >= 2)
      create({ subtype: ANNOT.POLYLINE, vertices: pts.map(toPage), ...base() });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !useDocumentStore.getState().doc) return;
    const p = local(e);
    if (tool === 'polygon' || tool === 'polyline') {
      if (e.detail >= 2) {
        finishPoly();
        return;
      }
      setPoly([...poly, p]);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === 'ink') {
      setPath([p]);
      return;
    }
    if (tool === 'note') {
      const pp = toPage(p);
      create({
        subtype: ANNOT.TEXT,
        rect: { left: pp.x, bottom: pp.y - 20, right: pp.x + 20, top: pp.y },
        color: hexToRgb(style.highlightColor === '#ffeb3b' ? '#ffd200' : style.highlightColor),
      });
      useViewStore.getState().setLeftPanel('comments');
      return;
    }
    if (tool === 'stamp') {
      const captured = useDocumentStore.getState();
      const document = captured.doc!;
      const canPlace = () => {
        const current = useDocumentStore.getState();
        return (
          current.doc === document &&
          current.sourceGeneration === captured.sourceGeneration &&
          !current.loading &&
          !document.isDisposed &&
          (isOwnerUnlocked(document) || readPermissions(document).annotate)
        );
      };
      if (!canPlace()) return;
      const guard = {
        assertCurrent: () => {
          if (!canPlace()) throw new DocumentOpCancelled();
        },
      };
      const info = captured.pages[pageIndex]!;
      const pp = toPage(p);
      let w = Math.min(180, info.width * 0.45);
      let h = w * 0.3;
      if (stamp.kind === 'image' && stamp.image) {
        const size = imageStampSize(stamp.image, info, stamp.width);
        w = size.width;
        h = size.height;
      }
      const rect = {
        left: pp.x - w / 2,
        bottom: pp.y - h / 2,
        right: pp.x + w / 2,
        top: pp.y + h / 2,
      };
      void annotationActions.create(
        pageIndex,
        stamp.kind === 'image' && stamp.image
          ? { subtype: ANNOT.STAMP, rect, image: stamp.image }
          : {
              subtype: ANNOT.STAMP,
              rect,
              text: stamp.text,
              stampColor: hexToRgb(stamp.color ?? '#c41e1e'),
            },
        true,
        guard,
      );
      return;
    }
    setBand({ start: p, end: p });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = local(e);
    if (tool === 'polygon' || tool === 'polyline') {
      if (poly.length) setHover(p);
      return;
    }
    if (tool === 'ink' && path.length) {
      setPath([...path, p]);
      return;
    }
    if (band) setBand({ start: band.start, end: p });
  };
  const onPointerUp = () => {
    if (tool === 'ink' && path.length) {
      const pts = path;
      setPath([]);
      if (pts.length >= 2)
        create({ subtype: ANNOT.INK, paths: [pts.map(toPage)], ...base() }, false);
      return;
    }
    if (!band) return;
    const { start, end } = band;
    setBand(null);
    const small = Math.abs(end.x - start.x) < 4 && Math.abs(end.y - start.y) < 4;
    if (tool === 'rect') {
      if (!small) create({ subtype: ANNOT.SQUARE, rect: rectOf(start, end), ...base() });
    } else if (tool === 'ellipse') {
      if (!small) create({ subtype: ANNOT.CIRCLE, rect: rectOf(start, end), ...base() });
    } else if (tool === 'line' || tool === 'arrow') {
      if (!small)
        create({
          subtype: ANNOT.LINE,
          start: toPage(start),
          end: toPage(end),
          endings: tool === 'arrow' ? [LINE_ENDING.None, LINE_ENDING.ClosedArrow] : [0, 0],
          ...base(),
        });
    } else if (tool === 'textbox' || tool === 'callout') {
      const rect = small
        ? (() => {
            const p = toPage(start);
            return { left: p.x, bottom: p.y - style.fontSize * 2.4, right: p.x + 180, top: p.y };
          })()
        : rectOf(start, end);
      const spec: AnnotationSpec = {
        subtype: ANNOT.FREETEXT,
        rect,
        fontSize: style.fontSize,
        textColor: hexToRgb(style.textColor),
        color:
          tool === 'callout'
            ? hexToRgb(style.strokeColor)
            : style.fillColor
              ? hexToRgb(style.strokeColor)
              : undefined,
        interiorColor: style.fillColor ? hexToRgb(style.fillColor) : null,
        strokeWidth: tool === 'callout' ? Math.max(1, style.strokeWidth) : style.fillColor ? 1 : 0,
        opacity: style.opacity,
        contents: '',
        ...(tool === 'callout'
          ? {
              callout: [
                { x: rect.left - 60, y: rect.bottom - 40 },
                { x: rect.left - 20, y: rect.bottom + (rect.top - rect.bottom) / 2 },
                { x: rect.left, y: rect.bottom + (rect.top - rect.bottom) / 2 },
              ],
            }
          : {}),
      };
      void annotationActions.create(pageIndex, spec, true).then(() => {
        const sel = useAnnotationStore.getState().selected;
        if (sel) useAnnotationStore.getState().setEditing(sel);
      });
    }
  };

  const stroke = style.strokeColor;
  const fill = style.fillColor ?? 'none';
  const sw = Math.max(1, style.strokeWidth * zoom);
  const previewPts = [...poly, ...(hover ? [hover] : [])];
  return (
    <div
      className="absolute inset-0 cursor-crosshair"
      data-testid={`draw-layer-${pageIndex}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finishPoly();
        if (e.key === 'Escape') {
          setPoly([]);
          setHover(null);
        }
      }}
      tabIndex={-1}
    >
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full"
        style={{ opacity: style.opacity }}
      >
        {band && (tool === 'rect' || tool === 'textbox' || tool === 'callout') && (
          <rect
            x={Math.min(band.start.x, band.end.x)}
            y={Math.min(band.start.y, band.end.y)}
            width={Math.abs(band.end.x - band.start.x)}
            height={Math.abs(band.end.y - band.start.y)}
            fill={fill}
            stroke={stroke}
            strokeWidth={sw}
            strokeDasharray={tool === 'rect' ? undefined : '4 3'}
          />
        )}
        {band && tool === 'ellipse' && (
          <ellipse
            cx={(band.start.x + band.end.x) / 2}
            cy={(band.start.y + band.end.y) / 2}
            rx={Math.abs(band.end.x - band.start.x) / 2}
            ry={Math.abs(band.end.y - band.start.y) / 2}
            fill={fill}
            stroke={stroke}
            strokeWidth={sw}
          />
        )}
        {band && (tool === 'line' || tool === 'arrow') && (
          <line
            x1={band.start.x}
            y1={band.start.y}
            x2={band.end.x}
            y2={band.end.y}
            stroke={stroke}
            strokeWidth={sw}
          />
        )}
        {path.length > 1 && (
          <polyline
            points={path.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke={stroke}
            strokeWidth={sw}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {previewPts.length > 1 && (
          <polyline
            points={previewPts.map((p) => `${p.x},${p.y}`).join(' ')}
            fill={tool === 'polygon' ? fill : 'none'}
            stroke={stroke}
            strokeWidth={sw}
          />
        )}
      </svg>
    </div>
  );
}
