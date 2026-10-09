import { useMemo } from 'react';
import { readLinks, type PageLink } from '@/engine/pdfium/links';
import { rectToDevice, type DeviceRect } from '@/engine/pdfium/coords';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { getPlatform } from '@/platform';

/** Clickable hot-spots for the page's link annotations (viewer mode). */
export function LinkLayer({
  pageIndex,
  zoom,
  revision,
}: {
  pageIndex: number;
  zoom: number;
  revision: number;
}) {
  const doc = useDocumentStore((s) => s.doc);
  const goToPage = useViewStore((s) => s.goToPage);
  // Reading the links is synchronous and cheap, so derive rather than sync via
  // an effect. `revision` is part of the key: the page's annotations may change.
  const links = useMemo<(PageLink & { device: DeviceRect })[]>(() => {
    if (!doc || doc.isDisposed || revision < 0) return [];
    try {
      return readLinks(doc, pageIndex).map((l) => ({
        ...l,
        device: rectToDevice(doc, pageIndex, l.rect, zoom),
      }));
    } catch {
      return [];
    }
  }, [doc, pageIndex, zoom, revision]);

  if (!links.length) return null;
  return (
    <>
      {links.map((l) => (
        <a
          key={l.index}
          href={l.uri ?? '#'}
          title={l.uri ?? (l.pageIndex !== undefined ? `Page ${l.pageIndex + 1}` : undefined)}
          data-testid={`link-${pageIndex}-${l.index}`}
          className="absolute block cursor-pointer rounded-sm hover:bg-blue-500/10"
          style={{
            left: l.device.left,
            top: l.device.top,
            width: l.device.width,
            height: l.device.height,
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (l.uri) void getPlatform().openExternal(l.uri);
            else if (l.pageIndex !== undefined) goToPage(l.pageIndex);
          }}
        />
      ))}
    </>
  );
}
