import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/app/stores/uiStore';
import { Button, Modal, ModalButtons } from './Modal';

export function UnsavedDialog() {
  const { t } = useTranslation();
  const prompt = useUiStore((s) => s.unsavedPrompt);
  if (!prompt) return null;
  return (
    <Modal
      open
      onOpenChange={(o) => !o && prompt.resolve('cancel')}
      title={t('dialogs.unsaved.title')}
      description={t('dialogs.unsaved.body', { name: prompt.name })}
      testId="unsaved-dialog"
    >
      <ModalButtons>
        <Button onClick={() => prompt.resolve('cancel')}>{t('dialogs.unsaved.cancel')}</Button>
        <Button onClick={() => prompt.resolve('discard')} testId="unsaved-discard">
          {t('dialogs.unsaved.discard')}
        </Button>
        <Button variant="primary" onClick={() => prompt.resolve('save')} testId="unsaved-save">
          {t('dialogs.unsaved.save')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
