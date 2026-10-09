import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { pageActions } from '@/app/document/pageActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { Button, Modal, ModalButtons } from './Modal';
import { Checkbox, defaultScope, PageScopeField, resolveScope, type PageScopeValue } from './form';

export function ExtractPagesDialog({
  onClose,
  payload,
}: {
  onClose: () => void;
  payload?: Record<string, unknown>;
}) {
  const { t } = useTranslation();
  const pageCount = useDocumentStore((s) => s.pages.length);
  const preset = payload?.pages as number[] | undefined;
  const [scope, setScope] = useState<PageScopeValue>(
    preset ? { scope: 'range', range: preset.map((p) => p + 1).join(',') } : defaultScope(),
  );
  const [separate, setSeparate] = useState(false);
  const [remove, setRemove] = useState(false);
  const pages = resolveScope(scope);
  const submit = async () => {
    if (!pages?.length) return;
    const ok = await pageActions.extract(pages, separate);
    if (ok && remove && pages.length < pageCount) await pageActions.delete(pages);
    onClose();
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.extract.title')}
      testId="extract-dialog"
    >
      <div className="flex flex-col gap-3">
        <PageScopeField value={scope} onChange={setScope} />
        <Checkbox label={t('dialogs.extract.separate')} checked={separate} onChange={setSeparate} />
        <Checkbox label={t('dialogs.extract.remove')} checked={remove} onChange={setRemove} />
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={!pages?.length} onClick={() => void submit()}>
          {t('dialogs.extract.submit')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
