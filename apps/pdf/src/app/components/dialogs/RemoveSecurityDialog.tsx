import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { protectActions } from '@/app/protect/protectActions';
import { useUiStore } from '@/app/stores/uiStore';
import { Button, Modal, ModalButtons } from './Modal';
import { Field, TextInput } from './form';

export function RemoveSecurityDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const needsOwner = protectActions.needsOwnerPassword();
  const [password, setPassword] = useState('');
  const submit = async () => {
    const ok = await protectActions.removeSecurity(needsOwner ? password : undefined);
    if (ok) useUiStore.getState().toast('success', t('dialogs.removeSecurity.done'));
    onClose();
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.removeSecurity.title')}
      description={
        needsOwner ? t('dialogs.removeSecurity.needOwner') : t('dialogs.removeSecurity.body')
      }
      testId="remove-security-dialog"
    >
      {needsOwner && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field label={t('dialogs.removeSecurity.ownerPassword')}>
            <TextInput
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
              data-testid="remove-security-password"
            />
          </Field>
        </form>
      )}
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={needsOwner && !password}
          onClick={() => void submit()}
          testId="remove-security-submit"
        >
          {t('dialogs.removeSecurity.submit')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
