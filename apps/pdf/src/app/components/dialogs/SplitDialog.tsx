import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { parsePageRanges } from '@/engine/pdfium/pages';
import { useDocumentStore } from '@/app/stores/documentStore';
import { pageActions } from '@/app/document/pageActions';
import { Button, Modal, ModalButtons } from './Modal';
import { Field, NumberInput, Radio, TextInput } from './form';

export function SplitDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const pageCount = useDocumentStore((s) => s.pages.length);
  const [mode, setMode] = useState<'every' | 'ranges'>('every');
  const [every, setEvery] = useState(1);
  const [ranges, setRanges] = useState('');
  const parsed = ranges
    .split(/[;\n]/)
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => parsePageRanges(r, pageCount));
  const rangesValid = parsed.length > 0 && parsed.every((r) => r !== null);
  const submit = async () => {
    const ok = await pageActions.split(
      mode === 'every' ? { every } : { ranges: parsed as number[][] },
    );
    if (ok) onClose();
  };
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={t('dialogs.split.title')} width="md">
      <div className="flex flex-col gap-3">
        <span className="flex items-center gap-2">
          <Radio
            name="split"
            value="every"
            current={mode}
            onChange={setMode}
            label={t('dialogs.split.every')}
          />
          <NumberInput
            value={every}
            min={1}
            max={pageCount}
            onChange={(n) => setEvery(Math.max(1, Math.round(n)))}
            className="w-20"
            disabled={mode !== 'every'}
          />
          <span className="text-[13px] text-slate-600">{t('dialogs.split.pages')}</span>
        </span>
        <Radio
          name="split"
          value="ranges"
          current={mode}
          onChange={setMode}
          label={t('dialogs.split.ranges')}
        />
        {mode === 'ranges' && (
          <Field label={t('dialogs.split.rangesLabel')} hint={t('dialogs.split.rangesHint')}>
            <TextInput
              value={ranges}
              onChange={(e) => setRanges(e.target.value)}
              placeholder="1-3; 4-6; 7-"
            />
          </Field>
        )}
        <p className="text-[12px] text-slate-500">{t('dialogs.split.zipNote')}</p>
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={mode === 'ranges' && !rangesValid}
          onClick={() => void submit()}
        >
          {t('dialogs.split.submit')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
