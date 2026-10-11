import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Reply, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { ANNOT, type AnnotationInfo } from '@/engine/pdfium/annots';
import { fromPdfDate } from '@/engine/pdfium/metadata';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useViewStore } from '@/app/stores/viewStore';
import { annotationActions, pageAnnotations } from '@/app/annotations/annotationActions';

const LABEL: Record<number, string> = {
  [ANNOT.TEXT]: 'note',
  [ANNOT.FREETEXT]: 'textBox',
  [ANNOT.HIGHLIGHT]: 'highlight',
  [ANNOT.UNDERLINE]: 'underline',
  [ANNOT.STRIKEOUT]: 'strikeout',
  [ANNOT.SQUIGGLY]: 'squiggly',
  [ANNOT.SQUARE]: 'rectangle',
  [ANNOT.CIRCLE]: 'ellipse',
  [ANNOT.LINE]: 'line',
  [ANNOT.POLYGON]: 'polygon',
  [ANNOT.POLYLINE]: 'polyline',
  [ANNOT.INK]: 'pencil',
  [ANNOT.STAMP]: 'stamp',
};

function when(s: string, lang: string): string {
  return fromPdfDate(s)?.toLocaleString(lang) ?? '';
}

/** Every annotation in the document, grouped by page, with replies. */
export function CommentsPanel() {
  const { t, i18n } = useTranslation();
  const doc = useDocumentStore((s) => s.doc);
  const pages = useDocumentStore((s) => s.pages);
  const pageRevisions = useDocumentStore((s) => s.pageRevisions);
  const selected = useAnnotationStore((s) => s.selected);
  const select = useAnnotationStore((s) => s.select);
  const goToPage = useViewStore((s) => s.goToPage);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  const groups = useMemo(() => {
    if (!doc || doc.isDisposed) return [];
    return pages
      .map((p, i) => ({ pageIndex: i, items: pageAnnotations(doc, i, pageRevisions[i] ?? 0) }))
      .filter((g) => g.items.length > 0);
  }, [doc, pages, pageRevisions]);
  const total = groups.reduce((n, g) => n + g.items.filter((a) => !a.inReplyTo).length, 0);

  const submitReply = async (pageIndex: number, a: AnnotationInfo) => {
    const text = draft.trim();
    setReplyTo(null);
    setDraft('');
    if (text) await annotationActions.reply(pageIndex, a.index, text);
  };

  return (
    <div className="flex h-full flex-col" data-testid="comments-panel">
      <div className="border-b border-slate-200 px-3 py-1 text-[11px] text-slate-500">
        {t('comments.count', { count: total })}
      </div>
      <div className="flex-1 overflow-y-auto">
        {groups.length === 0 && (
          <p className="p-3 text-[12px] text-slate-500">{t('comments.empty')}</p>
        )}
        {groups.map((g) => (
          <div key={g.pageIndex}>
            <div className="bg-slate-200/60 px-3 py-0.5 text-[11px] font-medium text-slate-600">
              {t('status.page')} {g.pageIndex + 1}
            </div>
            {g.items
              .filter((a) => !a.inReplyTo)
              .map((a) => {
                const replies = g.items.filter((r) => r.inReplyTo === a.name);
                const isSel = selected?.name === a.name && selected.pageIndex === g.pageIndex;
                return (
                  <div
                    key={a.name || a.index}
                    data-testid={`comment-${g.pageIndex}-${a.index}`}
                    className={clsx(
                      'cursor-pointer border-b border-slate-200 px-3 py-2 text-[12px]',
                      isSel ? 'bg-blue-50' : 'hover:bg-slate-100',
                    )}
                    onClick={() => {
                      select({ pageIndex: g.pageIndex, index: a.index, name: a.name });
                      goToPage(g.pageIndex);
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-800">
                        {a.author || t('comments.anonymous')}
                      </span>
                      <span className="text-[10px] uppercase text-slate-400">
                        {t(`ribbon.review.${LABEL[a.subtype] ?? 'note'}`)}
                      </span>
                      <span className="flex-1" />
                      <span className="text-[10px] text-slate-400">
                        {when(a.modified, i18n.language)}
                      </span>
                    </div>
                    {editing === a.name ? (
                      <textarea
                        autoFocus
                        data-testid="comment-editor"
                        className="mt-1 w-full rounded border border-slate-300 p-1 text-[12px]"
                        defaultValue={a.contents}
                        onClick={(e) => e.stopPropagation()}
                        onBlur={(e) => {
                          setEditing(null);
                          if (e.target.value !== a.contents)
                            void annotationActions.update(g.pageIndex, a.index, {
                              contents: e.target.value,
                            });
                        }}
                      />
                    ) : (
                      <p
                        className={clsx(
                          'mt-1 whitespace-pre-wrap',
                          !a.contents && 'italic text-slate-400',
                        )}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setEditing(a.name);
                        }}
                      >
                        {a.contents || t('comments.noText')}
                      </p>
                    )}
                    {replies.map((r) => (
                      <div
                        key={r.name || r.index}
                        className="ml-3 mt-1 border-l-2 border-slate-300 pl-2"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-700">
                            {r.author || t('comments.anonymous')}
                          </span>
                          <span className="flex-1" />
                          <span className="text-[10px] text-slate-400">
                            {when(r.modified, i18n.language)}
                          </span>
                          <button
                            type="button"
                            title={t('comments.delete')}
                            className="rounded p-0.5 text-slate-400 hover:bg-white hover:text-red-600"
                            onClick={(e) => {
                              e.stopPropagation();
                              void annotationActions.remove(g.pageIndex, r.index);
                            }}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                        <p className="whitespace-pre-wrap">{r.contents}</p>
                      </div>
                    ))}
                    {replyTo === a.name ? (
                      <div className="mt-1 flex gap-1" onClick={(e) => e.stopPropagation()}>
                        <input
                          autoFocus
                          data-testid="reply-input"
                          className="h-6 flex-1 rounded border border-slate-300 px-1"
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void submitReply(g.pageIndex, a);
                            if (e.key === 'Escape') setReplyTo(null);
                          }}
                          placeholder={t('comments.replyPlaceholder')}
                        />
                        <button
                          type="button"
                          className="rounded bg-blue-600 px-2 text-white"
                          onClick={() => void submitReply(g.pageIndex, a)}
                          data-testid="reply-submit"
                        >
                          {t('comments.reply')}
                        </button>
                      </div>
                    ) : (
                      <div className="mt-1 flex gap-2 text-[11px]">
                        <button
                          type="button"
                          className="flex items-center gap-1 text-blue-700 hover:underline"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReplyTo(a.name);
                            setDraft('');
                          }}
                        >
                          <Reply size={11} /> {t('comments.reply')}
                        </button>
                        <button
                          type="button"
                          className="flex items-center gap-1 text-slate-500 hover:text-red-600"
                          onClick={(e) => {
                            e.stopPropagation();
                            void annotationActions.remove(g.pageIndex, a.index);
                          }}
                        >
                          <Trash2 size={11} /> {t('comments.delete')}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        ))}
      </div>
    </div>
  );
}
