import { memo, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import type { PageInfo } from '@/engine/pdfium/document';
import { renderThumbnail } from '@/engine/pdfium/render';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { cancelRender, enqueueRender, RenderCancelled } from '@/app/render/renderQueue';

const THUMB_WIDTH = 120;

const Thumb = memo(function Thumb({
  info,
  revision,
  selected,
  onClick,
}: {
  info: PageInfo;
  revision: number;
  selected: boolean;
  onClick: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(false);
  const height = Math.round((THUMB_WIDTH * info.height) / info.width);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => setVisible(entries.some((e) => e.isIntersecting)),
      { rootMargin: '300px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const key = `thumb:${info.index}:${revision}`;
    if (!visible) {
      cancelRender(key);
      return;
    }
    let cancelled = false;
    enqueueRender(key, 2, () => {
      const doc = useDocumentStore.getState().doc;
      if (!doc || doc.isDisposed) return null;
      return renderThumbnail(doc, info.index, THUMB_WIDTH * Math.min(2, window.devicePixelRatio || 1));
    })
      .then((bmp) => {
        const c = canvasRef.current;
        if (cancelled || !bmp || !c) return;
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext('2d')?.putImageData(new ImageData(bmp.data, bmp.width, bmp.height), 0, 0);
      })
      .catch((e: unknown) => {
        if (!(e instanceof RenderCancelled)) console.error(e);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, info, revision]);

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={`thumb-${info.index}`}
      className={clsx(
        'flex w-full flex-col items-center gap-1 rounded p-1.5 outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
        selected ? 'bg-blue-100' : 'hover:bg-slate-200',
      )}
    >
      <canvas
        ref={canvasRef}
        className={clsx('bg-white shadow', selected && 'ring-2 ring-blue-500')}
        style={{ width: THUMB_WIDTH, height }}
      />
      <span className="text-[11px] text-slate-600">{info.label ?? info.index + 1}</span>
    </button>
  );
});

export function PagesPanel() {
  const pages = useDocumentStore((s) => s.pages);
  const pageRevisions = useDocumentStore((s) => s.pageRevisions);
  const currentPage = useViewStore((s) => s.currentPage);
  const goToPage = useViewStore((s) => s.goToPage);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-testid="thumb-${currentPage}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [currentPage]);

  return (
    <div ref={listRef} className="flex h-full flex-col gap-1 overflow-y-auto p-2">
      {pages.map((info, i) => (
        <Thumb
          key={info.index}
          info={info}
          revision={pageRevisions[i] ?? 0}
          selected={i === currentPage}
          onClick={() => goToPage(i)}
        />
      ))}
    </div>
  );
}
