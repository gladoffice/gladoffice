import { useEffect, useState } from 'react';
import { getPlatform, type RecentFile } from '@/platform';
import { useDocumentStore } from '@/app/stores/documentStore';

/** The recents list, refreshed whenever a document is opened or saved. */
export function useRecents(): RecentFile[] {
  const [list, setList] = useState<RecentFile[]>([]);
  const file = useDocumentStore((s) => s.file);
  useEffect(() => {
    let alive = true;
    const refresh = () => void getPlatform()
      .recentFiles()
      .then((r) => alive && setList(r))
      .catch(() => alive && setList([]));
    refresh();
    window.addEventListener('gladoffice-pdf-recents', refresh);
    return () => {
      alive = false;
      window.removeEventListener('gladoffice-pdf-recents', refresh);
    };
  }, [file]);
  return list;
}
