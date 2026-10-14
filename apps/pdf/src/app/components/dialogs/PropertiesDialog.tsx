import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  fromPdfDate,
  readMetadata,
  toPdfDate,
  writeMetadata,
  type Metadata,
} from '@/engine/pdfium/metadata';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { useDocumentStore } from '@/app/stores/documentStore';
import { Button, Modal, ModalButtons } from './Modal';
import { Field, Row, TextInput } from './form';

function fmtSize(n: number, lang: string): string {
  return n > 1024 * 1024
    ? `${(n / 1024 / 1024).toLocaleString(lang, { maximumFractionDigits: 2 })} MB`
    : `${Math.round(n / 1024).toLocaleString(lang)} KB`;
}

export function PropertiesDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const doc = useDocumentStore((s) => s.doc);
  const file = useDocumentStore((s) => s.file);
  const pages = useDocumentStore((s) => s.pages);
  // The dialog is mounted fresh each time it opens, so reading once is enough.
  const [meta, setMeta] = useState<Metadata | null>(() => (doc ? readMetadata(doc) : null));

  if (!doc || !file || !meta) return null;
  const isEncrypted = doc.m.EPDF_IsEncrypted;
  const signatureCount = doc.m.FPDF_GetSignatureCount;
  const encrypted = isEncrypted(doc.handle);
  const signatures = signatureCount(doc.handle);
  const set = (k: keyof Metadata) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setMeta({ ...meta, [k]: e.target.value });
  const submit = async () => {
    await runDocumentOp('properties', (d) =>
      writeMetadata(d, {
        title: meta.title,
        author: meta.author,
        subject: meta.subject,
        keywords: meta.keywords,
        creator: meta.creator,
        modDate: toPdfDate(new Date()),
      }),
    );
    onClose();
  };
  const created = fromPdfDate(meta.creationDate);
  const modified = fromPdfDate(meta.modDate);
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.properties.title')}
      width="md"
      testId="properties-dialog"
    >
      <div className="flex flex-col gap-3">
        <Field label={t('dialogs.properties.titleField')}>
          <TextInput value={meta.title} onChange={set('title')} data-testid="prop-title" />
        </Field>
        <Row>
          <Field label={t('dialogs.properties.author')}>
            <TextInput value={meta.author} onChange={set('author')} />
          </Field>
          <Field label={t('dialogs.properties.subject')}>
            <TextInput value={meta.subject} onChange={set('subject')} />
          </Field>
        </Row>
        <Row>
          <Field label={t('dialogs.properties.keywords')}>
            <TextInput value={meta.keywords} onChange={set('keywords')} />
          </Field>
          <Field label={t('dialogs.properties.creator')}>
            <TextInput value={meta.creator} onChange={set('creator')} />
          </Field>
        </Row>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded border border-slate-200 p-2 text-[12px] [overflow-wrap:anywhere]">
          <dt className="text-slate-500">{t('dialogs.properties.file')}</dt>
          <dd>{file.name}</dd>
          <dt className="text-slate-500">{t('dialogs.properties.size')}</dt>
          <dd>{fmtSize(file.bytes.length, i18n.language)}</dd>
          <dt className="text-slate-500">{t('dialogs.properties.pages')}</dt>
          <dd>
            {pages.length} · {Math.round(pages[0]?.width ?? 0)} ×{' '}
            {Math.round(pages[0]?.height ?? 0)} pt
          </dd>
          <dt className="text-slate-500">{t('dialogs.properties.producer')}</dt>
          <dd>{meta.producer || '—'}</dd>
          <dt className="text-slate-500">{t('dialogs.properties.created')}</dt>
          <dd>{created ? created.toLocaleString(i18n.language) : meta.creationDate || '—'}</dd>
          <dt className="text-slate-500">{t('dialogs.properties.modified')}</dt>
          <dd>{modified ? modified.toLocaleString(i18n.language) : meta.modDate || '—'}</dd>
          <dt className="text-slate-500">{t('dialogs.properties.security')}</dt>
          <dd>
            {encrypted ? t('dialogs.properties.encrypted') : t('dialogs.properties.notEncrypted')}
          </dd>
          <dt className="text-slate-500">{t('dialogs.properties.signatures')}</dt>
          <dd>{signatures}</dd>
        </dl>
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={() => void submit()} testId="prop-submit">
          {t('common.ok')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
