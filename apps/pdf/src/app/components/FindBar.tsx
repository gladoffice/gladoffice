import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { searchDocument } from '@/engine/pdfium/textsel';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useViewStore } from '@/app/stores/viewStore';

export function FindBar() {
  const { t } = useTranslation();
  const open = useAnnotationStore((s) => s.findOpen);
  const query = useAnnotationStore((s) => s.findQuery);
  const matchCase = useAnnotationStore((s) => s.findMatchCase);
  const wholeWord = useAnnotationStore((s) => s.findWholeWord);
  const hits = useAnnotationStore((s) => s.findHits);
  const current = useAnnotationStore((s) => s.findCurrent);
  const revision = useDocumentStore((s) => s.revision);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Re-run the search when the query, options or document change.
  useEffect(() => {
    if (!open) return;
    const st = useAnnotationStore.getState();
    const doc = useDocumentStore.getState().doc;
    if (!doc || !query.trim()) {
      st.setFindHits([], -1);
      return;
    }
    const timer = setTimeout(() => {
      const found = searchDocument(doc, query, { matchCase, wholeWord });
      st.setFindHits(found, found.length ? 0 : -1);
      if (found[0]) useViewStore.getState().goToPage(found[0].pageIndex);
    }, 150);
    return () => clearTimeout(timer);
  }, [open, query, matchCase, wholeWord, revision]);

  if (!open) return null;
  const step = (dir: 1 | -1) => {
    if (!hits.length) return;
    const next = (current + dir + hits.length) % hits.length;
    useAnnotationStore.getState().setFindCurrent(next);
    useViewStore.getState().goToPage(hits[next]!.pageIndex);
  };
  return (
    <div
      className="flex items-center gap-2 border-b border-slate-300 bg-slate-50 px-3 py-1 text-[12px]"
      data-testid="find-bar"
    >
      <input
        ref={inputRef}
        data-testid="find-input"
        className="h-6 w-56 rounded border border-slate-300 bg-white px-2 outline-none focus:border-blue-500"
        placeholder={t('find.placeholder')}
        value={query}
        onChange={(e) => useAnnotationStore.getState().setFindQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') step(e.shiftKey ? -1 : 1);
          if (e.key === 'Escape') useAnnotationStore.getState().setFindOpen(false);
        }}
      />
      <span className="w-20 text-slate-600" data-testid="find-count">
        {hits.length
          ? t('find.count', { current: current + 1, total: hits.length })
          : query
            ? t('find.none')
            : ''}
      </span>
      <button
        type="button"
        aria-label={t('find.prev')}
        onClick={() => step(-1)}
        className="rounded p-0.5 hover:bg-slate-200"
      >
        <ChevronUp size={14} />
      </button>
      <button
        type="button"
        aria-label={t('find.next')}
        onClick={() => step(1)}
        className="rounded p-0.5 hover:bg-slate-200"
        data-testid="find-next"
      >
        <ChevronDown size={14} />
      </button>
      <label className="flex items-center gap-1 text-slate-600">
        <input
          type="checkbox"
          checked={matchCase}
          onChange={(e) =>
            useAnnotationStore.getState().setFindOptions({ matchCase: e.target.checked })
          }
        />{' '}
        {t('find.matchCase')}
      </label>
      <label className="flex items-center gap-1 text-slate-600">
        <input
          type="checkbox"
          checked={wholeWord}
          onChange={(e) =>
            useAnnotationStore.getState().setFindOptions({ wholeWord: e.target.checked })
          }
        />{' '}
        {t('find.wholeWord')}
      </label>
      <span className="flex-1" />
      <button
        type="button"
        aria-label={t('common.close')}
        onClick={() => useAnnotationStore.getState().setFindOpen(false)}
        className="rounded p-0.5 hover:bg-slate-200"
      >
        <X size={14} />
      </button>
    </div>
  );
}
