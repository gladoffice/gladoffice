import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addLink, type Rect } from '@/engine/pdfium/links';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { useDocumentStore } from '@/app/stores/documentStore';
import { Button, Modal, ModalButtons } from './Modal';
import { Field, NumberInput, Radio, TextInput } from './form';

export function LinkDialog({
  onClose,
  payload,
}: {
  onClose: () => void;
  payload?: Record<string, unknown>;
}) {
  const { t } = useTranslation();
  const pageCount = useDocumentStore((s) => s.pages.length);
  const pageIndex = (payload?.pageIndex as number | undefined) ?? 0;
  const rect = payload?.rect as Rect | undefined;
  const [kind, setKind] = useState<'uri' | 'page'>('uri');
  const [uri, setUri] = useState('https://');
  const [page, setPage] = useState(Math.min(pageCount, pageIndex + 2));
  const ready = !!rect && (kind === 'uri' ? /^\w+:/.test(uri) : page >= 1 && page <= pageCount);
  const submit = async () => {
    if (!rect) return;
    await runDocumentOp('link', (doc) => {
      addLink(doc, pageIndex, rect, kind === 'uri' ? { uri: uri.trim() } : { pageIndex: page - 1 });
    });
    onClose();
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.link.title')}
      testId="link-dialog"
    >
      <div className="flex flex-col gap-3">
        <Radio
          name="link"
          value="uri"
          current={kind}
          onChange={setKind}
          label={t('dialogs.link.web')}
        />
        {kind === 'uri' && (
          <Field label={t('dialogs.link.url')}>
            <TextInput
              value={uri}
              onChange={(e) => setUri(e.target.value)}
              autoFocus
              data-testid="link-url"
            />
          </Field>
        )}
        <Radio
          name="link"
          value="page"
          current={kind}
          onChange={setKind}
          label={t('dialogs.link.page')}
        />
        {kind === 'page' && (
          <Field label={t('dialogs.link.pageNumber')}>
            <NumberInput
              value={page}
              min={1}
              max={pageCount}
              onChange={(n) => setPage(Math.round(n))}
            />
          </Field>
        )}
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={!ready}
          onClick={() => void submit()}
          testId="link-submit"
        >
          {t('dialogs.link.submit')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
