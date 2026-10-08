import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/app/stores/uiStore';
import { getPlatform } from '@/platform';
import { Logo } from '../Logo';
import { Button, Modal, ModalButtons } from './Modal';

export const APP_VERSION = __APP_VERSION__;

export function AboutDialog() {
  const { t } = useTranslation();
  const open = useUiStore((s) => s.aboutOpen);
  const setOpen = useUiStore((s) => s.setAboutOpen);
  return (
    <Modal open={open} onOpenChange={setOpen} title={t('app.name')} description={t('app.tagline')}>
      <div className="flex items-center gap-4">
        <Logo size={56} />
        <div className="text-[13px] text-slate-700">
          <div>{t('dialogs.about.version', { version: APP_VERSION })}</div>
          <div>{t('dialogs.about.license')}</div>
          <button
            type="button"
            className="text-blue-600 hover:underline"
            onClick={() => void getPlatform().openExternal('https://gladoffice-pdf.com')}
          >
            {t('dialogs.about.website')}
          </button>
        </div>
      </div>
      <ModalButtons>
        <Button variant="primary" onClick={() => setOpen(false)}>
          {t('common.close')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
