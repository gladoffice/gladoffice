import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addBatesNumbers, batesLabel } from '@/engine/pdfium/bates';
import type { PageNumberPosition } from '@/engine/pdfium/decorations';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { Button, Modal, ModalButtons } from './Modal';
import {
  defaultScope,
  Field,
  NumberInput,
  PageScopeField,
  resolveScope,
  Row,
  SelectInput,
  TextInput,
} from './form';

export function BatesDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [start, setStart] = useState(1),
    [digits, setDigits] = useState(6);
  const [prefix, setPrefix] = useState(''),
    [suffix, setSuffix] = useState('');
  const [position, setPosition] = useState<PageNumberPosition>('bottom-right');
  const [margin, setMargin] = useState(24),
    [size, setSize] = useState(10);
  const [scope, setScope] = useState(defaultScope('all'));
  const pages = resolveScope(scope);
  let first = '',
    last = '';
  try {
    first = batesLabel({ start, digits, prefix, suffix }, 0);
    last = batesLabel({ start, digits, prefix, suffix }, (pages?.length ?? 1) - 1);
  } catch {
    /* Disable invalid ranges. */
  }
  const apply = async () => {
    if (!first || !last || !pages?.length) return;
    if (
      await runDocumentOp('bates', (doc) =>
        addBatesNumbers(doc, {
          start,
          digits,
          prefix,
          suffix,
          position,
          margin,
          style: { font: 'Helvetica', size, color: { r: 0, g: 0, b: 0, a: 255 } },
          pages,
        }).then(() => {}),
      )
    )
      onClose();
  };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('bates.title')}
      width="md"
      testId="bates-dialog"
    >
      <div className="space-y-3">
        <Row>
          <Field label={t('bates.prefix')}>
            <TextInput value={prefix} onChange={(e) => setPrefix(e.target.value)} />
          </Field>
          <Field label={t('bates.suffix')}>
            <TextInput value={suffix} onChange={(e) => setSuffix(e.target.value)} />
          </Field>
        </Row>
        <Row>
          <Field label={t('bates.start')}>
            <NumberInput value={start} onChange={setStart} min={0} step={1} />
          </Field>
          <Field label={t('bates.digits')}>
            <NumberInput value={digits} onChange={setDigits} min={1} max={15} step={1} />
          </Field>
        </Row>
        <Row>
          <Field label={t('dialogs.pageNumbers.position')}>
            <SelectInput
              value={position}
              onChange={setPosition}
              options={(
                [
                  'top-left',
                  'top-center',
                  'top-right',
                  'bottom-left',
                  'bottom-center',
                  'bottom-right',
                ] as const
              ).map((value) => ({ value, label: t(`dialogs.pageNumbers.${value}`) }))}
            />
          </Field>
          <Field label={t('dialogs.headerFooter.margin')}>
            <NumberInput value={margin} onChange={setMargin} min={0} max={200} />
          </Field>
        </Row>
        <Field label={t('dialogs.text.size')}>
          <NumberInput value={size} onChange={setSize} min={4} max={72} />
        </Field>
        <PageScopeField value={scope} onChange={setScope} />
        <p className="rounded bg-slate-50 p-2 font-mono text-[13px]" data-testid="bates-preview">
          {first} → {last}
        </p>
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={!first || !last || !pages?.length}
          onClick={() => void apply()}
          testId="bates-submit"
        >
          {t('common.apply')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
