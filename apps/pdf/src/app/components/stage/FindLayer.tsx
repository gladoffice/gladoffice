import { useMemo } from 'react';
import { rectToDevice } from '@/engine/pdfium/coords';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';

/** Highlights search hits on a page. */
export function FindLayer({ pageIndex, zoom }: { pageIndex: number; zoom: number }) {
  const doc = useDocumentStore((s) => s.doc);
  const hits = useAnnotationStore((s) => s.findHits);
  const current = useAnnotationStore((s) => s.findCurrent);
  const rects = useMemo(() => {
    if (!doc || doc.isDisposed) return [];
    const out: { left: number; top: number; width: number; height: number; current: boolean }[] =
      [];
    hits.forEach((h, i) => {
      if (h.pageIndex !== pageIndex) return;
      for (const r of h.rects)
        out.push({ ...rectToDevice(doc, pageIndex, r, zoom), current: i === current });
    });
    return out;
  }, [doc, hits, current, pageIndex, zoom]);
  if (!rects.length) return null;
  return (
    <div className="pointer-events-none absolute inset-0">
      {rects.map((r, i) => (
        <div
          key={i}
          className="absolute rounded-sm"
          style={{
            left: r.left - 1,
            top: r.top - 1,
            width: r.width + 2,
            height: r.height + 2,
            background: r.current ? 'rgba(249, 115, 22, 0.45)' : 'rgba(250, 204, 21, 0.4)',
            outline: r.current ? '1px solid #ea580c' : undefined,
          }}
        />
      ))}
    </div>
  );
}
