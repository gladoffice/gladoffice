import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { convertActions } from '@/app/convert/convertActions';
import { useUiStore } from '@/app/stores/uiStore';
import { Button, Modal, ModalButtons } from './Modal';
import { defaultScope, PageScopeField, resolveScope } from './form';

export function ExtractTextDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [scope, setScope] = useState(() => defaultScope('all'));
  const [text, setText] = useState<string | null>(null);
  const pages = resolveScope(scope);
  const extract = async () => {
    if (!pages) return;
    setText(await convertActions.text(pages));
  };
  const copy = async () => {
    if (text === null) return;
    try {
      await navigator.clipboard.writeText(text);
      useUiStore.getState().toast('success', t('dialogs.extractText.copied'));
    } catch {
      /* clipboard blocked: the text stays visible for manual copying */
    }
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.extractText.title')}
      width="md"
      testId="extract-text-dialog"
    >
      <div className="flex flex-col gap-3">
        {text === null ? (
          <PageScopeField value={scope} onChange={setScope} />
        ) : (
          <textarea
            readOnly
            value={text}
            data-testid="extract-text-output"
            className="h-64 w-full resize-y rounded border border-slate-300 p-2 font-mono text-[12px]"
          />
        )}
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.close')}</Button>
        {text === null ? (
          <Button
            variant="primary"
            disabled={!pages?.length}
            onClick={() => void extract()}
            testId="extract-text-submit"
          >
            {t('dialogs.extractText.submit')}
          </Button>
        ) : (
          <>
            <Button onClick={() => void convertActions.toText(pages ?? undefined)}>
              {t('dialogs.extractText.save')}
            </Button>
            <Button variant="primary" onClick={() => void copy()} testId="extract-text-copy">
              {t('dialogs.extractText.copy')}
            </Button>
          </>
        )}
      </ModalButtons>
    </Modal>
  );
}
