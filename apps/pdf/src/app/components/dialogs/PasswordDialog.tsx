import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUiStore, type PasswordPrompt } from '@/app/stores/uiStore';
import { useFileActions } from '@/app/hooks/useFileActions';
import { Button, Modal, ModalButtons } from './Modal';

export function PasswordDialog() {
  const prompt = useUiStore((s) => s.passwordPrompt);
  const setPrompt = useUiStore((s) => s.setPasswordPrompt);
  if (!prompt) return null;
  return (
    <PasswordForm
      key={`${prompt.file.name}:${prompt.wrong ? 'retry' : 'first'}`}
      file={prompt.file}
      wrong={prompt.wrong}
      onCancel={() => setPrompt(null)}
    />
  );
}

function PasswordForm({
  file,
  wrong,
  onCancel,
}: {
  file: PasswordPrompt['file'];
  wrong: boolean;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { openFile } = useFileActions();
  const [password, setPassword] = useState('');
  const submit = () => {
    if (!password) return;
    void openFile(file, password);
  };

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onCancel()}
      title={t('dialogs.password.title')}
      description={t('dialogs.password.body', { name: file.name })}
      testId="password-dialog"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="block text-[12px] text-slate-600">
          {t('dialogs.password.label')}
          <input
            autoFocus
            type="password"
            data-testid="password-input"
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {wrong && <p className="mt-2 text-[12px] text-red-600">{t('dialogs.password.wrong')}</p>}
        <ModalButtons>
          <Button onClick={onCancel}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" testId="password-submit">
            {t('dialogs.password.open')}
          </Button>
        </ModalButtons>
      </form>
    </Modal>
  );
}
