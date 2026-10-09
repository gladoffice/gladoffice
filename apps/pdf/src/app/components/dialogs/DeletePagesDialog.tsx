import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDocumentStore } from '@/app/stores/documentStore';
import { pageActions } from '@/app/document/pageActions';
import { Button, Modal, ModalButtons } from './Modal';
import { defaultScope, PageScopeField, resolveScope } from './form';

export function DeletePagesDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const pageCount = useDocumentStore((s) => s.pages.length);
  const [scope, setScope] = useState(defaultScope());
  const pages = resolveScope(scope);
  const invalid = !pages || pages.length === 0 || pages.length >= pageCount;
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.delete.title')}
      testId="delete-dialog"
    >
      <PageScopeField value={scope} onChange={setScope} />
      {pages && pages.length >= pageCount && (
        <p className="mt-2 text-[12px] text-red-600">{t('dialogs.delete.keepOne')}</p>
      )}
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="danger"
          disabled={invalid}
          testId="delete-submit"
          onClick={() => {
            if (pages) void pageActions.delete(pages).then(onClose);
          }}
        >
          {t('dialogs.delete.submit', { count: pages?.length ?? 0 })}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
