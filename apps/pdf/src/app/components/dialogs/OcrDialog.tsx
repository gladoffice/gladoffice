import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OCR_LANGUAGES } from '@/engine/ocr/languages';
import { convertActions } from '@/app/convert/convertActions';
import { useUiStore } from '@/app/stores/uiStore';
import { Button, Modal, ModalButtons } from './Modal';
import { Checkbox, defaultScope, Field, PageScopeField, resolveScope, SelectInput } from './form';

export function OcrDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [lang, setLang] = useState('eng');
  const [scope, setScope] = useState(() => defaultScope('all'));
  const [skip, setSkip] = useState(true);
  const pages = resolveScope(scope);
  const submit = async () => {
    if (!pages) return;
    onClose();
    const result = await convertActions.ocr({ langs: [lang], pages, skipPagesWithText: skip });
    if (result)
      useUiStore.getState().toast(
        'success',
        t('dialogs.ocr.done', {
          pages: result.pagesProcessed,
          skipped: result.pagesSkipped,
          words: result.words,
        }),
      );
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.ocr.title')}
      description={t('dialogs.ocr.body')}
      testId="ocr-dialog"
    >
      <div className="flex flex-col gap-3">
        <Field
          label={t('dialogs.ocr.language')}
          hint={lang === 'eng' ? undefined : t('dialogs.ocr.downloadHint')}
        >
          <SelectInput
            value={lang}
            onChange={setLang}
            options={OCR_LANGUAGES.map((l) => ({ value: l.code, label: l.name }))}
            data-testid="ocr-language"
          />
        </Field>
        <PageScopeField value={scope} onChange={setScope} />
        <Checkbox
          label={t('dialogs.ocr.skip')}
          checked={skip}
          onChange={setSkip}
          testId="ocr-skip"
        />
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={!pages?.length}
          onClick={() => void submit()}
          testId="ocr-submit"
        >
          {t('dialogs.ocr.submit')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
