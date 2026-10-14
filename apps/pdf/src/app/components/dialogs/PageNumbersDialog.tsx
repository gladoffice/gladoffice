import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addPageNumbers, type PageNumberPosition } from '@/engine/pdfium/decorations';
import type { Base14 } from '@/engine/pdfium/objects';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { Button, Modal, ModalButtons } from './Modal';
import {
  BASE14_OPTIONS,
  ColorInput,
  defaultScope,
  Field,
  hexToRgba,
  NumberInput,
  PageScopeField,
  resolveScope,
  Row,
  SelectInput,
  TextInput,
} from './form';

const FORMATS = [
  '{page}',
  'Page {page}',
  'Page {page} of {total}',
  '{page} / {total}',
  '- {page} -',
];

export function PageNumbersDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [position, setPosition] = useState<PageNumberPosition>('bottom-center');
  const [format, setFormat] = useState(FORMATS[0]!);
  const [start, setStart] = useState(1);
  const [margin, setMargin] = useState(30);
  const [font, setFont] = useState<Base14>('Helvetica');
  const [size, setSize] = useState(10);
  const [color, setColor] = useState('#000000');
  const [scope, setScope] = useState(defaultScope('all'));
  const pages = resolveScope(scope);
  const submit = async () => {
    if (!pages?.length || !format.trim()) return;
    await runDocumentOp('pageNumbers', (doc) =>
      addPageNumbers(doc, {
        position,
        format,
        start,
        margin,
        style: { font, size, color: hexToRgba(color) },
        pages,
      }),
    );
    onClose();
  };
  const positions: PageNumberPosition[] = [
    'top-left',
    'top-center',
    'top-right',
    'bottom-left',
    'bottom-center',
    'bottom-right',
  ];
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('dialogs.pageNumbers.title')}
      width="md"
    >
      <div className="flex flex-col gap-3">
        <Row>
          <Field label={t('dialogs.pageNumbers.position')}>
            <SelectInput
              value={position}
              onChange={setPosition}
              options={positions.map((p) => ({ value: p, label: t(`dialogs.pageNumbers.${p}`) }))}
            />
          </Field>
          <Field label={t('dialogs.pageNumbers.format')} hint={t('dialogs.headerFooter.macros')}>
            <TextInput
              list="page-number-formats"
              value={format}
              onChange={(e) => setFormat(e.target.value)}
            />
            <datalist id="page-number-formats">
              {FORMATS.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
          </Field>
        </Row>
        <div className="grid grid-cols-2 gap-2 min-[640px]:grid-cols-5">
          <Field label={t('dialogs.text.font')} className="min-[640px]:col-span-2">
            <SelectInput value={font} onChange={setFont} options={[...BASE14_OPTIONS]} />
          </Field>
          <Field label={t('dialogs.text.size')}>
            <NumberInput value={size} min={4} max={72} onChange={setSize} />
          </Field>
          <ColorInput label={t('dialogs.text.color')} value={color} onChange={setColor} />
          <Field label={t('dialogs.headerFooter.margin')}>
            <NumberInput value={margin} min={0} max={200} onChange={setMargin} />
          </Field>
        </div>
        <Row>
          <Field label={t('dialogs.headerFooter.start')}>
            <NumberInput value={start} min={0} onChange={(n) => setStart(Math.round(n))} />
          </Field>
        </Row>
        <PageScopeField value={scope} onChange={setScope} />
      </div>
      <ModalButtons>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          disabled={!pages?.length}
          onClick={() => void submit()}
          testId="page-numbers-submit"
        >
          {t('common.apply')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
