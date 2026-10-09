import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { protectActions } from '@/app/protect/protectActions';
import { useUiStore } from '@/app/stores/uiStore';
import { Button, Modal, ModalButtons } from './Modal';
import { Checkbox } from './form';

export function ApplyRedactionsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [count] = useState(() => protectActions.redactionCount());
  const [rasterize, setRasterize] = useState(false);
  const submit = async () => {
    const ok = await protectActions.applyRedactions(rasterize);
    if (ok) useUiStore.getState().toast('success', t('dialogs.applyRedactions.done', { count }));
    onClose();
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.applyRedactions.title')}
      description={
        count ? t('dialogs.applyRedactions.body', { count }) : t('dialogs.applyRedactions.none')
      }
      testId="apply-redactions-dialog"
    >
      {count > 0 && (
        <div className="flex flex-col gap-3">
          <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
            {t('dialogs.applyRedactions.warning')}
          </p>
          <Checkbox
            label={t('dialogs.applyRedactions.rasterize')}
            checked={rasterize}
            onChange={setRasterize}
            testId="redact-rasterize"
          />
          <p className="text-[12px] text-slate-500">{t('dialogs.applyRedactions.rasterizeHint')}</p>
        </div>
      )}
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="danger"
          disabled={count === 0}
          onClick={() => void submit()}
          testId="apply-redactions-submit"
        >
          {t('dialogs.applyRedactions.submit')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
