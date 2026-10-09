import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { convertActions } from '@/app/convert/convertActions';
import { Button, Modal, ModalButtons } from './Modal';
import { defaultScope, Field, PageScopeField, Radio, resolveScope, SelectInput } from './form';

export function ToImagesDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [format, setFormat] = useState<'png' | 'jpeg'>('png');
  const [dpi, setDpi] = useState<'72' | '150' | '300'>('150');
  const [scope, setScope] = useState(() => defaultScope('all'));
  const pages = resolveScope(scope);
  const submit = async () => {
    if (!pages) return;
    onClose();
    await convertActions.toImages({ format, dpi: Number(dpi), pages });
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.toImages.title')}
      testId="to-images-dialog"
    >
      <div className="flex flex-col gap-3">
        <div className="flex gap-4">
          <Radio name="fmt" value="png" current={format} onChange={setFormat} label="PNG" />
          <Radio name="fmt" value="jpeg" current={format} onChange={setFormat} label="JPEG" />
        </div>
        <Field label={t('dialogs.toImages.resolution')}>
          <SelectInput
            value={dpi}
            onChange={setDpi}
            options={[
              { value: '72', label: t('dialogs.toImages.dpi', { dpi: 72 }) },
              { value: '150', label: t('dialogs.toImages.dpi', { dpi: 150 }) },
              { value: '300', label: t('dialogs.toImages.dpi', { dpi: 300 }) },
            ]}
          />
        </Field>
        <PageScopeField value={scope} onChange={setScope} />
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={!pages?.length}
          onClick={() => void submit()}
          testId="to-images-submit"
        >
          {t('dialogs.toImages.submit')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
