import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/app/stores/uiStore';
import { useFileActions } from '@/app/hooks/useFileActions';
import { Button, Modal, ModalButtons } from './Modal';

export function PasswordDialog() {
  const { t } = useTranslation();
  const prompt = useUiStore((s) => s.passwordPrompt);
  const setPrompt = useUiStore((s) => s.setPasswordPrompt);
  const { openFile } = useFileActions();
  const [password, setPassword] = useState('');

  useEffect(() => {
    if (prompt) setPassword('');
  }, [prompt?.file]);

  if (!prompt) return null;
  const submit = () => {
    if (!password) return;
    void openFile(prompt.file, password);
  };

  return (
    <Modal
      open
      onOpenChange={(open) => !open && setPrompt(null)}
      title={t('dialogs.password.title')}
      description={t('dialogs.password.body', { name: prompt.file.name })}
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
        {prompt.wrong && <p className="mt-2 text-[12px] text-red-600">{t('dialogs.password.wrong')}</p>}
        <ModalButtons>
          <Button onClick={() => setPrompt(null)}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" testId="password-submit">
            {t('dialogs.password.open')}
          </Button>
        </ModalButtons>
      </form>
    </Modal>
  );
}
