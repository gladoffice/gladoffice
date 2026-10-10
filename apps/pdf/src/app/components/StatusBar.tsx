import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Lock, Minus, Plus, ShieldCheck } from 'lucide-react';
import { isSigned } from '@/app/document/saveDocument';
import { isEncrypted } from '@/engine/pdfium/security';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore, ZOOM_STEPS } from '@/app/stores/viewStore';

export function StatusBar() {
  const { t } = useTranslation();
  const pageCount = useDocumentStore((s) => s.pages.length);
  const dirty = useDocumentStore((s) => s.dirty);
  const doc = useDocumentStore((s) => s.doc);
  const revision = useDocumentStore((s) => s.revision);
  const setLeftPanel = useViewStore((s) => s.setLeftPanel);
  const badges = (() => {
    void revision;
    try {
      return { signed: !!doc && isSigned(doc), encrypted: !!doc && isEncrypted(doc) };
    } catch {
      return { signed: false, encrypted: false };
    }
  })();
  const currentPage = useViewStore((s) => s.currentPage);
  const goToPage = useViewStore((s) => s.goToPage);
  const zoom = useViewStore((s) => s.zoom);
  const setZoom = useViewStore((s) => s.setZoom);
  const zoomIn = useViewStore((s) => s.zoomIn);
  const zoomOut = useViewStore((s) => s.zoomOut);
  const [pageInput, setPageInput] = useState(String(currentPage + 1));
  const [syncedPage, setSyncedPage] = useState(currentPage);
  if (syncedPage !== currentPage) {
    // Derive the input from the store during render (no effect needed).
    setSyncedPage(currentPage);
    setPageInput(String(currentPage + 1));
  }

  const commitPage = (explicit = false) => {
    const n = parseInt(pageInput, 10);
    if (Number.isFinite(n) && n >= 1 && n <= pageCount) {
      // Leaving an unchanged field must not reset a scrolled page to its top.
      if (explicit || n - 1 !== currentPage) goToPage(n - 1);
    } else setPageInput(String(currentPage + 1));
  };

  return (
    <div
      data-testid="status-bar"
      className="flex h-7 shrink-0 items-center gap-3 border-t border-slate-300 bg-slate-100 px-3 text-[12px] text-slate-700"
    >
      {pageCount > 0 && (
        <>
          <span className="flex items-center gap-1">
            {t('status.page')}
            <input
              aria-label={t('status.page')}
              data-testid="page-input"
              className="h-5 w-10 rounded border border-slate-300 bg-white px-1 text-center"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => commitPage()}
              onKeyDown={(e) => e.key === 'Enter' && commitPage(true)}
            />
            <span data-testid="page-count">
              {t('status.of')} {pageCount}
            </span>
          </span>
          {dirty && <span className="text-amber-700">{t('status.modified')}</span>}
          {badges.signed && (
            <button
              type="button"
              className="flex items-center gap-1 text-green-700 hover:underline"
              onClick={() => setLeftPanel('signatures')}
              data-testid="status-signed"
            >
              <ShieldCheck size={13} /> {t('status.signed')}
            </button>
          )}
          {badges.encrypted && (
            <span className="flex items-center gap-1 text-slate-600" data-testid="status-encrypted">
              <Lock size={13} /> {t('status.encrypted')}
            </span>
          )}
          <span className="flex-1" />
          <span className="flex items-center gap-1">
            <button
              type="button"
              aria-label={t('ribbon.home.zoomOut')}
              onClick={zoomOut}
              className="rounded p-0.5 hover:bg-slate-200"
            >
              <Minus size={14} />
            </button>
            <select
              aria-label={t('status.zoom')}
              data-testid="zoom-select"
              className="h-5 rounded border border-slate-300 bg-white px-1"
              value={ZOOM_STEPS.includes(zoom) ? String(zoom) : 'custom'}
              onChange={(e) => e.target.value !== 'custom' && setZoom(Number(e.target.value))}
            >
              {!ZOOM_STEPS.includes(zoom) && (
                <option value="custom">{Math.round(zoom * 100)}%</option>
              )}
              {ZOOM_STEPS.map((z) => (
                <option key={z} value={String(z)}>
                  {Math.round(z * 100)}%
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label={t('ribbon.home.zoomIn')}
              onClick={zoomIn}
              className="rounded p-0.5 hover:bg-slate-200"
            >
              <Plus size={14} />
            </button>
          </span>
        </>
      )}
    </div>
  );
}
