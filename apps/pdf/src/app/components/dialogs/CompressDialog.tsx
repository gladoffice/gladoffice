import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { compressDocument } from '@/engine/pdfium/compress';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { encodeJpegInBrowser } from '@/app/document/jpegEncoder';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { Button, Modal, ModalButtons } from './Modal';
import { Checkbox, Radio } from './form';

const PRESETS = {
  high: { maxDpi: 300, jpegQuality: 90 },
  medium: { maxDpi: 150, jpegQuality: 75 },
  low: { maxDpi: 96, jpegQuality: 55 },
} as const;

function fmtSize(n: number): string {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2)} MB` : `${Math.round(n / 1024)} KB`;
}

export function CompressDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const size = useDocumentStore((s) => s.file?.bytes.length ?? 0);
  const [preset, setPreset] = useState<keyof typeof PRESETS>('medium');
  const [removeMeta, setRemoveMeta] = useState(false);
  const [flatten, setFlatten] = useState(false);
  const submit = async () => {
    const before = size;
    const ok = await runDocumentOp('compress', async (doc) => {
      await compressDocument(
        doc,
        { ...PRESETS[preset], removeMetadata: removeMeta, flattenAnnotations: flatten },
        encodeJpegInBrowser,
      );
    });
    if (ok) {
      const after = useDocumentStore.getState().file?.bytes.length ?? 0;
      useUiStore
        .getState()
        .toast(
          'success',
          t('dialogs.compress.result', { before: fmtSize(before), after: fmtSize(after) }),
        );
    }
    onClose();
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.compress.title')}
      description={t('dialogs.compress.currentSize', { size: fmtSize(size) })}
    >
      <div className="flex flex-col gap-2">
        <Radio
          name="preset"
          value="high"
          current={preset}
          onChange={setPreset}
          label={t('dialogs.compress.high')}
        />
        <Radio
          name="preset"
          value="medium"
          current={preset}
          onChange={setPreset}
          label={t('dialogs.compress.medium')}
        />
        <Radio
          name="preset"
          value="low"
          current={preset}
          onChange={setPreset}
          label={t('dialogs.compress.low')}
        />
        <div className="mt-2 flex flex-col gap-1">
          <Checkbox
            label={t('dialogs.compress.removeMetadata')}
            checked={removeMeta}
            onChange={setRemoveMeta}
          />
          <Checkbox label={t('dialogs.compress.flatten')} checked={flatten} onChange={setFlatten} />
        </div>
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={() => void submit()}>
          {t('dialogs.compress.submit')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
