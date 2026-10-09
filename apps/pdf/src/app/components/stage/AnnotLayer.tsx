import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { ANNOT, type AnnotationInfo } from '@/engine/pdfium/annots';
import { deviceRectToPage, rectToDevice, type DeviceRect } from '@/engine/pdfium/coords';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useViewStore } from '@/app/stores/viewStore';
import { annotationActions, pageAnnotations, rgbToHex } from '@/app/annotations/annotationActions';

const RESIZABLE = new Set<number>([ANNOT.SQUARE, ANNOT.CIRCLE, ANNOT.FREETEXT, ANNOT.STAMP]);
const MOVABLE = new Set<number>([
  ANNOT.SQUARE,
  ANNOT.CIRCLE,
  ANNOT.FREETEXT,
  ANNOT.STAMP,
  ANNOT.TEXT,
  ANNOT.INK,
  ANNOT.LINE,
  ANNOT.POLYGON,
  ANNOT.POLYLINE,
]);
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
type Handle = (typeof HANDLES)[number];

function NoteIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 20 20" className="h-full w-full drop-shadow" aria-hidden>
      <path
        d="M2 3.5A1.5 1.5 0 0 1 3.5 2h13A1.5 1.5 0 0 1 18 3.5v9a1.5 1.5 0 0 1-1.5 1.5H8l-4 4v-4H3.5A1.5 1.5 0 0 1 2 12.5z"
        fill={color}
        stroke="#6b5200"
        strokeWidth="0.8"
      />
      <path d="M5.5 6h9M5.5 9h9" stroke="#6b5200" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

