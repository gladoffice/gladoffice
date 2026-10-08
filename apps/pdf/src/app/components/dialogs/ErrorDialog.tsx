import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/app/stores/uiStore';
import { Button, Modal, ModalButtons } from './Modal';

export function ErrorDialog() {
  const { t } = useTranslation();
  const error = useUiStore((s) => s.errorDialog);
  const clear = useUiStore((s) => s.clearError);
  if (!error) return null;
  return (
    <Modal open onOpenChange={(o) => !o && clear()} title={error.title} testId="error-dialog">
      <p className="text-[13px] text-slate-700">{error.message}</p>
      <ModalButtons>
        <Button variant="primary" onClick={clear}>
          {t('common.ok')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
