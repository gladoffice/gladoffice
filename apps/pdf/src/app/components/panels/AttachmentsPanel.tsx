import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Paperclip, Plus, Trash2 } from 'lucide-react';
import {
  addAttachment,
  deleteAttachment,
  listAttachments,
  readAttachment,
  type Attachment,
} from '@/engine/pdfium/attachments';
import { useDocumentStore } from '@/app/stores/documentStore';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { getPlatform } from '@/platform';

function fmtSize(n: number): string {
  return n > 1024 * 1024
    ? `${(n / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(n / 1024))} KB`;
}

export function AttachmentsPanel() {
  const { t } = useTranslation();
  const doc = useDocumentStore((s) => s.doc);
  const revision = useDocumentStore((s) => s.revision);
  // Recomputed whenever the document (or its revision) changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const items = useMemo<Attachment[]>(() => (doc ? listAttachments(doc) : []), [doc, revision]);

  const add = async () => {
    const files = await getPlatform().openFiles({
      multiple: true,
      filters: [{ name: 'All files', extensions: ['*'] }],
    });
    if (!files.length) return;
    await runDocumentOp('attach', (d) => {
      for (const f of files) addAttachment(d, f.name, f.bytes);
    });
  };
  const save = async (a: Attachment) => {
    if (!doc) return;
    const bytes = readAttachment(doc, a.index);
    const ext = a.name.split('.').pop() ?? '';
    await getPlatform().saveAs(
      a.name,
      bytes,
      ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : undefined,
    );
  };
  const remove = (a: Attachment) =>
    void runDocumentOp('detach', (d) => deleteAttachment(d, a.index));

  return (
    <div className="flex h-full flex-col" data-testid="attachments-panel">
      <div className="flex items-center gap-0.5 border-b border-slate-200 px-1 py-0.5">
        <button
          type="button"
          title={t('panels.attachmentAdd')}
          aria-label={t('panels.attachmentAdd')}
          onClick={() => void add()}
          disabled={!doc}
          className="rounded p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
        >
          <Plus size={14} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-1">
        {items.length === 0 ? (
          <p className="p-2 text-[12px] text-slate-500">{t('panels.attachmentsEmpty')}</p>
        ) : (
          items.map((a) => (
            <div
              key={a.index}
              className="group flex items-center gap-1 rounded px-1 py-1 text-[12px] hover:bg-slate-200"
              data-testid={`attachment-${a.index}`}
            >
              <Paperclip size={12} className="shrink-0 text-slate-500" />
              <span className="flex-1 truncate" title={a.description || a.name}>
                {a.name}
              </span>
              <span className="text-[10px] text-slate-400">{fmtSize(a.size)}</span>
              <button
                type="button"
                title={t('panels.attachmentSave')}
                onClick={() => void save(a)}
                className="rounded p-0.5 text-slate-600 hover:bg-white"
              >
                <Download size={12} />
              </button>
              <button
                type="button"
                title={t('panels.attachmentDelete')}
                onClick={() => remove(a)}
                className="rounded p-0.5 text-slate-600 hover:bg-white"
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