/** Hit-testing, selection handles, moving/resizing and inline text editing for annotations. */
export function AnnotLayer({
  pageIndex,
  zoom,
  revision,
}: {
  pageIndex: number;
  zoom: number;
  revision: number;
}) {
  const doc = useDocumentStore((s) => s.doc);
  const tool = useViewStore((s) => s.tool);
  const selected = useAnnotationStore((s) => s.selected);
  const editing = useAnnotationStore((s) => s.editing);
  const select = useAnnotationStore((s) => s.select);
  const setEditing = useAnnotationStore((s) => s.setEditing);
  const [drag, setDrag] = useState<{
    index: number;
    handle: Handle | 'move';
    start: { x: number; y: number };
    rect: DeviceRect;
    preview: DeviceRect;
  } | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  const items = useMemo(() => {
    if (!doc || doc.isDisposed) return [] as { info: AnnotationInfo; device: DeviceRect }[];
    return pageAnnotations(doc, pageIndex, revision).map((info) => ({
      info,
      device: rectToDevice(doc, pageIndex, info.rect, zoom),
    }));
  }, [doc, pageIndex, revision, zoom]);

  useEffect(() => {
    if (editing?.pageIndex === pageIndex) editorRef.current?.focus();
  }, [editing, pageIndex]);

  const interactive = tool === 'hand' || tool === 'select' || tool === 'eraser';
  const commitDrag = () => {
    if (!drag || !doc) return;
    const d = drag;
    setDrag(null);
    const before = d.rect;
    const after = d.preview;
    if (
      Math.abs(after.left - before.left) < 1 &&
      Math.abs(after.top - before.top) < 1 &&
      Math.abs(after.width - before.width) < 1 &&
      Math.abs(after.height - before.height) < 1
    )
      return;
    const item = items.find((i) => i.info.index === d.index);
    if (!item) return;
    if (d.handle === 'move') {
      const p0 = deviceRectToPage(
        doc,
        pageIndex,
        before.left,
        before.top,
        before.left + 1,
        before.top + 1,
        zoom,
      );
      const p1 = deviceRectToPage(
        doc,
        pageIndex,
        after.left,
        after.top,
        after.left + 1,
        after.top + 1,
        zoom,
      );
      void annotationActions.update(pageIndex, d.index, {
        translate: { dx: p1.left - p0.left, dy: p1.top - p0.top },
      });
    } else {
      const rect = deviceRectToPage(
        doc,
        pageIndex,
        after.left,
        after.top,
        after.left + after.width,
        after.top + after.height,
        zoom,
      );
      void annotationActions.update(pageIndex, d.index, { rect });
    }
  };

  return (
    <div
      className="absolute inset-0"
      style={{ pointerEvents: 'none' }}
      data-testid={`annot-layer-${pageIndex}`}
    >
      {items.map(({ info, device }) => {
        const isSel = selected?.pageIndex === pageIndex && selected.name === info.name;
        const isEditing = isSel && editing?.name === info.name;
        const box = drag && drag.index === info.index ? drag.preview : device;
        const isNote = info.subtype === ANNOT.TEXT;
        const hidden = (info.flags & 2) !== 0;
        if (hidden || info.inReplyTo) return null;
        const color = rgbToHex(info.color) ?? '#ffd200';
        const isRedact = info.subtype === ANNOT.REDACT;
        return (
          <div
            key={info.name || info.index}
            data-testid={`annot-${pageIndex}-${info.index}`}
            data-subtype={info.subtype}
            className={clsx(
              'absolute',
              interactive && 'cursor-pointer',
              isSel && 'outline outline-2 outline-blue-500',
              MOVABLE.has(info.subtype) && isSel && 'cursor-move',
              isRedact && 'border border-red-600 bg-red-600/10 hover:bg-black',
            )}
            style={{
              left: box.left,
              top: box.top,
              width: Math.max(box.width, isNote ? 20 * zoom : 2),
              height: Math.max(box.height, isNote ? 20 * zoom : 2),
              pointerEvents: interactive ? 'auto' : 'none',
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              if (tool === 'eraser') {
                if (info.subtype === ANNOT.INK)
                  void annotationActions.remove(pageIndex, info.index);
                return;
              }
              select({ pageIndex, index: info.index, name: info.name });
              if (!MOVABLE.has(info.subtype) || isEditing) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag({
                index: info.index,
                handle: 'move',
                start: { x: e.clientX, y: e.clientY },
                rect: device,
                preview: device,
              });
            }}
            onPointerMove={(e) => {
              if (!drag || drag.index !== info.index || drag.handle !== 'move') return;
              const dx = e.clientX - drag.start.x;
              const dy = e.clientY - drag.start.y;
              setDrag({
                ...drag,
                preview: { ...drag.rect, left: drag.rect.left + dx, top: drag.rect.top + dy },
              });
            }}
            onPointerUp={commitDrag}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (info.subtype === ANNOT.FREETEXT)
                setEditing({ pageIndex, index: info.index, name: info.name });
              else if (info.subtype === ANNOT.TEXT)
                useViewStore.getState().setLeftPanel('comments');
            }}
            title={info.contents || undefined}
          >
            {isNote && <NoteIcon color={color} />}
            {isEditing && (
              <textarea
                ref={editorRef}
                data-testid="freetext-editor"
                defaultValue={info.contents}
                className="absolute inset-0 resize-none bg-white/95 p-1 text-slate-900 outline outline-2 outline-blue-500"
                style={{ fontSize: (info.fontSize ?? 12) * zoom }}
                onPointerDown={(e) => e.stopPropagation()}
                onBlur={(e) => {
                  const next = e.target.value;
                  setEditing(null);
                  if (next !== info.contents)
                    void annotationActions.update(pageIndex, info.index, { contents: next });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setEditing(null);
                  }
                  e.stopPropagation();
                }}
              />
            )}
            {isSel &&
              !isEditing &&
              RESIZABLE.has(info.subtype) &&
              HANDLES.map((h) => (
                <span
                  key={h}
                  data-handle={h}
                  className="absolute h-2.5 w-2.5 rounded-sm border border-blue-600 bg-white"
                  style={{
                    left: h.includes('w')
                      ? -6
                      : h.includes('e')
                        ? 'calc(100% - 4px)'
                        : 'calc(50% - 5px)',
                    top: h.includes('n')
                      ? -6
                      : h.includes('s')
                        ? 'calc(100% - 4px)'
                        : 'calc(50% - 5px)',
                    cursor: `${h}-resize`,
                    pointerEvents: 'auto',
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDrag({
                      index: info.index,
                      handle: h,
                      start: { x: e.clientX, y: e.clientY },
                      rect: device,
                      preview: device,
                    });
                  }}
                  onPointerMove={(e) => {
                    if (!drag || drag.handle !== h) return;
                    const dx = e.clientX - drag.start.x;
                    const dy = e.clientY - drag.start.y;
                    let { left, top, width, height } = drag.rect;
                    if (h.includes('e')) width = Math.max(8, width + dx);
                    if (h.includes('s')) height = Math.max(8, height + dy);
                    if (h.includes('w')) {
                      left += Math.min(dx, width - 8);
                      width = Math.max(8, width - dx);
                    }
                    if (h.includes('n')) {
                      top += Math.min(dy, height - 8);
                      height = Math.max(8, height - dy);
                    }
                    setDrag({ ...drag, preview: { left, top, width, height } });
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    commitDrag();
                  }}
                />
              ))}
          </div>
        );
      })}
    </div>
  );
}
