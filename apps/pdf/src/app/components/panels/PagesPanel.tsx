// Modified by GladOffice: thumbnails far from the screen release their renders.
import { memo, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ContextMenu } from 'radix-ui';
import clsx from 'clsx';
import type { PageInfo } from '@/engine/pdfium/document';
import { renderThumbnail } from '@/engine/pdfium/render';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { useUiStore } from '@/app/stores/uiStore';
import { cancelRender, enqueueRender, RenderCancelled } from '@/app/render/renderQueue';
import { pageActions } from '@/app/document/pageActions';
import { nearView } from '@gladoffice/ui/in-view';

const THUMB_WIDTH = 120;
const DRAG_MIME = 'application/x-gladoffice-pdf-pages';

interface ThumbProps {
  info: PageInfo;
  revision: number;
  current: boolean;
  selected: boolean;
  dropBefore: boolean;
  dropAfter: boolean;
  onClick: (e: React.MouseEvent) => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
}

const Thumb = memo(function Thumb({
  info,
  revision,
  current,
  selected,
  dropBefore,
  dropAfter,
  onClick,
  onDragStart,
  onDragOver,
  onDrop,
}: ThumbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    // The panel scrolls on its own: measure the margin from it, not from the window.
    const root = el.closest('[data-testid="pages-panel"]');
    return nearView(setVisible, { root, rootMargin: '300px 0px' })(el) ?? undefined;
  }, []);

  useEffect(() => {
    const key = `thumb:${info.index}:${revision}`;
    if (!visible) {
      cancelRender(key);
      // Far from the screen: release the bitmap; CSS keeps the box at the page's size.
      const c = canvasRef.current;
      if (c && c.width) {
        c.width = 0;
        c.height = 0;
      }
      return;
    }
    let cancelled = false;
    enqueueRender(key, 2, () => {
      const doc = useDocumentStore.getState().doc;
      if (!doc || doc.isDisposed) return null;
      return renderThumbnail(
        doc,
        info.index,
        THUMB_WIDTH * Math.min(2, window.devicePixelRatio || 1),
      );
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
    <div
      className={clsx(
        'relative',
        dropBefore &&
          'before:absolute before:-top-1 before:left-2 before:right-2 before:h-0.5 before:bg-blue-600',
        dropAfter &&
          'after:absolute after:-bottom-1 after:left-2 after:right-2 after:h-0.5 after:bg-blue-600',
      )}
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <button
        type="button"
        onClick={onClick}
        data-testid={`thumb-${info.index}`}
        data-selected={selected || undefined}
        aria-current={current ? 'page' : undefined}
        className={clsx(
          'flex w-full flex-col items-center gap-1 rounded p-1.5 outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
          selected ? 'bg-blue-100' : current ? 'bg-slate-200' : 'hover:bg-slate-200',
        )}
      >
        <canvas
          ref={canvasRef}
          className={clsx(
            'bg-white shadow',
            (selected || current) && 'ring-2',
            selected ? 'ring-blue-500' : current ? 'ring-slate-400' : '',
          )}
          style={{
            width: THUMB_WIDTH,
            maxWidth: '100%',
            height: 'auto',
            aspectRatio: `${info.width} / ${info.height}`,
          }}
        />
        <span className="text-[11px] text-slate-600">{info.label ?? info.index + 1}</span>
      </button>
    </div>
  );
});

function MenuItem({
  label,
  onSelect,
  disabled,
}: {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
}) {
  return (
    <ContextMenu.Item
      disabled={disabled}
      onSelect={onSelect}
      className="flex cursor-default select-none items-center rounded px-2.5 py-1.5 text-[13px] outline-none data-[disabled]:text-slate-400 data-[highlighted]:bg-blue-600 data-[highlighted]:text-white"
    >
      {label}
    </ContextMenu.Item>
  );
}

export function PagesPanel() {
  const { t } = useTranslation();
  const pages = useDocumentStore((s) => s.pages);
  const pageRevisions = useDocumentStore((s) => s.pageRevisions);
  const currentPage = useViewStore((s) => s.currentPage);
  const selectedPages = useViewStore((s) => s.selectedPages);
  const goToPage = useViewStore((s) => s.goToPage);
  const selectPage = useViewStore((s) => s.selectPage);
  const openDialog = useUiStore((s) => s.openDialog);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [menuPage, setMenuPage] = useState<number | null>(null);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-testid="thumb-${currentPage}"]`);
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [currentPage]);

  const draggedPages = (index: number) => (selectedPages.includes(index) ? selectedPages : [index]);
  const menuTargets = () =>
    menuPage === null ? [] : selectedPages.includes(menuPage) ? selectedPages : [menuPage];

  return (
    <ContextMenu.Root onOpenChange={(open) => !open && setMenuPage(null)}>
      <ContextMenu.Trigger asChild>
        <div
          ref={listRef}
          className="flex h-full flex-col gap-1 overflow-y-auto p-2"
          data-testid="pages-panel"
          onDragLeave={(e) => {
            if (!listRef.current?.contains(e.relatedTarget as Node)) setDropAt(null);
          }}
        >
          {pages.map((info, i) => (
            <div key={info.index} onContextMenu={() => setMenuPage(i)}>
              <Thumb
                info={info}
                revision={pageRevisions[i] ?? 0}
                current={i === currentPage}
                selected={selectedPages.includes(i)}
                dropBefore={dropAt === i}
                dropAfter={dropAt === pages.length && i === pages.length - 1}
                onClick={(e) => {
                  selectPage(
                    i,
                    e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'range' : 'single',
                  );
                  if (!e.ctrlKey && !e.metaKey && !e.shiftKey) goToPage(i);
                }}
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG_MIME, JSON.stringify(draggedPages(i)));
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  const rect = e.currentTarget.getBoundingClientRect();
                  const after = e.clientY > rect.top + rect.height / 2;
                  setDropAt(after ? i + 1 : i);
                }}
                onDrop={(e) => {
                  const data = e.dataTransfer.getData(DRAG_MIME);
                  setDropAt(null);
                  if (!data) return;
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const target = e.clientY > rect.top + rect.height / 2 ? i + 1 : i;
                  const moving = JSON.parse(data) as number[];
                  void pageActions.moveTo(moving, target);
                }}
              />
            </div>
          ))}
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className="z-50 min-w-[200px] rounded-md border border-slate-200 bg-white p-1 shadow-xl">
          <MenuItem
            label={t('layout.menu.rotateRight')}
            onSelect={() => void pageActions.rotate(menuTargets(), 1)}
          />
          <MenuItem
            label={t('layout.menu.rotateLeft')}
            onSelect={() => void pageActions.rotate(menuTargets(), -1)}
          />
          <MenuItem
            label={t('layout.menu.rotate180')}
            onSelect={() => void pageActions.rotate(menuTargets(), 2)}
          />
          <ContextMenu.Separator className="my-1 h-px bg-slate-200" />
          <MenuItem
            label={t('layout.menu.insertBefore')}
            onSelect={() => void pageActions.insertBlank(menuPage ?? 0)}
          />
          <MenuItem
            label={t('layout.menu.insertAfter')}
            onSelect={() => void pageActions.insertBlank((menuPage ?? 0) + 1)}
          />
          <MenuItem
            label={t('layout.menu.insertFile')}
            onSelect={() => void pageActions.insertFromFile((menuPage ?? 0) + 1)}
          />
          <MenuItem
            label={t('layout.menu.duplicate')}
            onSelect={() => void pageActions.duplicate(menuTargets())}
          />
          <ContextMenu.Separator className="my-1 h-px bg-slate-200" />
          <MenuItem
            label={t('layout.menu.extract')}
            onSelect={() => openDialog('extractPages', { pages: menuTargets() })}
          />
          <MenuItem
            label={t('layout.menu.delete')}
            disabled={pages.length <= 1}
            onSelect={() => void pageActions.delete(menuTargets())}
          />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
