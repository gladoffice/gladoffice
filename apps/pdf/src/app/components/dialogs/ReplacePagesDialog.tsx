import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { parsePageRanges, replacePages } from '@/engine/pdfium/pages';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { getPlatform, PDF_FILTER, type OpenedFile } from '@/platform';
import { Button, Modal, ModalButtons } from './Modal';
import { defaultScope, Field, PageScopeField, resolveScope, Row, TextInput } from './form';

export function ReplacePagesDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [scope, setScope] = useState(defaultScope());
  const [file, setFile] = useState<OpenedFile | null>(null);
  const [range, setRange] = useState('');
  const pages = resolveScope(scope);
  const submit = async () => {
    if (!pages?.length || !file) return;
    const source = range.trim()
      ? (parsePageRanges(range, Number.MAX_SAFE_INTEGER) ?? undefined)
      : undefined;
    await runDocumentOp('replace', (doc) => replacePages(doc, pages, file.bytes, source));
    onClose();
  };
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={t('dialogs.replace.title')} width="md">
      <div className="flex flex-col gap-3">
        <PageScopeField value={scope} onChange={setScope} />
        <Row>
          <Field label={t('dialogs.replace.file')}>
            <div className="flex gap-2">
              <TextInput
                readOnly
                value={file?.name ?? ''}
                placeholder={t('dialogs.insert.noFile')}
              />
              <Button
                onClick={() =>
                  void getPlatform()
                    .openFiles({ filters: [PDF_FILTER] })
                    .then((f) => f[0] && setFile(f[0]))
                }
              >
                {t('common.browse')}
              </Button>
            </div>
          </Field>
          <Field label={t('dialogs.insert.sourcePages')} hint={t('dialogs.scope.rangePlaceholder')}>
            <TextInput
              value={range}
              onChange={(e) => setRange(e.target.value)}
              placeholder={t('dialogs.insert.allPages')}
            />
          </Field>
        </Row>
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={!file || !pages?.length} onClick={() => void submit()}>
          {t('dialogs.replace.submit')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
