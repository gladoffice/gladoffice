import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { printPages } from '@/app/document/print';
import { Button, Modal, ModalButtons } from './Modal';
import { defaultScope, Field, PageScopeField, resolveScope, SelectInput } from './form';

export function PrintDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [scope, setScope] = useState(() => defaultScope('all'));
  const [quality, setQuality] = useState<'96' | '150' | '300'>('150');
  const pages = resolveScope(scope);
  const submit = async () => {
    if (!pages) return;
    onClose();
    await printPages(pages, Number(quality));
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.print.title')}
      testId="print-dialog"
    >
      <div className="flex flex-col gap-3">
        <PageScopeField value={scope} onChange={setScope} />
        <Field label={t('dialogs.print.quality')}>
          <SelectInput
            value={quality}
            onChange={setQuality}
            options={[
              { value: '96', label: t('dialogs.print.draft') },
              { value: '150', label: t('dialogs.print.normal') },
              { value: '300', label: t('dialogs.print.high') },
            ]}
          />
        </Field>
        <p className="text-[12px] text-slate-500">{t('dialogs.print.hint')}</p>
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={!pages?.length}
          onClick={() => void submit()}
          testId="print-submit"
        >
          {t('dialogs.print.submit')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
